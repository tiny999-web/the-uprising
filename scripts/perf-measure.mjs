import { chromium } from '@playwright/test';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';

const url = process.argv[2] || 'http://127.0.0.1:4190';
const out = 'artifacts/perf';

async function measure(browser, cfg) {
  const ctx = await browser.newContext({
    viewport: { width: cfg.w, height: cfg.h },
    deviceScaleFactor: cfg.dsf,
  });
  const page = await ctx.newPage();
  const u = new URL(url);
  u.searchParams.set('debug', '1');
  await page.goto(u.toString(), { waitUntil: 'networkidle' });
  await page.waitForFunction(() => (window.__THREE_GAME_DIAGNOSTICS__?.frame ?? 0) > 5, null, { timeout: 30000 });
  await page.click('#overlay-btn');
  // Let the player walk into the city so guards/eyes are active.
  await page.keyboard.down('KeyW');
  await page.waitForTimeout(1200);
  await page.keyboard.up('KeyW');
  await page.waitForTimeout(800);

  const scene = await page.evaluate(() => window.__UPRISING_MEASURE__?.());
  const fps = await page.evaluate(() => new Promise((resolve) => {
    let n = 0;
    const t0 = performance.now();
    const tick = () => {
      n += 1;
      if (performance.now() - t0 < 3000) requestAnimationFrame(tick);
      else resolve({ fps: n / ((performance.now() - t0) / 1000), frames: n });
    };
    requestAnimationFrame(tick);
  }));
  const canvas = await page.evaluate(() => {
    const c = document.querySelector('canvas');
    return { width: c.width, height: c.height };
  });
  await ctx.close();
  return { config: cfg.name, fps, scene, canvas };
}

async function main() {
  await mkdir(out, { recursive: true });
  const browser = await chromium.launch();
  const results = [];
  results.push(await measure(browser, { name: 'desktop', w: 1440, h: 900, dsf: 1 }));
  results.push(await measure(browser, { name: 'mobile', w: 390, h: 844, dsf: 2 }));
  await browser.close();
  await writeFile(path.join(out, 'perf.json'), JSON.stringify(results, null, 2));
  console.log(JSON.stringify(results, null, 2));
}

main().catch((e) => { console.error(e); process.exit(1); });
