import type { PavilionId } from '../createPavilionGalleryModel';

export type DiagnosticsSnapshot = {
  activeId: PavilionId;
  modelName: string;
  runtimeLod: string;
  ready: boolean;
  loadError: boolean;
  degraded: boolean;
  failureReason: string | null;
  assetState: 'loading' | 'ready' | 'degraded';
  partCount: number;
  selectedPart: string | null;
  explodedAmount: number;
  qualityProfile: 'hero' | 'standard' | 'mobile';
  pixelRatioCap: number;
  appliedPixelRatio: number;
  adaptiveLevel: number;
  shadowMapSize: number;
  shadowTechnique: 'pcf-soft' | 'pcf';
  shadowRadius: number;
  shadowBlurSamples: number;
  toneMappingExposure: number;
  environmentIntensity: number;
  lightMode: 'neutral' | 'grazing' | 'reference';
  renderCalls: number;
  renderTriangles: number;
  memoryGeometries: number;
  memoryTextures: number;
  programCount: number;
  cameraPosition: number[];
  cameraTarget: number[];
  cameraFov: number;
};

export type PartSummary = { id: string; label: string; category: string };

export type DebugBridgeState = {
  enabled: boolean;
  readPixelsEnabled: boolean;
  ready: boolean;
  diagnostics: DiagnosticsSnapshot;
  parts: PartSummary[];
  adaptiveLevel: number;
  stateRing: Record<string, unknown>[];
  pushState: (entry: Record<string, unknown>) => void;
  setParts: (parts: PartSummary[]) => void;
  setReady: (ready: boolean) => void;
  resetDiagnostics: (partial: DiagnosticsSnapshot) => void;
};

export type ReadonlyDebugSurface = {
  readonly ready: boolean;
  readonly diagnostics: Readonly<DiagnosticsSnapshot>;
  readonly parts: readonly Readonly<PartSummary>[];
  readonly adaptiveLevel: number;
  readonly stateRing: readonly Readonly<Record<string, unknown>>[];
};

declare global {
  interface Window {
    __CHINA_TOWERS_DEBUG__?: ReadonlyDebugSurface;
  }
}

export function createInitialDiagnostics(
  activeId: PavilionId,
  modelName: string,
  runtimeLod: string,
  profile: {
    id: 'hero' | 'standard' | 'mobile';
    pixelRatioCap: number;
    shadowMapSize: number;
    shadowTechnique: 'pcf-soft' | 'pcf';
    shadowRadius: number;
    shadowBlurSamples: number;
    toneMappingExposure: number;
    environmentIntensity: number;
  },
  appliedPixelRatio: number,
  lightMode: 'neutral' | 'grazing' | 'reference',
): DiagnosticsSnapshot {
  return {
    activeId,
    modelName,
    runtimeLod,
    ready: false,
    loadError: false,
    degraded: false,
    failureReason: null,
    assetState: 'loading',
    partCount: 0,
    selectedPart: null,
    explodedAmount: 0,
    qualityProfile: profile.id,
    pixelRatioCap: profile.pixelRatioCap,
    appliedPixelRatio,
    adaptiveLevel: 0,
    shadowMapSize: profile.shadowMapSize,
    shadowTechnique: profile.shadowTechnique,
    shadowRadius: profile.shadowRadius,
    shadowBlurSamples: profile.shadowBlurSamples,
    toneMappingExposure: profile.toneMappingExposure,
    environmentIntensity: profile.environmentIntensity,
    lightMode,
    renderCalls: 0,
    renderTriangles: 0,
    memoryGeometries: 0,
    memoryTextures: 0,
    programCount: 0,
    cameraPosition: [0, 0, 0],
    cameraTarget: [0, 0, 0],
    cameraFov: 0,
  };
}

export function createDebugBridge(initial: DiagnosticsSnapshot, params: URLSearchParams): DebugBridgeState {
  const enabled = params.get('debug') === '1';
  const readPixelsEnabled = enabled && params.get('readpixels') === '1';
  let ready = false;
  let diagnostics: DiagnosticsSnapshot = initial;
  let parts: PartSummary[] = [];
  let adaptiveLevel = 0;
  const stateRing: Record<string, unknown>[] = [];

  const bridge: DebugBridgeState = {
    enabled,
    readPixelsEnabled,
    get ready() { return ready; },
    set ready(value: boolean) { ready = value; },
    get diagnostics() { return diagnostics; },
    set diagnostics(value: DiagnosticsSnapshot) { diagnostics = value; },
    get parts() { return parts; },
    set parts(value: PartSummary[]) { parts = value; },
    get adaptiveLevel() { return adaptiveLevel; },
    set adaptiveLevel(value: number) { adaptiveLevel = value; },
    stateRing,
    pushState(entry) {
      if (!enabled) return;
      stateRing.push(entry);
      if (stateRing.length > 4000) stateRing.shift();
    },
    setParts(next) {
      parts = next;
    },
    setReady(next) {
      ready = next;
    },
    resetDiagnostics(next) {
      diagnostics = next;
    },
  };

  if (enabled) {
    const surface: ReadonlyDebugSurface = Object.freeze({
      get ready() { return ready; },
      get diagnostics() {
        return Object.freeze({
          ...diagnostics,
          cameraPosition: Object.freeze([...diagnostics.cameraPosition]),
          cameraTarget: Object.freeze([...diagnostics.cameraTarget]),
        }) as Readonly<DiagnosticsSnapshot>;
      },
      get parts() {
        return Object.freeze(parts.map((part) => Object.freeze({ ...part })));
      },
      get adaptiveLevel() { return adaptiveLevel; },
      get stateRing() {
        return Object.freeze(stateRing.map((entry) => Object.freeze({ ...entry })));
      },
    });
    Object.defineProperty(window, '__CHINA_TOWERS_DEBUG__', {
      value: surface,
      writable: false,
      configurable: false,
      enumerable: true,
    });
  }

  return bridge;
}
