import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { buildDataset, parseSchedule } from '../../scripts/j1-source.mjs';
import { validateDataset } from '../../src/data/validate';
import { summarizeDay, upcomingMatches } from '../../src/domain/search';

const dataFile = name => readFileSync(new URL('../../../data/' + name, import.meta.url));

// Recreate the two states reported by the Dec 12 collector using the previous day's fixtures.
describe('fixtures in progress during collection', () => {
  it.each([
    ['j1', '20261211T144213708Z', '2026121203', 'j1-2026-27-gosaka-tokyov', {}],
    ['j2', '20261211T144522975Z', '2026121210', 'j2-2026-27-iwaki-tokushima', { isCanceled: false, cancelText: '' }],
  ])('keeps %s searchable through kickoff and completion', (league, stamp, officialId, id, flags) => {
    const { raw, dataset: before } = JSON.parse(gunzipSync(dataFile('history/' + league + '-' + stamp + '.json.gz')));
    const access = JSON.parse(dataFile(league + '-access.json'));
    const source = raw.matches.find(m => m.officialId === officialId);
    const original = before.matches.find(m => m.id === id);
    const group = {
      gameKindId: league === 'j1' ? 2 : 6, leagueName: league,
      matchDate: '$D' + source.date + 'T00:00:00.000Z', seasonText: '第' + source.round + '節',
      matches: [{ id: officialId, state: 'live', ...flags, time: source.time,
        detailHref: new URL(source.url).pathname.slice(0, -1), stadiumFullName: source.stadium,
        homeTeam: { fullName: source.home }, awayTeam: { fullName: source.away } }],
    };
    const record = JSON.stringify([1, '1:' + JSON.stringify(group) + '\n']);
    const [row] = parseSchedule('<script>self.__next_f.push(' + record + ')</script>', league);
    expect(row.state).toBe('live');
    raw.updatedAt = '2026-12-12T07:23:11Z';
    Object.assign(source, row, { checkedAt: raw.updatedAt });
    const during = buildDataset(raw, access, before, validateDataset, league);
    expect(during.matches).toHaveLength(380);
    expect(during.matches.find(m => m.id === id)).toEqual({ ...original, status: 'live', checkedAt: raw.updatedAt });
    const station = access.accessLinks.find(l => l.stadiumId === original.stadiumId && l.walkMinutes != null).stationId;
    const place = { type: 'station', id: station };
    const summary = summarizeDay(during, source.date, place);
    expect(summary).toMatchObject({ count: 1, completed: 0 });
    expect(summary.rows[0].windows.map(w => w.kind)).toEqual(['arrival', 'departure']);
    expect(upcomingMatches(during, station, source.date).some(m => m.id === id)).toBe(false);

    source.state = 'game-over';
    raw.updatedAt = source.checkedAt = '2026-12-13T00:00:00Z';
    const after = buildDataset(raw, access, during, validateDataset, league);
    expect(after.matches.find(m => m.id === id)).toEqual({ ...original, status: 'completed', checkedAt: raw.updatedAt });
    expect(summarizeDay(after, source.date, place)).toMatchObject({ count: 1, completed: 1, rows: [{ windows: [] }] });
  });
});
