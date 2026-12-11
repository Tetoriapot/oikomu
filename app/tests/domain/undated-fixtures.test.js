import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { referenceData, referenceRaw } from '../fixtures/j1-reference';
import { buildDataset } from '../../scripts/j1-source.mjs';
import { undatedFixtures } from '../../scripts/undated-fixtures.mjs';
import { validateDataset } from '../../src/data/validate.ts';
import { summarizeDay } from '../../src/domain/search';
import { J1_SEASON_SCHEDULE } from '../../src/data/seasonSchedule.ts';

const checkedAt = '2026-12-11T14:00:00Z';
const access = JSON.parse(readFileSync(new URL('../../../data/j1-access.json', import.meta.url)));
const undatedPairs = new Map([['kyoto-gosaka', 'サンガＳ'], ['machida-kyoto', 'Ｇスタ'], ['kashiwa-machida', '三協Ｆ柏']]);
const club = name => access.teams.find(t => t.name === name).id.slice(5);
const pair = m => club(m.home) + '-' + club(m.away);
const dated = referenceRaw.matches.filter(m => !undatedPairs.has(pair(m)));
const profile = name => `<a href="http://www.jleague.jp/club/${club(name)}/profile/">${name}</a>`;
const notes = '※ＡＣＬ　Ｅｌｉｔｅ　Ｒ１６終了後、ルヴァンカップ準決勝終了後、ＡＣＬ　Ｔｗｏ準決勝終了後のいずれかに決定します';
const table = rows => '<table class="table-base00 search-table">' + rows.join('') + '</table>';
const seasonRows = referenceRaw.matches.map(m => {
  const stadium = undatedPairs.get(pair(m));
  const date = stadium ? '未定' : m.date.slice(2).replaceAll('-', '/') + '(土)';
  const fields = ['2026/27', 'Ｊ１', `第${m.round}節第１日`, date, '', profile(m.home), 'vs', profile(m.away), stadium ?? m.stadium, '&nbsp;', 'ＤＡＺＮ' + notes];
  return '<tr>' + fields.map(f => '<td>' + f + '</td>').join('') + '</tr>';
});

describe('J1 season index for fixtures without a date', () => {
  it('joins only explicit undated rows, preserves history and restores the same ID when a date returns', () => {
    const undated = undatedFixtures(table(seasonRows), access, dated, checkedAt);
    expect(undated.map(pair).sort()).toEqual([...undatedPairs.keys()].sort());
    const raw = { ...referenceRaw, updatedAt: checkedAt, matches: [...dated, ...undated] };
    const data = buildDataset(raw, access, referenceData, validateDataset);
    expect(data.matches).toHaveLength(380);
    for (const row of undated) {
      const id = 'j1-2026-27-' + pair(row);
      const old = referenceData.matches.find(m => m.id === id);
      const current = data.matches.find(m => m.id === id);
      expect(current).toMatchObject({ matchDate: null, kickoffLocalTime: null, status: 'date_tbd', candidateDates: [], stadiumId: old.stadiumId, note: notes });
      expect(data.sources.find(s => s.id === current.sourceId).url).toBe(J1_SEASON_SCHEDULE);
      expect(current.history).toContainEqual(expect.objectContaining({ field: 'matchDate', fromValue: old.matchDate, toValue: null }));
      const day = summarizeDay(data, old.matchDate, { type: 'all' });
      expect([...day.matches, ...day.pending]).not.toContain(current);
      expect(day.notices.some(n => n.match.id === id && n.kind === 'matchDate')).toBe(true);
    }
    const announced = { ...referenceRaw, updatedAt: '2026-12-12T00:00:00Z' };
    const restored = buildDataset(announced, access, data, validateDataset);
    for (const row of undated) {
      const match = restored.matches.find(m => m.id === 'j1-2026-27-' + pair(row));
      expect(match.matchDate).toBe(referenceData.matches.find(m => m.id === match.id).matchDate);
      expect(match.history).toContainEqual(expect.objectContaining({ field: 'matchDate', fromValue: null, toValue: match.matchDate }));
    }
  });
  it('rejects missing, duplicate, misclassified, and contradictory official rows', () => {
    const html = table(seasonRows);
    for (const invalid of [table(seasonRows.slice(1)), table([...seasonRows, seasonRows[0]]),
      html.replace('>未定</td><td></td>', '>27/04/29(木)</td><td></td>'), html.replace('>未定</td><td></td>', '>不明</td><td></td>'),
      html.replace('>未定</td><td></td>', '>未定</td><td>14:00</td>'), html.replace('>Ｊ１<', '>Ｊ２<')]) {
      expect(() => undatedFixtures(invalid, access, dated, checkedAt)).toThrow();
    }
    expect(() => undatedFixtures(html, access, referenceRaw.matches, checkedAt)).toThrow('一致しません');
  });
});
