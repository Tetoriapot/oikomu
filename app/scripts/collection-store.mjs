import fs from 'node:fs/promises';
import path from 'node:path';
import { gzipSync, gunzipSync } from 'node:zlib';
import { createHash } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { validateDataset } from '../src/data/validate.ts';
import { validateCollection } from '../src/data/validateCollection.ts';

export const digest = bytes => createHash('sha256').update(bytes).digest('hex');
const json = value => JSON.stringify(value, null, 2) + '\n';
export function collectionFiles(league = 'j1') {
  if (!['j1', 'j2'].includes(league)) throw new Error('取得対象のリーグが正しくありません。j1またはj2を指定してください。');
  return { manifest: league === 'j1' ? 'collection.json' : 'collection-j2.json', dataset: `${league}.json`, source: `sources/${league}-2026-27.json` };
}
export function isDailyCollectionDue(collection, now = Date.now()) {
  validateCollection(collection);
  if (!Number.isFinite(now)) throw new Error('更新判定の現在時刻が正しくありません。');
  if (!collection.lastSuccessAt) return true;
  const last = Date.parse(collection.lastSuccessAt);
  if (last > now) throw new Error('最終成功日時が未来になっています。更新履歴を確認してください。');
  const jstDay = time => new Date(time + 9 * 3_600_000).toISOString().slice(0, 10);
  return jstDay(last) !== jstDay(now) || collection.latestAttempt?.status === 'failed';
}
export async function readCollection(root, league = 'j1') {
  const files = collectionFiles(league);
  try {
    const collection = validateCollection(JSON.parse(await fs.readFile(path.join(root, files.manifest), 'utf8')));
    if (collection.snapshots.some(row => !row.path.startsWith(`data/history/${league}-`))) throw new Error('取得履歴に別のリーグの記録が含まれています。履歴ファイルを確認してください。');
    return collection;
  }
  catch (error) { if (error.code === 'ENOENT') return { schemaVersion: 1, lastSuccessAt: null, latestAttempt: null, snapshots: [] }; throw error; }
}
export async function writeAtomic(file, bytes) {
  const temp = file + '.pending';
  await fs.writeFile(temp, bytes);
  for (let attempt = 0; ; attempt++) {
    try { await fs.rename(temp, file); return; }
    catch (error) {
      // Windows scanners can briefly lock a just-written file. Never delete the prior data.
      if (process.platform !== 'win32' || !['EPERM', 'EACCES', 'EBUSY'].includes(error.code) || attempt >= 4) throw error;
      await delay(25 * 2 ** attempt);
    }
  }
}
export async function recordFailure(root, startedAt, league = 'j1') {
  const files = collectionFiles(league);
  const old = await readCollection(root, league);
  const next = validateCollection({ ...old, latestAttempt: { startedAt, finishedAt: new Date().toISOString(), status: 'failed' } });
  await writeAtomic(path.join(root, files.manifest), json(next));
}
export async function saveSnapshot(root, raw, dataset, { startedAt = null, write = writeAtomic, league = 'j1' } = {}) {
  const targets = collectionFiles(league);
  validateDataset(dataset);
  if (dataset.meta.mode !== league) throw new Error('保存先とデータのリーグが一致しません。対象ファイルを確認してください。');
  if (raw.updatedAt !== dataset.meta.updatedAt || raw.season !== dataset.meta.season || raw.matches.length !== dataset.matches.length) throw new Error('取得原本と公開候補が一致しません。');
  const old = await readCollection(root, league);
  if (old.lastSuccessAt && Date.parse(raw.updatedAt) < Date.parse(old.lastSuccessAt)) throw new Error('古い取得データで最新情報を上書きできません。');
  const basename = `${league}-${raw.updatedAt.replace(/[-:.]/g, '')}.json.gz`;
  const relativePath = `data/history/${basename}`;
  const compressed = gzipSync(json({ schemaVersion: 1, raw, dataset }), { level: 9 });
  const snapshot = { id: raw.updatedAt, checkedAt: raw.updatedAt, dateJst: new Date(Date.parse(raw.updatedAt) + 9 * 3_600_000).toISOString().slice(0, 10), path: relativePath, matchCount: dataset.matches.length, sha256: digest(compressed) };
  const existing = old.snapshots.find(item => item.id === snapshot.id);
  if (existing && existing.sha256 !== snapshot.sha256) throw new Error('同じ取得日時の履歴と内容が一致しません。既存の履歴は保持します。');
  const next = validateCollection({ ...old, lastSuccessAt: raw.updatedAt, latestAttempt: startedAt ? { startedAt, finishedAt: new Date().toISOString(), status: 'success' } : old.latestAttempt, snapshots: existing ? old.snapshots : [...old.snapshots, snapshot] });
  await fs.mkdir(path.dirname(path.join(root, targets.source)), { recursive: true });
  await fs.mkdir(path.join(root, 'history'), { recursive: true });
  const archive = path.join(root, 'history', basename);
  try { await fs.writeFile(archive, compressed, { flag: 'wx' }); }
  catch (error) { if (error.code !== 'EEXIST' || digest(await fs.readFile(archive)) !== snapshot.sha256) throw error; }
  // Read back before promotion. The manifest is written last, after both data files.
  const saved = JSON.parse(gunzipSync(await fs.readFile(archive)).toString('utf8'));
  validateDataset(saved.dataset);
  const files = [[targets.dataset, json(dataset)], [targets.source, json(raw)], [targets.manifest, json(next)]];
  const prior = await Promise.all(files.map(async ([name]) => {
    try { return await fs.readFile(path.join(root, name)); } catch (error) { if (error.code === 'ENOENT') return null; throw error; }
  }));
  try {
    for (const [name, bytes] of files) await write(path.join(root, name), bytes);
  } catch (error) {
    for (let i = 0; i < files.length; i++) {
      const target = path.join(root, files[i][0]);
      if (prior[i] === null) await fs.rm(target, { force: true });
      else await writeAtomic(target, prior[i]);
    }
    throw error;
  }
  return next;
}
