import { chromium } from 'playwright';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { judgeDiagnostics, pavilionUrl } from './shot-judge.mjs';

const OUT = 'docs/screenshots';
mkdirSync(OUT, { recursive: true });

const base = process.env.CHINA_TOWER_BASE_URL
  || process.argv.find((arg) => arg.startsWith('--base='))?.slice('--base='.length)
  || 'http://127.0.0.1:5173';
const mode = process.argv.includes('--missing-assets') ? 'missing-assets' : 'normal';
const PAVILIONS = ['yueyang', 'huanghe', 'tengwang'];

const EDGE = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const browser = await chromium.launch({
  executablePath: process.env.CHINA_TOWER_CHROMIUM_EXECUTABLE
    || (existsSync(EDGE) ? EDGE : undefined),
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--no-sandbox'],
});
const page = await browser.newPage({ viewport: { width: 1600, height: 900 } });
const pageErrors = [];
page.on('pageerror', (error) => pageErrors.push(String(error).slice(0, 300)));
page.on('console', (message) => {
  if (message.type() === 'error') pageErrors.push(message.text().slice(0, 300));
});

let failed = 0;

async function readState() {
  return page.evaluate(() => ({
    ready: window.__CHINA_TOWERS_DEBUG__?.ready === true,
    diag: window.__CHINA_TOWERS_DEBUG__?.diagnostics ?? null,
  }));
}

function arm() {
  pageErrors.length = 0;
}

async function settle(expectedId) {
  let waitFailed = false;
  try {
    await page.waitForFunction((id) => {
      const dbg = window.__CHINA_TOWERS_DEBUG__;
      const diag = dbg?.diagnostics;
      return dbg?.ready === true && diag && diag.activeId === id;
    }, expectedId, { timeout: 120000 });
  } catch {
    waitFailed = true;
  }
  await page.waitForTimeout(500);
  const state = await readState();
  const diag = state.diag ?? {};
  const status = page.locator('#status');
  const visibleStatus = await status.isVisible() ? await status.textContent() : '';
  const judgment = judgeDiagnostics({
    mode,
    ready: state.ready,
    activeId: diag.activeId,
    expectedId,
    loadError: diag.loadError === true,
    degraded: diag.degraded === true,
    failureReason: diag.failureReason,
    pageErrors: mode === 'normal' ? [...pageErrors] : [],
    waitFailed,
    visibleStatus,
  });
  return { judgment, diag, state };
}

async function capture(name, expectedId) {
  const { judgment, diag } = await settle(expectedId);
  const file = `${OUT}/${name}.png`;
  await page.screenshot({ path: file });
  const payload = { name, expectedId, mode, judgment, diag };
  if (!judgment.ok) {
    failed += 1;
    writeFileSync(`${OUT}/${name}.fail.json`, `${JSON.stringify(payload, null, 2)}\n`);
    console.error('fail:', name, judgment.reason);
  } else {
    console.log('ok:', name);
  }
  console.log('  diag:', JSON.stringify(diag));
}

for (const id of PAVILIONS) {
  const url = new URL(pavilionUrl(base, id));
  url.searchParams.set('debug', '1');
  console.log('shot:', id, url.toString());
  arm();
  await page.goto(url.toString(), { waitUntil: 'load', timeout: 60000 });
  await capture(id, id);
}

console.log('rapid switch');
arm();
await page.locator('[data-pavilion="huanghe"]').click();
await page.locator('[data-pavilion="tengwang"]').click();
await page.locator('[data-pavilion="yueyang"]').click();
await capture('rapid-switch-yueyang', 'yueyang');

await browser.close();
if (failed) {
  console.error(`screenshot check failed: ${failed}`);
  process.exit(1);
}
console.log('done');
