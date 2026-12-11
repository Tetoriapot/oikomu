import { expect, it } from 'vitest';
import rawAnnual from '../../../data/annual-time-evidence.json';
import observations from '../../../data/forecast-observations.json';
import { validateAnnualEvidence } from '../../src/data/validateAnnualEvidence';
import { buildForecastModel, checkRecentForecasts, forecastMatch, forecastStation } from '../../src/domain/matchForecast';
import { referenceData } from '../fixtures/j1-reference';
import { getVenueArrival } from '../../src/data/forecastReference';

const annual = validateAnnualEvidence(rawAnnual);
const model = buildForecastModel(annual, observations, 15);
const game = referenceData.matches.filter(m => m.matchDate !== null).find(m => m.id === 'j1-2026-27-gosaka-yokohamafm')!;
const walk = referenceData.accessLinks.find(a => a.stationId === 'st-banpaku')!;
const before = Date.parse('2026-12-06T14:59:59+09:00');

it('matches the independently calculated quartiles, rounded medians and time-ordered checks', () => {
  expect(model.J1).toMatchObject({ count: 44, low: 115, middle: 118, high: 120 });
  expect(model.J2).toMatchObject({ count: 16, low: 114, middle: 117, high: 118 });
  expect(checkRecentForecasts(model, 'J1')).toMatchObject({ training: 40, tested: 4, predicted: 118, medianError: 1.25 });
  expect(checkRecentForecasts(model, 'J2')).toMatchObject({ training: 11, tested: 5, predicted: 117, medianError: 1 });
});

it('rejects duplicate games, unchecked timing, late schedule snapshots and imprecise periods', () => {
  const [one, ...others] = observations;
  const bad = (row: unknown) => expect(() => buildForecastModel(annual, [row, ...others], 15)).toThrow();
  bad({ ...one, gameId: others[0].gameId });
  bad({ ...one, report: undefined });
  bad({ ...one, scheduleCheckedAt: '2026-12-07T10:00:00+09:00' });
  bad({ ...one, report: { ...one.report, first: [45, 48] } });
  bad({ ...one, gameId: annual.months.flatMap(m => m.matches).find(m => m.score.includes('PK'))!.id });
});

it('uses the current scheduled kickoff and only an official walking route to that venue', () => {
  const result = forecastMatch(model, game, before)!;
  expect(result.middle).toBe(16 * 60 + 58);
  expect(forecastStation(game, result, walk)).toEqual({ time: '17:13', low: '17:10', high: '17:15', walk: 15 });
  const late = forecastMatch(model, { ...game, kickoffLocalTime: '23:00' }, before)!;
  expect(forecastStation(game, late, walk)?.time).toBe('翌日 01:13');
  expect(forecastStation(game, result, { ...walk, stadiumId: 'sd-other' })).toBeNull();
  expect(forecastStation(game, result, { ...walk, accessMode: 'bus' })).toBeNull();
  expect(forecastStation(game, result, { ...walk, walkMinutes: null })).toBeNull();
  expect(forecastStation(game, result, { ...walk, basis: 'demo_assumption' })).toBeNull();
});

it('omits forecasts at kickoff, before the evidence cutoff, in demo and for unconfirmed fixtures', () => {
  expect(forecastMatch(model, game, before + 1000)).toBeNull();
  for (const patch of [{ stadiumId: null }, { kickoffLocalTime: null }, { competitionName: '天皇杯' }, { isDemo: true }, { matchDate: model.throughDate }]) {
    expect(forecastMatch(model, { ...game, ...patch }, before)).toBeNull();
  }
  for (const status of ['completed', 'postponed', 'cancelled', 'time_tbd', 'venue_tbd', 'date_tbd'] as const) {
    expect(forecastMatch(model, { ...game, status }, before)).toBeNull();
  }
});

it('applies historical arrival observations only at the corresponding venue', () => {
  expect(getVenueArrival('sd-kashima', 900)).toMatchObject({ time: 720, note: expect.stringContaining('40.7％'), url: expect.stringMatching(/^https:/) });
  expect(getVenueArrival('sd-todoroki', 900)).toMatchObject({ time: 840, note: expect.stringContaining('駅周辺') });
  expect(getVenueArrival('sd-panasonic', 900)).toBeNull();
});
