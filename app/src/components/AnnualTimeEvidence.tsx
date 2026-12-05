import { useState } from 'react';
import rawAnnual from '../../../data/annual-time-evidence.json';
import type { AnnualEvidence, HistoricalResult } from '../../../contracts/time-evidence';
import type { DemoRules } from '../domain/types';
import { clockMinutes, minuteClock, minuteSeconds } from '../domain/timeValidation';
import { validateAnnualEvidence } from '../data/validateAnnualEvidence';
import { RailEvidence } from './RailEvidence';
import { ForecastEvidence } from './ForecastEvidence';

function MatchRecord({ game, halftime }: { game: HistoricalResult; halftime: number }) {
  const end = game.finish;
  const last = game.lastPlay;
  return <li>
    <span className="small muted">{game.date} · {game.league} · {game.stadium}</span>
    <strong>{game.home}　{game.score}　{game.away}</strong>
    <span>{game.kickoff}開始
      {end && <> · 前半終了は45＋{end.first}分、後半終了は通算90＋{end.second}分 · {minuteClock(clockMinutes(game.kickoff) + 90 + halftime + end.first + end.second)}ごろ{game.score.includes('PK') ? 'に後半終了（概算・PK戦の前）' : 'に終了（概算）'}</>}
      {last && <> · 速報の最後の時刻付き記録は{last.minute}分。終了時刻は未確認です。</>}
    </span>
    <div className="record-links">
      <a href={'https://data.j-league.or.jp/SFMS02/?match_card_id=' + game.id} target="_blank" rel="noopener noreferrer">公式試合記録 ↗</a>
      {(end || last) && <a href={(end ?? last)?.url} target="_blank" rel="noopener noreferrer">{end ? 'クラブの公式速報' : 'Jリーグ公式速報'} ↗</a>}
    </div>
  </li>;
}

