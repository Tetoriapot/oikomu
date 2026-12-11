import { J1_SEASON_SCHEDULE } from '../src/data/seasonSchedule.ts';
import { matchFieldError } from './j1-source.mjs';

const cellText = cell => cell.replace(/<[^>]+>/g, '').replace(/&nbsp;/gi, ' ').trim();
const pairKey = (round, home, away) => JSON.stringify([round, home, away]);
const clubIds = { ftokyo: 'fctokyo', kawasakif: 'kawasaki' };
function clubName(cell, teams) {
  const slug = /href="https?:\/\/www\.jleague\.jp\/club\/([a-z0-9]+)\/profile\/"/.exec(cell)?.[1];
  return teams.find(t => t.id === 'team-' + (clubIds[slug] ?? slug))?.name;
}

// Supplement only fixtures explicitly listed as undated in the complete official season table.
export function undatedFixtures(html, access, datedRows, checkedAt) {
  const seen = new Set(), missing = [];
  const dated = new Set(datedRows.map(m => pairKey(m.round, m.home, m.away)));
  const table = /<table\b[^>]*class="[^"]*\bsearch-table\b[^"]*"[^>]*>([\s\S]*?)<\/table>/i.exec(html)?.[1];
  if (!table || access.season !== '2026-27') throw new Error('J1の公式シーズン一覧を確認できません。');
  for (const [tr] of table.matchAll(/<tr\b[^>]*>[\s\S]*?<\/tr>/gi)) {
    const cells = [...tr.matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/gi)].map(m => m[1]);
    if (!cells.length) continue;
    if (cells.length !== 11 || cellText(cells[0]) !== '2026/27' || cellText(cells[1]).normalize('NFKC') !== 'J1') throw new Error('J1の公式シーズン一覧の列または大会が一致しません。');
    const round = Number(/^第(\d+)節第\d+日$/.exec(cellText(cells[2]).normalize('NFKC'))?.[1]);
    const home = clubName(cells[5], access.teams), away = clubName(cells[7], access.teams);
    const dateText = cellText(cells[3]), time = cellText(cells[4]);
    const row = { round, home, away };
    if (!round || round > 38 || !home || !away || home === away) throw matchFieldError('j1', row, '節・対戦', [cellText(cells[2]), cellText(cells[5]), cellText(cells[7])], '公式一覧の節または対戦を特定できません。');
    if (dateText !== '未定' && !/^\d{2}\/\d{2}\/\d{2}\([^)]+\)$/.test(dateText)) throw matchFieldError('j1', row, '開催日', dateText, '公式シーズン一覧の日付を読み取れません。');
    const key = pairKey(round, home, away);
    if (seen.has(key)) throw matchFieldError('j1', row, '節・対戦', key, '公式一覧に同じ対戦が重複しています。');
    seen.add(key);
    if (dated.has(key) !== (dateText !== '未定')) throw matchFieldError('j1', row, '開催日', dateText, '期間検索と公式シーズン一覧の掲載内容が一致しません。');
    if (dateText !== '未定') continue;
    if (time && time !== '未定') throw matchFieldError('j1', row, 'キックオフ時刻', time, '開催日未定の試合に時刻が指定されています。');
    if (cellText(cells[6]) !== 'vs') throw matchFieldError('j1', row, '対戦結果', cellText(cells[6]), '開催日未定の試合に結果が掲載されています。');
    const stadium = cellText(cells[8]);
    if (!stadium) throw matchFieldError('j1', row, 'スタジアム', stadium, '会場欄が空です。');
    const broadcast = cellText(cells[10]);
    missing.push({ ...row, officialId: null, date: null, dateText, state: 'date_tbd', time: '未定', stadium,
      url: J1_SEASON_SCHEDULE, checkedAt, note: broadcast.includes('※') ? broadcast.slice(broadcast.indexOf('※')) : '' });
  }
  if (seen.size !== 380 || dated.size !== datedRows.length || dated.size + missing.length !== 380) throw new Error('期間検索と公式シーズン一覧で全380試合の対戦が一致しません。');
  return missing;
}
