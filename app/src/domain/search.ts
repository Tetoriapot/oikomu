import type { DemoDataset, Match, Place, Station, TimeWindow } from './types';
import { buildChangeNotices, type ChangeNotice } from './changes';
import { calculateWindows, clipToDay, isScheduledOrLive, mergeWindows } from './windows';
import { addDays } from './dates';
import { teamNames } from '../data/teamNames';

export const normalizeQuery = (query: string) => query.normalize('NFKC').trim().toLowerCase().replace(/[ァ-ヶ]/g, c => String.fromCharCode(c.charCodeAt(0) - 0x60));
export const placeKey = (place: Place) => place.type === 'all' ? 'all' : `${place.type}:${place.id}`;
type Places = Pick<DemoDataset, 'stations' | 'stadiums' | 'regions' | 'teams'>;
export type LeaguePlaces = Record<'j1' | 'j2', Places>;

function findPlace(data: Places, place: Exclude<Place, { type: 'all' }>) {
  const rows = place.type === 'station' ? data.stations : place.type === 'stadium' ? data.stadiums
    : place.type === 'club' ? data.teams : data.regions;
  return rows.find(row => row.id === place.id);
}
export function hasPlace(data: Places, place: Place) {
  return place.type === 'all' || !!findPlace(data, place);
}
export function placeLabel(data: DemoDataset, place: Place): string {
  if (place.type === 'all') return 'すべての対象地域';
  return (findPlace(data, place)?.name ?? '') + (place.type === 'station' ? '駅' : '');
}

const teamTerm = (value: string) => normalizeQuery(value).replace(/[\s・.]/g, '');

export function findTeams(teams: DemoDataset['teams'], query: string) {
  if (!query.trim()) return teams;
  const term = teamTerm(query);
  if (!term) return [];
  return teams.filter(team => [team.name, ...(teamNames[team.id] ?? [])]
    .some(name => teamTerm(name).includes(term)));
}

export function placeCandidates(data: DemoDataset, query: string) {
  const q = normalizeQuery(query);
  const stationOnly = q.endsWith('駅');
  const term = stationOnly ? q.slice(0, -1).trimEnd() : q;
  if (stationOnly && !term) return [];
  const stationCandidate = (x: Station, kind: string) => ({
    place: { type: 'station', id: x.id } as Place, name: x.name + '駅', kind,
    terms: [x.name, x.kana, ...x.aliases, ...(x.name.includes('・') ? x.name.split('・') : [])],
  });
  const clubs = term && !stationOnly && data.meta.mode !== 'demo'
    ? findTeams(data.teams, term) : [];
  const homeVenues = new Set(clubs.map(team => team.defaultStadiumId));
  if (clubs.length) {
    const ids = new Set(clubs.map(team => team.id));
    for (const match of data.matches) {
      if (ids.has(match.homeTeamId) && match.stadiumId) homeVenues.add(match.stadiumId);
    }
  }
  const candidates = [
    ...data.stations.map(x => stationCandidate(x, '駅')),
    ...clubs.map(x => ({ place: { type: 'club', id: x.id } as Place, name: x.name, kind: 'クラブ', terms: [x.name] })),
    ...data.stadiums.map(x => ({ place: { type: 'stadium', id: x.id } as Place, name: x.name, kind: '会場', terms: [x.name, ...x.aliases] })),
    ...data.regions.map(x => ({ place: { type: 'region', id: x.id } as Place, name: x.name, kind: '地域', terms: [x.name, ...x.aliases] })),
  ];
  const exact: typeof candidates = [];
  const partial: typeof candidates = [];
  for (const candidate of candidates) {
    const station = candidate.place.type === 'station';
    if (stationOnly && !station) continue;
    const terms = candidate.terms.map(normalizeQuery);
    if (terms[0] === term || (station && terms.includes(term))) exact.push(candidate);
    else if (candidate.place.type === 'club' || (candidate.place.type === 'stadium' && homeVenues.has(candidate.place.id)) ||
      terms.some(t => stationOnly ? t.endsWith(term) : t.includes(term))) partial.push(candidate);
  }
  return [...exact, ...partial].slice(0, 8);
}
export function matchesClub(match: Match, place: Place) {
  return place.type !== 'club' || match.homeTeamId === place.id || match.awayTeamId === place.id;
}

