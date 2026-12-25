import { expect, test } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { validateDataset } from '../../src/data/validate';
import { combineDatasets } from '../../src/data/combine';
import { summarizeDay } from '../../src/domain/search';

const j1 = validateDataset(JSON.parse(readFileSync(new URL('../../../data/j1.json', import.meta.url), 'utf8')));
const j2 = validateDataset(JSON.parse(readFileSync(new URL('../../../data/j2.json', import.meta.url), 'utf8')));
const combined = combineDatasets(j1, j2);
const match = j2.matches.filter(item => item.matchDate !== null).find(item => item.status === 'scheduled' && j2.accessLinks.some(link => link.stadiumId === item.stadiumId && link.accessMode === 'walk' && !j1.stations.some(station => station.id === link.stationId)))!;
const access = j2.accessLinks.find(link => link.stadiumId === match.stadiumId && link.accessMode === 'walk' && !j1.stations.some(station => station.id === link.stationId))!;
const station = j2.stations.find(item => item.id === access.stationId)!;
const search = `/search?date=${match.matchDate}&place=station:${station.id}&view=list`;

test('an empty search does not claim that J2 is outside coverage', async ({ page }) => {
  for (const mode of ['', '?data=j2', '?data=j1']) {
    await page.goto('/' + mode + '#/search?date=2026-12-26&place=all&view=list');
    const message = page.getByRole('region', { name: '選択日の詳細' }).locator('.empty-state p');
    await expect(message).toContainText('J3・カップ戦は収録していません');
    await expect(message).not.toContainText('J2');
  }
});

