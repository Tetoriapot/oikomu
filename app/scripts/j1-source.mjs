import { createHash } from 'node:crypto';
import { validDate, validTime } from '../src/domain/dates.ts';
import { J1_SEASON_SCHEDULE } from '../src/data/seasonSchedule.ts';

// Parse JSON embedded in public server-rendered HTML; never execute page scripts.
export function flightRecords(html) {
  const chunks = [...html.matchAll(/<script>self\.__next_f\.push\((.+?)\)<\/script>/gs)]
    .map(m => JSON.parse(m[1])).filter(a => a[0] === 1 && typeof a[1] === 'string').map(a => a[1]).join('');
  if (!chunks) throw new Error('公式ページのデータ形式が変わりました。');
  return chunks.split('\n').flatMap(line => {
    const content = line.slice(line.indexOf(':') + 1);
    if (!content.startsWith('[') && !content.startsWith('{')) return [];
    try { return [JSON.parse(content)]; } catch { return []; }
  });
}
function visit(value, fn) {
  if (!value || typeof value !== 'object') return;
  fn(value);
  for (const item of Object.values(value)) visit(item, fn);
}
export function matchFieldError(league, row, field, value, reason) {
  const match = { league, id: row.officialId, date: row.date, round: row.round, home: row.home, away: row.away };
  return new Error(`${reason} 対象試合=${JSON.stringify(match)} 項目=${field} 取得値=${JSON.stringify(value) ?? '（項目なし）'}`);
}

function effectiveState(row, league) {
  const { state, isCanceled, cancelText } = row;
  if (isCanceled !== undefined && typeof isCanceled !== 'boolean') {
    throw matchFieldError(league, row, 'isCanceled', isCanceled, '中止フラグが真偽値ではありません。');
  }
  if (isCanceled === true) {
    if (cancelText !== '試合中止') throw matchFieldError(league, row, 'cancelText', cancelText, '中止フラグに対応する「試合中止」の表示を確認できません。');
    if (['ticket', 'live', 'cancelled'].includes(state)) return 'cancelled';
    throw matchFieldError(league, row, 'state', state, '中止表示と試合状態の組み合わせに対応していません。');
  }
  if (cancelText !== undefined && cancelText !== '') throw matchFieldError(league, row, 'cancelText', cancelText, '中止表示と中止フラグが一致しません。');
  if (state === 'live') {
    if (row.scheduleRemark?.includes('中止')) throw matchFieldError(league, row, 'scheduleRemark', row.scheduleRemark, '中止の注記と試合状態が一致しません。');
    if (!validTime(row.time)) throw matchFieldError(league, row, 'time', row.time, '試合中の開始時刻を確認できません。');
    if (row.stadium === '未定') throw matchFieldError(league, row, 'stadiumFullName', row.stadium, '試合中の会場を確認できません。');
    return state;
  }
  if (!['game-over', 'ticket', 'cancelled', 'postponed'].includes(state)) {
    throw matchFieldError(league, row, 'state', state, 'この試合状態には対応していません。');
  }
  return state;
}

