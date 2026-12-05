import rawAnnual from '../../../data/annual-time-evidence.json';
import observations from '../../../data/forecast-observations.json';
import rawEvidence from '../../../data/time-evidence.json';
import { validateAnnualEvidence } from './validateAnnualEvidence';
import { validateTimeEvidence } from './validateTimeEvidence';
import { buildForecastModel } from '../domain/matchForecast';

function loadReference() {
  try {
    const evidence = validateTimeEvidence(rawEvidence);
    const model = buildForecastModel(validateAnnualEvidence(rawAnnual), observations, evidence.duration.halftimeSeconds / 60);
    return { evidence, model };
  } catch { return null; }
}
const reference = loadReference();
export function getForecastModel() {
  return reference?.model ?? null;
}

export function getVenueArrival(stadiumId: string | null, kickoff: number) {
  if (!reference) return null;
  const { kashima, todoroki, sources } = reference.evidence;
  if (kashima && stadiumId === kashima.stadiumId) {
    return { time: kickoff - kashima.minutesBefore, note: `鹿島のホーム${kashima.games}試合の調査では、この時点で来場者の${kashima.arrivedPercent}％が会場に到着していました。`, url: sources.find(s => s.id === kashima.sourceId)?.url };
  }
  if (todoroki && stadiumId === todoroki.stadiumId) {
    return { time: kickoff + todoroki.arrivalPeakMinutes, note: '等々力の過去の調査で、駅周辺の人出がピークを迎えた時間帯に当たります。', url: sources.find(s => s.id === todoroki.sourceId)?.url };
  }
  return null;
}
