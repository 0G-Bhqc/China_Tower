import './style.css';
import * as THREE from 'three';
import { TOWER_SUN_PRESETS, getTowerBloomStrength, getTowerGodRayStrength } from './runtime/sceneEnvironment';
import { createPostStack } from './runtime/postProcessing';
import { createPoetryPanel } from './runtime/poetryPanel';
import { createPavilionSteles } from './runtime/steleMesh';
import { createAmbientAtmosphere } from './runtime/ambientAtmosphere';
import { disposeObjectDeep } from './runtime/deepDispose';
import type { SceneCue } from './runtime/sceneCatalog';
import { createPavilionStudyModel, PAVILION_SPECS, type PavilionId, type PavilionSpec } from './createPavilionGalleryModel';
import { detectDeviceQualityProfile, createAdaptiveGovernor } from './runtime/DeviceQualityProfile';
import { getPavilionAssemblyRuntime } from './runtime/PavilionAssemblyRuntime';
import { createDebugBridge, createInitialDiagnostics } from './runtime/debugBridge';
import { createCameraRig } from './runtime/cameraRig';
import {
  applyTowerLighting,
  bindScenePointerPicking,
  collectShoreRockObstacles,
  initSceneCore,
  loadPavilionFactory,
  syncFrameTelemetry,
} from './runtime/pavilionInteraction';
import { createHud, STATUS_IDLE } from './ui/hud';

const canvas = document.querySelector<HTMLCanvasElement>('#scene');
if (!canvas) throw new Error('Missing #scene canvas');
const sceneCanvas: HTMLCanvasElement = canvas;

const reviewParams = new URLSearchParams(window.location.search);
const requestedLightMode = reviewParams.get('light');
const hideGLB = reviewParams.get('hideglb') === '1';
const disableRays = reviewParams.get('norays') === '1';
const lightMode: 'neutral' | 'grazing' | 'reference' = requestedLightMode === 'neutral' || requestedLightMode === 'grazing'
  ? requestedLightMode
  : 'reference';

const hud = createHud(PAVILION_SPECS);
const deviceQuality = detectDeviceQualityProfile();
const debugBridge = createDebugBridge(
  createInitialDiagnostics('yueyang', 'pending', 'pending', deviceQuality, 1, lightMode),
  reviewParams,
);

window.addEventListener('error', (event) => {
  if (!debugBridge.ready) hud.showBootError(`启动受阻 · ${String(event.message || '未知错误').slice(0, 60)} · 请截图控制台发我`);
});
window.addEventListener('unhandledrejection', (event) => {
  if (debugBridge.ready) return;
  const reason = event.reason instanceof Error ? event.reason.message : String(event.reason ?? '');
  hud.showBootError(`资源加载受阻 · ${reason.slice(0, 60)} · 请截图控制台发我`);
});

const { renderer, scene, lightRig, sunKey, hemiLight, poeticEnvironment, camera, controls } = initSceneCore({
  canvas: sceneCanvas,
  deviceQuality,
  lightMode,
  noShadow: reviewParams.get('noshadow') === '1',
  reviewParams,
  onBootError: hud.showBootError,
});
debugBridge.diagnostics.appliedPixelRatio = renderer.getPixelRatio();

const atmosphere = createAmbientAtmosphere(deviceQuality.id);
scene.add(atmosphere.root);

const cameraRig = createCameraRig(camera, controls, sunKey, poeticEnvironment.groundY, collectShoreRockObstacles(poeticEnvironment.root));
const postStack = reviewParams.get('nopost') === '1' ? null : createPostStack(renderer, scene, camera, deviceQuality.id);
postStack?.setGodRaysExcluded([poeticEnvironment.root.getObjectByName('poetic-river-or-lake') ?? null, atmosphere.root]);

const adaptiveGovernor = createAdaptiveGovernor({
  bloomAvailable: deviceQuality.id !== 'mobile' && reviewParams.get('nobloom') !== '1',
  godRaysAvailable: deviceQuality.id !== 'mobile' && !disableRays,
  onLevel: (state) => {
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, deviceQuality.pixelRatioCap * state.pixelRatioScale));
    renderer.setSize(sceneCanvas.clientWidth, sceneCanvas.clientHeight, false);
    postStack?.setSize(sceneCanvas.clientWidth, sceneCanvas.clientHeight);
    postStack?.setBloomEnabled(state.bloomOn);
    postStack?.setGodRaysEnabled(state.godRaysOn);
    debugBridge.adaptiveLevel = state.level;
    debugBridge.diagnostics.adaptiveLevel = state.level;
    debugBridge.diagnostics.appliedPixelRatio = renderer.getPixelRatio();
  },
});

