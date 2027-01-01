/** Browser regressions with a tiny generated GLB, no proprietary assets or network. */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { createServer } from 'vite';

function tinyGlb() {
  const positions = new Float32Array([-1, 0, -1, 1, 0, -1, 0, 2, 0, 0, 0, 1]);
  const indices = new Uint16Array([0, 1, 2, 1, 3, 2, 3, 0, 2, 0, 3, 1]);
  const bin = Buffer.concat([Buffer.from(positions.buffer), Buffer.from(indices.buffer)]);
  const doc = { asset: { version: '2.0' }, scene: 0, scenes: [{ nodes: [0] }],
    nodes: [{ mesh: 0 }], meshes: [{ primitives: [{ attributes: { POSITION: 0 }, indices: 1 }] }],
    buffers: [{ byteLength: bin.length }],
    bufferViews: [{ buffer: 0, byteOffset: 0, byteLength: positions.byteLength, target: 34962 },
      { buffer: 0, byteOffset: positions.byteLength, byteLength: indices.byteLength, target: 34963 }],
    accessors: [{ bufferView: 0, componentType: 5126, count: 4, type: 'VEC3', min: [-1, 0, -1], max: [1, 2, 1] },
      { bufferView: 1, componentType: 5123, count: 12, type: 'SCALAR' }] };
  const raw = Buffer.from(JSON.stringify(doc)), size = (raw.length + 3) & ~3;
  const json = Buffer.alloc(size, 0x20); raw.copy(json);
  const header = Buffer.alloc(12), jsonHead = Buffer.alloc(8), binHead = Buffer.alloc(8);
  header.write('glTF'); header.writeUInt32LE(2, 4); header.writeUInt32LE(12 + 8 + size + 8 + bin.length, 8);
  jsonHead.writeUInt32LE(size); jsonHead.write('JSON', 4);
  binHead.writeUInt32LE(bin.length); binHead.write('BIN\0', 4);
  return Buffer.concat([header, jsonHead, json, binHead, bin]);
}
const fixture = tinyGlb();
let server, browser, base;
before(async () => {
  server = await createServer({ configFile: false, server: { host: '127.0.0.1', port: 0, strictPort: false }, logLevel: 'error' });
  await server.listen();
  base = `http://127.0.0.1:${server.httpServer.address().port}/?interactive=1&pavilion=yueyang&quality=mobile&lod=lod2&noadapt=1&debug=1`;
  browser = await chromium.launch({ executablePath: process.env.CHINA_TOWER_CHROMIUM_EXECUTABLE,
    args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
});
after(async () => { await browser?.close(); await server?.close(); });

async function setup(t, handler, targetUrl = base) {
  const page = await browser.newPage({ viewport: { width: 1000, height: 750 } });
  t.after(() => page.close());
  const pageErrors = [];
  page.on('pageerror', error => pageErrors.push(String(error)));
  await page.route('**/*.glb', route => handler(route, new URL(route.request().url()).pathname));
  await page.goto(targetUrl, { waitUntil: 'domcontentloaded', timeout: 30000 });
  return { page, pageErrors };
}
const ok = route => route.fulfill({ status: 200, contentType: 'model/gltf-binary', body: fixture });
async function settled(page, id, state = 'ready') {
  await page.waitForFunction(({ id, state }) => {
    const dbg = window.__CHINA_TOWERS_DEBUG__;
    const s = dbg?.diagnostics;
    return dbg?.ready === true && s?.activeId === id && s.ready && s.assetState === state;
  }, { id, state }, { timeout: 30000 });
  return page.evaluate(() => ({ ...window.__CHINA_TOWERS_DEBUG__.diagnostics }));
}

test('fixture assets load all three towers', { timeout: 90000 }, async t => {
  const { page, pageErrors } = await setup(t, ok);
  assert.equal((await settled(page, 'yueyang')).loadError, false);
  await page.locator('[data-pavilion="huanghe"]').click();
  assert.equal((await settled(page, 'huanghe')).loadError, false);
  await page.locator('[data-pavilion="tengwang"]').click();
  assert.equal((await settled(page, 'tengwang')).loadError, false);
  assert.deepEqual(pageErrors, []);
});

test('missing preferred tier falls back to the next LOD', { timeout: 60000 }, async t => {
  const requests = [];
  const { page } = await setup(t, (route, path) => {
    requests.push(path);
    return path.endsWith('/yueyang-architectural-lod2.glb') ? route.fulfill({ status: 404, body: 'missing' }) : ok(route);
  });
  const state = await settled(page, 'yueyang');
  assert.equal(state.runtimeLod, 'lod1');
  assert.ok(requests.some(path => path.endsWith('/yueyang-architectural-lod1.glb')));
});

test('invalid GLB falls back and all failed tiers show degraded state', { timeout: 60000 }, async t => {
  const { page } = await setup(t, (route, path) => {
    if (path.endsWith('/yueyang-architectural-lod2.glb')) return route.fulfill({ status: 200, body: 'not a GLB' });
    if (path.includes('/yueyang-architectural-')) return route.fulfill({ status: 503, body: 'unavailable' });
    return ok(route);
  });
  const state = await settled(page, 'yueyang', 'degraded');
  assert.equal(state.loadError, true);
  assert.equal(state.failureReason, 'asset-fetch-or-parse-failed');
});

test('aborted delayed request cannot replace the latest tower', { timeout: 60000 }, async t => {
  let release, signalRequest;
  const hold = new Promise(resolve => { release = resolve; });
  const requested = new Promise(resolve => { signalRequest = resolve; });
  t.after(() => release());
  const { page, pageErrors } = await setup(t, async (route, path) => {
    if (path.endsWith('/huanghe-main-tower-lod2.glb')) {
      signalRequest();
      await hold;
      await ok(route).catch(() => {}); // browser may already have aborted the request
      return;
    }
    await ok(route);
  });
  await settled(page, 'yueyang');
  await page.locator('[data-pavilion="huanghe"]').click();
  await requested;
  const loading = await page.evaluate(() => ({ ready: window.__CHINA_TOWERS_DEBUG__.ready, ...window.__CHINA_TOWERS_DEBUG__.diagnostics }));
  assert.equal(loading.activeId, 'huanghe');
  assert.equal(loading.ready, false);
  // The loading overlay intercepts pointer input; the existing numeric
  // shortcut remains available and can cancel the outstanding selection.
  await page.keyboard.press('1');
  await settled(page, 'yueyang');
  release();
  await page.waitForTimeout(500);
  const state = await settled(page, 'yueyang');
  assert.equal(state.degraded, false);
  assert.deepEqual(pageErrors, []);
});

test('debug globals are hidden without debug=1 and frozen with debug=1', { timeout: 60000 }, async t => {
  const cleanUrl = base.replace('&debug=1', '');
  const { page: cleanPage, pageErrors: cleanErrors } = await setup(t, ok, cleanUrl);
  await cleanPage.waitForFunction(() => document.getElementById('loader')?.hidden === true, null, { timeout: 30000 });
  const cleanGlobals = await cleanPage.evaluate(() => ({
    debugSurface: window.__CHINA_TOWERS_DEBUG__,
    chinaTowerKeys: Object.keys(window).filter(k => k.includes('CHINA_TOWERS')),
  }));
  assert.equal(cleanGlobals.debugSurface, undefined);
  assert.deepEqual(cleanGlobals.chinaTowerKeys, []);
  assert.deepEqual(cleanErrors, []);
  // Close the first WebGL page before opening the second to avoid starving SwiftShader on CI.
  await cleanPage.close();

  const { page: debugPage, pageErrors: debugErrors } = await setup(t, ok, base);
  const state = await settled(debugPage, 'yueyang');
  assert.equal(state.ready, true);
  const info = await debugPage.evaluate(() => ({
    frozen: Object.isFrozen(window.__CHINA_TOWERS_DEBUG__),
    diagFrozen: Object.isFrozen(window.__CHINA_TOWERS_DEBUG__.diagnostics),
    ready: window.__CHINA_TOWERS_DEBUG__.ready,
    chinaTowerKeys: Object.keys(window).filter(k => k.includes('CHINA_TOWERS')),
  }));
  assert.equal(info.frozen, true);
  assert.equal(info.diagFrozen, true);
  assert.equal(info.ready, true);
  assert.deepEqual(info.chinaTowerKeys, ['__CHINA_TOWERS_DEBUG__']);
  assert.deepEqual(debugErrors, []);
});
