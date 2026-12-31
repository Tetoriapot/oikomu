import { useId, useRef, useState } from 'react';
import { useApp } from '../app/context';
import { routeUrl } from '../app/router';
import { Icon } from '../components/Icon';
import { LeagueSwitch } from '../components/LeagueSwitch';
import { statusText } from '../components/MatchCard';
import { changeLabel, latestChanges } from '../domain/changes';
import { leagueLabel } from '../domain/dataStatus';
import { dateLabel } from '../domain/dates';
import { findTeams, teamSchedule } from '../domain/search';
import type { Match, Team } from '../domain/types';
import { NotFoundPage } from './NotFoundPage';
import '../styles/teams.css';

export function TeamsPage({ id }: { id?: string }) {
  const { data, route, leaguePlaces } = useApp();
  const [query, setQuery] = useState('');
  const input = useRef<HTMLInputElement>(null);
  const inputId = useId();
  if (id) {
    const team = data.teams.find(t => t.id === id);
    return team ? <TeamSchedule key={team.id} team={team} /> : <NotFoundPage />;
  }
  const teams = findTeams(data.teams, query);
  const groups = data.meta.mode === 'jleague' && leaguePlaces
    ? (['j1', 'j2'] as const).map(mode => ({
      league: mode.toUpperCase(),
      teams: teams.filter(team => leaguePlaces[mode].teams.some(t => t.id === team.id)),
    }))
    : [{ league: leagueLabel(data), teams }];
  return <>
    <div className="page-intro"><div>
      <p className="eyebrow">{data.meta.season?.replace('-', '/')} {leagueLabel(data)}リーグ</p>
      <h1 tabIndex={-1}>チーム名で探す</h1>
      <p className="muted">ホームとアウェイの試合日程、会場をチーム別に確認できます。</p>
    </div></div>
    <div className="team-tools">
      <LeagueSwitch key={routeUrl(route.path, route)} />
      <div className="input-with-icon">
        <Icon name="search" />
        <label className="visually-hidden" htmlFor={inputId}>チーム名で絞り込む</label>
        <input id={inputId} ref={input} placeholder="チーム名・読みの一部を入力" autoComplete="off"
          value={query} onChange={event => setQuery(event.target.value)}
          onKeyDown={event => {
            if (event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) return;
            if (event.key === 'Escape') setQuery('');
            if (event.key === 'Enter' && teams.length === 1) location.hash = routeUrl(`/teams/${teams[0].id}`, route);
          }} />
        {query && <button type="button" className="clear-input" aria-label="チーム名の入力を消す"
          onClick={() => { setQuery(''); input.current?.focus(); }}>×</button>}
      </div>
      <p className="small muted" role="status">{teams.length} / {data.teams.length}チーム</p>
    </div>
    {!teams.length && <div className="empty-state">
      <h2>該当するチームがありません</h2>
      <p>チーム名の一部だけを入力するか、{data.meta.mode === 'jleague' ? '読みを入力してください。' : '「J1・J2」に切り替えてください。'}</p>
    </div>}
    {groups.map(group => group.teams.length > 0 && <section className="team-group" key={group.league} aria-label={group.league + 'のチーム'}>
      <h2>{group.league}<small>{group.teams.length}チーム</small></h2>
      <ul className="team-grid">{group.teams.map(team => <li key={team.id}>
        <a href={routeUrl(`/teams/${team.id}`, route)}>{team.name}<Icon name="chevron" /></a>
      </li>)}</ul>
    </section>)}
  </>;
}

function TeamSchedule({ team }: { team: Team }) {
  const { data, route, leaguePlaces } = useApp();
  const { earlier, upcoming, undated } = teamSchedule(data, team.id, route.date);
  const league = data.meta.mode === 'jleague' && leaguePlaces
    ? (leaguePlaces.j1.teams.some(t => t.id === team.id) ? 'J1' : 'J2') : leagueLabel(data);
  const list = (matches: Match[]) => <ul className="team-fixtures">{matches.map(match =>
    <TeamFixture key={match.id} team={team} match={match} />
  )}</ul>;
  return <div className="team-schedule">
    <a className="back-link" href={routeUrl('/teams', route)}>← チーム一覧に戻る</a>
    <div className="page-intro">
      <div><p className="eyebrow">{data.meta.season?.replace('-', '/')} {league}リーグ · 試合日程</p>
        <h1 tabIndex={-1}>{team.name}</h1></div>
      <a className="button" href={routeUrl('/search', { ...route, view: 'calendar' })}><Icon name="calendar" />月間カレンダー</a>
    </div>
    <section>
      <h2>{dateLabel(route.date)}以降</h2>
      {upcoming.length ? list(upcoming) : <p className="muted">この日以降の試合日程は収録されていません。</p>}
    </section>
    {undated.length > 0 && <section className="spaced">
      <h2>開催日未定（候補日未発表）</h2>{list(undated)}
    </section>}
    {earlier.length > 0 && <details className="spaced" open={!upcoming.length}>
      <summary>{dateLabel(route.date)}より前の試合（{earlier.length}件）</summary>{list(earlier)}
    </details>}
  </div>;
}

function TeamFixture({ team, match }: { team: Team; match: Match }) {
  const { data, route } = useApp();
  const id = useId();
  const home = match.homeTeamId === team.id;
  const opponent = data.teams.find(t => t.id === (home ? match.awayTeamId : match.homeTeamId));
  const stadium = data.stadiums.find(s => s.id === match.stadiumId);
  const dayUrl = (date: string) => routeUrl('/search', { ...route, date });
  const pending = match.status === 'date_tbd';
  const date = pending ? route.date : match.matchDate;
  return <li>
    <div className="team-date" id={id + '-date'}>
      <strong>{pending ? '開催日未定' : dateLabel(match.matchDate)}</strong>
      {match.kickoffLocalTime && <span>{match.kickoffLocalTime} 開始</span>}
      {!pending && match.status !== 'scheduled' && <span>{statusText[match.status]}</span>}
    </div>
    <div className="team-pairing">
      <div className="fixture-meta"><span className={home ? 'team-home' : 'team-away'}>{home ? 'ホーム' : 'アウェイ'}</span>
        <span>第{match.round}節</span>
        {latestChanges(match).map(change => <span key={change.field} className="change-tag">{changeLabel(change, match)}</span>)}
      </div>
      <strong id={id + '-opponent'}>対 {opponent?.name}</strong>
      <p className="muted small">{stadium?.name ?? '会場未定'}</p>
      {pending && !!match.candidateDates?.length && <div className="team-candidates">開催候補日
        {match.candidateDates.map(day => <a key={day} href={dayUrl(day)}>{dateLabel(day)}</a>)}
      </div>}
      {!!match.conditionalDates?.length && <p className="small">変更候補日　{match.conditionalDates.join('・')}</p>}
    </div>
    <div className="team-actions">
      {!pending && stadium && match.status !== 'postponed' && match.status !== 'cancelled' &&
        <a className="button" aria-describedby={`${id}-date ${id}-opponent`} href={dayUrl(date)}><Icon name="train" />当日の駅情報</a>}
      <a aria-describedby={`${id}-date ${id}-opponent`} href={routeUrl(`/matches/${match.id}`, { ...route, date })}>試合詳細<Icon name="chevron" /></a>
    </div>
  </li>;
}