const poetryPanel = createPoetryPanel();
const steles = createPavilionSteles();
for (const [id, stele] of Object.entries(steles)) {
  stele.visible = id === 'yueyang';
  scene.add(stele);
}

const applyTowerAtmosphere = (id: PavilionId): void => {
  applyTowerLighting(id, sunKey, lightRig, hemiLight, postStack, disableRays);
};

const HIGH_MODEL_IDS = new Set<PavilionId>(['yueyang', 'huanghe', 'tengwang']);
let activeSpec: PavilionSpec = PAVILION_SPECS[0];
let activeModel: THREE.Group | null = null;
let exploded = false;
let explodedAmount = 0;
let explodedTarget = 0;
let selectionSequence = 0;
let activeLoadController: AbortController | null = null;
let activeView = reviewParams.get('view') ?? 'default';
const sunTmpColor = new THREE.Color();
const ambientTmpColor = new THREE.Color();

function frameActiveModel(view = activeView): void {
  if (!activeModel) return;
  hud.setLowAngleState(view === 'low-angle');
  cameraRig.frameModel(activeModel, activeSpec.id, view);
}

function exitCue(): void {
  cameraRig.cancelCueFlight(() => {
    poeticEnvironment.setMood(null);
    postStack?.setMoodBias(null);
    applyTowerAtmosphere(activeSpec.id);
    hud.markActiveCueButton(null);
  });
}

function flyToCue(cue: SceneCue): void {
  cameraRig.flyToCue(cue, activeSpec.id, (_sunMood, moodSunRatio, isWaterCue) => {
    hud.markActiveCueButton(cue.id);
    poeticEnvironment.setMood(cue.mood);
    const preset = TOWER_SUN_PRESETS[activeSpec.id];
    postStack?.setGodRays(
      new THREE.Vector3(...preset.direction),
      (reviewParams.get('norays') === '1' ? 0 : getTowerGodRayStrength(activeSpec.id)) * moodSunRatio,
      cue.mood.sunColor,
    );
    postStack?.setMoodBias(
      cue.mood.name === 'dawn'
        ? { tint: [0.98, 1.0, 1.04], exposure: 0.02 }
        : cue.mood.name === 'autumnDusk' || cue.mood.name === 'deepDusk'
          ? { tint: [1.09, 0.95, 0.86], exposure: isWaterCue ? -0.06 : -0.04 }
          : cue.focus === 'tower' ? { tint: [1.0, 1.0, 1.02], exposure: 0.02 } : { tint: [1.0, 1.0, 1.0], exposure: 0.015 },
    );
    hud.showSceneReading(cue);
    hud.setStatus(`诗境机位 · ${cue.title} · ${cue.line}`);
  });
}

function setLowAngleView(enabled: boolean): void {
  exitCue();
  hud.hideSceneReading();
  activeView = enabled ? 'low-angle' : 'default';
  hud.setLowAngleState(enabled);
  frameActiveModel(activeView);
  hud.setStatus(enabled ? '仰视模式 · 拖拽观察檐下与牌匾' : STATUS_IDLE);
}

function setExploded(next: boolean): void {
  if (!activeModel) return;
  exploded = next;
  explodedTarget = next ? 1 : 0;
  if (!getPavilionAssemblyRuntime(activeModel)) {
    activeModel.children.forEach((part) => {
      const origin = part.userData.explodeOrigin as THREE.Vector3 | undefined;
      if (origin) part.position.copy(origin).multiplyScalar(next ? 1.16 : 1);
    });
  }
  hud.setExplodeState(next);
  hud.setStatus(next ? '构件展开 · 旋转查看层次' : STATUS_IDLE);
}

function resetInspection(): void {
  exitCue();
  hud.hideSceneReading();
  getPavilionAssemblyRuntime(activeModel)?.clearSelection();
  debugBridge.diagnostics.selectedPart = null;
  setExploded(false);
  setLowAngleView(false);
}

function activateModel(model: THREE.Group, spec: PavilionSpec): void {
  activeModel = model;
  debugBridge.setParts([]);
  explodedAmount = 0;
  explodedTarget = 0;
  activeModel.children.forEach((part) => {
    if (!part.userData.explodeOrigin) part.userData.explodeOrigin = part.position.clone();
  });
  scene.add(activeModel);
  if (hideGLB) model.visible = false;
  debugBridge.resetDiagnostics(
    createInitialDiagnostics(spec.id, model.name, String(model.userData.runtimeLod ?? 'pending'), deviceQuality, renderer.getPixelRatio(), lightMode),
  );
  // Defer framing for async high models until `china-towers-model-ready` fires so empty roots do not frame span=0.
  if (activeModel.children.length > 0) frameActiveModel();
  hud.setStatus(HIGH_MODEL_IDS.has(spec.id) ? '已验证高模 · 加载中…' : STATUS_IDLE);
}

