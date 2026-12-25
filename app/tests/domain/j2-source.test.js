import { describe, expect, it } from 'vitest';
import { readFileSync, mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { spawnSync } from 'node:child_process';
import { gunzipSync } from 'node:zlib';
import { buildDataset, parseSchedule } from '../../scripts/j1-source.mjs';
import { validateDataset } from '../../src/data/validate';

const read = name => JSON.parse(readFileSync(new URL(`../../../data/${name}`, import.meta.url), 'utf8'));
const html = record => `<script>self.__next_f.push(${JSON.stringify([1, '1:' + JSON.stringify(record) + '\n'])})</script>`;

// Reconstruct the interrupted fixture from its pre-match snapshot and the official cancellation format.
const interrupted = {
  id: '2026120608', state: 'live', isCanceled: true, cancelText: '試合中止',
  scheduleRemark: '雷の影響により試合途中で中止。代替日は未定', time: '15:00',
  detailHref: '/match/j2/2026/120608', homeTeam: { fullName: 'ＦＣ今治' },
  awayTeam: { fullName: '大分トリニータ' }, stadiumFullName: 'アシックス里山スタジアム',
};
const round21 = { gameKindId: 6, leagueName: 'j2', matchDate: '$D2026-12-06T00:00:00.000Z', seasonText: '第21節' };

describe('J2 official source import', () => {
  it.each(['live', 'ticket'])('imports a confirmed cancellation with state %s, then tracks the replay', state => {
    const [row] = parseSchedule(html({ ...round21, matches: [{ ...interrupted, state }] }), 'j2');
    expect(row).toMatchObject({ officialId: interrupted.id, state, isCanceled: true, cancelText: '試合中止', scheduleRemark: interrupted.scheduleRemark });
    const { raw, dataset: previous } = JSON.parse(gunzipSync(readFileSync(new URL('../../../data/history/j2-20261205T171806700Z.json.gz', import.meta.url))));
    const source = raw.matches.find(m => m.officialId === interrupted.id);
    const id = 'j2-2026-27-imabari-oita';
    const replay = { ...source, officialId: '2027021402', date: '2027-02-14', time: '14:00',
      url: 'https://www.jleague.jp/match/j2/2027/021402/', checkedAt: '2026-12-11T07:30:00Z' };
    const access = read('j2-access.json');
    Object.assign(source, row, { checkedAt: '2026-12-09T02:34:56Z', note: '' });
    raw.updatedAt = source.checkedAt;
    const cancelled = buildDataset(raw, access, previous, validateDataset, 'j2');
    expect(cancelled.matches).toHaveLength(380);
    expect(cancelled.matches.find(m => m.id === id)).toMatchObject({ status: 'cancelled', kickoffLocalTime: null, note: interrupted.scheduleRemark });

    raw.matches[raw.matches.indexOf(source)] = replay;
    raw.updatedAt = replay.checkedAt;
    const restored = buildDataset(raw, access, cancelled, validateDataset, 'j2').matches.find(m => m.id === id);
    expect(restored).toMatchObject({ status: 'scheduled', matchDate: '2027-02-14', kickoffLocalTime: '14:00' });
    expect(restored.history).toContainEqual(expect.objectContaining({ field: 'matchDate', fromValue: '2026-12-06', toValue: '2027-02-14' }));
  });

  it.each([
    [{ state: 'new-state' }, 'state', '"new-state"', '組み合わせ'],
    [{ isCanceled: false, cancelText: undefined }, 'scheduleRemark', JSON.stringify(interrupted.scheduleRemark), '中止の注記'],
    [{ isCanceled: false, cancelText: '', scheduleRemark: '', state: 'new-state' }, 'state', '"new-state"', '対応していません'],
    [{ isCanceled: false, cancelText: '', scheduleRemark: '', time: '未定' }, 'time', '"未定"', '開始時刻'],
    [{ isCanceled: false, cancelText: '', scheduleRemark: '', stadiumFullName: '未定' }, 'stadiumFullName', '"未定"', '会場'],
    [{ isCanceled: 'true' }, 'isCanceled', '"true"', '真偽値'],
    [{ cancelText: '試合中断' }, 'cancelText', '"試合中断"', '試合中止'],
    [{ isCanceled: false }, 'cancelText', '"試合中止"', 'フラグ'],
    [{ stadiumFullName: null }, 'stadiumFullName', 'null', '文字列'],
    [{ time: '25:00' }, 'time', '"25:00"', '開始時刻'],
    [{ awayTeam: {} }, 'awayTeam.fullName', '（項目なし）', '文字列'],
  ])('identifies the rejected field and value for %j', (change, field, value, reason) => {
    const parse = () => parseSchedule(html({ ...round21, matches: [{ ...interrupted, ...change }] }), 'j2');
    for (const detail of [interrupted.id, 'ＦＣ今治', `項目=${field}`, `取得値=${value}`, reason]) expect(parse).toThrow(detail);
  });

  it('exits with match diagnostics and preserves the last good snapshot on invalid official input', () => {
    const root = mkdtempSync(path.join(tmpdir(), 'oikomu-j2-invalid-'));
    try {
      for (const dir of ['sources', 'history']) mkdirSync(path.join(root, dir));
      const manifest = read('collection-j2.json');
      const latestArchive = manifest.snapshots.at(-1).path.slice('data/'.length);
      const retained = ['j2.json', 'sources/j2-2026-27.json', latestArchive, 'collection.json', 'j1.json'];
      for (const name of [...retained, 'collection-j2.json', 'j2-access.json']) {
        writeFileSync(path.join(root, name), readFileSync(new URL(`../../../data/${name}`, import.meta.url)));
      }
      const bad = html({ ...round21, matches: [{ ...interrupted, state: 'unknown' }] });
      const mock = pathToFileURL(path.join(root, 'official-response.mjs'));
      writeFileSync(mock, `globalThis.fetch = async () => new Response(${JSON.stringify(bad)});`);
      const result = spawnSync(process.execPath, [fileURLToPath(new URL('../../scripts/collect-j1.mjs', import.meta.url)), '--league=j2'], {
        env: { ...process.env, OIKOMU_DATA_DIR: root, NODE_OPTIONS: `--import=${mock.href}` }, encoding: 'utf8',
      });
      expect(result.status, result.stderr).toBe(1);
      for (const detail of ['2026120608', 'ＦＣ今治', '大分トリニータ', '項目=state', '取得値="unknown"', '組み合わせ']) expect(result.stderr).toContain(detail);
      for (const name of retained) expect(readFileSync(path.join(root, name)).equals(readFileSync(new URL(`../../../data/${name}`, import.meta.url)))).toBe(true);
      expect(JSON.parse(readFileSync(path.join(root, 'collection-j2.json'), 'utf8'))).toEqual({
        ...manifest, latestAttempt: { status: 'failed', startedAt: expect.any(String), finishedAt: expect.any(String) },
      });
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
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