function AnnualReview({ annual, rules, halftime }: { annual: AnnualEvidence; rules: DemoRules; halftime: number }) {
  const [monthId, setMonthId] = useState(annual.months[0].month);
  const [weekId, setWeekId] = useState(annual.sapporoWeeks[0].start);
  const month = annual.months.find(m => m.month === monthId)!;
  const week = annual.sapporoWeeks.find(w => w.start === weekId)!;
  const matches = annual.months.flatMap(m => m.matches);
  const elapsed = matches.flatMap(g => g.finish && !g.score.includes('PK') ? [90 + halftime + g.finish.first + g.finish.second] : []);
  const regular = annual.cup.filter(g => !g.extra);
  const extra = annual.cup.filter(g => g.extra);
  const earliest = rules.matchEndEarliestAfterMinutes;
  const latest = rules.matchEndLatestAfterMinutes;
  const inRange = regular.filter(g => g.seconds >= earliest * 60 && g.seconds <= latest * 60).length;
  return <>
    <ForecastEvidence />
    <section className="panel spaced validation-result" aria-labelledby="annual-results">
      <h2 id="annual-results">過去1年の公式試合結果</h2>
      <p>{annual.fromDate}〜{annual.throughDate}に開催された{matches.length}試合を、実際の開始時刻とともに収録しました。J1、J2、J1昇格プレーオフ、百年構想リーグが対象です。J2・J3合同大会は2026/27シーズンのJ2クラブが出場した試合を含みます。</p>
      <p>G大阪の{matches.filter(g => g.finish).length}試合は、公式速報の前後半の終了分と休憩{halftime}分を使って終了時刻を概算しました。J2の{matches.filter(g => g.lastPlay).length}試合では、速報で最後に時刻が付いたプレーや警告の記録を掲載しています。終了記録を確認できなかった試合では、開始時刻だけを表示します。</p>
      <details className="evidence-detail"><summary>月別に試合結果と終了記録を見る</summary>
        <label className="evidence-filter">開催月<select value={monthId} onChange={e => setMonthId(e.target.value)}>{annual.months.map(m => <option key={m.month} value={m.month}>{m.month}（{m.matches.length}試合）</option>)}</select></label>
        <a href={month.url} target="_blank" rel="noopener noreferrer">この月のJリーグ公式結果 ↗</a>
        {month.matches.length ? <ul className="venue-list">{month.matches.map(g => <MatchRecord key={g.id} game={g} halftime={halftime} />)}</ul> : <p>対象大会の試合結果はありません。</p>}
      </details>
    </section>
    <section className="panel spaced" aria-labelledby="annual-duration">
      <h2 id="annual-duration">試合は開始から何分で終わったか</h2>
      {elapsed.length > 0 && <p>G大阪の速報で前後半の終了を確認でき、PK戦のなかった{elapsed.length}試合では、開始から終了までの概算は{Math.min(...elapsed)}〜{Math.max(...elapsed)}分でした。速報の表示は分単位で、実際の休憩時間は試合ごとに異なります。</p>}
      <p>天皇杯3回戦で延長のなかった{regular.length}試合の所要時間は{minuteSeconds(Math.min(...regular.map(g => g.seconds)))}〜{minuteSeconds(Math.max(...regular.map(g => g.seconds)))}でした。現在の終了目安（開始{earliest}〜{latest}分後）に収まったのは{inRange}試合です。延長のあった{extra.length}試合の所要時間も下の公式記録で確認できます。</p>
      <details className="evidence-detail"><summary>天皇杯の所要時間と概算の終了時刻（{annual.cup.length}試合）</summary>
        <p>開始時刻は分単位です。終了時刻は所要時間を足して最も近い分に丸めました。天皇杯の記録をJ1・J2の終了時刻の的中率には使っていません。</p>
        <ul className="venue-list">{annual.cup.map(g => <li key={g.id}>
          <span className="small muted">{g.date} · {g.extra ? '延長あり' : '延長なし'}</span><strong>{g.home}　{g.score}　{g.away}</strong>
          <span>{g.kickoff}開始 · 所要{minuteSeconds(g.seconds)} · {minuteClock(clockMinutes(g.kickoff) + Math.round(g.seconds / 60))}ごろ終了</span>
          <a href={'https://www.jfa.jp/match/emperorscup_2026/schedule_result/pdf/m' + g.id + '.pdf'} target="_blank" rel="noopener noreferrer">日本サッカー協会の公式記録（PDF）↗</a>
        </li>)}</ul>
      </details>
    </section>
    <RailEvidence />
    <section className="panel spaced"><h2>札幌市営地下鉄の月別混雑資料</h2>
      <p>札幌市交通局が公表した平日朝の混雑図を、各月1週分ずつ収録しました。南北線・東西線・東豊線の区間と方向による違いを確認できます。</p>
      <details className="evidence-detail"><summary>対象週と列車の方向を選ぶ</summary>
        <label className="evidence-filter">調査した週<select value={weekId} onChange={e => setWeekId(e.target.value)}>{annual.sapporoWeeks.map(w => <option key={w.start} value={w.start}>{w.start}〜{w.end}</option>)}</select></label>
        <ul className="venue-list">{week.links.map(link => <li key={link.url}><a href={link.url} target="_blank" rel="noopener noreferrer">{link.label}の混雑図（PDF）↗</a></li>)}</ul>
        <a href="https://www.city.sapporo.jp/st/s110/158367.html" target="_blank" rel="noopener noreferrer">札幌市交通局の週別一覧 ↗</a>
      </details>
    </section>
  </>;
}

export default function AnnualTimeEvidence({ rules, halftime }: { rules: DemoRules; halftime: number }) {
  let annual;
  try { annual = validateAnnualEvidence(rawAnnual); }
  catch { return <p className="info-note" role="alert">過去1年の資料を読み込めませんでした。ページを再読み込みしてください。</p>; }
  return <AnnualReview annual={annual} rules={rules} halftime={halftime} />;
}