export function parseSchedule(html, league = 'j1') {
  if (!['j1', 'j2'].includes(league)) throw new Error('対象リーグが不正です。');
  const rows = new Map();
  for (const record of flightRecords(html)) visit(record, group => {
    if (group.gameKindId !== (league === 'j1' ? 2 : 6) || group.leagueName !== league || !Array.isArray(group.matches)) return;
    const round = Number(/^第(\d+)節$/.exec(group.seasonText)?.[1]);
    for (const m of group.matches) {
      const date = typeof group.matchDate === 'string' ? group.matchDate.slice(2, 12) : undefined;
      const row = { officialId: m?.id, date, round, state: m?.state, time: m?.time,
        home: m?.homeTeam?.fullName, away: m?.awayTeam?.fullName, stadium: m?.stadiumFullName,
        url: `https://www.jleague.jp${m?.detailHref}/` };
      const fail = (field, value, reason) => { throw matchFieldError(league, row, field, value, reason); };
      if (!/^\$D\d{4}-\d{2}-\d{2}T/.test(group.matchDate) || !validDate(date)) fail('matchDate', group.matchDate, '公式日程の日付を読み取れません。');
      if (!round || round > 38) fail('seasonText', group.seasonText, '対象シーズンの節を読み取れません。');
      for (const [field, value] of [['id', row.officialId], ['homeTeam.fullName', row.home], ['awayTeam.fullName', row.away], ['stadiumFullName', row.stadium]]) {
        if (typeof value !== 'string' || !value.trim()) fail(field, value, '空でない文字列が必要です。');
      }
      if (typeof row.time !== 'string' || !(validTime(row.time) || row.time === '未定')) fail('time', row.time, '開始時刻を読み取れません。時刻か「未定」を確認してください。');
      if (!new RegExp(`^/match/${league}/\\d{4}/\\d{6}$`).test(m.detailHref)) fail('detailHref', m.detailHref, '公式試合URLが不正です。');
      for (const key of ['isCanceled', 'cancelText']) if (Object.hasOwn(m, key)) row[key] = m[key];
      if ((row.state === 'live' || row.state === 'cancelled' || row.isCanceled === true) && m.scheduleRemark !== undefined) {
        if (typeof m.scheduleRemark !== 'string') fail('scheduleRemark', m.scheduleRemark, '試合の注記を読み取れません。');
        row.scheduleRemark = m.scheduleRemark;
      }
      effectiveState(row, league);
      const old = rows.get(row.officialId);
      if (old && JSON.stringify(old) !== JSON.stringify(row)) fail('id', row.officialId, '公式日程内に矛盾する重複があります。');
      rows.set(row.officialId, row);
    }
  });
  if (!rows.size || rows.size >= 250) throw new Error('日程が空か、取得上限に達しました。期間を分割して確認してください。');
  return [...rows.values()];
}
export function parseDetailNote(html, errorForNote = (_value, reason) => new Error(reason)) {
  const notes = new Set();
  let records;
  try { records = flightRecords(html); }
  catch (error) { throw errorForNote(undefined, error.message); }
  for (const record of records) visit(record, value => {
    if (Object.hasOwn(value, 'afterCanceledInfo')) {
      if (typeof value.afterCanceledInfo !== 'string') throw errorForNote(value.afterCanceledInfo, '試合注記を読み取れません。');
      notes.add(value.afterCanceledInfo);
    }
  });
  if (notes.size !== 1) throw errorForNote(notes.size ? [...notes] : undefined, '試合注記が欠落しているか、複数の内容が含まれています。');
  return [...notes][0];
}
export function noteDates(note, season) {
  const parts = note.normalize('NFKC').split('※').filter(Boolean);
  const dates = text => [...new Set([...text.matchAll(/(\d{1,2})\/(\d{1,2})/g)].map(([, month, day]) => {
    const year = Number(season.slice(0, 4)) + (Number(month) < 7 ? 1 : 0);
    return `${year}-${month.padStart(2, '0')}-${day.padStart(2, '0')}`;
  }))].sort();
  return {
    candidateDates: dates(parts.filter(p => /\bor\b/i.test(p) && !p.includes('可能性')).join(' ')),
    conditionalDates: dates(parts.filter(p => p.includes('可能性')).join(' ')),
  };
}
const normalize = value => value.normalize('NFKC').toLowerCase().replace(/\s+/g, '');
const jstDate = value => new Date(Date.parse(value) + 9 * 3_600_000).toISOString().slice(0, 10);
export function buildDataset(raw, access, previous, validate, league = 'j1') {
  if (!['j1', 'j2'].includes(league)) throw new Error('対象リーグが不正です。');
  if (raw.season !== access.season || raw.matches.length !== 380) throw new Error('対象シーズンの全380試合が揃っていません。');
  const matches = [], sources = [...access.sources], pairs = new Set(), perTeam = new Map(), perRound = new Map();
  for (const row of raw.matches) {
    const undated = row.url === J1_SEASON_SCHEDULE && league === 'j1' && raw.season === '2026-27';
    if (undated) {
      if (row.state !== 'date_tbd' || row.date !== null || row.dateText !== '未定' || row.time !== '未定' || row.officialId !== null) {
        throw matchFieldError(league, row, '開催日・時刻', [row.dateText, row.date, row.time], '公式シーズン一覧の未定表示と取得値が一致しません。');
      }
    } else if (!new RegExp(`^https://www\\.jleague\\.jp/match/${league}/\\d{4}/\\d{6}/$`).test(row.url)) throw matchFieldError(league, row, 'url', row.url, '公式試合URLのリーグが一致しません。');
    const state = undated ? 'date_tbd' : effectiveState(row, league);
    const home = access.teams.find(t => normalize(t.name) === normalize(row.home));
    const away = access.teams.find(t => normalize(t.name) === normalize(row.away));
    if (!home || !away || home.id === away.id) throw matchFieldError(league, row, 'home/away', [row.home, row.away], '異なる2クラブを特定できません。');
    const stadium = row.stadium === '未定' ? null : access.stadiums.find(s => [s.name, ...s.aliases].some(n => normalize(n) === normalize(row.stadium)));
    if (stadium === undefined) throw matchFieldError(league, row, 'stadium', row.stadium, '会場のアクセスを登録してください。');
    const id = `${league}-${raw.season}-${home.id.slice(5)}-${away.id.slice(5)}`;
    if (pairs.has(id)) throw matchFieldError(league, row, 'home/away', [row.home, row.away], '同じホーム・アウェイの試合が重複しています。');
    pairs.add(id);
    perTeam.set(home.id, (perTeam.get(home.id) ?? 0) + 1);
    perRound.set(row.round, (perRound.get(row.round) ?? 0) + 1);
    const dates = noteDates(row.note, raw.season);
    const sourceId = `src-${id}`;
    sources.push({ id: sourceId, title: `Jリーグ公式 第${row.round}節 ${row.home} vs ${row.away}`, url: row.url, checkedOn: jstDate(row.checkedAt), purpose: 'match_schedule' });
    const status = state === 'game-over' ? 'completed'
      : ['live', 'cancelled', 'postponed'].includes(state) ? state
      : undated || dates.candidateDates.length ? 'date_tbd' : !stadium ? 'venue_tbd' : row.time === '未定' ? 'time_tbd' : 'scheduled';
    const note = (status === 'cancelled' || status === 'live') && row.scheduleRemark ? [...new Set([row.scheduleRemark, row.note].filter(Boolean))].join('\n') : row.note;
    const match = { id, competitionName: `${raw.season.replace('-', '/')} 明治安田${league.toUpperCase()}リーグ`, homeTeamId: home.id, awayTeamId: away.id,
      matchDate: row.date, kickoffLocalTime: ['scheduled', 'live', 'completed'].includes(status) ? row.time : null,
      stadiumId: stadium?.id ?? null, status, history: [], isDemo: false, sourceId, note,
      round: row.round, checkedAt: row.checkedAt, ...dates };
    const old = previous?.matches.find(m => m.id === id);
    if (old) {
      match.history = [...old.history];
      for (const field of ['matchDate', 'stadiumId', 'kickoffLocalTime']) if (old[field] !== match[field]) {
        match.history.push({ field, fromValue: old[field], toValue: match[field], changedAt: raw.updatedAt, note: '公式日程の再確認で変更を検出' });
      }
    }
    matches.push(match);
  }
  if (perTeam.size !== 20 || [...perTeam.values()].some(n => n !== 19) || perRound.size !== 38 || [...perRound.values()].some(n => n !== 10)) throw new Error('クラブ別・節別の試合数が一致しません。');
  const rangeStart = `${raw.season.slice(0, 4)}-08-01`, rangeEnd = `${Number(raw.season.slice(0, 4)) + 1}-06-30`;
  const dataset = {
    meta: { schemaVersion: 2, mode: league, createdOn: previous?.meta.createdOn ?? jstDate(raw.updatedAt), timeZone: 'Asia/Tokyo',
      referenceDate: [rangeStart, jstDate(raw.updatedAt), rangeEnd].sort()[1], rangeStart, rangeEnd, season: raw.season, updatedAt: raw.updatedAt,
      scheduleUrl: `https://www.jleague.jp/${league}/match/search-list/?category=${league}&period=custom&startdate=${rangeStart}&enddate=${rangeEnd}`, freshnessDays: 7,
      notice: `デモ版・実験公開中。${league.toUpperCase()}公式日程の確認時点の情報です。公開版は毎日0:00（日本時間）に取得を開始します。反映の遅れや失敗があるため、最新の公式案内も確認してください。` },
    regions: access.regions, stations: access.stations, stadiums: access.stadiums, accessLinks: access.accessLinks,
    teams: access.teams, matches: matches.sort((a,b) => (a.matchDate ?? '未定').localeCompare(b.matchDate ?? '未定') || a.id.localeCompare(b.id)),
    coverage: access.stadiums.map(s => ({ stadiumId: s.id, startDate: rangeStart, endDate: rangeEnd, state: 'official_snapshot' })), sources,
    rules: { version: 'reference-early-departure-v2', arrivalStartBeforeMinutes: 150, arrivalEndBeforeMinutes: 15,
      matchEndEarliestAfterMinutes: 110, matchEndLatestAfterMinutes: 130, earlyDepartureAfterMinutes: 60, departureTailMinutes: 90, validatedForRealUse: false },
  };
  return validate(dataset);
}
export const sha256 = text => createHash('sha256').update(text).digest('hex');
