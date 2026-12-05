import type { AnnualEvidence, RailRecord } from '../../../contracts/time-evidence';
import { check, record, list, text, number, positive, url, date, time } from './validateTimeEvidence.ts';

export function validateAnnualEvidence(value: unknown): AnnualEvidence {
  record(value);
  const { fromDate, throughDate } = value;
  text(fromDate); date(fromDate); text(throughDate); date(throughDate); check(fromDate <= throughDate);
  const inPeriod: (day: unknown) => asserts day is string = day => {
    text(day); date(day); check(day >= fromDate && day <= throughDate);
  };
  const ids = new Set<number>();
  let expectedMonth = throughDate.slice(0, 7);
  list(value.months);
  for (const month of value.months) {
    record(month); text(month.month); check(month.month === expectedMonth); url(month.url);
    const previousMonth = new Date(month.month + '-01T00:00:00Z');
    previousMonth.setUTCMonth(previousMonth.getUTCMonth() - 1);
    expectedMonth = previousMonth.toISOString().slice(0, 7);
    check(Array.isArray(month.matches));
    for (const game of month.matches) {
      record(game); inPeriod(game.date); check(game.date.startsWith(month.month));
      number(game.id); check(game.id > 0 && !ids.has(game.id)); ids.add(game.id);
      time(game.kickoff);
      for (const key of ['league', 'home', 'away', 'stadium', 'score']) text(game[key]);
      if (game.finish !== undefined) {
        record(game.finish); number(game.finish.first); number(game.finish.second);
        check(game.finish.first >= 0 && game.finish.second >= 0); url(game.finish.url);
      }
      if (game.lastPlay !== undefined) {
        record(game.lastPlay); text(game.lastPlay.minute);
        check(/^(?:90\+\d+|\d{2})$/.test(game.lastPlay.minute)); url(game.lastPlay.url);
      }
    }
  }
  const oldest = value.months.at(-1); record(oldest); check(oldest.month === fromDate.slice(0, 7));
  list(value.cup);
  const cupIds = new Set<number>();
  let hasRegularMatch = false;
  for (const game of value.cup) {
    record(game); number(game.id); check(game.id > 0 && !cupIds.has(game.id)); cupIds.add(game.id);
    inPeriod(game.date); time(game.kickoff); positive(game.seconds); check(typeof game.extra === 'boolean');
    if (!game.extra) hasRegularMatch = true;
    for (const key of ['home', 'away', 'score']) text(game[key]);
  }
  check(hasRegularMatch);
  list(value.sapporoWeeks);
  for (const week of value.sapporoWeeks) {
    record(week); inPeriod(week.start); inPeriod(week.end); check(week.start <= week.end); list(week.links);
    for (const link of week.links) { record(link); text(link.label); url(link.url); }
  }
  return value as unknown as AnnualEvidence;
}

export function validateRailEvidence(value: unknown): RailRecord[] {
  list(value);
  for (const row of value) {
    record(row); text(row.line); text(row.section); text(row.hours);
    const interval = row.hours.split('〜'); check(interval.length === 2);
    interval.forEach(t => time(t.padStart(5, '0')));
    number(row.percent); check(row.percent >= 0); positive(row.page);
    check(Array.isArray(row.stationIds)); row.stationIds.forEach(text);
  }
  return value as RailRecord[];
}
