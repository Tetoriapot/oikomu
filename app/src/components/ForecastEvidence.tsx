import { useState } from 'react';
import { getForecastModel } from '../data/forecastReference';
import { checkRecentForecasts } from '../domain/matchForecast';

export function ForecastEvidence() {
  const model = getForecastModel();
  const [open, setOpen] = useState({ J1: false, J2: false });
  if (!model) return <p className="info-note" role="alert">終了予想の記録を読み込めませんでした。ページを再読み込みしてください。</p>;
  return <section className="panel spaced" aria-labelledby="forecast-evidence">
    <h2 id="forecast-evidence">終了予想の根拠</h2>
    <p>{model.throughDate}までの1年間に行われた試合のうち、開始予定、実際の開始時刻、前後半の終了を確認できた試合を集計しました。予定と実際の開始時刻の差に、前半・後半の所要時間と休憩15分を足して、開始予定から終了までの時間を求めました。</p>
    <p>今後の試合は開始予定に同じリーグの中央値を足し、最も近い分に丸めます。中央50％は過去の所要時間の第1〜第3四分位を分単位で外側に丸めた範囲です。</p>
    {(['J1', 'J2'] as const).map(league => {
      const stats = model[league];
      const check = checkRecentForecasts(model, league);
      return <div className="venue-block" key={league}><h3>{league}　{stats.count}試合</h3>
        <p>開始予定から中央値{stats.middle}分、中央50％は{stats.low}〜{stats.high}分。対象試合は{stats.samples.at(-1)?.game.date}〜{stats.samples[0].game.date}です。</p>
        {check && <p className="small">{check.from}より前の{check.training}試合だけで予想すると、開始予定から{check.predicted}分です。その後の{check.tested}試合で照合したところ、予想と速報から求めた終了時刻のずれは、絶対値の中央値で{check.medianError}分でした。</p>}
        <details className="evidence-detail" onToggle={e => { const expanded = e.currentTarget.open; setOpen(prev => ({ ...prev, [league]: expanded })); }}>
          <summary>{league}の計算に使った試合と出典（{stats.count}試合）</summary>
          {open[league] && <ul className="venue-list">{stats.samples.map(({ game, scheduled, elapsed, first, second, scheduleUrl, timingUrl }) => <li key={game.id}>
            <strong>{game.date}　{game.home} 対 {game.away}</strong>
            <span>予定 {scheduled}／実際の開始 {game.kickoff}／予定から終了まで約{elapsed}分</span>
            <span className="small muted">前半 約{first}分・後半 約{second}分</span>
            <div className="record-links"><a href={scheduleUrl} target="_blank" rel="noopener noreferrer">公式の試合案内 ↗</a><a href={'https://data.j-league.or.jp/SFMS02/?match_card_id=' + game.id} target="_blank" rel="noopener noreferrer">公式試合記録 ↗</a><a href={timingUrl} target="_blank" rel="noopener noreferrer">{scheduleUrl === timingUrl ? 'クラブ公式速報' : 'スポーツナビの速報'} ↗</a></div>
          </li>)}</ul>}
        </details>
      </div>;
    })}
    <p>G大阪のクラブ公式速報では前後半の終了分を使用しました。スポーツナビの速報では、終了を知らせる記述の前後に同じハーフの時刻があり、その差が2分以内の場合に中間値を使いました。PK戦、延長戦、最終プレーしか分からない試合は集計から外しました。</p>
    <p>J1はG大阪の試合が多く、J2は直近の試合に限られます。駅到着の目安は終了直後に会場を出て公式案内の徒歩分数で歩いた場合の時刻です。退場列、改札待ち、乗車待ちは含みません。路線別の平日朝の混雑率は、この計算には使っていません。</p>
  </section>;
}
