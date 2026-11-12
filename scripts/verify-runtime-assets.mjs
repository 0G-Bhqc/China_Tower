/** Verify required product assets against the frozen source manifest and assets-v1 supplement. */
import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { readFile, stat } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const REQUIRED = {
  yueyang: { lod0: 'assets/yueyang-architectural-lod.glb', lod1: 'assets/yueyang-architectural-lod1.glb', lod2: 'assets/yueyang-architectural-lod2.glb' },
  huanghe: { lod0: 'assets/huanghe-main-tower-highmodel.glb', lod1: 'assets/huanghe-main-tower-lod1.glb', lod2: 'assets/huanghe-main-tower-lod2.glb' },
  tengwang: { lod0: 'assets/tengwang-high-precision/tengwang-master-web.glb', lod1: 'assets/tengwang-main-tower-lod1.glb', lod2: 'assets/tengwang-main-tower-lod2.glb' },
};
// These runtime files are absent from pavilion-assets.manifest.json. Hashes
// correspond to the separately verified assets-v1 bundle (see acceptance record).
const SUPPLEMENT = {
  'assets/tengwang-main-tower-highmodel.glb': '71f1a5dcc9cd421679c16dd5aabb525585cdb4bc2d65046e21ef44a35223f5bd',
  'assets/bird/stork.glb': '60ca9355daaddeab33d93d6856d99c12b7ed086f989bf1a1ba288f7e96e1559b',
  'assets/scene-pack/huanghe-environment.glb': '9d80fe71c825e570948b09b214d507c63af6c2095d9d78c526317a273c763f21',
};

async function digest(file) {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(file)) hash.update(chunk);
  return hash.digest('hex');
}

export async function verifyRuntimeAssets(root, { supplement = SUPPLEMENT } = {}) {
  const base = resolve(root);
  const manifest = JSON.parse(await readFile(resolve(base, 'assets/pavilion-assets.manifest.json'), 'utf8'));
  if (manifest.schemaVersion !== 1 || !Array.isArray(manifest.assets)) throw new Error('Invalid pavilion asset manifest');
  const required = [];
  for (const [id, tiers] of Object.entries(REQUIRED)) {
    const matches = manifest.assets.filter(asset => asset?.id === id);
    if (matches.length !== 1) throw new Error(`Missing or duplicate pavilion manifest: ${id}`);
    for (const [tier, path] of Object.entries(tiers)) {
      const declaration = matches[0]?.runtime?.tiers?.[tier];
      const files = declaration?.files;
      if (declaration?.status !== 'ready' || !Array.isArray(files) || files.length !== 1 || files[0]?.url !== `/${path}`) {
        throw new Error(`Invalid required asset declaration: ${id}/${tier}`);
      }
      const item = files[0];
      if (!Number.isSafeInteger(item.bytes) || item.bytes < 1 || !/^[0-9a-f]{64}$/.test(item.sha256)) {
        throw new Error(`Invalid size or SHA-256 declaration: ${id}/${tier}`);
      }
      required.push({ path, sha256: item.sha256, bytes: item.bytes });
    }
  }
  for (const [path, sha256] of Object.entries(supplement)) {
    if (!/^assets\/(?:[a-z0-9-]+\/)*[a-z0-9-]+\.glb$/.test(path) || !/^[0-9a-f]{64}$/.test(sha256)) {
      throw new Error(`Invalid supplemental asset declaration: ${path}`);
    }
    required.push({ path, sha256 });
  }
  for (const item of required) {
    const full = resolve(base, item.path);
    let info;
    try { info = await stat(full); } catch { throw new Error(`Required runtime asset missing: ${item.path}`); }
    if (!info.isFile() || (item.bytes !== undefined && info.size !== item.bytes)) {
      throw new Error(`Required runtime asset size/type mismatch: ${item.path}`);
    }
    if (await digest(full) !== item.sha256) throw new Error(`Required runtime asset SHA-256 mismatch: ${item.path}`);
  }
  return { checked: required.length, paths: required.map(item => item.path) };
}

const workspace = resolve(dirname(fileURLToPath(import.meta.url)), '..');
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const root = resolve(process.argv[2] ?? resolve(workspace, 'dist'));
  const result = await verifyRuntimeAssets(root);
  console.log(`Required runtime asset verification OK: ${result.checked} files in ${root}`);
}
