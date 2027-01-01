import type { PavilionId, PavilionSpec } from '../createPavilionGalleryModel';
import { getSceneSpec, type SceneCue } from '../runtime/sceneCatalog';

export const STATUS_IDLE = '高模就绪 · 拖拽检视';
const SEAL_TEXT: Record<string, string> = { yueyang: '岳陽', huanghe: '黃鶴', tengwang: '滕王' };
const READING_AUTOHIDE_MS = 10000;

export type HudHandlers = {
  onSelectPavilion: (id: PavilionId) => void;
  onToggleExplode: () => void;
  onToggleLowAngle: () => void;
  onTogglePoetry: () => void;
  onClosePoetry: () => void;
  onReset: () => void;
  onFlyToCue: (cue: SceneCue) => void;
  getActiveId: () => PavilionId;
  getCanvas: () => HTMLCanvasElement;
};

export type HudController = {
  showBootError: (message: string, detail?: unknown) => void;
  setLoaderVisible: (visible: boolean) => void;
  setLoaderProgress: (ratio: number, statusText?: string) => void;
  revealDeferredShell: () => void;
  setStatus: (text: string) => void;
  setExplodeState: (exploded: boolean) => void;
  setLowAngleState: (enabled: boolean) => void;
  updateCopy: (spec: PavilionSpec) => void;
  buildCueButtons: (id: PavilionId, activeCueId: string | null) => void;
  markActiveCueButton: (activeCueId: string | null) => void;
  showSceneReading: (cue: SceneCue) => void;
  hideSceneReading: () => void;
  bindControls: (handlers: HudHandlers) => void;
};

function brushHash(i: number, k: number): number {
  const s = Math.sin(i * 127.1 + k * 311.7) * 43758.5453;
  return s - Math.floor(s);
}

function paintBrush(ratio: number): void {
  const brushCanvas = document.getElementById('loader-brush') as HTMLCanvasElement | null;
  const ctx = brushCanvas?.getContext('2d');
  if (!brushCanvas || !ctx) return;
  const width = brushCanvas.width;
  const height = brushCanvas.height;
  const cy = height / 2;
  ctx.clearRect(0, 0, width, height);
  ctx.fillStyle = 'rgba(55,45,36,.13)';
  ctx.fillRect(10, cy - 1.5, width - 20, 3);
  const r = Math.max(0, Math.min(1, ratio || 0));
  if (r <= 0.003) return;
  const x0 = 16;
  const x1 = 16 + (width - 32) * r;
  ctx.fillStyle = '#241b12';
  ctx.beginPath();
  ctx.arc(x0, cy, 8, 0, Math.PI * 2);
  ctx.fill();
  let i = 0;
  for (let x = x0 + 4; x <= x1; x += 4, i += 1) {
    const t = (x - x0) / Math.max(1, x1 - x0);
    const belly = 4 + 4.5 * Math.sin(Math.PI * Math.min(1, t * 1.12));
    const taper = t > 0.9 ? 1 - (t - 0.9) / 0.1 : 1;
    const hw = Math.max(1.2, belly * (0.35 + 0.65 * taper));
    const edge = Math.ceil(hw);
    for (let k = -edge; k <= edge; k += 1) {
      const h = brushHash(i, k + 40);
      if (h < 0.1 + t * 0.12) continue;
      const core = Math.abs(k) < hw * 0.45;
      ctx.fillStyle = core
        ? 'rgba(36,27,18,.95)'
        : `rgba(54,42,28,${(0.45 + h * 0.4).toFixed(2)})`;
      ctx.fillRect(x, cy + k * 1.6 - 0.8, 4.4, 1.7);
    }
  }
}

