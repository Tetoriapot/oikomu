import { expect, test } from '@playwright/test';
import { decemberSchedule } from '../fixtures/decemberSchedule';

test.beforeEach(async ({ page }) => {
  for (const [mode, data] of Object.entries(decemberSchedule)) {
    await page.route(`**/data/${mode}.json*`, route => route.fulfill({
      contentType: 'text/javascript', body: 'export default ' + JSON.stringify(data),
    }));
  }
});

test('find a team from home without knowing its match dates and open the actual venue stations', async ({ page }) => {
  const errors: string[] = [];
  page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
  await page.setViewportSize({ width: 360, height: 800 });
  await page.goto('/#/search?date=2026-12-31');
  const entry = page.getByRole('link', { name: 'チーム名で探す', exact: true });
  await expect(entry).toBeInViewport();
  await entry.click();
  const field = page.getByLabel('チーム名で絞り込む');
  const teams = page.locator('.team-grid a');
  await expect(teams).toHaveCount(40);
  await field.fill('横浜');
  await expect(teams).toHaveCount(2);
  await field.press('Enter');
  await expect(page).toHaveURL(/#\/teams\?/);
  await field.fill('該当なし');
  await expect(page.getByText('該当するチームがありません')).toBeVisible();
  await page.getByRole('button', { name: 'チーム名の入力を消す' }).click();
  await expect(field).toBeFocused();
  await expect(teams).toHaveCount(40);
  await field.fill('なごや');
  await field.dispatchEvent('keydown', { key: 'Enter', isComposing: true });
  await expect(field).toHaveValue('なごや');
  await field.press('Enter');
  await expect(page.getByRole('heading', { name: '名古屋グランパス' })).toBeFocused();
  const games = page.locator('.team-fixtures li');
  await expect(games).toHaveCount(38);
  await expect(games.first()).toContainText('ホーム');
  await expect(games.first()).toContainText('パロマ瑞穂スタジアム');
  await expect(games.nth(1)).toContainText('アウェイ');
  await page.goBack();
  await expect(field).toHaveValue('なごや');
  await page.goForward();
  await page.reload();
  await games.first().getByRole('link', { name: '当日の駅情報' }).click();
  await expect(page).toHaveURL(/date=2027-02-13&place=club%3Ateam-nagoya&view=list/);
  await expect(page.locator('.result-count')).toBeInViewport();
  await expect(page.locator('.station-card h3')).toHaveText(['瑞穂運動場東駅', '瑞穂運動場西駅', '新瑞橋駅']);
  await page.getByRole('link', { name: '試合日程を見る' }).click();
  await games.nth(1).getByRole('link', { name: '試合詳細' }).click();
  await expect(page.locator('.match-overview')).toContainText('アビスパ福岡 vs 名古屋グランパス');
  await page.getByRole('link', { name: 'チームの試合日程を見る' }).click();
  await page.getByRole('link', { name: '月間カレンダー', exact: true }).click();
  await expect(page.locator('.calendar button.selected')).toHaveAttribute('aria-label', /2027年2月20日/);
  await expect(page.locator('.selection-chip')).toContainText('名古屋グランパス');
  expect(errors).toEqual([]);
});

test('select J2 in the directory and keep candidate dates separate from confirmed matches', async ({ page }) => {
  await page.goto('/#/teams?date=2027-02-26&view=calendar');
  await page.getByRole('link', { name: 'J2', exact: true }).click();
  await expect(page).toHaveURL(/data=j2#\/teams\?/);
  await expect(page.locator('.team-grid a')).toHaveCount(20);
  await page.getByRole('link', { name: 'ＲＢ大宮アルディージャ' }).click();
  const first = page.locator('.team-fixtures li').first();
  await expect(first).toContainText('開催日未定');
  await expect(first.getByRole('link', { name: '当日の駅情報' })).toHaveCount(0);
  await expect(first.locator('.team-candidates a')).toHaveCount(2);
  await first.locator('.team-candidates a').last().click();
  await expect(page).toHaveURL(/date=2027-02-28&place=club%3Ateam-omiya&view=calendar&month=2027-02/);
  await expect(page.locator('.result-count')).toContainText('開催予定 0試合');
  await expect(page.locator('.result-count')).toContainText('開催日未定 1件');
});

test('keep undated and earlier matches accessible after the season and reject unknown teams', async ({ page }) => {
  await page.goto('/?data=j1#/teams/team-kyoto?date=2027-07-01');
  await expect(page.locator('.team-schedule details li').first()).toBeVisible();
  const unknown = page.locator('.team-schedule section').filter({ hasText: '候補日未発表' });
  await expect(unknown.locator('li')).toHaveCount(2);
  await unknown.getByRole('link', { name: '試合詳細' }).first().click();
  await expect(page.locator('.match-overview')).toContainText('開催日未定');
  await page.goto('/?data=j2#/teams/team-kyoto');
  await expect(page.locator('h1')).toHaveText('ページが見つかりません');
  await page.goto('/?data=demo');
  await expect(page.locator('.result-count')).toContainText('3試合');
  await expect(page.getByRole('link', { name: 'チーム' })).toHaveCount(0);
});

for (const width of [360, 390, 768, 1280, 1600]) test(`team navigation and layout at ${width}px`, async ({ page }) => {
  await page.setViewportSize({ width, height: 900 });
  await page.emulateMedia({ colorScheme: width === 390 || width === 1280 ? 'dark' : 'light' });
  await page.goto('/#/search?date=2026-12-31');
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  const nav = page.locator(width < 760 ? '.bottom-nav' : '.header-inner');
  const link = nav.getByRole('link', { name: 'チーム', exact: true });
  await link.click();
  const checkSize = async () => {
    await expect(link).toHaveAttribute('aria-current', 'page');
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  };
  await checkSize();
  await page.getByRole('link', { name: '北海道コンサドーレ札幌' }).click();
  await expect(page.locator('h1')).toHaveText('北海道コンサドーレ札幌');
  await checkSize();
  await page.locator('.team-schedule summary').click();
  await expect(page.locator('.team-schedule details li').last()).toBeVisible();
  await checkSize();
  expect(errors).toEqual([]);
});
