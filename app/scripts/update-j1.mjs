import fs from 'node:fs/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';
import { setTimeout as rateLimit } from 'node:timers/promises';
import { parseSchedule, parseDetailNote, buildDataset, matchFieldError, sha256 } from './j1-source.mjs';
import { validateDataset } from '../src/data/validate.ts';
import { J1_SEASON_SCHEDULE } from '../src/data/seasonSchedule.ts';
import { undatedFixtures } from './undated-fixtures.mjs';

const root = process.env.OIKOMU_DATA_DIR ? pathToFileURL(path.resolve(process.env.OIKOMU_DATA_DIR) + path.sep) : new URL('../../data/', import.meta.url);
const league = process.argv.find(value => value.startsWith('--league='))?.slice('--league='.length) ?? 'j1';
if (!['j1', 'j2'].includes(league)) throw new Error('対象リーグはj1またはj2を指定してください。');
const label = league.toUpperCase();
const output = new URL(`${league}.json`, root), evidence = new URL(`sources/${league}-2026-27.json`, root);
const offline = process.argv.includes('--offline');
async function readOptional(file) {
  try { return await fs.readFile(file); } catch (error) { if (error.code === 'ENOENT') return null; throw error; }
}
async function restore(file, contents) {
  if (contents === null) await fs.rm(file, { force: true });
  else await fs.writeFile(file, contents);
}
async function fetchText(url) {
  const target = new URL(url);
  if (target.protocol !== 'https:' || (target.hostname !== 'www.jleague.jp' && target.href !== J1_SEASON_SCHEDULE)) throw new Error('公式サイト以外は取得できません。');
  await rateLimit(500);
  const response = await fetch(url, { signal: AbortSignal.timeout(30_000), redirect: 'error', headers: { 'User-Agent': 'OikomuDemo/1.1 (+https://github.com/Tetoriapot/oikomu)' } });
  if (!response.ok) throw new Error(`公式データを取得できませんでした（${response.status}）。`);
  const html = await response.text();
  if (html.length > 12_000_000) throw new Error('公式ページが想定サイズを超えています。');
  return html;
}
try {
  const access = JSON.parse(await fs.readFile(new URL(`${league}-access.json`, root), 'utf8'));
  let previous = null;
  try { previous = validateDataset(JSON.parse(await fs.readFile(output, 'utf8'))); } catch (error) { if (error.code !== 'ENOENT') throw error; }
  let raw;
  if (offline) raw = JSON.parse(await fs.readFile(evidence, 'utf8'));
  else {
    const firstYear = Number(access.season.slice(0, 4)), nextYear = firstYear + 1;
    const periods = [[`${firstYear}-08-01`, `${firstYear}-12-31`], [`${nextYear}-01-01`, `${nextYear}-03-31`], [`${nextYear}-04-01`, `${nextYear}-06-30`]];
    const rows = new Map(), scheduleSources = [];
    for (const [start, end] of periods) {
      const url = `https://www.jleague.jp/${league}/match/search-list/?category=${league}&period=custom&startdate=${start}&enddate=${end}`;
      const html = await fetchText(url), checkedAt = new Date().toISOString(), matches = parseSchedule(html, league);
      scheduleSources.push({ url, checkedAt, sha256: sha256(html), count: matches.length });
      for (const m of matches) {
        if (rows.has(m.officialId)) throw matchFieldError(league, m, 'id', m.officialId, '期間をまたいだ重複試合があります。');
        rows.set(m.officialId, { ...m, checkedAt, note: '' });
      }
    }
    const matches = [...rows.values()];
    if (league === 'j1' && access.season === '2026-27' && matches.length < 380) {
      const html = await fetchText(J1_SEASON_SCHEDULE), checkedAt = new Date().toISOString();
      const undated = undatedFixtures(html, access, matches, checkedAt);
      scheduleSources.push({ url: J1_SEASON_SCHEDULE, checkedAt, sha256: sha256(html), count: undated.length });
      matches.push(...undated);
      process.stdout.write(`J1の公式シーズン一覧で開催日未定の${undated.length}試合を確認しました。\n`);
    }
    if (matches.length !== 380) throw new Error(`全380試合のうち${matches.length}試合しか取得できませんでした。`);
    let count = 0;
    for (const match of rows.values()) {
      if (match.state === 'game-over') continue;
      const html = await fetchText(match.url).catch(error => { throw matchFieldError(league, match, 'url', match.url, error.message); });
      match.note = parseDetailNote(html, (value, reason) => matchFieldError(league, match, 'afterCanceledInfo', value, reason));
      match.checkedAt = new Date().toISOString();
      if (++count % 25 === 0) process.stdout.write(`試合の注記を${count}件確認しました。\n`);
    }
    raw = { season: access.season, updatedAt: new Date().toISOString(), scheduleSources, matches };
  }
  const data = buildDataset(raw, access, previous, validateDataset, league);
  const temp = new URL(`${league}.pending.json`, root);
  const evidenceTemp = new URL(`sources/${league}-2026-27.pending.json`, root);
  const backup = new URL(`${league}.previous.json`, root);
  const oldOutput = await readOptional(output), oldEvidence = await readOptional(evidence), oldBackup = await readOptional(backup);
  await fs.writeFile(temp, JSON.stringify(data, null, 2) + '\n');
  // Validate the saved candidate before replacing the working snapshot.
  validateDataset(JSON.parse(await fs.readFile(temp, 'utf8')));
  await fs.mkdir(new URL('sources/', root), { recursive: true });
  if (!offline) await fs.writeFile(evidenceTemp, JSON.stringify(raw, null, 2) + '\n');
  // Roll back both facts and display data if one replacement fails.
  try {
    if (previous) await fs.copyFile(output, backup);
    if (!offline) await fs.rename(evidenceTemp, evidence);
    await fs.rename(temp, output);
  } catch (error) {
    const restored = await Promise.allSettled([restore(output, oldOutput), restore(evidence, oldEvidence), restore(backup, oldBackup)]);
    if (restored.some(result => result.status === 'rejected')) throw new Error(`更新に失敗し、復元も完了していません。${fileURLToPath(root)}内のデータを確認してください。原因: ${error.message}`);
    throw error;
  } finally {
    await Promise.all([fs.rm(temp, { force: true }), fs.rm(evidenceTemp, { force: true })]);
  }
  process.stdout.write(`${label}の${data.matches.length}試合・${data.stadiums.length}会場・${data.stations.length}駅を保存しました。\n${fileURLToPath(output)}\n`);
} catch (error) {
  process.stderr.write(`${label}の更新に失敗しました。エラー内容を確認して再実行してください。\n${error.message}\n`);
  process.exitCode = 1;
}
