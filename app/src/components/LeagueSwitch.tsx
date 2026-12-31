import { useApp } from '../app/context';
import { routeUrl } from '../app/router';

export function LeagueSwitch() {
  const { data, route } = useApp();
  if (data.meta.mode === 'demo') return null;
  return <nav className="league-switch" aria-label="対象リーグ">
    {([['jleague', 'J1・J2'], ['j1', 'J1'], ['j2', 'J2']] as const).map(([mode, label]) =>
      <a key={mode} className="button" aria-current={data.meta.mode === mode ? 'page' : undefined} href={`?data=${mode}${routeUrl(route.path === '/teams' ? '/teams' : '/search', route)}`}>{label}</a>)}
  </nav>;
}
