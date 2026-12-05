import rawRail from '../../../data/rail-time-evidence.json';
import rawEvidence from '../../../data/time-evidence.json';
import { validateRailEvidence } from '../data/validateAnnualEvidence';
import { validateTimeEvidence } from '../data/validateTimeEvidence';

export const railReport = 'https://www.mlit.go.jp/report/press/tetsudo04_hh_000139.html';
const railTable = 'https://www.mlit.go.jp/report/press/content/002015142.pdf';

export function RailEvidence({ stationId }: { stationId?: string }) {
  let rows;
  let notes;
  try {
    rows = validateRailEvidence(rawRail).filter(row => !stationId || row.stationIds.includes(stationId));
    notes = validateTimeEvidence(rawEvidence).sources.filter(item => item.stationId === stationId && stationId);
  } catch {
    return <p className="info-note" role="alert">路線の参考資料を読み込めませんでした。ページを再読み込みしてください。</p>;
  }
  if (!rows.length && !notes.length) return null;
  return <section className="panel spaced">
    <h2>{stationId ? 'この駅の来場・交通資料' : '路線別の混雑率'}</h2>
    {notes.map(note => <div className="venue-block" key={note.id}>
      <h3>{note.title}</h3><p className="small muted">{note.period} · {note.kind}</p>
      <p>{note.finding}</p><p>{note.limitation}</p>
      <a href={note.url} target="_blank" rel="noopener noreferrer">{note.publisher}の資料 ↗</a>
    </div>)}
    {rows.length > 0 && <details className="evidence-detail">
      <summary>平日朝の混雑率を区間別に見る（{rows.length}区間）</summary>
      <p>国土交通省が2026年7月28日に公表した2025年度の調査です。主に2025年10〜11月に、朝の最混雑時間帯の輸送人員を輸送力で割って算出しました。数値は表に挙げた区間と時間帯に限ります。試合後の駅の待ち時間には換算できません。</p>
      <ul className="venue-list">{rows.map(row => <li key={row.line + row.section}>
        <strong>{row.line}　{row.percent}％</strong><span>{row.section}　{row.hours}</span>
        <a href={railTable + '#page=' + row.page} target="_blank" rel="noopener noreferrer">国土交通省の区間別調査表（{row.page}ページ）↗</a>
      </li>)}</ul>
      <a href={railReport} target="_blank" rel="noopener noreferrer">調査概要と全国の区間別資料 ↗</a>
    </details>}
  </section>;
}
