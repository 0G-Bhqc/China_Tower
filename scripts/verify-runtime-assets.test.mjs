import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { verifyRuntimeAssets } from './verify-runtime-assets.mjs';

const paths = {
  yueyang: ['yueyang-architectural-lod.glb', 'yueyang-architectural-lod1.glb', 'yueyang-architectural-lod2.glb'],
  huanghe: ['huanghe-main-tower-highmodel.glb', 'huanghe-main-tower-lod1.glb', 'huanghe-main-tower-lod2.glb'],
  tengwang: ['tengwang-high-precision/tengwang-master-web.glb', 'tengwang-main-tower-lod1.glb', 'tengwang-main-tower-lod2.glb'],
};
const hash = bytes => createHash('sha256').update(bytes).digest('hex');

async function fixture(t) {
  const root = await mkdtemp(join(tmpdir(), 'tower-assets-test-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const assets = [];
  for (const [id, names] of Object.entries(paths)) {
    const tiers = {};
    for (let i = 0; i < names.length; i++) {
      const path = `assets/${names[i]}`, data = Buffer.from(`fixture ${id} ${i}`);
      await mkdir(dirname(join(root, path)), { recursive: true });
      await writeFile(join(root, path), data);
      tiers[`lod${i}`] = { status: 'ready', files: [{ url: `/${path}`, bytes: data.length, sha256: hash(data) }] };
    }
    assets.push({ id, runtime: { tiers } });
  }
  const manifest = { schemaVersion: 1, assets };
  const writeManifest = () => writeFile(join(root, 'assets/pavilion-assets.manifest.json'), JSON.stringify(manifest));
  await writeManifest();
  return { root, manifest, writeManifest };
}

test('checks each required asset and detects same-size content changes', async t => {
  const { root } = await fixture(t);
  const result = await verifyRuntimeAssets(root, { supplement: {} });
  assert.equal(result.checked, 9);
  const path = join(root, 'assets/yueyang-architectural-lod2.glb');
  await writeFile(path, Buffer.from('fixture yueyang 2'.replace('2', '9')));
  await assert.rejects(verifyRuntimeAssets(root, { supplement: {} }), /SHA-256 mismatch.*yueyang/);
});

test('missing required tier fails even when extra GLBs exist', async t => {
  const { root } = await fixture(t);
  await rm(join(root, 'assets/huanghe-main-tower-lod2.glb'));
  for (let i = 0; i < 12; i++) await writeFile(join(root, `assets/decoy-${i}.glb`), 'other');
  await assert.rejects(verifyRuntimeAssets(root, { supplement: {} }), /missing.*huanghe-main-tower-lod2/);
});

test('rejects duplicate or redirected manifest declarations', async t => {
  const { root, manifest, writeManifest } = await fixture(t);
  manifest.assets[0].runtime.tiers.lod0.files[0].url = '/assets/../elsewhere.glb';
  await writeManifest();
  await assert.rejects(verifyRuntimeAssets(root, { supplement: {} }), /Invalid required asset declaration/);
  manifest.assets.push(manifest.assets[0]);
  await writeManifest();
  await assert.rejects(verifyRuntimeAssets(root, { supplement: {} }), /duplicate pavilion manifest/);
});

test('requires the supplementary runtime files too', async t => {
  const { root } = await fixture(t);
  const path = 'assets/bird/stork.glb', data = Buffer.from('bird fixture');
  await mkdir(dirname(join(root, path)), { recursive: true });
  await writeFile(join(root, path), data);
  assert.equal((await verifyRuntimeAssets(root, { supplement: { [path]: hash(data) } })).checked, 10);
  await rm(join(root, path));
  await assert.rejects(verifyRuntimeAssets(root, { supplement: { [path]: hash(data) } }), /missing.*stork/);
});
