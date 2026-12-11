import { describe, expect, it } from 'vitest';
import { getDataset, getRealStationIds, validateDataset } from '../../src/data/repository';
import { combineDatasets } from '../../src/data/combine';
import { checkedDate, emptyText, isStale, matchLeagueLabel } from '../../src/domain/dataStatus';
import { placeCandidates, summarizeDay } from '../../src/domain/search';
import { addDays } from '../../src/domain/dates';

const j1 = getDataset('j1');
const j2 = getDataset('j2');
const all = getDataset();

describe('J1 and J2 datasets', () => {
  it('keeps single-league datasets and demo while combining official matches by default', () => {
    expect(j1.meta.mode).toBe('j1'); expect(j2.meta.mode).toBe('j2');
    expect(getDataset('demo').matches).toHaveLength(24);
    expect(all.meta.mode).toBe('jleague');
    expect(all.teams).toHaveLength(40); expect(all.matches).toHaveLength(760);
    expect(all.matches).toEqual([...j1.matches, ...j2.matches]);
    expect(new Set(all.stations.map(station => station.id)).size).toBe(all.stations.length);
    expect(all.stadiums.filter(stadium => stadium.id === 'sd-kokuritsu')).toHaveLength(1);
    expect(getRealStationIds()).toEqual(all.stations.map(station => station.id));
  });
  it('validates 20 J2 clubs, all 380 distinct fixtures and J2 labels', () => {
    expect(j2.teams).toHaveLength(20); expect(j2.matches).toHaveLength(380);
    expect(new Set(j2.matches.map(match => `${match.homeTeamId}:${match.awayTeamId}`)).size).toBe(380);
    for (const team of j2.teams) {
      expect(j2.matches.filter(match => match.homeTeamId === team.id)).toHaveLength(19);
      expect(j2.matches.filter(match => match.awayTeamId === team.id)).toHaveLength(19);
    }
    expect(j2.matches.every(match => !match.isDemo && matchLeagueLabel(match) === 'J2')).toBe(true);
    expect(j1.matches.every(match => matchLeagueLabel(match) === 'J1')).toBe(true);
  });
  it('finds J2 stations and sums each league exactly once at shared venues', () => {
    const station = j2.stations.find(item => !j1.stations.some(other => other.id === item.id))!;
    expect(placeCandidates(all, station.name).some(candidate => candidate.place.type === 'station' && candidate.place.id === station.id)).toBe(true);
    for (const date of new Set(all.matches.flatMap(match => match.stadiumId === 'sd-kokuritsu' && match.matchDate !== null ? [match.matchDate] : []))) {
      const place = { type: 'stadium' as const, id: 'sd-kokuritsu' };
      expect(summarizeDay(all, date, place).count).toBe(summarizeDay(j1, date, place).count + summarizeDay(j2, date, place).count);
    }
  });
  it('uses the oldest league confirmation for freshness', () => {
    const later = new Date(Math.max(Date.parse(j1.meta.updatedAt!), Date.parse(j2.meta.updatedAt!)) + 8 * 86_400_000).toISOString();
    const combined = combineDatasets({ ...j1, meta: { ...j1.meta, updatedAt: later } }, j2);
    expect(combined.meta.updatedAt).toBe(later);
    expect(checkedDate(combined)).toBe(checkedDate(j2));
    expect(isStale(combined, addDays(checkedDate(j2), 7))).toBe(true);
    expect(emptyText(combined)).toContain('J1・J2');
    expect(() => validateDataset({ ...combined, meta: { ...combined.meta, leagueUpdates: { j1: 'invalid', j2: j2.meta.updatedAt } } })).toThrow();
  });
  it('rejects mismatched shared stations and different calculation rules', () => {
    const changed = structuredClone(j2);
    changed.stations.find(station => j1.stations.some(other => other.id === station.id))!.name = '不一致';
    expect(() => combineDatasets(j1, changed)).toThrow('共通データ');
    expect(() => combineDatasets(j1, { ...j2, rules: { ...j2.rules, earlyDepartureAfterMinutes: 50 } })).toThrow('計算条件');
  });
});
