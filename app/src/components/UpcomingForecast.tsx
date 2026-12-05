import { lazy, Suspense, useEffect, useReducer } from 'react';
import type { AccessLink, Match } from '../domain/types';

export interface ForecastProps { match: Match; access?: AccessLink; stationOnly?: boolean }

const ForecastTimes = lazy(() => import('./ForecastTimes').catch(() => ({
  default: () => <p className="small muted">予想資料を読み込めませんでした。ページを再読み込みしてください。</p>,
})));

export function UpcomingForecast(props: ForecastProps) {
  const { match } = props;
  const kickoff = match.status === 'scheduled' && !match.isDemo && match.stadiumId && match.kickoffLocalTime
    ? Date.parse(match.matchDate + 'T' + match.kickoffLocalTime + ':00+09:00') : NaN;
  const [tick, refresh] = useReducer(n => n + 1, 0);
  useEffect(() => {
    const remaining = kickoff - Date.now();
    if (!(remaining > 0)) return;
    const timer = window.setTimeout(refresh, Math.min(remaining, 2_147_483_647));
    return () => window.clearTimeout(timer);
  }, [kickoff, tick]);
  if (!(kickoff > Date.now())) return null;
  return <Suspense fallback={null}><ForecastTimes {...props} /></Suspense>;
}
