import type { AnnualEvidence, HistoricalResult } from '../../../contracts/time-evidence';
import type { AccessLink, Match } from './types';
import { clockMinutes, minuteClock } from './timeValidation.ts';
import { check, list, number, record, text, time, url } from '../data/validateTimeEvidence.ts';

interface Sample {
  game: HistoricalResult;
  scheduled: string;
  scheduleUrl: string;
  timingUrl: string;
  first: number;
  second: number;
  elapsed: number;
}
export type ForecastLeague = 'J1' | 'J2';

function quantile(sorted: number[], fraction: number) {
  const index = (sorted.length - 1) * fraction;
  const low = Math.floor(index);
  return sorted[low] + (sorted[Math.ceil(index)] - sorted[low]) * (index - low);
}

function summarize(samples: Sample[]) {
  check(samples.length > 0);
  const sorted = samples.map(s => s.elapsed).sort((a, b) => a - b);
  return {
    count: sorted.length, middle: Math.round(quantile(sorted, 0.5)),
    low: Math.floor(quantile(sorted, 0.25)), high: Math.ceil(quantile(sorted, 0.75)),
    samples: samples.sort((a, b) => b.game.date.localeCompare(a.game.date)),
  };
}

// Reserve the last two calendar days of the review. Only earlier matches may train this comparison.
export function checkRecentForecasts(model: ForecastModel, league: ForecastLeague) {
  const start = new Date(model.throughDate + 'T00:00:00Z');
  start.setUTCDate(start.getUTCDate() - 1);
  const from = start.toISOString().slice(0, 10);
  const earlier = model[league].samples.filter(s => s.game.date < from);
  const recent = model[league].samples.filter(s => s.game.date >= from);
  if (!earlier.length || !recent.length) return null;
  const predicted = summarize(earlier).middle;
  const errors = recent.map(s => Math.abs(s.elapsed - predicted)).sort((a, b) => a - b);
  return { from, training: earlier.length, tested: recent.length, predicted, medianError: quantile(errors, 0.5) };
}

function periodMinutes(bounds: unknown) {
  check(Array.isArray(bounds) && bounds.length === 2);
  const [before, after] = bounds;
  number(before); number(after);
  check(before >= 45 && before <= after && after - before <= 2);
  return (before + after) / 2;
}

export function buildForecastModel(annual: AnnualEvidence, observations: unknown, halftime: number) {
  list(observations); check(Number.isFinite(halftime) && halftime > 0);
  const games = new Map(annual.months.flatMap(m => m.matches).map(g => [g.id, g]));
  const ids = new Set<number>();
  const samples: Record<ForecastLeague, Sample[]> = { J1: [], J2: [] };
  for (const row of observations) {
    record(row); number(row.gameId); check(!ids.has(row.gameId)); ids.add(row.gameId);
    const game = games.get(row.gameId);
    check(game && ['J1', 'J1百年構想', 'J2'].includes(game.league) && !game.score.includes('PK'));
    text(row.scheduled); time(row.scheduled); text(row.scheduleUrl); url(row.scheduleUrl);
    let first: number;
    let second: number;
    let timingUrl: string;
    if (row.report !== undefined) {
      record(row.report); text(row.report.url); url(row.report.url);
      text(row.scheduleCheckedAt);
      check(Date.parse(row.scheduleCheckedAt) < Date.parse(game.date + 'T' + row.scheduled + ':00+09:00'));
      first = periodMinutes(row.report.first);
      second = periodMinutes(row.report.second);
      timingUrl = row.report.url;
    } else {
      check(game.finish);
      first = 45 + game.finish.first;
      second = 45 + game.finish.second;
      timingUrl = game.finish.url;
    }
    const delay = clockMinutes(game.kickoff) - clockMinutes(row.scheduled);
    const elapsed = delay + halftime + first + second;
    check(elapsed > 0);
    samples[game.league === 'J2' ? 'J2' : 'J1'].push({ game, elapsed, first, second, scheduled: row.scheduled, scheduleUrl: row.scheduleUrl, timingUrl });
  }
  return { throughDate: annual.throughDate, J1: summarize(samples.J1), J2: summarize(samples.J2) };
}

export type ForecastModel = ReturnType<typeof buildForecastModel>;

export function forecastMatch(model: ForecastModel, match: Match, now: number) {
  if (match.isDemo || match.status !== 'scheduled' || !match.stadiumId || !match.kickoffLocalTime || match.matchDate <= model.throughDate) return null;
  const kickoff = Date.parse(match.matchDate + 'T' + match.kickoffLocalTime + ':00+09:00');
  if (!Number.isFinite(kickoff) || kickoff <= now) return null;
  const league = match.competitionName.normalize('NFKC').match(/J([12])リーグ/)?.[1];
  if (!league) return null;
  const stats = league === '2' ? model.J2 : model.J1;
  const start = clockMinutes(match.kickoffLocalTime);
  return { count: stats.count, league: 'J' + league, low: start + stats.low, middle: start + stats.middle, high: start + stats.high };
}

export function forecastStation(match: Match, forecast: NonNullable<ReturnType<typeof forecastMatch>>, link?: AccessLink) {
  if (!link || link.stadiumId !== match.stadiumId || link.accessMode !== 'walk' || link.basis !== 'official_access' || link.walkMinutes == null || !Number.isSafeInteger(link.walkMinutes) || link.walkMinutes < 0) return null;
  return { time: minuteClock(forecast.middle + link.walkMinutes), low: minuteClock(forecast.low + link.walkMinutes), high: minuteClock(forecast.high + link.walkMinutes), walk: link.walkMinutes };
}
