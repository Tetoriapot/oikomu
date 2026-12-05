import { expect, test } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';

const archives = ['j1-20261204T170121091Z', 'j2-20261204T170421312Z'].map(name => ({
  league: name.slice(0, 2),
  data: JSON.parse(gunzipSync(readFileSync(new URL('../../../data/history/' + name + '.json.gz', import.meta.url))).toString('utf8')).dataset,
}));
test.beforeEach(async ({ page }) => {
  for (const archive of archives) {
    await page.route('**/data/' + archive.league + '.json*', route => route.fulfill({ contentType: 'text/javascript', body: 'export default ' + JSON.stringify(archive.data) }));
  }
  await page.clock.install({ time: new Date('2026-12-06T00:00:00+09:00') });
});

test('search, calendar, match and saved station display the same walking forecast', async ({ page }) => {
  await page.goto('/#/search?date=2026-12-06&place=station:st-banpaku');
  const result = page.locator('.station-card .match-forecast').first();
  await expect(result).toContainText('16:58ごろ');
  await expect(result).toContainText('16:55〜17:00');
  await expect(result).toContainText('17:13ごろ');
  await expect(result).toContainText('17:10〜17:15');
  await page.getByRole('button', { name: '万博記念公園駅をお気に入りに登録' }).click();
  await page.getByRole('link', { name: '月間', exact: true }).click();
  await expect(result).toContainText('17:13ごろ');
  await page.locator('.station-card .match-title a').first().click();
  for (const width of [1600, 1280, 768, 390]) {
    await page.setViewportSize({ width, height: 900 });
    await expect(page.locator('.match-overview .match-forecast')).toContainText('過去44試合');
    await expect(result).toContainText('17:13ごろ');
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    if (width === 390 || width === 1280) await page.locator('.match-overview').screenshot({ path: '../.qa/forecast/detail-' + width + '.png' });
  }
  await page.goto('/#/favorites?date=2026-12-06');
  await page.reload();
  await expect(result).toContainText('17:13ごろ');
  await page.getByRole('link', { name: '予想の根拠' }).first().click();
  await page.getByText('J1の計算に使った試合と出典（44試合）').click();
  await expect(page.locator('details[open] .record-links')).toHaveCount(44);
  await expect(page.locator('details[open] .record-links').first().getByRole('link', { name: 'スポーツナビの速報 ↗' })).toHaveAttribute('href', /2026120506\/text/);
});

test('J2 covers four-minute and unknown walks, then retires the forecast at kickoff', async ({ page }) => {
  await page.goto('/?data=j2#/matches/j2-2026-27-sendai-shonan?date=2026-12-06');
  await expect(page.locator('.match-overview')).toContainText('15:57ごろ');
  await expect(page.locator('.match-overview')).toContainText('過去16試合');
  await expect(page.locator('.station-card').filter({ hasText: '泉中央駅' })).toContainText('16:01ごろ');
  await expect(page.locator('.station-card').filter({ hasText: '八乙女駅' }).locator('.match-forecast')).toHaveCount(0);
  await page.clock.fastForward(14 * 60 * 60 * 1000);
  await expect(page.locator('.match-forecast')).toHaveCount(0);
});

test('missing forecast data leaves confirmed fixtures and existing windows available', async ({ page }) => {
  await page.route('**/data/forecast-observations.json*', route => route.fulfill({ contentType: 'text/javascript', body: 'export default []' }));
  await page.goto('/?data=j1#/matches/j1-2026-27-gosaka-yokohamafm?date=2026-12-06');
  await expect(page.locator('.match-overview')).toContainText('予想に使う記録を確認できない');
  await expect(page.locator('.window-value.departure').first()).toBeVisible();
  await page.goto('/?data=demo#/search?date=2026-11-07&place=station:st-tobitakyu');
  await expect(page.locator('.window-value.departure').first()).toBeVisible();
  await expect(page.locator('.match-forecast')).toHaveCount(0);
});
