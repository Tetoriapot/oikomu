import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import type { DemoDataset } from '../../src/domain/types';

// Keep rescheduling examples independent of the daily schedule update.
function snapshot(name: string): DemoDataset {
  const url = new URL(`../../../data/history/${name}.json.gz`, import.meta.url);
  return JSON.parse(gunzipSync(readFileSync(url)).toString('utf8')).dataset;
}

export const decemberSchedule = {
  j1: snapshot('j1-20261224T154405998Z'),
  j2: snapshot('j2-20261224T154653436Z'),
};