export function teamSchedule(data: DemoDataset, id: string, date: string) {
  const earlier: Match[] = [], upcoming: Match[] = [], undated: Match[] = [];
  const club = { type: 'club', id } as const;
  for (const match of data.matches) {
    if (!matchesClub(match, club)) continue;
    // The source's date for an undecided match is not a confirmed fixture.
    const dates = match.status === 'date_tbd' ? match.candidateDates ?? [] : [match.matchDate];
    if (!dates.length) undated.push(match);
    else if (dates.some(day => day >= date)) upcoming.push(match);
    else earlier.push(match);
  }
  const firstDate = (match: Match) => match.status === 'date_tbd'
    ? match.candidateDates?.slice().sort()[0] ?? '' : match.matchDate;
  const compare = (a: Match, b: Match) => firstDate(a).localeCompare(firstDate(b)) || sortMatches(a, b);
  return { upcoming: upcoming.sort(compare), earlier: earlier.sort(compare).reverse(), undated };
}
export function expandPlace(data: DemoDataset, place: Place) {
  const clubVenues = new Set<string>();
  if (place.type === 'club') {
    for (const match of data.matches) {
      if (!matchesClub(match, place)) continue;
      if (match.stadiumId) clubVenues.add(match.stadiumId);
      // Old venues still carry change notices.
      for (const change of match.history) {
        if (change.field === 'stadiumId' && change.fromValue) clubVenues.add(change.fromValue);
      }
    }
  }
  const links = data.accessLinks.filter(link => {
    if (place.type === 'club') return clubVenues.has(link.stadiumId);
    if (place.type === 'station') return link.stationId === place.id;
    if (place.type === 'stadium') return link.stadiumId === place.id;
    if (place.type === 'region') return data.stadiums.some(s => s.id === link.stadiumId && s.regionId === place.id);
    return true;
  });
  return { links, stadiumIds: new Set(links.map(l => l.stadiumId)), stationIds: new Set(links.map(l => l.stationId)) };
}
export const sortMatches = (a: Match, b: Match) => (a.matchDate ?? '未定').localeCompare(b.matchDate ?? '未定') || (a.kickoffLocalTime ?? '99:99').localeCompare(b.kickoffLocalTime ?? '99:99') || a.id.localeCompare(b.id);
export const isActive = (match: Match) => isScheduledOrLive(match) || match.status === 'time_tbd' || match.status === 'completed';
export function filterMatches(data: DemoDataset, date: string, place: Place, scope = expandPlace(data, place)) {
  const earliest = addDays(date, -1), latest = addDays(date, 1);
  return data.matches.filter(match => matchesClub(match, place) && match.matchDate !== null && match.matchDate >= earliest && match.matchDate <= latest && isActive(match) && scope.stadiumIds.has(match.stadiumId ?? '') &&
    data.coverage.some(c => c.stadiumId === match.stadiumId && c.startDate <= date && date <= c.endDate) &&
    (match.matchDate === date || scope.links.some(link => calculateWindows(match, link, data.rules).some(w => clipToDay(w, date))))).sort(sortMatches);
}
export interface StationResult { station: Station; matches: Match[]; windows: TimeWindow[]; notices: ChangeNotice[] }
function inPlace(match: Match, place: Place, stadiumIds: ReadonlySet<string>) {
  return matchesClub(match, place) && (match.stadiumId ? stadiumIds.has(match.stadiumId) : place.type === 'all' || place.type === 'club');
}

export function summarizeDay(data: DemoDataset, date: string, place: Place) {
  const scope = expandPlace(data, place);
  const coveredIds = new Set(data.coverage.filter(c => scope.stadiumIds.has(c.stadiumId) && c.startDate <= date && date <= c.endDate).map(c => c.stadiumId));
  const covered = coveredIds.size > 0 || (place.type === 'club' && data.teams.some(t => t.id === place.id)
    && data.coverage.some(c => c.startDate <= date && date <= c.endDate));
  const matches = covered ? filterMatches(data, date, place, scope) : [];
  const notices = covered ? buildChangeNotices(data).filter(n => n.date === date && matchesClub(n.match, place) && n.stadiumId && coveredIds.has(n.stadiumId)) : [];
  const rows: StationResult[] = data.stations.filter(s => scope.stationIds.has(s.id)).map(station => {
    const links = scope.links.filter(l => l.stationId === station.id && coveredIds.has(l.stadiumId));
    const relevant = matches.filter(m => links.some(l => l.stadiumId === m.stadiumId && (m.matchDate === date || calculateWindows(m, l, data.rules).some(w => clipToDay(w, date)))));
    const windows = mergeWindows(relevant.flatMap(m => links.flatMap(l => calculateWindows(m, l, data.rules))).map(w => clipToDay(w, date)).filter((w): w is TimeWindow => w !== null));
    return { station, matches: relevant, windows, notices: notices.filter(n => links.some(l => l.stadiumId === n.stadiumId)) };
  }).filter(row => row.matches.length || row.notices.length);
  rows.sort((a, b) => (a.matches[0]?.kickoffLocalTime ?? '99:99').localeCompare(b.matches[0]?.kickoffLocalTime ?? '99:99') || a.station.sortOrder - b.station.sortOrder);
  const includeUnknownVenue = place.type === 'all' || place.type === 'club';
  const inScope = (m: Match) => inPlace(m, place, scope.stadiumIds);
  const venueTbd = covered && includeUnknownVenue ? data.matches.filter(m => m.status === 'venue_tbd' && m.matchDate === date && matchesClub(m, place)) : [];
  const pending = covered ? data.matches.filter(m => m.status === 'date_tbd' && m.candidateDates?.includes(date) && inScope(m)) : [];
  const conditional = covered ? data.matches.filter(m => m.conditionalDates?.includes(date) && m.matchDate !== date && !m.candidateDates?.includes(date) && inScope(m)) : [];
  return {
    covered, rows, matches, notices, venueTbd, pending, conditional,
    count: new Set(matches.filter(m => m.matchDate === date).map(m => m.id)).size,
    stationCount: rows.filter(r => r.matches.length).length,
    timedStationCount: rows.filter(r => r.windows.length).length,
    timeTbd: matches.filter(m => m.matchDate === date && m.status === 'time_tbd').length,
    completed: matches.filter(m => m.matchDate === date && m.status === 'completed').length,
    live: matches.filter(m => m.matchDate === date && m.status === 'live').length,
    previousDayReturn: rows.some(r => r.windows.some(w => w.kind === 'departure' && w.matchIds.some(id => matches.some(m => m.id === id && m.matchDate !== null && m.matchDate < date)))),
    hasChanges: notices.length > 0 || matches.some(m => m.history.length > 0),
  };
}
export function upcomingMatches(data: DemoDataset, stationId: string, date: string, limit = 5) {
  const scope = expandPlace(data, { type: 'station', id: stationId });
  return data.matches.filter(m => m.matchDate !== null && (m.status === 'scheduled' || m.status === 'time_tbd' || m.status === 'date_tbd') && (m.matchDate >= date || m.candidateDates?.some(d => d >= date)) && scope.stadiumIds.has(m.stadiumId ?? '')).sort(sortMatches).slice(0, limit);
}
