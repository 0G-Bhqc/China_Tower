import * as THREE from 'three';
import { configureYueyangTowerRenderer, createYueyangTowerInspectControls, createYueyangTowerLookDevLights } from '../createYueyangTowerStructuralModel';
import type { PavilionId, PavilionSpec } from '../createPavilionGalleryModel';
import { createPavilionStudyModel } from '../createPavilionGalleryModel';
import type { DeviceQualityProfile } from './DeviceQualityProfile';
import type { PavilionModelLoadOptions } from './loadVerifiedGlb';
import { getPavilionAssemblyRuntime } from './PavilionAssemblyRuntime';
import { createSceneEnvironment, getTowerGodRayStrength, TOWER_SUN_PRESETS, type SceneEnvironmentRuntime } from './sceneEnvironment';
import type { PostStack } from './postProcessing';
import { findSteleRoot } from './steleMesh';
import type { PoetryPanel } from './poetryPanel';
import { STATUS_IDLE, type HudController } from '../ui/hud';
import type { DebugBridgeState } from './debugBridge';

export type PavilionFactory = (options?: PavilionModelLoadOptions) => THREE.Group;

export function initSceneCore(options: {
  canvas: HTMLCanvasElement;
  deviceQuality: DeviceQualityProfile;
  lightMode: 'neutral' | 'grazing' | 'reference';
  noShadow: boolean;
  reviewParams: URLSearchParams;
  onBootError: (message: string, detail?: unknown) => void;
}) {
  const { canvas, deviceQuality, lightMode, noShadow, reviewParams, onBootError } = options;
  let renderer: THREE.WebGLRenderer;
  try {
    renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: deviceQuality.id !== 'mobile',
      alpha: false,
      powerPreference: 'high-performance',
      logarithmicDepthBuffer: true,
    });
  } catch (error) {
    onBootError('WebGL 初始化失败 · 请换 Chrome/Edge 并开启硬件加速后重试', error);
    throw error;
  }
  configureYueyangTowerRenderer(renderer);
  renderer.shadowMap.enabled = !noShadow;
  renderer.shadowMap.type = deviceQuality.shadowTechnique === 'pcf-soft' ? THREE.PCFSoftShadowMap : THREE.PCFShadowMap;
  renderer.shadowMap.autoUpdate = false;
  renderer.toneMappingExposure = deviceQuality.toneMappingExposure;
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, deviceQuality.pixelRatioCap));

  const scene = new THREE.Scene();
  scene.environmentIntensity = deviceQuality.environmentIntensity;
  const lightRig = createYueyangTowerLookDevLights(lightMode);
  scene.add(lightRig);
  const sunKey = lightRig.getObjectByName('sun-key') as THREE.DirectionalLight;
  sunKey.shadow.mapSize.set(deviceQuality.shadowMapSize, deviceQuality.shadowMapSize);
  sunKey.shadow.radius = deviceQuality.shadowRadius;
  sunKey.shadow.blurSamples = deviceQuality.shadowBlurSamples;
  sunKey.shadow.bias = -0.00025;
  sunKey.shadow.normalBias = 0.03;
  scene.add(sunKey.target);
  const hemiLight = lightRig.children.find((child): child is THREE.HemisphereLight => child instanceof THREE.HemisphereLight) ?? null;

  const poeticEnvironment: SceneEnvironmentRuntime = createSceneEnvironment(scene, deviceQuality.id, renderer);
  if (reviewParams.get('noranges') === '1') {
    const distantRanges = poeticEnvironment.root.getObjectByName('distant-ranges');
    if (distantRanges) distantRanges.visible = false;
  }
  if (reviewParams.get('nobg') === '1') scene.background = null;
  if (reviewParams.get('nowater') === '1') {
    const water = poeticEnvironment.root.getObjectByName('poetic-river-or-lake');
    if (water) water.visible = false;
  }
  scene.add(poeticEnvironment.root);

  const camera = new THREE.PerspectiveCamera(42, 1, 0.1, 180);
  const controls = createYueyangTowerInspectControls(camera, canvas);
  controls.enableDamping = true;
  controls.dampingFactor = 0.075;
  controls.minPolarAngle = Math.PI * 0.08;
  controls.maxPolarAngle = Math.PI * 0.68;
  controls.enablePan = true;

  return { renderer, scene, lightRig, sunKey, hemiLight, poeticEnvironment, camera, controls };
}

export function applyTowerLighting(
  id: PavilionId,
  sunKey: THREE.DirectionalLight,
  lightRig: THREE.Group,
  hemiLight: THREE.HemisphereLight | null,
  postStack: PostStack | null,
  disableRays: boolean,
): void {
  const preset = TOWER_SUN_PRESETS[id];
  sunKey.color = new THREE.Color(preset.color);
  sunKey.intensity = preset.intensity * 0.88;
  sunKey.castShadow = true;
  postStack?.setGrade(id);
  postStack?.setGodRays(new THREE.Vector3(...preset.direction), disableRays ? 0 : getTowerGodRayStrength(id), preset.color);
  const fill = lightRig.getObjectByName('sky-fill') as THREE.DirectionalLight | null;
  const rim = lightRig.getObjectByName('warm-rim') as THREE.DirectionalLight | null;
  if (fill) fill.intensity = 0.12;
  if (rim) rim.intensity = 0.45;
  if (hemiLight) {
    hemiLight.intensity = 0.28;
    hemiLight.color.set(0xb9cfe4);
    hemiLight.groundColor.set(0x8a7562);
  }
}

