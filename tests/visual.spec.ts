import { expect, test } from '@playwright/test';
import { PNG } from 'pngjs';
import type { Page } from '@playwright/test';

type Diag = {
  frame: number;
  phase: string;
  believers: number;
  eyes: number;
  guards: Array<{ state: string; dead: boolean }>;
  player: { position: { x: number; z: number } };
};

async function readDiag(page: Page): Promise<Diag> {
  return page.evaluate(() => window.__THREE_GAME_DIAGNOSTICS__ as Diag);
}

async function nonBlank(page: Page): Promise<boolean> {
  const buf = await page.locator('#game-canvas').screenshot();
  const png = PNG.sync.read(buf);
  const seen = new Set<string>();
  for (let i = 0; i < png.data.length; i += 4 * 97) {
    const a = png.data[i + 3];
    if (a > 8) seen.add(`${png.data[i] >> 4},${png.data[i + 1] >> 4},${png.data[i + 2] >> 4}`);
    if (seen.size > 12) return true;
  }
  return seen.size > 3;
}

test('renders a living stealth city and runs the core loop', async ({ page }) => {
  const consoleErrors: string[] = [];
  const pageErrors: string[] = [];
  page.on('console', (m) => { if (m.type() === 'error') consoleErrors.push(m.text()); });
  page.on('pageerror', (e) => pageErrors.push(String(e)));

  await page.goto('/?debug=1');
  await expect(page.locator('#overlay-title')).toBeVisible();
  await expect(page).toHaveTitle(/苍天已死/);

  await page.click('#overlay-btn');
  await page.waitForFunction(() => (window.__THREE_GAME_DIAGNOSTICS__?.frame ?? 0) > 20);

  expect(await nonBlank(page)).toBe(true);

  // Guards are patrolling the city.
  const d1 = await readDiag(page);
  expect(d1.guards.length).toBeGreaterThanOrEqual(6);
  expect(d1.phase).toBe('playing');

  // Player moves with W.
  const before = (await readDiag(page)).player.position;
  await page.keyboard.down('KeyW');
  await page.waitForTimeout(600);
  await page.keyboard.up('KeyW');
  const after = (await readDiag(page)).player.position;
  const moved = Math.hypot(after.x - before.x, after.z - before.z);
  expect(moved).toBeGreaterThan(0.5);

  // 天书 panel: gold increases.
  await page.keyboard.press('Backquote');
  await page.click('#dev-gold');
  await page.waitForTimeout(200);
  const dGold = await page.evaluate(() => window.__THREE_GAME_DIAGNOSTICS__?.gold ?? 0);
  expect(dGold).toBeGreaterThan(260);

  // Place an eye at a free spot via QA teleport, then E.
  const placed = await page.evaluate(() => {
    const qa = window.__UPRISING_QA__;
    const d = window.__THREE_GAME_DIAGNOSTICS__;
    if (!qa || !d) return false;
    const spot = d.eyeSpots.find((s) => !s.taken);
    if (!spot) return false;
    qa.teleport(spot.x, spot.z);
    return true;
  });
  expect(placed).toBe(true);
  await page.waitForTimeout(400);
  await page.keyboard.press('KeyE');
  await page.waitForTimeout(500);
  expect((await readDiag(page)).eyes).toBe(1);

  // Win condition.
  await page.evaluate(() => window.__UPRISING_QA__?.grantFollowers(40));
  await page.waitForTimeout(600);
  const dWin = await readDiag(page);
  expect(dWin.phase).toBe('won');
  await expect(page.locator('#overlay-title')).toContainText('大业已成');

  expect(pageErrors).toEqual([]);
  expect(consoleErrors).toEqual([]);
});

test('mobile viewport shows touch controls and renders', async ({ page }) => {
  test.skip(!/mobile/i.test(test.info().project.name), 'mobile-only');
  await page.goto('/?debug=1');
  await page.click('#overlay-btn');
  await page.waitForFunction(() => (window.__THREE_GAME_DIAGNOSTICS__?.frame ?? 0) > 20);
  await expect(page.locator('#touch-stick')).toBeVisible();
  await expect(page.locator('#btn-assassinate')).toBeVisible();
  expect(await nonBlank(page)).toBe(true);

  // Dev panel via touch button.
  await page.tap('#btn-dev');
  await expect(page.locator('#dev-panel')).toHaveClass(/open/);
  await page.tap('#dev-thunder');
  await page.waitForTimeout(300);
  const stunned = (await readDiag(page)).guards.filter((g) => g.state === 'stunned').length;
  expect(stunned).toBeGreaterThan(0);
});
