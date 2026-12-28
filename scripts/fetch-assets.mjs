// 一键拉取运行时资产: pnpm assets
// 从 GitHub Release 下载 asset-pack-v1.zip, 校验 SHA-256 后解到 public/assets/。
// 用法: node scripts/fetch-assets.mjs [--force]
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { verifyRuntimeAssets } from './verify-runtime-assets.mjs';

const ROOT = resolve(import.meta.dirname, '..');
const REPO = '0G-Bhqc/China_Tower';
const TAG = 'assets-v1';
const ZIP = 'asset-pack-v1.zip';
const MARKER = join(ROOT, 'public', 'assets', '.asset-pack-v1.ok');

if (existsSync(MARKER) && !process.argv.includes('--force')) {
  await verifyRuntimeAssets(join(ROOT, 'public'));
  console.log('资产已就绪 (public/assets/.asset-pack-v1.ok 存在), 加 --force 可重拉。');
  process.exit(0);
}

const base = `https://github.com/${REPO}/releases/download/${TAG}`;
const work = join(tmpdir(), 'china-tower-asset-pack');
mkdirSync(work, { recursive: true });
const zipPath = join(work, ZIP);

console.log(`下载 ${base}/${ZIP} ...`);
execFileSync('curl', ['-L', '--fail', '--retry', '3', '-o', zipPath, `${base}/${ZIP}`], { stdio: 'inherit' });

console.log('校验 SHA-256 ...');
const sumPath = join(work, ZIP + '.sha256');
execFileSync('curl', ['-L', '--fail', '-o', sumPath, `${base}/${ZIP}.sha256`], { stdio: 'inherit' });
const expected = readFileSync(sumPath, 'utf8').split(/\s+/)[0];
const actual = createHash('sha256').update(readFileSync(zipPath)).digest('hex');
if (expected !== actual) throw new Error(`校验失败: 期望 ${expected}, 实际 ${actual}`);
console.log('校验通过, 解压到 public/assets/ ...');

// Windows bsdtar 把路径里的 `C:` 当远程主机名（且系统临时目录与仓库常跨盘，
// relative() 拿不到相对路径），先把包拷进 public/ 再用纯相对文件名解压。
// 兼容实际为 tar 归档或 zip 归档的发布包（按文件头魔数自动识别）。
const publicDir = join(ROOT, 'public');
const localZip = join(publicDir, ZIP);
copyFileSync(zipPath, localZip);
const head = readFileSync(localZip).subarray(0, 2);
const isZipMagic = head[0] === 0x50 && head[1] === 0x4b; // 'PK'
if (isZipMagic && process.platform !== 'win32') {
  execFileSync('unzip', ['-oq', ZIP], { cwd: publicDir });
} else {
  execFileSync('tar', ['-xf', ZIP], { cwd: publicDir });
}
rmSync(localZip, { force: true });
await verifyRuntimeAssets(publicDir);
writeFileSync(MARKER, `${TAG} ${actual}\n`);
rmSync(work, { recursive: true, force: true });
console.log('资产就绪, 可以 pnpm dev 了。');