export async function loadPavilionFactory(spec: PavilionSpec): Promise<PavilionFactory> {
  if (spec.id === 'yueyang') return (await import('../createYueyangTowerNativeModel')).createYueyangTowerNativeModel;
  if (spec.id === 'tengwang') return (await import('../createTengwangTowerHighModel')).createTengwangTowerHighModel;
  if (spec.id === 'huanghe') return (await import('../createHuangheTowerHighModel')).createHuangheTowerHighModel;
  return () => createPavilionStudyModel(spec);
}

export function bindScenePointerPicking(options: {
  canvas: HTMLCanvasElement;
  camera: THREE.PerspectiveCamera;
  steles: Record<PavilionId, THREE.Group>;
  poetryPanel: PoetryPanel;
  hud: HudController;
  debugBridge: DebugBridgeState;
  getActiveModel: () => THREE.Group | null;
  onInteract: () => void;
}): void {
  const { canvas, camera, steles, poetryPanel, hud, debugBridge, getActiveModel, onInteract } = options;
  const raycaster = new THREE.Raycaster();
  const pointer = new THREE.Vector2();
  let pointerStart: { id: number; x: number; y: number; time: number } | null = null;

  canvas.addEventListener('pointerdown', (event) => {
    onInteract();
    pointerStart = { id: event.pointerId, x: event.clientX, y: event.clientY, time: performance.now() };
  });
  canvas.addEventListener('wheel', onInteract, { passive: true });

  canvas.addEventListener('pointerup', (event) => {
    if (!pointerStart || pointerStart.id !== event.pointerId) return;
    const movement = Math.hypot(event.clientX - pointerStart.x, event.clientY - pointerStart.y);
    const duration = performance.now() - pointerStart.time;
    pointerStart = null;
    if (movement > 5 || duration > 650) return;
    const runtime = getPavilionAssemblyRuntime(getActiveModel());
    if (!runtime) return;
    const rect = canvas.getBoundingClientRect();
    pointer.set(
      ((event.clientX - rect.left) / rect.width) * 2 - 1,
      -((event.clientY - rect.top) / rect.height) * 2 + 1,
    );
    raycaster.setFromCamera(pointer, camera);
    const steleHit = raycaster.intersectObjects(Object.values(steles).filter((stele) => stele.visible), true)[0];
    const steleRoot = steleHit ? findSteleRoot(steleHit.object) : null;
    if (steleRoot) {
      poetryPanel.showWork(steleRoot.userData.steleWorkIndex as number);
      hud.setStatus('碑刻原文 · 已在诗文面板打开');
      return;
    }
    const hit = runtime.pick(raycaster.ray);
    const selected = runtime.selectObject(hit?.object ?? null);
    debugBridge.diagnostics.selectedPart = selected?.id ?? null;
    hud.setStatus(selected ? `已选构件 · ${selected.label} · ${selected.id}` : STATUS_IDLE);
  });
}

export function syncFrameTelemetry(
  renderer: THREE.WebGLRenderer,
  scene: THREE.Scene,
  camera: THREE.PerspectiveCamera,
  target: THREE.Vector3,
  debugBridge: DebugBridgeState,
  postStackActive: boolean,
  canvas: HTMLCanvasElement,
  activeId: PavilionId,
): void {
  const diag = debugBridge.diagnostics;
  diag.renderCalls = renderer.info.render.calls;
  diag.renderTriangles = renderer.info.render.triangles;
  diag.memoryGeometries = renderer.info.memory.geometries;
  diag.memoryTextures = renderer.info.memory.textures;
  diag.programCount = renderer.info.programs?.length ?? 0;
  camera.position.toArray(diag.cameraPosition);
  target.toArray(diag.cameraTarget);
  diag.cameraFov = camera.fov;

  if (debugBridge.enabled) {
    const bg = scene.background;
    debugBridge.pushState({
      t: performance.now(),
      calls: diag.renderCalls,
      tris: diag.renderTriangles,
      bg: bg ? ('isTexture' in bg ? 'hdri' : `color#${bg.getHexString()}`) : 'null',
      bgIntensity: scene.backgroundIntensity,
      envIntensity: scene.environmentIntensity,
      exposure: renderer.toneMappingExposure,
      fog: scene.fog ? `${scene.fog.color.getHexString()}/${('density' in scene.fog ? scene.fog.density : -1).toFixed(4)}` : 'null',
      near: camera.near,
      far: camera.far,
      camY: camera.position.y,
      post: postStackActive ? 'on' : 'off',
    });
  }

  if (debugBridge.readPixelsEnabled && activeId === 'tengwang' && diag.renderCalls > 0) {
    try {
      const gl = renderer.getContext();
      const pixels = new Uint8Array(4);
      gl.readPixels(Math.floor(canvas.width / 2), Math.floor(canvas.height / 2), 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
      console.log('[Tengwang] center pixel:', Array.from(pixels).join(', '));
    } catch {
      // Ignore readPixels errors on restricted contexts.
    }
  }
}

export function collectShoreRockObstacles(root: THREE.Object3D): Array<{ center: THREE.Vector3; radius: number }> {
  const obstacles: Array<{ center: THREE.Vector3; radius: number }> = [];
  root.updateMatrixWorld(true);
  root.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh) || !obj.name.startsWith('scene-shore-rock')) return;
    if (!obj.geometry.boundingSphere) obj.geometry.computeBoundingSphere();
    obstacles.push({
      center: obj.geometry.boundingSphere.center.clone().applyMatrix4(obj.matrixWorld),
      radius: obj.geometry.boundingSphere.radius * obj.matrixWorld.getMaxScaleOnAxis(),
    });
  });
  return obstacles;
}
