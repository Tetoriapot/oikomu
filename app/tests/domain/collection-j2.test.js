import { afterEach, describe, expect, it } from 'vitest';
import fs from 'node:fs/promises';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { gunzipSync } from 'node:zlib';
import { collectionFiles, readCollection, recordFailure, saveSnapshot } from '../../scripts/collection-store.mjs';
import { collectLeagues } from '../../scripts/collect-leagues.mjs';
import { validateCollection } from '../../src/data/validateCollection.ts';

const raw = JSON.parse(await fs.readFile(new URL('../../../data/sources/j1-2026-27.json', import.meta.url), 'utf8'));
const j1 = JSON.parse(await fs.readFile(new URL('../../../data/j1.json', import.meta.url), 'utf8'));
const j2Raw = JSON.parse(await fs.readFile(new URL('../../../data/sources/j2-2026-27.json', import.meta.url), 'utf8'));
const j2 = JSON.parse(await fs.readFile(new URL('../../../data/j2.json', import.meta.url), 'utf8'));
// Exercise an archive-name collision with each league's own validated source and dataset.
const sameTime = [raw.updatedAt, j2Raw.updatedAt].sort().at(-1);
raw.updatedAt = j1.meta.updatedAt = j2Raw.updatedAt = j2.meta.updatedAt = sameTime;
const testRoot = path.resolve('test-results/collection-j2');
const dirs = [];
async function prepare() {
  await fs.mkdir(testRoot, { recursive: true });
  const root = await fs.mkdtemp(path.join(testRoot, 'oikomu-collection-')); dirs.push(root);
  await fs.mkdir(path.join(root, 'sources'));
  return root;
}
afterEach(async () => {
  for (const root of dirs.splice(0)) if (path.dirname(root) === testRoot && path.basename(root).startsWith('oikomu-collection-')) await fs.rm(root, { recursive: true, force: true });
});

