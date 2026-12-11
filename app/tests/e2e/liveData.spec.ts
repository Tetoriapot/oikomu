import { expect, test } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { validateDataset } from '../../src/data/validate';
import { J1_SEASON_SCHEDULE } from '../../src/data/seasonSchedule';
import { referenceData } from '../fixtures/j1-reference';

const current = validateDataset(JSON.parse(readFileSync(new URL('../../../data/j1.json', import.meta.url), 'utf8')));

test('a match without a date is available outside the selected day and calendar', async ({ page }) => {
  const data = structuredClone(referenceData);
  const id = 'j1-2026-27-kashiwa-machida';
  const match = data.matches.find(m => m.id === id)!;
  const oldDate = match.matchDate!;
  data.matches[data.matches.indexOf(match)] = { ...match, status: 'date_tbd', matchDate: null, kickoffLocalTime: null,
    candidateDates: [], conditionalDates: [], history: [], note: '開催日は未定です。' };
  data.sources.find(s => s.id === match.sourceId)!.url = J1_SEASON_SCHEDULE;
  validateDataset(data);
  await page.route('**/data/j1.json*', route => route.fulfill({ contentType: 'text/javascript', body: `export default ${JSON.stringify(data)}` }));
  for (const width of [360, 768, 1440]) {
    await page.setViewportSize({ width, height: 950 });
    await page.goto(`/?data=j1#/search?date=${oldDate}&place=all&view=calendar`);
    const summary = page.getByText('開催日未定の試合（候補日未発表）1件', { exact: true });
    await summary.click();
    const link = page.getByRole('link', { name: /柏レイソル vs ＦＣ町田ゼルビア\s*の詳細/ });
    await expect(page.getByRole('region', { name: '選択日の詳細' }).getByRole('link', { name: /柏レイソル vs/ })).toHaveCount(0);
    await link.click();
    await expect(page.locator('.match-overview')).toContainText('開催日未定');
    await expect(page.locator('.match-overview')).not.toContainText('候補：');
    await expect(page.getByRole('link', { name: 'この試合の公式日程・最新情報 ↗' })).toHaveAttribute('href', J1_SEASON_SCHEDULE);
    await expect(page.locator('.window-value')).toHaveCount(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  }
});

test('latest collected data loads without replacing it with regression fixtures', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto('/?data=j1');
  await expect(page.getByRole('heading', { level: 1, name: '日付と駅から試合を探す' })).toBeVisible();
  await expect(page.locator('.real-banner')).toContainText('J1公式日程');
  await expect(page.locator('.coverage-label')).toContainText(`${current.teams.length}クラブ・${current.stadiums.length}会場・${current.stations.length}駅`);
  const match = current.matches.find(item => item.status === 'scheduled') ?? current.matches[0];
  await page.goto(`/?data=j1#/matches/${match.id}?date=${match.matchDate}`);
  await expect(page.getByRole('heading', { name: 'J1の試合詳細' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'この試合の公式日程・最新情報 ↗' })).toBeVisible();
  expect(errors).toEqual([]);
});
