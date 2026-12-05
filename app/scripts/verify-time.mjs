import { readFile } from 'node:fs/promises';
import { validateTimeEvidence } from '../src/data/validateTimeEvidence.ts';
import { validateAnnualEvidence, validateRailEvidence } from '../src/data/validateAnnualEvidence.ts';
import { buildTimeValidation } from '../src/domain/timeValidation.ts';
import { buildForecastModel, checkRecentForecasts } from '../src/domain/matchForecast.ts';

const read = async name => JSON.parse(await readFile(new URL(`../../data/${name}`, import.meta.url), 'utf8'));
const evidence = validateTimeEvidence(await read('time-evidence.json'));
const data = await read('j1.json');
const annual = validateAnnualEvidence(await read('annual-time-evidence.json'));
const rail = validateRailEvidence(await read('rail-time-evidence.json'));
const stations = new Set([...data.stations, ...(await read('j2.json')).stations].map(s => s.id));
for (const id of [...rail.flatMap(row => row.stationIds), ...evidence.sources.flatMap(s => s.stationId ? [s.stationId] : [])]) {
  if (!stations.has(id)) throw new Error('駅の資料に未登録の駅があります。' + id);
}
const results = annual.months.flatMap(month => month.matches);
const model = buildForecastModel(annual, await read('forecast-observations.json'), evidence.duration.halftimeSeconds / 60);
const forecasts = Object.fromEntries(['J1', 'J2'].map(league => {
  const { count, middle, low, high } = model[league];
  return [league, { count, middle, low, high, check: checkRecentForecasts(model, league) }];
}));
console.log(JSON.stringify({ ...buildTimeValidation(data.rules, data.accessLinks, evidence), forecasts, annual: {
  from: annual.fromDate, through: annual.throughDate, results: results.length,
  halfEndReports: results.filter(g => g.finish).length, lastPlayReports: results.filter(g => g.lastPlay).length,
  cupDurations: annual.cup.length, railSections: rail.length, sapporoWeeks: annual.sapporoWeeks.length,
} }, null, 2));