export function createHud(pavilions: PavilionSpec[]): HudController {
  const title = document.querySelector<HTMLElement>('#tower-title');
  const seal = document.querySelector<HTMLElement>('#tower-seal');
  const english = document.querySelector<HTMLElement>('#tower-english');
  const location = document.querySelector<HTMLElement>('#tower-location');
  const description = document.querySelector<HTMLElement>('#tower-description');
  const status = document.querySelector<HTMLElement>('#status');
  const cards = [...document.querySelectorAll<HTMLButtonElement>('[data-pavilion]')];
  const explodeButton = document.querySelector<HTMLButtonElement>('#explode');
  const lowAngleButton = document.querySelector<HTMLButtonElement>('#low-angle');
  const resetButton = document.querySelector<HTMLButtonElement>('#reset-view');
  const diagnosticButton = document.querySelector<HTMLButtonElement>('#toggle-debug-screenshot');
  const cueButtonsContainer = document.querySelector<HTMLElement>('#scene-cue-buttons');
  const readingPanel = document.querySelector<HTMLElement>('#scene-reading');
  const readingTitle = document.querySelector<HTMLElement>('#reading-title');
  const readingLine = document.querySelector<HTMLElement>('#reading-line');
  const readingShot = document.querySelector<HTMLElement>('#reading-shot');
  const readingObservation = document.querySelector<HTMLElement>('#reading-observation');

  let readingTimer: number | null = null;
  let activeHandlers: HudHandlers | null = null;

  const setStatus = (text: string): void => {
    if (status) status.textContent = text;
  };

  const showBootError = (message: string, detail?: unknown): void => {
    const loaderStatus = document.getElementById('loader-status');
    if (loaderStatus) loaderStatus.textContent = message;
    console.error('[boot]', message, detail ?? '');
  };

  const setLoaderVisible = (visible: boolean): void => {
    const loader = document.getElementById('loader');
    if (!loader) return;
    loader.hidden = !visible;
    loader.setAttribute('aria-hidden', String(!visible));
  };

  const setLoaderProgress = (ratio: number, statusText?: string): void => {
    paintBrush(ratio);
    const loaderStatus = document.getElementById('loader-status');
    if (loaderStatus && statusText) loaderStatus.textContent = statusText;
  };

  const revealDeferredShell = (): void => {
    requestAnimationFrame(() => {
      document.querySelector('[data-shell-deferred]')?.removeAttribute('style');
      document.querySelector('[data-panel-deferred]')?.removeAttribute('style');
    });
  };

  const setExplodeState = (exploded: boolean): void => {
    if (explodeButton) explodeButton.innerHTML = exploded ? '收拢构件 <kbd>E</kbd>' : '展开构件 <kbd>E</kbd>';
    explodeButton?.setAttribute('aria-pressed', String(exploded));
  };

  const setLowAngleState = (enabled: boolean): void => {
    lowAngleButton?.setAttribute('aria-pressed', String(enabled));
    if (lowAngleButton) lowAngleButton.innerHTML = enabled ? '退出仰视 <kbd>V</kbd>' : '仰视建筑 <kbd>V</kbd>';
  };

  const updateCopy = (spec: PavilionSpec): void => {
    document.documentElement.style.setProperty('--accent', spec.accent);
    if (title) title.textContent = spec.nameCN;
    if (seal) seal.textContent = SEAL_TEXT[spec.id] ?? spec.nameCN;
    if (english) english.textContent = spec.nameEN;
    if (location) location.textContent = `${spec.location} · ${spec.era}`;
    if (description) description.textContent = spec.description;
    cards.forEach((card) => {
      const active = card.dataset.pavilion === spec.id;
      card.classList.toggle('is-active', active);
      card.setAttribute('aria-pressed', String(active));
    });
  };

  const hideSceneReading = (): void => {
    readingPanel?.classList.remove('is-visible');
    if (readingTimer !== null) {
      window.clearTimeout(readingTimer);
      readingTimer = null;
    }
  };

  const armReadingAutohide = (ms = READING_AUTOHIDE_MS): void => {
    if (readingTimer !== null) window.clearTimeout(readingTimer);
    readingTimer = window.setTimeout(hideSceneReading, ms);
  };

  const showSceneReading = (cue: SceneCue): void => {
    if (!readingPanel || !readingTitle || !readingLine || !readingObservation) return;
    readingTitle.textContent = cue.title;
    readingLine.textContent = `「${cue.line}」`;
    if (readingShot) {
      readingShot.textContent = cue.shot ? `◈ 运镜 · ${cue.shot}` : '';
      readingShot.hidden = !cue.shot;
    }
    readingObservation.textContent = cue.observation;
    readingPanel.classList.add('is-visible');
    armReadingAutohide(14000);
  };

  const markActiveCueButton = (activeCueId: string | null): void => {
    if (!cueButtonsContainer) return;
    for (const btn of cueButtonsContainer.querySelectorAll<HTMLButtonElement>('button[data-cue]')) {
      const on = btn.dataset.cue === activeCueId;
      btn.classList.toggle('is-active', on);
      btn.setAttribute('aria-pressed', String(on));
    }
  };

  const buildCueButtons = (id: PavilionId, activeCueId: string | null): void => {
    if (!cueButtonsContainer) return;
    cueButtonsContainer.innerHTML = '';
    const cues = getSceneSpec(id).cues;
    cues.forEach((cue, index) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.dataset.cue = cue.id;
      const numeral = ['壹', '贰', '叁'][index] ?? String(index + 1);
      button.innerHTML = `<i>${numeral} · ${cue.title}</i><span>${cue.line}</span>`;
      button.setAttribute('aria-label', `诗境机位${numeral} · ${cue.title} · ${cue.line} · ${cue.shot ?? ''}`);
      button.title = cue.shot ? `${cue.line} —— ${cue.shot}` : cue.line;
      button.addEventListener('click', () => activeHandlers?.onFlyToCue(cue));
      cueButtonsContainer.appendChild(button);
    });
    markActiveCueButton(activeCueId);
  };

  document.getElementById('reading-close')?.addEventListener('click', hideSceneReading);
  readingPanel?.addEventListener('mouseenter', () => {
    if (readingTimer !== null) {
      window.clearTimeout(readingTimer);
      readingTimer = null;
    }
  });
  readingPanel?.addEventListener('mouseleave', () => {
    if (readingPanel.classList.contains('is-visible')) armReadingAutohide(4000);
  });

  const saveDiagnosticScreenshot = (): void => {
    if (!activeHandlers) return;
    try {
      const dataUrl = activeHandlers.getCanvas().toDataURL('image/png');
      const base64 = dataUrl.split(',')[1];
      const binary = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
      const url = URL.createObjectURL(new Blob([binary], { type: 'image/png' }));
      const a = document.createElement('a');
      a.href = url;
      a.download = `${activeHandlers.getActiveId()}-diagnostic-${Date.now()}.png`;
      a.click();
      URL.revokeObjectURL(url);
      setStatus('诊断截图已保存');
    } catch (e) {
      setStatus('诊断截图失败 · 见控制台');
      console.error('[diagnostic-screenshot]', e);
    }
  };

  const bindControls = (handlers: HudHandlers): void => {
    activeHandlers = handlers;
    cards.forEach((card) => card.addEventListener('click', () => handlers.onSelectPavilion(card.dataset.pavilion as PavilionId)));
    explodeButton?.addEventListener('click', handlers.onToggleExplode);
    lowAngleButton?.addEventListener('click', handlers.onToggleLowAngle);
    resetButton?.addEventListener('click', handlers.onReset);
    diagnosticButton?.addEventListener('click', saveDiagnosticScreenshot);
    window.addEventListener('keydown', (event) => {
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      if (event.key >= '1' && event.key <= '3') {
        const spec = pavilions[Number(event.key) - 1];
        if (spec) handlers.onSelectPavilion(spec.id);
      }
      const key = event.key.toLowerCase();
      if (key === 'e') handlers.onToggleExplode();
      if (key === 'v') handlers.onToggleLowAngle();
      if (key === 'p') handlers.onTogglePoetry();
      if (key === 'd') saveDiagnosticScreenshot();
      if (event.key === 'Escape') handlers.onClosePoetry();
      if (key === 'r') handlers.onReset();
    });
  };

  return {
    showBootError,
    setLoaderVisible,
    setLoaderProgress,
    revealDeferredShell,
    setStatus,
    setExplodeState,
    setLowAngleState,
    updateCopy,
    buildCueButtons,
    markActiveCueButton,
    showSceneReading,
    hideSceneReading,
    bindControls,
  };
}
