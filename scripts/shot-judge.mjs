/** 截图验收的判定与地址。正常、失败、预期降级三种结果分开。 */

export function pavilionUrl(base, id) {
  const withSlash = base.endsWith('/') ? base : `${base}/`;
  const url = new URL(withSlash);
  url.searchParams.set('interactive', '1');
  url.searchParams.set('pavilion', id);
  return url.toString();
}

export function judgeDiagnostics({
  mode = 'normal',
  ready,
  activeId,
  expectedId,
  loadError = false,
  degraded = false,
  failureReason = null,
  pageErrors = [],
  waitFailed = false,
  visibleStatus = null,
}) {
  const statusText = visibleStatus == null ? null : String(visibleStatus);
  if (mode === 'missing-assets') {
    if (waitFailed) return { ok: false, reason: '等待降级状态超时' };
    const shown = loadError === true && degraded === true && Boolean(failureReason);
    const visible = statusText == null || statusText.includes('已降级显示');
    if (ready === true && activeId === expectedId && shown && visible) return { ok: true, reason: '' };
    if (shown && statusText != null && !visible) return { ok: false, reason: '页面没有显示降级提示' };
    return { ok: false, reason: '未出现预期的缺资产降级和提示' };
  }
  if (waitFailed) return { ok: false, reason: '等待场景就绪超时' };
  if (pageErrors.length) return { ok: false, reason: `未预期的页面错误: ${pageErrors[0]}` };
  if (ready !== true) return { ok: false, reason: 'ready 不为真' };
  if (activeId !== expectedId) return { ok: false, reason: `activeId ${activeId} 不是 ${expectedId}` };
  if (loadError || degraded) return { ok: false, reason: '诊断显示 loadError 或 degraded' };
  if (statusText != null && !statusText.includes('高模就绪')) {
    return { ok: false, reason: '页面没有显示就绪提示' };
  }
  return { ok: true, reason: '' };
}
