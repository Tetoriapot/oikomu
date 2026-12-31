import demo from '../../../data/demo.json';
import j1 from '../../../data/j1.json';
import j2 from '../../../data/j2.json';
import type { DatasetMode } from '../domain/types';
import type { LeaguePlaces } from '../domain/search';
import { combineDatasets } from './combine';
import { validateDataset } from './validate';
export { safeAccessUrl, validateDataset } from './validate';

export const leaguePlaces: LeaguePlaces = { j1, j2 };

export const getDataset = (mode: DatasetMode = 'jleague') => mode === 'jleague'
  ? combineDatasets(validateDataset(j1), validateDataset(j2))
  : validateDataset(mode === 'demo' ? demo : mode === 'j2' ? j2 : j1);

export function getRealStationIds(): string[] {
  const ids = (value: unknown): string[] => {
    if (!value || typeof value !== 'object' || !('stations' in value) || !Array.isArray(value.stations)) return [];
    return value.stations.flatMap((station: unknown) => station && typeof station === 'object' && 'id' in station && typeof station.id === 'string' ? [station.id] : []);
  };
  return [...new Set([...ids(j1), ...ids(j2)])];
}