async function selectPavilion(id: PavilionId): Promise<void> {
  const spec = PAVILION_SPECS.find((item) => item.id === id);
  if (!spec || (spec.id === activeSpec.id && activeModel)) return;
  const requestSequence = ++selectionSequence;
  activeLoadController?.abort();
  const loadController = new AbortController();
  activeLoadController = loadController;
  if (activeModel) {
    getPavilionAssemblyRuntime(activeModel)?.dispose();
    scene.remove(activeModel);
    disposeObjectDeep(activeModel);
    activeModel = null;
  }
  exitCue();
  hud.hideSceneReading();
  activeSpec = spec;
  debugBridge.setReady(false);
  hud.updateCopy(spec);
  applyTowerAtmosphere(spec.id);
  poeticEnvironment.setPavilion(spec.id);
  atmosphere.setPavilion(spec.id);
  hud.buildCueButtons(spec.id, cameraRig.getActiveCueId());
  postStack?.setBloomStrength(getTowerBloomStrength(spec.id));
  poetryPanel.setPavilion(spec.id);
  for (const [steleId, stele] of Object.entries(steles)) stele.visible = steleId === spec.id;

  const loadingFallback = HIGH_MODEL_IDS.has(spec.id) ? null : createPavilionStudyModel(spec);
  if (loadingFallback) {
    loadingFallback.name = `${spec.id}-module-loading-fallback`;
    loadingFallback.userData.moduleLoading = true;
    activateModel(loadingFallback, spec);
  } else {
    hud.setStatus('已验证高模 · 加载中…');
    hud.setLoaderVisible(true);
    hud.setLoaderProgress(0, '已验证高模 · 加载中…');
    debugBridge.resetDiagnostics(
      createInitialDiagnostics(spec.id, `${spec.id}-loading`, 'pending', deviceQuality, renderer.getPixelRatio(), lightMode),
    );
    frameActiveModel();
  }

  try {
    const factory = await loadPavilionFactory(spec);
    if (requestSequence !== selectionSequence || activeSpec.id !== spec.id) return;
    const model = factory({
      signal: loadController.signal,
      onProgress: (progress) => {
        if (requestSequence !== selectionSequence || loadController.signal.aborted) return;
        window.dispatchEvent(new CustomEvent('china-towers-model-progress', {
          detail: { id: spec.id, lod: activeModel?.userData.runtimeLod ?? 'lod0', ...progress },
        }));
      },
    });
    if (loadingFallback) { scene.remove(loadingFallback); disposeObjectDeep(loadingFallback); }
    activateModel(model, spec);
    if (!HIGH_MODEL_IDS.has(spec.id)) debugBridge.setReady(true);
  } catch (error) {
    if (requestSequence !== selectionSequence || activeSpec.id !== spec.id) return;
    debugBridge.setReady(true);
    if (loadingFallback) {
      loadingFallback.userData.highModelLoadError = true;
      loadingFallback.userData.highModelLoadErrorReason = 'module-import-failed';
      activateModel(loadingFallback, spec);
    } else {
      Object.assign(debugBridge.diagnostics, { loadError: true, degraded: true, failureReason: 'module-import-failed', assetState: 'degraded' });
      hud.setStatus('高模资产缺失 · 已降级显示');
    }
    console.error(`Failed to load pavilion module: ${spec.id}`, error);
  }
}

hud.bindControls({
  onSelectPavilion: (id) => void selectPavilion(id),
  onToggleExplode: () => setExploded(!exploded),
  onToggleLowAngle: () => setLowAngleView(activeView !== 'low-angle'),
  onTogglePoetry: () => poetryPanel.toggle(),
  onClosePoetry: () => poetryPanel.setOpen(false),
  onReset: resetInspection,
  onFlyToCue: flyToCue,
  getActiveId: () => activeSpec.id,
  getCanvas: () => renderer.domElement,
});

bindScenePointerPicking({
  canvas: sceneCanvas,
  camera,
  steles,
  poetryPanel,
  hud,
  debugBridge,
  getActiveModel: () => activeModel,
  onInteract: () => { exitCue(); hud.hideSceneReading(); },
});

