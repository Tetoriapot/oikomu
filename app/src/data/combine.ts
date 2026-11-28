import type { DemoDataset } from '../domain/types';
import { validateDataset } from './validate';

function mergeById<T extends { id: string }>(first: T[], second: T[]): T[] {
  const rows = new Map(first.map(row => [row.id, row]));
  for (const row of second) {
    const previous = rows.get(row.id);
    if (previous && JSON.stringify(previous) !== JSON.stringify(row)) {
      throw new Error(`リーグ間で共通データが一致しません。${row.id}を確認してください。`);
    }
    rows.set(row.id, row);
  }
  return [...rows.values()];
}

export function combineDatasets(j1: DemoDataset, j2: DemoDataset): DemoDataset {
  if (j1.meta.mode !== 'j1' || j2.meta.mode !== 'j2' || j1.meta.season !== j2.meta.season || JSON.stringify(j1.rules) !== JSON.stringify(j2.rules)) {
    throw new Error('J1とJ2のシーズンまたは時間帯の計算条件が一致しません。');
  }
  const access = new Map(j1.accessLinks.map(link => [`${link.stadiumId}:${link.stationId}`, link]));
  for (const link of j2.accessLinks) {
    const key = `${link.stadiumId}:${link.stationId}`;
    const previous = access.get(key);
    if (previous && JSON.stringify(previous) !== JSON.stringify(link)) throw new Error('リーグ間で共通会場のアクセス情報が一致しません。');
    access.set(key, link);
  }
  const coverage = new Map(j1.coverage.map(row => [row.stadiumId, row]));
  for (const row of j2.coverage) {
    const previous = coverage.get(row.stadiumId);
    coverage.set(row.stadiumId, previous ? { ...row, startDate: [previous.startDate, row.startDate].sort()[0], endDate: [previous.endDate, row.endDate].sort()[1] } : row);
  }
  return validateDataset({
    ...j1,
    meta: {
      ...j1.meta, mode: 'jleague',
      updatedAt: [j1.meta.updatedAt!, j2.meta.updatedAt!].sort((a, b) => Date.parse(a) - Date.parse(b))[1],
      leagueUpdates: { j1: j1.meta.updatedAt!, j2: j2.meta.updatedAt! },
      rangeStart: [j1.meta.rangeStart, j2.meta.rangeStart].sort()[0],
      rangeEnd: [j1.meta.rangeEnd, j2.meta.rangeEnd].sort()[1],
      scheduleUrl: 'https://www.jleague.jp/match/',
      notice: 'J1・J2の公式日程を収録しています。時間帯は未検証の参考計算です。',
    },
    regions: mergeById(j1.regions, j2.regions), stations: mergeById(j1.stations, j2.stations),
    stadiums: mergeById(j1.stadiums, j2.stadiums), teams: mergeById(j1.teams, j2.teams),
    matches: mergeById(j1.matches, j2.matches), sources: mergeById(j1.sources, j2.sources),
    accessLinks: [...access.values()], coverage: [...coverage.values()],
  });
}
