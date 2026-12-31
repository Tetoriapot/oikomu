import type { Change, DemoDataset, Match } from './types';

export function isDecision(change: Change) {
  return change.fromValue === null && change.toValue !== null;
}

export function changeLabel(change: Change, match: Match) {
  const decided = isDecision(change);
  if (change.field === 'kickoffLocalTime') return decided ? '時刻決定' : '時刻変更';
  if (change.field === 'stadiumId') return decided ? '会場決定' : '会場変更';
  if (decided && match.status === 'date_tbd' && change.toValue === match.matchDate) return '開催候補日';
  return decided ? '開催日決定' : '日程変更';
}

// Cards summarize the latest entry for each field. The detail page keeps the full history.
export function latestChanges(match: Match) {
  return [...new Map(match.history.map(change => [change.field, change])).values()];
}

export interface ChangeNotice {
  match: Match;
  date: string;
  stadiumId: string | null;
  kind: 'postponed' | 'cancelled' | Change['field'];
  change?: Change;
}
export function previousSnapshots(match: Match) {
  let snapshot = { matchDate: match.matchDate, stadiumId: match.stadiumId, kickoffLocalTime: match.kickoffLocalTime };
  return [...match.history].reverse().map(change => {
    snapshot = { ...snapshot, [change.field]: change.fromValue };
    return { ...snapshot, change };
  });
}
export function buildChangeNotices(data: DemoDataset): ChangeNotice[] {
  return data.matches.flatMap(match => {
    const notices: ChangeNotice[] = previousSnapshots(match).flatMap(snapshot => snapshot.matchDate === null ? [] : [{
      match, date: snapshot.matchDate, stadiumId: snapshot.stadiumId, kind: snapshot.change.field, change: snapshot.change,
    }]);
    if (match.status === 'postponed' || match.status === 'cancelled') notices.push({ match, date: match.matchDate, stadiumId: match.stadiumId, kind: match.status });
    return notices;
  });
}