window.addEventListener('china-towers-model-ready', (event) => {
  if ((event as CustomEvent<string>).detail !== activeSpec.id || !activeModel) return;
  if (!activeModel.userData.highModelReady && !activeModel.userData.highModelLoadError) return;
  frameActiveModel();
  debugBridge.setReady(true);
  hud.setLoaderVisible(false);
  hud.revealDeferredShell();
  const assemblyRuntime = getPavilionAssemblyRuntime(activeModel);
  const degraded = Boolean(activeModel.userData.highModelLoadError);
  Object.assign(debugBridge.diagnostics, {
    ready: true,
    modelName: String(activeModel.name ?? debugBridge.diagnostics.modelName),
    runtimeLod: String(activeModel.userData.runtimeLod ?? 'lod0'),
    partCount: assemblyRuntime?.parts.length ?? 0,
    loadError: degraded,
    degraded,
    failureReason: degraded ? String(activeModel.userData.highModelLoadErrorReason ?? 'asset-load-failed') : null,
    assetState: degraded ? 'degraded' : 'ready',
  });
  debugBridge.setParts(assemblyRuntime?.parts.map(({ id, label, category }) => ({ id, label, category })) ?? []);
  hud.setStatus(degraded ? '高模资产缺失 · 已降级显示' : STATUS_IDLE);
});

window.addEventListener('china-towers-model-progress', (event) => {
  const detail = (event as CustomEvent<{ id: PavilionId; lod: string; ratio: number }>).detail;
  if (!detail || detail.id !== activeSpec.id) return;
  const label = `高模加载 ${detail.lod.toUpperCase()} · ${detail.ratio > 0 ? `${Math.min(100, Math.round(detail.ratio * 100))}%` : '…'}`;
  hud.setStatus(label);
  hud.setLoaderProgress(detail.ratio ?? 0, label);
});

let lastFrameWidth = -1;
let lastFrameHeight = -1;
const renderClock = new THREE.Clock();
function render(): void {
  const width = sceneCanvas.clientWidth;
  const height = sceneCanvas.clientHeight;
  if (width !== lastFrameWidth || height !== lastFrameHeight) {
    lastFrameWidth = width;
    lastFrameHeight = height;
    renderer.setSize(width, height, false);
    postStack?.setSize(width, height);
    camera.aspect = width / Math.max(1, height);
    camera.updateProjectionMatrix();
  }
  controls.update();
  const frameDelta = renderClock.getDelta();
  cameraRig.updateCueFlight(frameDelta);
  cameraRig.constrainInspectionCamera(activeSpec.id);
  if (postStack) { renderer.info.autoReset = false; renderer.info.reset(); }
  poeticEnvironment.update(frameDelta, camera);
  atmosphere.update(frameDelta, performance.now() / 1000, camera);

  const sunBase = TOWER_SUN_PRESETS[activeSpec.id];
  const sunTarget = cameraRig.getSunMood() ?? { color: sunBase.color, intensity: sunBase.intensity * 0.88, ambient: '#b9cfe4', ambientIntensity: 0.28 };
  const sunBlend = 1 - Math.exp(-frameDelta * 2.2);
  sunKey.color.lerp(sunTmpColor.set(sunTarget.color), sunBlend);
  sunKey.intensity += (sunTarget.intensity - sunKey.intensity) * sunBlend;
  if (hemiLight) {
    hemiLight.color.lerp(ambientTmpColor.set(sunTarget.ambient), sunBlend);
    hemiLight.intensity += (sunTarget.ambientIntensity - hemiLight.intensity) * sunBlend;
  }

  if (postStack) postStack.render();
  else renderer.render(scene, camera);

  adaptiveGovernor.update(frameDelta * 1000);
  const diag = debugBridge.diagnostics;
  diag.adaptiveLevel = adaptiveGovernor.level;
  const assemblyRuntime = getPavilionAssemblyRuntime(activeModel);
  if (assemblyRuntime && Math.abs(explodedTarget - explodedAmount) > 0.001) {
    explodedAmount = THREE.MathUtils.lerp(explodedAmount, explodedTarget, 0.14);
    if (Math.abs(explodedTarget - explodedAmount) < 0.002) explodedAmount = explodedTarget;
    assemblyRuntime.setExploded(explodedAmount);
  }
  diag.explodedAmount = assemblyRuntime?.explodedAmount ?? 0;
  syncFrameTelemetry(renderer, scene, camera, controls.target, debugBridge, Boolean(postStack), sceneCanvas, activeSpec.id);

  if (!HIGH_MODEL_IDS.has(activeSpec.id) || activeModel?.userData.highModelReady || activeModel?.userData.highModelLoadError) {
    debugBridge.setReady(true);
    const degraded = Boolean(activeModel?.userData.highModelLoadError);
    diag.ready = true;
    diag.loadError = degraded;
    diag.degraded = degraded;
    diag.failureReason = degraded ? String(activeModel?.userData.highModelLoadErrorReason ?? 'asset-load-failed') : null;
    diag.assetState = degraded ? 'degraded' : 'ready';
  }
  requestAnimationFrame(render);
}

const initialPavilion = PAVILION_SPECS.find((spec) => spec.id === reviewParams.get('pavilion'))?.id ?? 'yueyang';
void selectPavilion(initialPavilion);
render();
