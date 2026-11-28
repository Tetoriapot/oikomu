import { describe, expect, it } from 'vitest';
import { readFileSync, mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { spawnSync } from 'node:child_process';
import { buildDataset, parseSchedule } from '../../scripts/j1-source.mjs';
import { validateDataset } from '../../src/data/validate';

const read = name => JSON.parse(readFileSync(new URL(`../../../data/${name}`, import.meta.url), 'utf8'));
const html = record => `<script>self.__next_f.push(${JSON.stringify([1, '1:' + JSON.stringify(record) + '\n'])})</script>`;

describe('J2 official source import', () => {
  it('rebuilds all 380 J2 matches and uses each actual venue', () => {
    const raw = read('sources/j2-2026-27.json'), access = read('j2-access.json'), current = read('j2.json');
    const data = buildDataset(raw, access, current, validateDataset, 'j2');
    expect(data).toEqual(current);
    expect(data.meta.mode).toBe('j2');
    expect(data.matches).toHaveLength(380);
    expect(data.teams).toHaveLength(20);
    for (const team of data.teams) expect(data.matches.filter(m => m.homeTeamId === team.id)).toHaveLength(19);
    for (const id of ['sd-kokuritsu', 'sd-ecopa', 'sd-hakodate', 'sd-atsubetsu', 'sd-kurokiri']) {
      expect(data.matches.some(m => m.stadiumId === id)).toBe(true);
    }
    expect(data.matches.every(m => m.id.startsWith('j2-') && m.competitionName.includes('J2'))).toBe(true);
  });

  it('keeps shared national-stadium and prefecture records compatible with J1', () => {
    const j1 = read('j1-access.json'), j2 = read('j2-access.json');
    for (const key of ['regions', 'stations', 'stadiums', 'sources']) {
      for (const row of j2[key]) {
        const old = j1[key].find(item => item.id === row.id);
        if (old) expect(row).toEqual(old);
      }
    }
    expect(j2.accessLinks.filter(l => l.stadiumId === 'sd-kokuritsu')).toEqual(j1.accessLinks.filter(l => l.stadiumId === 'sd-kokuritsu'));
    expect(j2.accessLinks.filter(l => l.accessMode === 'bus').every(l => l.walkMinutes === null)).toBe(true);
    expect(j2.accessLinks.find(l => l.stationId === 'st-iwafune').walkMinutes).toBeNull();
  });

  it('extracts J2 only and rejects a mismatched detail URL or unsupported league', () => {
    const group = { gameKindId: 6, leagueName: 'j2', matchDate: '$D2026-11-25T00:00:00.000Z', seasonText: '第19節', matches: [{ id: '2026112501', state: 'ticket', time: '18:30', detailHref: '/match/j2/2026/112501', homeTeam: { fullName: 'ヴァンラーレ八戸' }, awayTeam: { fullName: 'アルビレックス新潟' }, stadiumFullName: 'プライフーズスタジアム' }] };
    expect(parseSchedule(html([group, { ...group, gameKindId: 2, leagueName: 'j1' }]), 'j2')).toHaveLength(1);
    expect(() => parseSchedule(html(group), 'j3')).toThrow('対象リーグ');
    group.matches[0].detailHref = '/match/j1/2026/112501';
    expect(() => parseSchedule(html(group), 'j2')).toThrow('公式試合URL');
    expect(() => buildDataset(read('sources/j2-2026-27.json'), read('j2-access.json'), null, validateDataset)).toThrow('リーグ');
  });

  it('preserves the stable match ID and appends a date change without losing history', () => {
    const raw = read('sources/j2-2026-27.json'), access = read('j2-access.json'), current = read('j2.json');
    const row = raw.matches.find(m => m.state === 'ticket' && m.time !== '未定' && !m.note);
    const original = current.matches.find(m => current.sources.find(s => s.id === m.sourceId)?.url === row.url);
    row.date = '2026-12-25'; row.officialId = '2026122501'; row.url = 'https://www.jleague.jp/match/j2/2026/122501/';
    const changed = buildDataset(raw, access, current, validateDataset, 'j2').matches.find(m => m.id === original.id);
    expect(changed.history.slice(0, -1)).toEqual(original.history);
    expect(changed.history.at(-1)).toMatchObject({ field: 'matchDate', fromValue: original.matchDate, toValue: '2026-12-25' });
  });

  it('restores source, display data, and previous backup after a replacement failure', () => {
    const root = mkdtempSync(path.join(tmpdir(), 'oikomu-j2-rollback-'));
    try {
      mkdirSync(path.join(root, 'sources'));
      const names = ['j2.json', 'j2-access.json', 'sources/j2-2026-27.json'];
      for (const name of names) writeFileSync(path.join(root, name), JSON.stringify(read(name)));
      writeFileSync(path.join(root, 'j2.previous.json'), 'previous-backup');
      const before = new Map([...names, 'j2.previous.json'].map(name => [name, readFileSync(path.join(root, name), 'utf8')]));
      const schedules = read('sources/j2-2026-27.json').matches.map(m => ({ gameKindId: 6, leagueName: 'j2', matchDate: `$D${m.date}T00:00:00.000Z`, seasonText: `第${m.round}節`, matches: [{ id: m.officialId, state: 'game-over', time: '15:00', detailHref: new URL(m.url).pathname.replace(/\/$/, ''), homeTeam: { fullName: m.home }, awayTeam: { fullName: m.away }, stadiumFullName: m.stadium === '未定' ? 'プライフーズスタジアム' : m.stadium }] }));
      const fixture = path.join(root, 'schedules.json');
      writeFileSync(fixture, JSON.stringify(schedules));
      const injection = path.join(root, 'fail-rename.mjs');
      writeFileSync(injection, `import fs from 'node:fs/promises';
        const groups=JSON.parse(await fs.readFile(new URL('./schedules.json',import.meta.url),'utf8'));
        globalThis.fetch=async function(url){const p=new URL(url).searchParams;const records=groups.filter(g=>g.matchDate.slice(2,12)>=p.get('startdate')&&g.matchDate.slice(2,12)<=p.get('enddate'));return {ok:true,text:async()=>'<script>self.__next_f.push('+JSON.stringify([1,'1:'+JSON.stringify(records)+'\\n'])+')</script>'};};
        const rename=fs.rename;fs.rename=async function(from,to){if(String(from).endsWith('/j2.pending.json'))throw new Error('test replacement failure');return rename.call(this,from,to);};`);
      const result = spawnSync(process.execPath, ['--import', pathToFileURL(injection).href, fileURLToPath(new URL('../../scripts/update-j1.mjs', import.meta.url)), '--league=j2'], { env: { ...process.env, OIKOMU_DATA_DIR: root }, encoding: 'utf8' });
      expect(result.status, result.stderr).toBe(1);
      expect(result.stderr).toContain('test replacement failure');
      for (const [name, contents] of before) expect(readFileSync(path.join(root, name), 'utf8')).toBe(contents);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});