test('a live J2 fixture shows its state at collection, kickoff and walking windows', async ({ page }) => {
  const data = structuredClone(j2);
  data.matches.find(m => m.id === match.id)!.status = 'live';
  validateDataset(data);
  await page.route('**/data/j2.json*', route => route.fulfill({ contentType: 'text/javascript', body: 'export default ' + JSON.stringify(data) }));
  await page.setViewportSize({ width: 360, height: 950 });
  await page.goto(`/?data=j2#${search}`);
  const card = page.locator('.station-card');
  await expect(page.locator('.result-count')).toContainText('開催試合');
  await expect(card).toContainText(`取得時点で試合中（${match.kickoffLocalTime} 開始）`);
  await expect(card.locator('.window-value.departure')).toBeVisible();
  await page.getByRole('link', { name: '月間', exact: true }).click();
  await expect(card).toContainText('取得時点で試合中');
  await card.locator(`a[href*="/matches/${match.id}?"]`).click();
  await expect(page.locator('.match-overview dd').last()).toHaveText('取得時点で試合中');
  await expect(page.locator('.match-forecast')).toHaveCount(0);
  await expect(page.locator('.window-value.departure').first()).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test('J1 and J2 are combined by default and league links preserve date and view', async ({ page }) => {
  await page.goto(`/#/search?date=${match.matchDate}&place=all&view=calendar`);
  await expect(page.locator('.real-banner')).toContainText('J1・J2公式日程');
  await expect(page.locator('.coverage-label')).toContainText(`${combined.teams.length}クラブ・${combined.stadiums.length}会場・${combined.stations.length}駅`);
  await expect(page.locator('.result-count')).toContainText(`${summarizeDay(combined, match.matchDate, { type: 'all' }).count}試合`);
  await page.getByRole('navigation', { name: '対象リーグ' }).getByRole('link', { name: 'J2', exact: true }).click();
  await expect(page.locator('.real-banner')).toContainText('J2公式日程');
  await expect(page.locator('#search-date')).toHaveValue(match.matchDate);
  await expect(page.locator('.calendar tbody button')).toHaveCount(42);
  await expect(page.locator('.result-count')).toContainText(`${summarizeDay(j2, match.matchDate, { type: 'all' }).count}試合`);
  await page.getByRole('navigation', { name: '対象リーグ' }).getByRole('link', { name: 'J1', exact: true }).click();
  await expect(page.locator('.real-banner')).toContainText('J1公式日程');
});

test('J2 search, station, match and sources use real venue data and J2 labels', async ({ page, context }) => {
  await page.goto(`/?data=j2#${search}`);
  await expect(page.locator('.station-card .match-card').first()).toContainText('J2 第');
  await page.getByRole('link', { name: '駅の詳細を見る' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toContainText(station.name);
  await page.locator(`a[href*="/matches/${match.id}?"]`).first().click();
  await expect(page.getByRole('heading', { name: 'J2の試合詳細' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'この試合の公式日程・最新情報 ↗' })).toHaveAttribute('href', /https:\/\/www.jleague.jp\/match\/j2\//);
  await expect(page.locator('.window-value.departure').first()).toContainText('早期退場を含む');
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.getByRole('button', { name: 'URLをコピー', exact: true }).click();
  const shared = await page.evaluate(() => navigator.clipboard.readText());
  expect(shared).toContain('?data=j2#');
  await page.goto(shared);
  await expect(page.getByRole('heading', { name: 'J2の試合詳細' })).toBeVisible();
  await page.goto('/?data=j2#/sources');
  await expect(page.getByRole('alert')).toHaveCount(0);
  await expect(page.locator('main')).toContainText('J2の混雑予測精度を検証した結果ではありません');
  await expect(page.getByText('J2各試合の公式日程（380件）', { exact: true })).toBeVisible();
  const supplemental = j2.sources.filter(source => source.purpose === 'venue_station_reference' && !j2.stadiums.some(stadium => stadium.accessSourceId === source.id));
  await page.getByText(`駅別アクセスの補足出典（${supplemental.length}件）`, { exact: true }).click();
  for (const source of supplemental) await expect(page.locator(`a[href="${source.url}"]`).first()).toBeVisible();
});

test('favorites survive league switches, edits and reload without losing the other league', async ({ page }) => {
  await page.goto(`/?data=j2#${search}`);
  await page.evaluate(({ j2Station }) => {
    localStorage.setItem('oikomu:j1:v1:favorites', JSON.stringify({ schemaVersion: 1, stationIds: ['st-tobitakyu', j2Station] }));
    localStorage.setItem('oikomu:demo:v1:favorites', JSON.stringify({ schemaVersion: 1, stationIds: ['st-tama'] }));
  }, { j2Station: station.id });
  await page.goto(`/?data=j1#/favorites?date=${match.matchDate}`);
  await expect(page.locator('.favorites-grid .station-card')).toHaveCount(1);
  await expect(page.locator('main')).toContainText('別のリーグの対象駅を1駅保存しています');
  await page.getByRole('button', { name: '飛田給駅をお気に入りから解除' }).click();
  await page.reload();
  await page.goto(`/?data=j2#/favorites?date=${match.matchDate}`);
  await expect(page.getByRole('button', { name: `${station.name}駅をお気に入りから解除` })).toBeVisible();
  await page.reload();
  await expect(page.locator('.favorites-grid .station-card')).toHaveCount(1);
  await page.goto('/?data=j1#/about');
  await page.getByRole('button', { name: 'お気に入りをすべて解除', exact: true }).click();
  await expect(page.getByRole('dialog')).toContainText('登録した1駅を解除します');
  await page.getByRole('button', { name: 'すべて解除する', exact: true }).click();
  await page.goto('/?data=j2#/favorites');
  await expect(page.getByRole('heading', { name: 'お気に入りの駅はありません' })).toBeVisible();
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('oikomu:demo:v1:favorites')!).stationIds)).toEqual(['st-tama']);
});

test('J2 collection failure is identified independently and J1 remains available', async ({ page }) => {
  await page.route('**/data/collection-j2.json*', route => route.fulfill({ contentType: 'text/javascript', body: 'export default {schemaVersion:0};' }));
  await page.goto('/#/updates');
  await expect(page.getByRole('region', { name: 'J1の更新状況' })).not.toContainText('読み込めません');
  await expect(page.getByRole('region', { name: 'J2の更新状況' })).toContainText('J2の更新履歴を読み込めませんでした');
  await page.goto(`/?data=j2#${search}`);
  await expect(page.locator('.station-card')).toBeVisible();
});

for (const width of [360, 390, 768, 1440]) test(`J2 pages support both themes at ${width}px`, async ({ page }) => {
  test.setTimeout(60_000);
  await page.setViewportSize({ width, height: 1000 });
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  for (const theme of ['light', 'dark'] as const) {
    for (const [name, path] of [['search', search], ['calendar', search.replace('view=list', 'view=calendar')], ['station', `/stations/${station.id}?date=${match.matchDate}`], ['match', `/matches/${match.id}`], ['sources', '/sources'], ['updates', '/updates']]) {
      await page.goto(`/?data=j2#${path}`);
      await page.getByRole('button', { name: theme === 'light' ? 'ライトモード' : 'ダークモード', exact: true }).click();
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), name).toBe(true);
      if (name === 'search' || name === 'updates') await page.screenshot({ path: `../.qa/j2/${name}-${theme}-${width}.png` });
    }
  }
  expect(errors).toEqual([]);
});
