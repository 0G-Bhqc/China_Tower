/** Browser acceptance for real or fixture assets on a running build. */
import { chromium } from 'playwright';
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';

const base = process.env.CHINA_TOWER_BASE_URL ?? 'http://127.0.0.1:5190/';
const output = process.env.CHINA_TOWER_LIFECYCLE_OUT ?? '/tmp/china-tower-lifecycle.json';
const executablePath = process.env.CHINA_TOWER_CHROMIUM_EXECUTABLE;
const cycles = Number(process.env.CHINA_TOWER_CYCLES ?? 10);
if (!Number.isInteger(cycles) || cycles < 1) throw new Error('CHINA_TOWER_CYCLES must be positive');
const url = new URL(base);
for (const [key, value] of Object.entries({ interactive: '1', pavilion: 'yueyang', quality: 'mobile', lod: 'lod2', noadapt: '1', debug: '1' })) {
  url.searchParams.set(key, value);
}
const browser = await chromium.launch({ executablePath, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 1000, height: 750 } });
const errors = [];
page.on('pageerror', error => errors.push(String(error)));
page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
const report = { url: url.toString(), cycles, browserVersion: browser.version(), errors, warmup: [], batches: [], rapidSwitch: null };

async function settle(id) {
  const start = Date.now();
  await page.waitForFunction(expected => {
    const dbg = window.__CHINA_TOWERS_DEBUG__;
    const state = dbg?.diagnostics;
    return dbg?.ready === true && state?.activeId === expected && state.ready;
  }, id, { timeout: 120000 });
  await page.waitForTimeout(300);
  const state = await page.evaluate(() => ({ ...window.__CHINA_TOWERS_DEBUG__.diagnostics, status: document.querySelector('#status')?.textContent ?? '' }));
  if (state.loadError || state.degraded || state.assetState !== 'ready') throw new Error(`${id}: ${JSON.stringify(state)}`);
  return { id, elapsedMs: Date.now() - start, diagnostics: state };
}
async function switchTo(id) {
  await page.locator(`[data-pavilion="${id}"]`).click();
  return settle(id);
}

try {
  await page.goto(url.toString(), { waitUntil: 'domcontentloaded', timeout: 60000 });
  report.warmup.push(await settle('yueyang'));
  report.warmup.push(await switchTo('huanghe'));
  report.warmup.push(await switchTo('tengwang'));
  report.warmup.push(await switchTo('yueyang'));
  for (let batch = 1; batch <= 3; batch++) {
    let final;
    for (let cycle = 0; cycle < cycles; cycle++) {
      await switchTo('huanghe');
      await switchTo('tengwang');
      final = await switchTo('yueyang');
    }
    report.batches.push({ batch, final });
    console.log('batch', batch, JSON.stringify({ geometries: final.diagnostics.memoryGeometries,
      textures: final.diagnostics.memoryTextures, programs: final.diagnostics.programCount }));
  }
  await page.locator('[data-pavilion="huanghe"]').click();
  await page.locator('[data-pavilion="tengwang"]').click();
  await page.locator('[data-pavilion="yueyang"]').click();
  report.rapidSwitch = await settle('yueyang');
  await page.waitForTimeout(1000);
  const latest = await page.evaluate(() => ({ ...window.__CHINA_TOWERS_DEBUG__.diagnostics }));
  if (latest.activeId !== 'yueyang' || latest.degraded) throw new Error('stale request replaced the final pavilion');
  if (errors.length) throw new Error(`Browser errors: ${errors[0]}`);
  const samples = report.batches.map(item => item.final.diagnostics);
  report.memoryTrend = Object.fromEntries(['memoryGeometries', 'memoryTextures', 'programCount'].map(key =>
    [key, { values: samples.map(item => item[key]), strictlyIncreasing: samples[0][key] < samples[1][key] && samples[1][key] < samples[2][key] }]));
  report.ok = !Object.values(report.memoryTrend).some(item => item.strictlyIncreasing);
  if (!report.ok) throw new Error('Resource count increased at every batch checkpoint');
} catch (error) {
  report.ok = false;
  report.failure = String(error);
  await mkdir(dirname(output), { recursive: true });
  await page.screenshot({ path: `${output}.failure.png` }).catch(() => {});
  process.exitCode = 1;
} finally {
  await mkdir(dirname(output), { recursive: true });
  await writeFile(output, `${JSON.stringify(report, null, 2)}\n`);
  await browser.close();
}
