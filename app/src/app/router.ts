import { useEffect, useState } from 'react';
import type { DemoDataset, Place, SearchState } from '../domain/types';
import { REFERENCE_DATE, todayJst, validDate } from '../domain/dates';
import { hasPlace, placeKey } from '../domain/search';

export interface Route extends SearchState { path: string; notice: string }
export const teamIdFromPath = (path: string) => /^\/teams\/([^/]+)$/.exec(path)?.[1];
export function routeUrl(path: string, state: SearchState): string {
  const params = new URLSearchParams({ date: state.date, place: placeKey(state.place), view: state.view });
  if (teamIdFromPath(path)) params.delete('place');
  if (state.view === 'calendar') params.set('month', state.date.slice(0, 7));
  return `#${path}?${params}`;
}
export function parseRoute(hash: string, data: DemoDataset): Route {
  const [rawPath, query = ''] = hash.replace(/^#/, '').split('?');
  const params = new URLSearchParams(query);
  const rawDate = params.get('date');
  const date = rawDate && validDate(rawDate) ? rawDate : data.meta.mode === 'demo' ? REFERENCE_DATE : todayJst();
  let place: Place = { type: 'all' };
  const teamId = teamIdFromPath(rawPath);
  const rawPlace = teamId ? `club:${teamId}` : params.get('place') ?? 'all';
  const [type, id, extra] = rawPlace.split(':');
  if (!extra && id && (type === 'station' || type === 'stadium' || type === 'region' || (type === 'club' && data.meta.mode !== 'demo'))) {
    const requested: Place = { type, id };
    if (hasPlace(data, requested)) place = requested;
  }
  return { path: rawPath || '/search', date, month: date.slice(0, 7), place, view: params.get('view') === 'calendar' ? 'calendar' : 'list', notice: rawDate !== null && !validDate(rawDate) ? (data.meta.mode === 'demo' ? '日付をデモ基準日に戻しました。' : '日付を今日に戻しました。') : !teamId && rawPlace !== placeKey(place) ? '場所をすべての対象地域に戻しました。' : '' };
}
export function useRouter(data: DemoDataset) {
  const [route, setRoute] = useState(() => parseRoute(location.hash, data));
  useEffect(() => {
    const read = () => {
      const next = parseRoute(location.hash, data);
      const canonical = routeUrl(next.path, next);
      if (location.hash !== canonical) history.replaceState(null, '', canonical);
      setRoute(next);
    };
    read();
    addEventListener('hashchange', read);
    return () => removeEventListener('hashchange', read);
  }, [data]);
  return route;
}
