import type { DemoDataset, Match } from './types';
import { dayStart, todayJst, toJst } from './dates';

export const isDemo = (data: DemoDataset) => data.meta.mode === 'demo';
export const leagueLabel = (data: DemoDataset) => data.meta.mode === 'j2' ? 'J2' : data.meta.mode === 'jleague' ? 'J1・J2' : 'J1';
export const matchLeagueLabel = (match: Match) => /(?:^|[^A-Z])J2(?:[^0-9]|$)/.test(match.competitionName) ? 'J2' : 'J1';
export const checkedDate = (data: DemoDataset) => {
  const times = data.meta.leagueUpdates ? Object.values(data.meta.leagueUpdates) : data.meta.updatedAt ? [data.meta.updatedAt] : [];
  return times.length ? toJst(Math.min(...times.map(time => Date.parse(time)))).slice(0, 10) : data.meta.createdOn;
};
export const isStale = (data: DemoDataset, today = todayJst()) => !isDemo(data) && dayStart(today) - dayStart(checkedDate(data)) >= (data.meta.freshnessDays ?? 7) * 86_400_000;
export const coverageText = (data: DemoDataset) => `${data.meta.rangeStart}〜${data.meta.rangeEnd}`;
export const matchDateText = (match: Match) => match.matchDate === null ? '開催日未定' : match.status === 'date_tbd' ? `開催日未定（候補：${match.candidateDates!.join('・')}）` : match.matchDate;
export const emptyText = (data: DemoDataset) => isDemo(data) ? '対象のサンプル試合はありません' : isStale(data) ? `更新確認が必要です。収録データには該当する${leagueLabel(data)}の試合がありません` : `収録データに該当する${leagueLabel(data)}の試合はありません`;
