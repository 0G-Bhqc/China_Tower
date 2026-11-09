import assert from 'node:assert/strict';
import { judgeDiagnostics, pavilionUrl } from './shot-judge.mjs';

const root = pavilionUrl('http://127.0.0.1:5173', 'huanghe');
assert.equal(root, 'http://127.0.0.1:5173/?interactive=1&pavilion=huanghe');

const nested = pavilionUrl('http://127.0.0.1:4173/towers', 'tengwang');
assert.equal(nested, 'http://127.0.0.1:4173/towers/?interactive=1&pavilion=tengwang');

assert.equal(judgeDiagnostics({
  ready: true, activeId: 'yueyang', expectedId: 'yueyang',
}).ok, true);

assert.equal(judgeDiagnostics({
  ready: false, activeId: 'yueyang', expectedId: 'yueyang', waitFailed: true,
}).ok, false);

assert.equal(judgeDiagnostics({
  mode: 'missing-assets',
  ready: true,
  activeId: 'huanghe',
  expectedId: 'huanghe',
  loadError: true,
  degraded: true,
  failureReason: 'asset-load-failed',
}).ok, true);

assert.equal(judgeDiagnostics({
  mode: 'missing-assets',
  ready: true,
  activeId: 'huanghe',
  expectedId: 'huanghe',
  loadError: false,
  degraded: false,
}).ok, false);

assert.equal(judgeDiagnostics({
  ready: true,
  activeId: 'yueyang',
  expectedId: 'yueyang',
  pageErrors: ['navigation boom'],
}).ok, false);

assert.equal(judgeDiagnostics({
  mode: 'missing-assets',
  ready: true,
  activeId: 'huanghe',
  expectedId: 'huanghe',
  loadError: true,
  degraded: true,
  failureReason: 'asset-load-failed',
  visibleStatus: '高模资产缺失 · 已降级显示',
}).ok, true);

assert.equal(judgeDiagnostics({
  mode: 'missing-assets',
  ready: true,
  activeId: 'huanghe',
  expectedId: 'huanghe',
  loadError: true,
  degraded: true,
  failureReason: 'asset-load-failed',
  visibleStatus: '仍在加载',
}).ok, false);

console.log('shot-judge ok');
