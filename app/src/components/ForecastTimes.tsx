import { useApp } from '../app/context';
import { routeUrl } from '../app/router';
import { getForecastModel, getVenueArrival } from '../data/forecastReference';
import { forecastMatch, forecastStation } from '../domain/matchForecast';
import { clockMinutes, minuteClock } from '../domain/timeValidation';
import type { ForecastProps } from './UpcomingForecast';

export default function ForecastTimes({ match, access, stationOnly }: ForecastProps) {
  const { route } = useApp();
  const model = getForecastModel();
  if (!model) return stationOnly ? null : <p className="small muted">予想に使う記録を確認できないため、終了予想を表示できません。</p>;
  const result = forecastMatch(model, match, Date.now());
  if (!result) return null;
  const station = forecastStation(match, result, access);
  const arrival = !stationOnly && match.kickoffLocalTime ? getVenueArrival(match.stadiumId, clockMinutes(match.kickoffLocalTime)) : null;
  if (stationOnly && !station) return null;
  return <div className="match-forecast">
    {!stationOnly && <><p><strong>終了予想　{minuteClock(result.middle)}ごろ</strong></p>
      <p className="small">{result.league}の過去{result.count}試合から計算。中央50％の範囲は{minuteClock(result.low)}〜{minuteClock(result.high)}です。 <a href={routeUrl('/sources', route)}>予想の根拠</a></p></>}
    {station && <><p className="small">駅到着の目安　<strong>{station.time}ごろ</strong>（徒歩{station.walk}分）</p>
      <p className="small">終了直後に出発した場合、過去の中央50％に当たる到着時刻は{station.low}〜{station.high}です。退場や改札での待ち時間は含みません。</p></>}
    {arrival && <p className="small">試合前の参考　{minuteClock(arrival.time)}ごろ。{arrival.note} <a href={arrival.url} target="_blank" rel="noopener noreferrer">来場調査 ↗</a></p>}
  </div>;
}
