import { expect, it } from 'vitest';
import rawAnnual from '../../../data/annual-time-evidence.json';
import rawRail from '../../../data/rail-time-evidence.json';
import { validateAnnualEvidence, validateRailEvidence } from '../../src/data/validateAnnualEvidence';

it('covers the review period once, including months without a result', () => {
  const annual = validateAnnualEvidence(rawAnnual);
  const games = annual.months.flatMap(m => m.matches);
  expect(annual.months).toHaveLength(13);
  expect(games).toHaveLength(888);
  expect(games[0].date).toBe(annual.throughDate);
  expect(games.at(-1)?.date).toBe(annual.fromDate);
  expect(annual.months.find(m => m.month === '2026-01')?.matches).toEqual([]);
  expect(games.filter(g => g.finish && !g.score.includes('PK'))).toHaveLength(29);
  expect(games.filter(g => g.lastPlay)).toHaveLength(22);
  expect(annual.cup.filter(g => !g.extra && g.seconds < 110 * 60)).toHaveLength(4);
  expect(annual.cup.filter(g => g.extra)).toHaveLength(2);
  expect(annual.sapporoWeeks.every(w => w.links.length === 6)).toBe(true);
  expect(validateRailEvidence(rawRail)).toHaveLength(49);
});

it('rejects duplicate games, missing months, dates outside the review and invalid source URLs', () => {
  const source = structuredClone(rawAnnual);
  const first = source.months[0].matches[0];
  source.months[0].matches.push(first);
  expect(() => validateAnnualEvidence(source)).toThrow();
  source.months[0].matches.pop();
  first.date = '2026-12-06';
  expect(() => validateAnnualEvidence(source)).toThrow();
  expect(() => validateAnnualEvidence({ ...rawAnnual, months: rawAnnual.months.slice(1) })).toThrow();
  const rail = structuredClone(rawRail);
  rail[0].hours = '7:75〜8:45';
  expect(() => validateRailEvidence(rail)).toThrow();
  source.sapporoWeeks[0].links[0].url = 'unavailable';
  first.date = rawAnnual.months[0].matches[0].date;
  expect(() => validateAnnualEvidence(source)).toThrow();
});
