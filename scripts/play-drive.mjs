import { chromium, devices } from '@playwright/test';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';

function parseArgs(argv) {
  const a = { url: 'http://127.0.0.1:5190', out: 'artifacts/play', mobile: false };
  for (let i = 0; i < argv.length; i += 1) {
    const v = argv[i];
    if (v === '--url') a.url = argv[++i];
    else if (v === '--out') a.out = argv[++i];
    else if (v === '--mobile') a.mobile = true;
  }
  return a;
}

const errors = [];
const pageErrors = [];

async function attach(page) {
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', (e) => pageErrors.push(String(e)));
}

async function diag(page) {
  return page.evaluate(() => window.__THREE_GAME_DIAGNOSTICS__ ?? null);
}

async function qa(page) {
  return page.evaluate(() => window.__UPRISING_QA__ ?? null);
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  await mkdir(args.out, { recursive: true });
  const browser = await chromium.launch();

  const ctx = args.mobile
    ? await browser.newContext({ ...devices['iPhone 13'] })
    : await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await ctx.newPage();
  await attach(page);

  // ?debug enables the QA hooks used below.
  const url = new URL(args.url);
  url.searchParams.set('debug', '1');
  await page.goto(url.toString(), { waitUntil: 'networkidle' });
  await page.waitForFunction(() => (window.__THREE_GAME_DIAGNOSTICS__?.frame ?? 0) > 5, null, { timeout: 20000 });

  const shots = async (name) => {
    await page.screenshot({ path: path.join(args.out, name), fullPage: false });
  };

  // 1. Intro overlay visible → dismiss
  await shots('01-intro.png');
  await page.click('#overlay-btn');
  await page.waitForTimeout(500);
  await shots('02-play.png');

  // 2. Guards present
  let d = await diag(page);
  const guardCount = d.guards.length;
  const phases = [...new Set(d.guards.map((g) => g.state))];

  // 3. Walk forward to confirm movement
  const before = (await diag(page)).player.position;
  await page.keyboard.down('KeyW');
  await page.waitForTimeout(700);
  await page.keyboard.up('KeyW');
  const after = (await diag(page)).player.position;
  const moved = Math.hypot(after.x - before.x, after.z - before.z);

  // 4. Open 天书 panel and add gold
  const hasQA = await qa(page);
  if (args.mobile) {
    await page.tap('#btn-dev');
  } else {
    await page.keyboard.press('Backquote');
  }
  await page.waitForTimeout(300);
  await shots('03-panel.png');
  const goldBefore = (await diag(page)).gold;
  await page.click('#dev-gold');
  await page.waitForTimeout(300);
  const goldAfter = (await diag(page)).gold;

  // 5. Thunder stuns guards
  await page.click('#dev-thunder');
  await page.waitForTimeout(400);
  d = await diag(page);
  const stunned = d.guards.filter((g) => g.state === 'stunned').length;
  await shots('04-thunder.png');

  // 6. Place an eye at a spot via QA teleport
  const spots = d.eyeSpots;
  const free = spots.find((s) => !s.taken);
  if (free && hasQA) {
    await page.evaluate(([x, z]) => window.__UPRISING_QA__.teleport(x, z), [free.x, free.z]);
    await page.waitForTimeout(400);
    if (args.mobile) await page.tap('#btn-eye');
    else await page.keyboard.press('KeyE');
    await page.waitForTimeout(500);
    await shots('05-eye.png');
  }

  // 7. Grant followers to reach win condition
  if (hasQA) {
    await page.evaluate(() => window.__UPRISING_QA__.grantFollowers(40));
    await page.waitForTimeout(900);
  }
  const finalDiag = await diag(page);
  await shots('06-end.png');

  const summary = {
    url: url.toString(),
    guardCount,
    phases,
    moved: Number(moved.toFixed(2)),
    goldBefore,
    goldAfter,
    goldIncreased: goldAfter > goldBefore,
    stunnedByThunder: stunned,
    eyesPlaced: finalDiag.eyes,
    believers: finalDiag.believers,
    phase: finalDiag.phase,
    consoleErrors: errors,
    pageErrors,
  };

  await writeFile(path.join(args.out, 'report.json'), JSON.stringify(summary, null, 2));
  console.log(JSON.stringify(summary, null, 2));

  await browser.close();
}

main().catch((e) => { console.error(e); process.exit(1); });