describe('separate J1 and J2 collection histories', () => {
  it('creates the source and history directories on first collection', async () => {
    const root = await prepare();
    const fresh = await fs.mkdtemp(path.join(root, 'fresh-'));
    const manifest = await saveSnapshot(fresh, j2Raw, j2, { league: 'j2' });
    expect(JSON.parse(await fs.readFile(path.join(fresh, 'sources/j2-2026-27.json'), 'utf8'))).toEqual(j2Raw);
    expect(await readCollection(fresh, 'j2')).toEqual(manifest);
    expect(await fs.readdir(path.join(fresh, 'history'))).toEqual([path.basename(manifest.snapshots[0].path)]);
  });

  it('archives both leagues at the same timestamp without overwriting J1 history', async () => {
    const root = await prepare();
    const first = await saveSnapshot(root, raw, j1);
    const j1Names = ['j1.json', 'sources/j1-2026-27.json', 'collection.json', first.snapshots[0].path.slice(5)];
    const before = await Promise.all(j1Names.map(name => fs.readFile(path.join(root, name))));
    const second = await saveSnapshot(root, j2Raw, j2, { league: 'j2' });
    expect(await Promise.all(j1Names.map(name => fs.readFile(path.join(root, name))))).toEqual(before);
    expect(second.snapshots[0].path).toMatch(/^data\/history\/j2-/);
    const saved = JSON.parse(gunzipSync(await fs.readFile(path.join(root, second.snapshots[0].path.slice(5)))).toString());
    expect(saved).toEqual({ schemaVersion: 1, raw: j2Raw, dataset: j2 });
    expect((await saveSnapshot(root, j2Raw, j2, { league: 'j2' })).snapshots).toHaveLength(1);
    expect(await readCollection(root)).toEqual(first);
    expect(await readCollection(root, 'j2')).toEqual(second);
  });

  it('records J2 failure while preserving both datasets and J1 status', async () => {
    const root = await prepare();
    const first = await saveSnapshot(root, raw, j1);
    const second = await saveSnapshot(root, j2Raw, j2, { league: 'j2' });
    await recordFailure(root, new Date().toISOString(), 'j2');
    const failed = await readCollection(root, 'j2');
    expect(failed.latestAttempt.status).toBe('failed');
    expect(failed.lastSuccessAt).toBe(second.lastSuccessAt);
    expect(failed.snapshots).toEqual(second.snapshots);
    expect(await readCollection(root)).toEqual(first);
    expect(JSON.parse(await fs.readFile(path.join(root, 'j1.json'), 'utf8'))).toEqual(j1);
    expect(JSON.parse(await fs.readFile(path.join(root, 'j2.json'), 'utf8'))).toEqual(j2);
  });

  it('rolls back J2 data and manifest after a partial write without touching J1', async () => {
    const root = await prepare();
    await saveSnapshot(root, raw, j1);
    await saveSnapshot(root, j2Raw, j2, { league: 'j2' });
    const names = ['j1.json', 'collection.json', 'j2.json', 'sources/j2-2026-27.json', 'collection-j2.json'];
    const before = await Promise.all(names.map(name => fs.readFile(path.join(root, name), 'utf8')));
    const nextRaw = structuredClone(j2Raw), next = structuredClone(j2);
    nextRaw.updatedAt = next.meta.updatedAt = new Date(Date.parse(raw.updatedAt) + 60_000).toISOString();
    let writes = 0;
    await expect(saveSnapshot(root, nextRaw, next, { league: 'j2', write: async (file, value) => {
      if (++writes === 2) throw new Error('disk failure');
      await fs.writeFile(file, value);
    } })).rejects.toThrow('disk failure');
    expect(await Promise.all(names.map(name => fs.readFile(path.join(root, name), 'utf8')))).toEqual(before);
  });

  it('rejects unknown leagues, mismatched dataset modes and swapped manifests', async () => {
    const root = await prepare();
    expect(() => collectionFiles('../j2')).toThrow();
    await expect(saveSnapshot(root, raw, j1, { league: 'j2' })).rejects.toThrow('リーグが一致');
    const first = await saveSnapshot(root, raw, j1);
    await fs.writeFile(path.join(root, 'collection-j2.json'), JSON.stringify(first));
    await expect(readCollection(root, 'j2')).rejects.toThrow('別のリーグ');
    const bad = structuredClone(first);
    bad.snapshots[0].path = bad.snapshots[0].path.replace('/j1-', '/j3-');
    expect(() => validateCollection(bad)).toThrow();
  });

  it('archives both leagues using the CLI, then skips each successful day without network access', async () => {
    const root = await prepare();
    await saveSnapshot(root, raw, j1);
    await saveSnapshot(root, j2Raw, j2, { league: 'j2' });
    const script = fileURLToPath(new URL('../../scripts/collect-leagues.mjs', import.meta.url));
    const options = { env: { ...process.env, OIKOMU_DATA_DIR: root }, encoding: 'utf8' };
    const archived = execFileSync(process.execPath, [script, '--archive-existing'], options);
    expect(archived).toContain('J1の取得データを保存');
    expect(archived).toContain('J2の取得データを保存');
    const now = new Date().toISOString();
    for (const league of ['j1', 'j2']) {
      const next = structuredClone(league === 'j1' ? j1 : j2), nextRaw = structuredClone(league === 'j1' ? raw : j2Raw);
      next.meta.updatedAt = nextRaw.updatedAt = now;
      await saveSnapshot(root, nextRaw, next, { league });
    }
    const names = ['j1.json', 'j2.json', 'collection.json', 'collection-j2.json'];
    const before = await Promise.all(names.map(name => fs.readFile(path.join(root, name), 'utf8')));
    const skipped = execFileSync(process.execPath, [script, '--if-due'], options);
    expect(skipped).toContain('J1は本日分の取得が成功済み');
    expect(skipped).toContain('J2は本日分の取得が成功済み');
    expect(await Promise.all(names.map(name => fs.readFile(path.join(root, name), 'utf8')))).toEqual(before);
    await expect(fs.access(path.join(root, '.collection.lock'))).rejects.toThrow();
  });

  it.each(['j1', 'j2'])('continues collecting the other league when %s fails', async failed => {
    const calls = [];
    const result = await collectLeagues(['--if-due'], async (league, args) => {
      calls.push({ league, args });
      if (league === failed) throw new Error('source unavailable');
    });
    expect(calls).toEqual([{ league: 'j1', args: ['--if-due'] }, { league: 'j2', args: ['--if-due'] }]);
    expect(result.map(item => item.league)).toEqual([failed]);
    expect(result[0].error.message).toBe('source unavailable');
  });

  it('returns failure from the CLI while still archiving J2 when J1 is unavailable', async () => {
    const root = await prepare();
    await fs.writeFile(path.join(root, 'j2.json'), JSON.stringify(j2));
    await fs.writeFile(path.join(root, 'sources/j2-2026-27.json'), JSON.stringify(j2Raw));
    let failure;
    try {
      execFileSync(process.execPath, [fileURLToPath(new URL('../../scripts/collect-leagues.mjs', import.meta.url)), '--archive-existing'], {
        env: { ...process.env, OIKOMU_DATA_DIR: root }, encoding: 'utf8', stdio: 'pipe',
      });
    } catch (error) { failure = error; }
    expect(failure.status).toBe(1);
    expect(failure.stdout).toContain('J2の取得データを保存');
    expect((await readCollection(root, 'j2')).snapshots).toHaveLength(1);
    await expect(fs.access(path.join(root, 'collection.json'))).rejects.toThrow();
  });
});
