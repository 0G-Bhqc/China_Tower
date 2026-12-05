import * as THREE from 'three';
import { RGBELoader } from 'three/examples/jsm/loaders/RGBELoader.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';
import { Sky } from 'three/examples/jsm/objects/Sky.js';
import { Water } from 'three/examples/jsm/objects/Water.js';
import type { PavilionId } from '../createPavilionGalleryModel';
import { getSceneSpec, type SceneLayerId, type SceneMood } from './sceneCatalog';
import { assetUrl, isAbortError, loadVerifiedGlb } from './loadVerifiedGlb';
import { disposeObjectDeep } from './deepDispose';
import { createStoneSurfaceTextures, createRockSurfaceTextures, setWorldRepeat } from './proceduralSurfaces';
import { recolorMeshSurfaces, type SemanticPalette } from './semanticSurfaceRecolor';
import { createDistantRanges } from './distantRanges';

// The beyond-pavilion world:
//  - far field: per-tower physical Sky (procedural gradient, turbidity/rayleigh
//    tuned per tower) plus the shader-tinted distant ranges. The photographic
//    equirect (Poly Haven, CC0) is opt-in only via ?photobg=1 — it fed the
//    PBR environment (IBL) in every mode, which is its load-bearing job
//  - middle field: real audited scene packs for tengwang/huanghe, upgraded
//    procedural landscape for yueyang (alpha foliage cards, displaced islands)
//  - near field: stone terrace plaza with procedural paving, skirt wall and
//    shoreline rocks, surrounded by a planar-reflection water plane that runs
//    to the fogged horizon

export type SceneEnvironmentRuntime = {
  root: THREE.Group;
  groundY: number;
  setPavilion: (id: PavilionId) => void;
  setMood: (mood: SceneMood | null) => void;
  update: (deltaSeconds: number, camera?: THREE.Camera) => void;
  dispose: () => void;
};

const PLAZA_RADIUS = 34;
const PLAZA_Y = -0.02;
const WATER_Y = -0.62;
// Water runs to 2000m so its edge sits past the exponential-fog kill radius
// (≥99% fogged); at 800m the plane rim was still ~15% visible as a straight
// horizon seam against the HDRI sky.
const WATER_HALF_EXTENT = 2000;

type TowerSky = {
  file: string;
  fogColor: string;
  fogDensity: number;
  waterColor: string;
  waterOpacity: number;
  bloomStrength: number;
  // Sun direction used for the analytic key light, the water specular and the
  // Sky-shader fallback; tuned per tower against the loaded HDRI during QC.
  sunDirection: [number, number, number];
  sunColor: string;
  sunIntensity: number;
  // Tint for the far cloud cards so the drift band matches each tower's sky
  // (milky dawn, warm daylight, sunset-lit).
  cloudColor: string;
  // Visible sun disc: world-unit size at the 1600m placement, colour and HDR
  // intensity per tower. Tengwang's dusk carries the 正赤如丹 vermilion disc,
  // flattened onto the water-sky line via diskDirection.
  sunDisk: { size: number; color: string; intensity: number; soft?: boolean };
  diskDirection?: [number, number, number];
  backgroundIntensity: number;
  // Per-tower tone-mapping exposure: the dawn lake needs less than the
  // dusk/clear skies, otherwise the frame washes to white.
  exposure: number;
  backgroundRotationY: number;
  // Softens the equirect backdrop into aerial haze (岳阳's 晨雾) without
  // touching the IBL, which stays pin-sharp for PBR reflections.
  backgroundBlurriness: number;
  fallbackSky: { turbidity: number; rayleigh: number };
};

const TOWER_SKIES: Record<PavilionId, TowerSky> = {
  yueyang: {
    file: assetUrl('/assets/hdri/lakeside_dawn.hdr'),
    fogColor: '#a9b2a9', fogDensity: 0.0011,
    waterColor: '#35525c', waterOpacity: 0.92,
    bloomStrength: 0.22,
    sunDirection: [-0.6, 0.3, 0.74],
    sunColor: '#f6dcae', sunIntensity: 2.2,
    cloudColor: '#eef1ec',
    sunDisk: { size: 95, color: '#ffedb0', intensity: 2.2 },
    // ?photobg=1 only: puts the HDR's open lake (not the shoreline cliff)
    // behind the default camera corridor; the cliff stays as a hazy far shore
    // at the sides. Default far field is the procedural Sky + distant ranges.
    backgroundIntensity: 0.78,
    exposure: 0.93,
    backgroundRotationY: 2.4,
    // A whisper of backdrop softness keeps the 晨雾 mood without smearing the
    // far shore into mush.
    backgroundBlurriness: 0.012,
    fallbackSky: { turbidity: 6, rayleigh: 1.8 },
  },
  huanghe: {
    file: assetUrl('/assets/hdri/shanghai_riverside.hdr'),
    // 晴川专项：雾密度 0.0014→0.0011（与岳阳看齐）。「历历」要的是能见度，
    // 三楼最重的 mood 雾与远景诉求直接矛盾——属 mood 改动，独立量测（见 distant-ranges）。
    fogColor: '#aab4bc', fogDensity: 0.0011,
    waterColor: '#3c5f72', waterOpacity: 0.88,
    bloomStrength: 0.14,
    sunDirection: [0.55, 0.85, 0.3],
    sunColor: '#fff3da', sunIntensity: 2.6,
    cloudColor: '#fdf5e6',
    sunDisk: { size: 130, color: '#fff3cf', intensity: 2.8 },
    // 展示用日轮比主光略低 (34°), 默认取景抬头即可见; 主光仍保持高角度短影。
    diskDirection: [0.55, 0.26, 0.3],
    // ?photobg=1 only: frames the HDRI's own 长江大桥 across the background.
    // Deliberate 08 design, retired 2026-09-03 — the photographic skyline
    // read as a pasted print behind the 3D mid-field.
    backgroundIntensity: 1.0,
    exposure: 1.02,
    backgroundRotationY: 1.75,
    backgroundBlurriness: 0,
    fallbackSky: { turbidity: 4.2, rayleigh: 1.2 },
  },
  tengwang: {
    file: assetUrl('/assets/hdri/qwantani_dusk_2_puresky.hdr'),
    fogColor: '#c7a493', fogDensity: 0.0012,
    // 秋水共长天一色: the dusk water takes a violet-grey tone pulled toward
    // the sky instead of a dark slate, so horizon and lake read as one field.
    waterColor: '#4c4f63', waterOpacity: 0.9,
    bloomStrength: 0.3,
    sunDirection: [-0.85, 0.16, -0.35],
    sunColor: '#ffbe82', sunIntensity: 2.3,
    cloudColor: '#f2c4a2',
    // 正赤如丹: a large vermilion disc flattened onto the water-sky junction.
    // 恢弘落日: 460 世界单位 + 更扁的椭圆（1.18 x 0.8），让日轮横向铺满江面，
    // 纵向压向水天线——落日就该是横的、沉的。
    sunDisk: { size: 460, color: '#f04a14', intensity: 7.5, soft: true },
    diskDirection: [-0.85, 0.024, -0.35],
    backgroundIntensity: 1.08,
    exposure: 1.05,
    backgroundRotationY: 0,
    backgroundBlurriness: 0.006,
    fallbackSky: { turbidity: 8, rayleigh: 2.4 },
  },
};

// Shared with main.ts so the analytic key light matches each tower's sky.
export const TOWER_SUN_PRESETS: Record<PavilionId, { direction: [number, number, number]; color: string; intensity: number }> = {
  yueyang: { direction: TOWER_SKIES.yueyang.sunDirection, color: TOWER_SKIES.yueyang.sunColor, intensity: TOWER_SKIES.yueyang.sunIntensity },
  huanghe: { direction: TOWER_SKIES.huanghe.sunDirection, color: TOWER_SKIES.huanghe.sunColor, intensity: TOWER_SKIES.huanghe.sunIntensity },
  tengwang: { direction: TOWER_SKIES.tengwang.sunDirection, color: TOWER_SKIES.tengwang.sunColor, intensity: TOWER_SKIES.tengwang.sunIntensity },
};

export function getTowerBloomStrength(id: PavilionId): number {
  return TOWER_SKIES[id].bloomStrength;
}

// Crepuscular-ray strength per tower: the dusk tengwang sky carries the
// strongest streaks, dawn yueyang a whisper, and the high-sun huanghe nearly
// none (a noon sun casts no visible shafts). Kept modest — the tinted combine
// gates on tonal headroom, and oversubscribed strength reads as a warm veil.
const TOWER_GODRAY_STRENGTH: Record<PavilionId, number> = {
  yueyang: 0.32,
  // A high sun casts no crepuscular shafts — huanghe's beams read as CG.
  huanghe: 0.05,
  tengwang: 0.5,
};

export function getTowerGodRayStrength(id: PavilionId): number {
  return TOWER_GODRAY_STRENGTH[id];
}

function disposeMaterial(material: THREE.Material | THREE.Material[]): void {
  for (const item of Array.isArray(material) ? material : [material]) item.dispose();
}

function disposeObjectTree(root: THREE.Object3D): void {
  const geometries = new Set<THREE.BufferGeometry>();
  const materials = new Set<THREE.Material>();
  root.traverse((object) => {
    if (!(object instanceof THREE.Mesh)) return;
    geometries.add(object.geometry);
    for (const material of Array.isArray(object.material) ? object.material : [object.material]) materials.add(material);
  });
  geometries.forEach((geometry) => geometry.dispose());
  materials.forEach((material) => material.dispose());
}

function createWaterNormalTexture(quality: 'hero' | 'standard' | 'mobile'): THREE.CanvasTexture {
  // Tileable domain-warped FBM wave field — the standard recipe behind
  // high-quality procedural water normal maps. Value noise on integer lattice
  // periods wraps seamlessly at every octave, a warped second field breaks the
  // lattice look, and central-difference normals give rolling swell with fine
  // capillary chaos on top. No sine sums: those read as concentric CG rings.
  const size = quality === 'hero' ? 512 : 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('Canvas 2D context unavailable for water normal texture');

  const latticeHash = (ix: number, iy: number, salt: number): number => {
    const h = Math.sin(ix * 127.1 + iy * 311.7 + salt * 74.7) * 43758.5453;
    return h - Math.floor(h);
  };
  // Smooth periodic value noise: `cx` × `cy` lattice cells across the tile
  // (independent counts per axis so crests can stretch without breaking the
  // seamless wrap).
  const noise = (u: number, v: number, cx: number, cy: number, salt: number): number => {
    const x = u * cx;
    const y = v * cy;
    const ix = Math.floor(x);
    const iy = Math.floor(y);
    const fx = x - ix;
    const fy = y - iy;
    const sx = fx * fx * (3 - 2 * fx);
    const sy = fy * fy * (3 - 2 * fy);
    const wrap = (i: number, c: number): number => ((i % c) + c) % c;
    const n00 = latticeHash(wrap(ix, cx), wrap(iy, cy), salt);
    const n10 = latticeHash(wrap(ix + 1, cx), wrap(iy, cy), salt);
    const n01 = latticeHash(wrap(ix, cx), wrap(iy + 1, cy), salt);
    const n11 = latticeHash(wrap(ix + 1, cx), wrap(iy + 1, cy), salt);
    return n00 + (n10 - n00) * sx + (n01 - n00) * sy + (n00 - n10 - n01 + n11) * sx * sy;
  };

  const BASE_CELL_X = 2;
  const BASE_CELL_Y = 5;
  const OCTAVES = 6;
  // Anisotropic field: frequency along u is ~0.4× that along v, so crests
  // elongate downwind the way a real lake reads from a low camera. Integer
  // factors per octave keep every octave tileable.
  const field = (u: number, v: number, salt: number): number => {
    // Low-frequency wind-patch mask: broad calm/rippled zones so the distant
    // surface varies in character instead of showing one uniform weave (the
    // "plastic wrap" failure). Integer cells stay tileable, and the Water
    // shader's large-scale uv2/uv3 samples turn the mask into metre-scale
    // patchiness on the horizon.
    const patch = noise(u, v, 2, 2, salt + 77) * 0.65 + noise(u, v, 3, 3, salt + 91) * 0.35;
    const patchGain = 0.3 + patch * 1.2;
    let sum = 0;
    let amplitude = 0.53;
    let cx = BASE_CELL_X;
    let cy = BASE_CELL_Y;
    for (let octave = 0; octave < OCTAVES; octave += 1) {
      sum += (noise(u, v, cx, cy, salt + octave * 17) * 2 - 1) * amplitude * patchGain;
      amplitude *= 0.55;
      cx *= 2;
      cy *= 2;
    }
    return sum;
  };

  const height = new Float32Array(size * size);
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const u = x / size;
      const v = y / size;
      // Domain warp with a second FBM field (both periodic) so no straight
      // lattice artifact survives.
      const wu = u + field(u, v, 91) * 0.09;
      const wv = v + field(u, v, 137) * 0.09;
      height[y * size + x] = field(wu, wv, 7);
    }
  }

  const image = context.createImageData(size, size);
  const sample = (x: number, y: number): number => {
    const xi = (x + size) % size;
    const yi = (y + size) % size;
    return height[yi * size + xi];
  };
  const strength = 2.1;
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const dx = (sample(x + 1, y) - sample(x - 1, y)) * strength;
      const dy = (sample(x, y + 1) - sample(x, y - 1)) * strength;
      const invLen = 1 / Math.hypot(dx, dy, 1);
      const offset = (y * size + x) * 4;
      image.data[offset] = Math.round((-dx * invLen * 0.5 + 0.5) * 255);
      image.data[offset + 1] = Math.round((-dy * invLen * 0.5 + 0.5) * 255);
      image.data[offset + 2] = Math.round((invLen * 0.5 + 0.5) * 255);
      image.data[offset + 3] = 255;
    }
  }
  context.putImageData(image, 0, 0);
  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(48, 48);
  texture.anisotropy = 8;
  texture.needsUpdate = true;
  return texture;
}

function configureEnvironmentMaterials(root: THREE.Object3D, defaultLayer: SceneLayerId): void {
  root.traverse((object) => {
    if (!(object instanceof THREE.Mesh)) return;
    const nameLayer = /(?:^|-)scene-(near|mid|far)(?:-|$)/.exec(object.name)?.[1] as SceneLayerId | undefined;
    const sourceLayer = typeof object.userData.sceneLayer === 'string'
      ? object.userData.sceneLayer as SceneLayerId
      : nameLayer ?? defaultLayer;
    const materials = Array.isArray(object.material) ? object.material : [object.material];
    for (const material of materials) {
      material.transparent = false;
      material.depthTest = true;
      material.depthWrite = true;
      if (material instanceof THREE.MeshStandardMaterial || material instanceof THREE.MeshPhysicalMaterial) {
        material.roughness = Math.max(material.roughness, sourceLayer === 'near' ? 0.82 : 0.94);
        material.metalness = Math.min(material.metalness, 0.05);
      }
      material.needsUpdate = true;
    }
    object.castShadow = sourceLayer === 'near';
    object.receiveShadow = true;
    object.userData.sceneLayer = sourceLayer;
    object.userData.sourceBackedEnvironment = true;
  });
}

function applyQualityToPackage(root: THREE.Object3D, quality: 'hero' | 'standard' | 'mobile'): void {
  const layerVisibility = (layer: SceneLayerId): boolean => {
    if (quality === 'hero') return true;
    if (quality === 'standard') return layer !== 'far';
    return layer === 'near';
  };
  root.traverse((object) => {
    const layer = object.userData.sceneLayer as SceneLayerId | undefined;
    if (layer) object.visible = layerVisibility(layer);
  });
}

type LandscapeBuild = {
  root: THREE.Group;
  materials: THREE.Material[];
  boats: THREE.Group[];
  trees: THREE.Group[];
};

// Far-field cloud band: a handful of soft canvas cards circling slowly inside
// the fog kill radius (beyond ~450m the Exp2 fog would erase them), tinted per
// tower in applyTowerLook so the drift band agrees with the HDRI sky.
// Broken glitter band for the water's sun path: dense bright dashes near the
// horizon thinning and scattering toward the viewer.
function createSunStreakTexture(): THREE.CanvasTexture {
  const width = 128;
  const height = 512;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('Canvas 2D context unavailable for sun streak texture');
  context.clearRect(0, 0, width, height);
  for (let dash = 0; dash < 1100; dash += 1) {
    const t = hashNoise(dash, 301);
    const y = t * height;
    const spread = 6 + t * 30;
    const x = width / 2 + (hashNoise(dash, 307) - 0.5) * 2 * spread;
    const dashWidth = 1.5 + hashNoise(dash, 311) * 4.5;
    const dashHeight = 1 + hashNoise(dash, 313) * 2.5;
    context.globalAlpha = (1 - t) * 0.55 * (0.35 + hashNoise(dash, 317) * 0.65);
    context.fillStyle = '#ffffff';
    context.fillRect(x - dashWidth / 2, y, dashWidth, dashHeight);
  }
  context.globalAlpha = 1;
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

function createCloudTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('Canvas 2D context unavailable for cloud texture');
  // Composite a dozen offset radial blobs into one cumulus-ish silhouette;
  // flattening the bottom third keeps the card grounded like real cloud base.
  context.clearRect(0, 0, size, size);
  for (let index = 0; index < 14; index += 1) {
    const u = hashNoise(index, 31);
    const v = hashNoise(index, 37);
    const r = size * (0.1 + hashNoise(index, 41) * 0.16);
    const x = size * (0.2 + u * 0.6);
    const y = size * (0.3 + v * 0.28);
    const gradient = context.createRadialGradient(x, y, 0, x, y, r);
    gradient.addColorStop(0, 'rgba(255,255,255,0.5)');
    gradient.addColorStop(1, 'rgba(255,255,255,0)');
    context.fillStyle = gradient;
    context.beginPath();
    context.arc(x, y, r, 0, Math.PI * 2);
    context.fill();
  }
  // Fade the bottom edge so the card base dissolves instead of clipping.
  const fade = context.createLinearGradient(0, size * 0.55, 0, size);
  fade.addColorStop(0, 'rgba(0,0,0,0)');
  fade.addColorStop(1, 'rgba(0,0,0,1)');
  context.globalCompositeOperation = 'destination-out';
  context.fillStyle = fade;
  context.fillRect(0, size * 0.55, size, size * 0.45);
  context.globalCompositeOperation = 'source-over';
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

function createCloudBand(parent: THREE.Object3D, quality: 'hero' | 'standard' | 'mobile', texture: THREE.Texture): { group: THREE.Group; materials: THREE.MeshBasicMaterial[] } {
  const group = new THREE.Group();
  group.name = 'poetic-cloud-band';
  const materials: THREE.MeshBasicMaterial[] = [];
  const count = quality === 'mobile' ? 3 : 5;
  for (let index = 0; index < count; index += 1) {
    const material = new THREE.MeshBasicMaterial({
      map: texture,
      transparent: true,
      opacity: 0.42,
      depthWrite: false,
      fog: true,
      side: THREE.DoubleSide,
    });
    materials.push(material);
    const card = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), material);
    const angle = (index / count) * Math.PI * 2 + hashNoise(index, 51) * 1.4;
    const radius = 300 + hashNoise(index, 53) * 140;
    card.name = `poetic-cloud-${index}`;
    card.position.set(Math.cos(angle) * radius, 120 + hashNoise(index, 57) * 110, Math.sin(angle) * radius);
    const size = 150 + hashNoise(index, 59) * 130;
    card.scale.set(size, size * 0.42, 1);
    card.lookAt(0, card.position.y * 0.86, 0);
    group.add(card);
  }
  parent.add(group);
  return { group, materials };
}

// ---------------------------------------------------------------------------
// Upgraded procedural landscape (yueyang primary, tengwang/huanghe fallback):
// alpha foliage trees, displaced islands rising from the water, rock shoreline.
// ---------------------------------------------------------------------------

// Solid procedural tree: tapered trunk, 4-5 upward-outward branches, and a
// foliage canopy of crossed leaf-cluster cards hung at the branch tips. The
// cluster texture (ragged leaf masses with transparent gaps) plus alpha-tested
// depth material keeps both the silhouette and the shadows believable — the
// old versions were either flat cards or popcorn blobs.
function createLeafClusterTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('Canvas 2D context unavailable for leaf cluster texture');
  context.clearRect(0, 0, size, size);
  for (let cluster = 0; cluster < 14; cluster += 1) {
    const cx = size * (0.14 + hashNoise(cluster, 201) * 0.72);
    const cy = size * (0.14 + hashNoise(cluster, 211) * 0.72);
    const spread = size * (0.06 + hashNoise(cluster, 217) * 0.06);
    for (let leaf = 0; leaf < 30; leaf += 1) {
      const angle = hashNoise(cluster * 31 + leaf, 221) * Math.PI * 2;
      const distance = Math.pow(hashNoise(cluster * 17 + leaf, 227), 0.55) * spread;
      const x = cx + Math.cos(angle) * distance;
      const y = cy + Math.sin(angle) * distance * 0.85;
      const tone = hashNoise(cluster * 7 + leaf, 229);
      // Three greens per cluster: deep base, mid, sunlit tip.
      const green = tone > 0.66 ? '#5d8a4a' : tone > 0.33 ? '#47703c' : '#365a30';
      context.save();
      context.translate(x, y);
      context.rotate(angle + hashNoise(leaf, cluster) * 1.2);
      context.globalAlpha = 0.94;
      context.fillStyle = green;
      context.beginPath();
      context.ellipse(0, 0, size * 0.042, size * 0.017, 0, 0, Math.PI * 2);
      context.fill();
      context.restore();
    }
  }
  // 径向 alpha 掩码: 卡片边缘渐隐成圆形 tuft, 近看不再暴露矩形切边。
  const mask = context.createRadialGradient(size / 2, size / 2, size * 0.2, size / 2, size / 2, size * 0.5);
  mask.addColorStop(0, 'rgba(0,0,0,1)');
  mask.addColorStop(0.8, 'rgba(0,0,0,1)');
  mask.addColorStop(1, 'rgba(0,0,0,0)');
  context.globalCompositeOperation = 'destination-in';
  context.fillStyle = mask;
  context.fillRect(0, 0, size, size);
  context.globalCompositeOperation = 'source-over';
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

function createTree(
  parent: THREE.Object3D,
  canopyMaterial: THREE.MeshStandardMaterial,
  canopyShadeMaterial: THREE.MeshStandardMaterial,
  canopyDepthMaterial: THREE.MeshDepthMaterial,
  trunkMaterial: THREE.Material,
  name: string,
  position: [number, number, number],
  scale: number,
  crown: 'broad' | 'narrow' = 'broad',
): THREE.Group {
  const group = new THREE.Group();
  group.name = name;
  group.position.set(...position);
  group.scale.setScalar(scale);
  group.rotation.y = hashNoise(position[0] * 13.7 + position[2] * 7.1, 2) * Math.PI * 2;
  // Deterministic sway phase so the wind loop in update() desynchronises
  // neighbouring crowns instead of oscillating in lockstep.
  group.userData.swayPhase = hashNoise(position[0] * 3.7 + position[2] * 9.1, 17) * Math.PI * 2;

  const trunkHeight = 3.2;
  const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.36, trunkHeight, 7), trunkMaterial);
  trunk.position.y = trunkHeight * 0.5;
  trunk.castShadow = true;
  group.add(trunk);

  // Branch skeleton: limbs angle upward-outward from the trunk's upper third.
  const branchCount = 4 + Math.floor(hashNoise(position[0] + 3.1, position[2] - 1.7) * 2);
  const branchTips: Array<{ x: number; y: number; z: number }> = [];
  for (let branch = 0; branch < branchCount; branch += 1) {
    const angle = (branch / branchCount) * Math.PI * 2 + hashNoise(branch * 7.3, position[0] + position[2]) * 0.9;
    const tilt = 0.62 + hashNoise(branch, position[2]) * 0.25;
    const limb = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.09, 2.2, 5), trunkMaterial);
    limb.position.set(Math.cos(angle) * 0.5, trunkHeight * (0.82 + branch * 0.05), Math.sin(angle) * 0.5);
    limb.rotation.z = -Math.cos(angle) * tilt;
    limb.rotation.x = Math.sin(angle) * tilt;
    limb.castShadow = true;
    group.add(limb);
    branchTips.push({
      x: Math.cos(angle) * (0.5 + Math.sin(tilt) * 1.6),
      y: trunkHeight * (0.82 + branch * 0.05) + Math.cos(tilt) * 1.6,
      z: Math.sin(angle) * (0.5 + Math.sin(tilt) * 1.6),
    });
  }

  // Canopy core: displaced icosahedron blobs over the branch tips — solid
  // volume so the crown has a real silhouette from any angle. Flat-shaded
  // with a green-biased two-tone vertex gradient (dark undersides).
  const cardGeometry = new THREE.PlaneGeometry(1.45, 1.45);
  const puffCount = branchTips.length + 3;
  for (let puff = 0; puff < puffCount; puff += 1) {
    const radius = (puff < branchTips.length ? 1.0 : 0.7) + hashNoise(puff * 3.7, position[0] + puff) * 0.5;
    const centre = puff < branchTips.length
      ? { x: branchTips[puff].x * 0.9, y: branchTips[puff].y + 0.4, z: branchTips[puff].z * 0.9 }
      : (() => {
          const angle = hashNoise(puff * 5.9, position[2]) * Math.PI * 2;
          const layer = puff - branchTips.length;
          return {
            x: Math.cos(angle) * (0.55 - layer * 0.12),
            y: trunkHeight + 2.1 + layer * 0.75,
            z: Math.sin(angle) * (0.55 - layer * 0.12),
          };
        })();
    const blobGeometry = new THREE.IcosahedronGeometry(radius, 2);
    const posAttr = blobGeometry.getAttribute('position');
    const vertex = new THREE.Vector3();
    const colors = new Float32Array(posAttr.count * 3);
    const blobSeed = puff * 13.1 + position[0] * 0.7 + position[2] * 1.3;
    for (let v = 0; v < posAttr.count; v += 1) {
      vertex.fromBufferAttribute(posAttr, v);
      const displacement = 1
        + (hashNoise(Math.round(vertex.x * 11) + blobSeed, Math.round(vertex.y * 13) - Math.round(vertex.z * 7)) - 0.5) * 0.5;
      vertex.multiplyScalar(displacement);
      posAttr.setXYZ(v, vertex.x, vertex.y, vertex.z);
      const heightT = THREE.MathUtils.clamp((vertex.y / radius) * 0.5 + 0.5, 0, 1);
      const shade = 0.5 + heightT * 0.45 + (hashNoise(v, blobSeed) - 0.5) * 0.1;
      colors[v * 3] = shade * 0.72;
      colors[v * 3 + 1] = shade;
      colors[v * 3 + 2] = shade * 0.68;
    }
    posAttr.needsUpdate = true;
    blobGeometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    blobGeometry.computeVertexNormals();
    const blob = new THREE.Mesh(blobGeometry, puff % 2 === 0 ? canopyShadeMaterial : canopyMaterial);
    blob.position.set(centre.x, centre.y, centre.z);
    blob.castShadow = true;
    group.add(blob);
    // Leaf-cluster cards hug the blob's surface as foliage texture — detail
    // on a solid volume, never a floating billboard.
    // 中式层叠冠盘: 水平叶盘自下而上收分, 底宽上窄如整形的园柏。
    const layerCount = crown === 'narrow' ? 5 : 4;
    for (let layer = 0; layer < layerCount; layer += 1) {
      const t = layer / (layerCount - 1);
      const layerY = centre.y - radius * 0.35 + (1 - t) * radius * 1.15;
      const layerRadius = radius * (crown === 'narrow' ? 0.85 - t * 0.55 : 1.15 - t * 0.7);
      const disc = new THREE.Mesh(cardGeometry, layer % 2 === 0 ? canopyMaterial : canopyShadeMaterial);
      disc.rotation.x = -Math.PI / 2;
      disc.rotation.z = hashNoise(puff * 3.3 + layer, position[0]) * Math.PI;
      disc.scale.set(layerRadius * 1.42, layerRadius * 1.06, 1);
      disc.position.set(centre.x, layerY, centre.z);
      disc.castShadow = true;
      disc.customDepthMaterial = canopyDepthMaterial;
      group.add(disc);
    }
    // 交叉竖卡补侧影, 平视时冠体也有叶量。
    for (let card = 0; card < 2; card += 1) {
      const cardAngle = hashNoise(puff * 7.7 + card, position[2]) * Math.PI * 2;
      const leaf = new THREE.Mesh(cardGeometry, card % 2 === 0 ? canopyMaterial : canopyShadeMaterial);
      leaf.position.set(centre.x + Math.cos(cardAngle) * radius * 0.3, centre.y + radius * 0.1, centre.z + Math.sin(cardAngle) * radius * 0.3);
      leaf.rotation.y = cardAngle + hashNoise(card, puff) * 1.4;
      leaf.rotation.x = (hashNoise(card, puff) - 0.5) * 0.5;
      leaf.scale.setScalar(radius * 0.72);
      leaf.castShadow = true;
      leaf.customDepthMaterial = canopyDepthMaterial;
      group.add(leaf);
    }
  }
  parent.add(group);
  return group;
}

function createRockShore(
  parent: THREE.Object3D,
  rockMaterial: THREE.Material,
  name: string,
): void {
  // 细腻化: 每块湖石独立色温 + 顶部苔痕 + 水线深色, 不再是 22 块同色塑料石。
  const mossMat = new THREE.MeshStandardMaterial({ color: 0x5a6b46, roughness: 1, metalness: 0 });
  for (let index = 0; index < 26; index += 1) {
    const angle = (index / 26) * Math.PI * 2 + hashAngle(index);
    const radius = PLAZA_RADIUS + 0.4 + hashNoise(index, 3) * 2.8;
    const scale = 0.7 + hashNoise(index, 7) * 1.6;
    // Detail level 1 plus per-vertex fbm displacement turns the icosphere
    // facets into weathered, jagged blocks; flat dodecahedra read as props.
    const geometry = new THREE.DodecahedronGeometry(scale, 1);
    const position = geometry.getAttribute('position');
    const vertex = new THREE.Vector3();
    const colors = new Float32Array(position.count * 3);
    const tint = 0.88 + hashNoise(index, 13) * 0.24;
    const wetLine = -0.25 + hashNoise(index, 15) * 0.2;
    for (let v = 0; v < position.count; v += 1) {
      vertex.fromBufferAttribute(position, v);
      const displacement = 1
        + (hashNoise(index * 131 + Math.round(vertex.x * 37), Math.round(vertex.y * 41 + vertex.z * 53)) - 0.5) * 0.5;
      vertex.multiplyScalar(displacement);
      // Flatten the base so each rock settles into the shoreline instead of
      // perching on a point.
      vertex.y *= 0.62;
      position.setXYZ(v, vertex.x, vertex.y, vertex.z);
      // 顶点色: 水下深、顶部苔绿过渡, 一块石头三种质感。
      const moss = THREE.MathUtils.clamp((vertex.y - 0.35) * 0.9, 0, 1) * (hashNoise(v, index) > 0.55 ? 1 : 0.25);
      const wet = vertex.y < wetLine ? 0.55 : 1;
      colors[v * 3] = tint * wet * (1 - moss * 0.25);
      colors[v * 3 + 1] = tint * wet * (1 - moss * 0.08);
      colors[v * 3 + 2] = tint * wet * (1 - moss * 0.3);
    }
    geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geometry.computeVertexNormals();
    const tinted = (rockMaterial as THREE.MeshStandardMaterial).clone();
    tinted.vertexColors = true;
    tinted.roughness = 0.93 + hashNoise(index, 17) * 0.06;
    const rock = new THREE.Mesh(geometry, tinted);
    rock.name = `${name}-${index}`;
    rock.position.set(Math.cos(angle) * radius, WATER_Y + 0.12 + hashNoise(index, 11) * 0.5, Math.sin(angle) * radius);
    rock.rotation.set(hashAngle(index * 3), hashAngle(index * 5), hashAngle(index * 7));
    // 大小错落: 主石踞坐、副石偎依, 不再是等距糖葫芦。
    const bulk = index % 5 === 0 ? 1.35 : 1;
    rock.scale.set(1.5 * bulk, 0.62 * bulk, 1.05 * bulk);
    rock.castShadow = true;
    rock.receiveShadow = true;
    parent.add(rock);
    // 主石头顶一簇苔: 小而扁的深绿体, 远看是斑、近看是绒。
    if (index % 4 === 0) {
      const moss = new THREE.Mesh(new THREE.IcosahedronGeometry(scale * 0.42, 1), mossMat);
      moss.position.set(rock.position.x, rock.position.y + scale * 0.42, rock.position.z);
      moss.scale.set(1.2, 0.35, 1);
      parent.add(moss);
    }
  }
}

function hashAngle(seed: number): number {
  const value = Math.sin(seed * 127.1) * 43758.5453;
  return (value - Math.floor(value)) * Math.PI * 2;
}

function hashNoise(seed: number, salt: number): number {
  const value = Math.sin(seed * 269.5 + salt * 183.3) * 43758.5453;
  return value - Math.floor(value);
}

function createBoat(parent: THREE.Object3D, materials: THREE.Material[], name: string, position: [number, number, number], rotationY: number, accent: number): THREE.Group {
  const hullMaterial = new THREE.MeshStandardMaterial({ color: 0x3a2c20, roughness: 0.78, metalness: 0 });
  const canopyMaterial = new THREE.MeshStandardMaterial({ color: 0x2c2620, roughness: 0.88, metalness: 0, side: THREE.DoubleSide });
  const ribMaterial = new THREE.MeshStandardMaterial({ color: 0x503c28, roughness: 0.85, metalness: 0 });
  const sailMaterial = new THREE.MeshStandardMaterial({ color: 0xd9cfb4, roughness: 0.92, metalness: 0, side: THREE.DoubleSide });
  materials.push(hullMaterial, canopyMaterial, ribMaterial, sailMaterial);
  const group = new THREE.Group();
  group.name = name;
  group.position.set(position[0], WATER_Y + 0.1, position[2]);
  group.rotation.y = rotationY;
  // Shadow map is on-demand (renderer.shadowMap.autoUpdate = false), so a
  // continuously bobbing boat must not cast a stale swimming shadow.

  // Hull: a half-ellipsoid shell flipped dome-down, rimmed with a gunwale
  // band; the keel sits just below the waterline.
  const hull = new THREE.Mesh(new THREE.SphereGeometry(1, 18, 12, 0, Math.PI * 2, 0, Math.PI / 2), hullMaterial);
  hull.scale.set(2.9, 0.62, 0.95);
  hull.rotation.x = Math.PI;
  hull.position.y = 0.18;
  group.add(hull);
  const gunwale = new THREE.Mesh(new THREE.TorusGeometry(1, 0.045, 6, 24), hullMaterial);
  gunwale.scale.set(2.62, 0.8, 1);
  gunwale.rotation.x = Math.PI / 2;
  gunwale.position.y = 0.16;
  group.add(gunwale);
  for (const benchX of [-1.2, 0.3, 1.4]) {
    const bench = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.05, 1.5), ribMaterial);
    bench.position.set(benchX, 0.12, 0);
    group.add(bench);
  }

  // Arched bamboo canopy over the stern half, stiffened by three rib rings.
  const canopy = new THREE.Mesh(
    new THREE.CylinderGeometry(0.62, 0.68, 2.0, 12, 1, true, 0, Math.PI),
    canopyMaterial,
  );
  canopy.rotation.z = Math.PI / 2;
  canopy.rotation.y = Math.PI / 2;
  canopy.position.set(-0.75, 0.42, 0);
  group.add(canopy);
  for (const ribX of [-1.55, -0.75, 0.05]) {
    const rib = new THREE.Mesh(new THREE.TorusGeometry(0.6, 0.025, 5, 12, Math.PI), ribMaterial);
    rib.rotation.y = Math.PI / 2;
    rib.position.set(ribX, 0.42, 0);
    group.add(rib);
  }

  // Mast with a belted, belly-curved sail forward of the canopy.
  const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.055, 2.9, 6), ribMaterial);
  mast.position.set(1.15, 1.35, 0);
  group.add(mast);
  const sailGeometry = new THREE.PlaneGeometry(1.35, 1.9, 6, 6);
  const sailPosition = sailGeometry.getAttribute('position');
  for (let v = 0; v < sailPosition.count; v += 1) {
    const localX = sailPosition.getX(v);
    const localY = sailPosition.getY(v);
    sailPosition.setZ(v, Math.cos(localX * 1.15) * 0.16 - Math.abs(localY) * 0.05);
    sailPosition.setY(v, localY * (1 - Math.max(0, localX) * 0.18));
  }
  sailGeometry.computeVertexNormals();
  const sail = new THREE.Mesh(sailGeometry, sailMaterial);
  sail.position.set(1.15, 1.85, 0.02);
  sail.rotation.y = 0.12;
  group.add(sail);
  for (const batten of [-0.7, -0.15, 0.4, 0.85]) {
    const battenMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.016, 1.28, 5), ribMaterial);
    battenMesh.rotation.z = Math.PI / 2;
    battenMesh.position.set(1.15 + Math.sin(batten * 1.15) * 0.1, 1.85 + batten, 0.02 + Math.cos(batten * 1.15) * 0.14);
    group.add(battenMesh);
  }
  // Stern scull oar.
  const oar = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.04, 2.6, 5), ribMaterial);
  oar.position.set(-2.1, 0.35, 0.3);
  oar.rotation.z = 0.9;
  oar.rotation.x = 0.25;
  group.add(oar);
  parent.add(group);
  return group;
}

function createGlowSpriteTexture(): THREE.CanvasTexture {
  // Shared soft halo used by lantern glow sprites: a two-stop radial falloff
  // so the additive sprite melts into the HDRI dusk instead of reading as a
  // hard billboard.
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('Canvas 2D context unavailable for glow sprite texture');
  const gradient = context.createRadialGradient(64, 64, 0, 64, 64, 64);
  gradient.addColorStop(0, 'rgba(255, 226, 172, 0.9)');
  gradient.addColorStop(0.35, 'rgba(255, 202, 134, 0.32)');
  gradient.addColorStop(1, 'rgba(255, 192, 122, 0)');
  context.fillStyle = gradient;
  context.fillRect(0, 0, 128, 128);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

function createLantern(parent: THREE.Object3D, materials: THREE.Material[], name: string, position: [number, number, number], warmColor: number, glowMaterials: THREE.MeshStandardMaterial[], glowSpriteMaterials: THREE.SpriteMaterial[], glowTexture: THREE.Texture): void {
  // 六角宫灯重制: 石础 + 竹节杆 + 六方灯笼(骨架+暖纱) + 宝盖 + 流苏, 体量不变、细节翻倍。
  const dark = new THREE.MeshStandardMaterial({ color: 0x2b241e, roughness: 0.72, metalness: 0.15 });
  const stoneBaseMat = new THREE.MeshStandardMaterial({ color: 0xb9b2a0, roughness: 0.85, metalness: 0 });
  materials.push(dark, stoneBaseMat);
  const base = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.36, 0.35, 8), stoneBaseMat);
  base.name = `${name}-base`;
  base.position.set(position[0], PLAZA_Y + 0.17, position[2]);
  base.castShadow = true;
  base.receiveShadow = true;
  parent.add(base);
  const post = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.075, 2.1, 8), dark);
  post.name = `${name}-post`;
  post.position.set(position[0], PLAZA_Y + 1.35, position[2]);
  post.castShadow = true;
  parent.add(post);
  // 竹节环两道, 近看有节。
  for (const ry of [PLAZA_Y + 0.9, PLAZA_Y + 1.7]) {
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.07, 0.018, 6, 12), dark);
    ring.rotation.x = Math.PI / 2;
    ring.position.set(position[0], ry, position[2]);
    parent.add(ring);
  }
  const glow = new THREE.MeshStandardMaterial({ color: warmColor, roughness: 0.5, metalness: 0, emissive: warmColor, emissiveIntensity: 0.85, transparent: true, opacity: 0.96 });
  materials.push(glow);
  glowMaterials.push(glow);
  // 灯纱六方体 + 六根骨架 + 上下灯盘。
  const lantern = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.22, 0.52, 6), glow);
  lantern.name = `${name}-lantern`;
  lantern.position.set(position[0], PLAZA_Y + 2.62, position[2]);
  parent.add(lantern);
  const ribMat = dark;
  for (let rib = 0; rib < 6; rib += 1) {
    const a = (rib / 6) * Math.PI * 2;
    const ribMesh = new THREE.Mesh(new THREE.BoxGeometry(0.025, 0.54, 0.025), ribMat);
    ribMesh.position.set(position[0] + Math.cos(a) * 0.245, PLAZA_Y + 2.62, position[2] + Math.sin(a) * 0.245);
    parent.add(ribMesh);
  }
  const trayTop = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.26, 0.06, 6), dark);
  trayTop.position.set(position[0], PLAZA_Y + 2.91, position[2]);
  parent.add(trayTop);
  const trayBottom = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.2, 0.06, 6), dark);
  trayBottom.position.set(position[0], PLAZA_Y + 2.33, position[2]);
  parent.add(trayBottom);
  const cap = new THREE.Mesh(new THREE.ConeGeometry(0.38, 0.22, 6), dark);
  cap.position.set(position[0], PLAZA_Y + 3.05, position[2]);
  cap.castShadow = true;
  parent.add(cap);
  const bead = new THREE.Mesh(new THREE.SphereGeometry(0.045, 8, 8), glow);
  bead.position.set(position[0], PLAZA_Y + 3.2, position[2]);
  parent.add(bead);
  // 流苏: 线 + 小坠, 风里才是灯。
  const tasselLine = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.3, 5), dark);
  tasselLine.position.set(position[0], PLAZA_Y + 2.15, position[2]);
  parent.add(tasselLine);
  const tassel = new THREE.Mesh(new THREE.ConeGeometry(0.05, 0.16, 8), glow);
  tassel.position.set(position[0], PLAZA_Y + 1.95, position[2]);
  parent.add(tassel);
  const halo = new THREE.SpriteMaterial({
    map: glowTexture,
    color: warmColor,
    transparent: true,
    opacity: 0.4,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  glowSpriteMaterials.push(halo);
  const haloSprite = new THREE.Sprite(halo);
  haloSprite.name = `${name}-halo`;
  haloSprite.position.set(position[0], PLAZA_Y + 2.62, position[2]);
  haloSprite.scale.setScalar(3.2);
  parent.add(haloSprite);
}

function createTreePit(parent: THREE.Object3D, x: number, z: number, radius: number, stoneMat: THREE.Material, soilMat: THREE.Material): void {  // 树池: 方形石框 + 下沉沃土, 让行道树“种”进台基而不是浮在石皮上。
  const curbH = 0.28;
  const half = radius + 0.55;
  const mkBar = (w: number, d: number, px: number, pz: number): void => {
    const bar = new THREE.Mesh(new THREE.BoxGeometry(w, curbH, d), stoneMat);
    bar.position.set(px, PLAZA_Y + curbH / 2, pz);
    bar.castShadow = true;
    bar.receiveShadow = true;
    parent.add(bar);
  };
  mkBar(half * 2 + 0.3, 0.3, x, z - half);
  mkBar(half * 2 + 0.3, 0.3, x, z + half);
  mkBar(0.3, half * 2 - 0.3, x - half, z);
  mkBar(0.3, half * 2 - 0.3, x + half, z);
  const soil = new THREE.Mesh(new THREE.CircleGeometry(radius + 0.35, 20), soilMat);
  soil.rotation.x = -Math.PI / 2;
  soil.position.set(x, PLAZA_Y + 0.03, z);
  soil.receiveShadow = true;
  parent.add(soil);
}

// 六角石灯笼: 基础→竿→中台→火袋→笠→宝珠, 通高约 1.9m。
// 台基上的“家具”而非“植被”: 石质与栏杆同语, 体量低矮不挡楼,
// 火袋一点暖光随暮色呼吸, 日夜皆宜——替代原来一圈挡视线的行道树。
function createStoneLantern(
  parent: THREE.Object3D,
  materials: THREE.Material[],
  stoneMat: THREE.Material,
  name: string,
  x: number,
  z: number,
  glowMaterials: THREE.MeshStandardMaterial[],
): void {
  const g = new THREE.Group();
  g.name = name;
  g.position.set(x, PLAZA_Y, z);
  g.rotation.y = hashNoise(x * 3.1, z * 1.7) * Math.PI;
  const add = (mesh: THREE.Mesh): void => {
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    g.add(mesh);
  };
  const base = new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.22, 0.52), stoneMat);
  base.position.y = 0.11;
  add(base);
  const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.11, 0.72, 6), stoneMat);
  shaft.position.y = 0.58;
  add(shaft);
  const mid = new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.12, 0.44), stoneMat);
  mid.position.y = 1.0;
  add(mid);
  const fireGlow = new THREE.MeshStandardMaterial({
    color: 0xe8b06a, roughness: 0.6, metalness: 0,
    emissive: 0xd98e58, emissiveIntensity: 0.4, transparent: true, opacity: 0.95,
  });
  materials.push(fireGlow);
  glowMaterials.push(fireGlow);
  const firebox = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.3, 0.3), fireGlow);
  firebox.name = `${name}-firebox`;
  firebox.position.y = 1.21;
  g.add(firebox);
  // 火袋四角柱 + 上下框, 把暖光“装”进石框里。
  const frameMat = stoneMat;
  for (const [fx, fz] of [[-0.16, -0.16], [0.16, -0.16], [-0.16, 0.16], [0.16, 0.16]] as Array<[number, number]>) {
    const post = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.34, 0.06), frameMat);
    post.position.set(fx, 1.21, fz);
    add(post);
  }
  const lid = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.1, 0.46), stoneMat);
  lid.position.y = 1.41;
  add(lid);
  const kasa = new THREE.Mesh(new THREE.ConeGeometry(0.44, 0.26, 6), stoneMat);
  kasa.position.y = 1.59;
  add(kasa);
  const jewel = new THREE.Mesh(new THREE.SphereGeometry(0.07, 8, 8), stoneMat);
  jewel.position.y = 1.76;
  add(jewel);
  parent.add(g);
}

// Per-tower near-field layout: 不再是一圈行道树墙(挡楼、挡水、挡落日,
// 与三楼气质皆不合)——改为“四松对称 + 石灯环道 + 六宫灯”的台基家具组合:
// 迎客松两两对称拱卫御路, 石灯笼沿缘排布压住大圆盘的空旷, 宫灯杆保留作
// 高点暖光。每楼松位/灯位微差, 远看是同一语系, 近看各有站位。
const LANDSCAPE_LAYOUTS: Record<PavilionId, {
  crown: 'broad' | 'narrow';
  /** 对称迎客松 [x, z, scale], 必成双, 御路轴线为对称轴。 */
  pines: Array<[number, number, number]>;
  /** 石灯笼环道: 角度(度, 0=+x, 90=+z御路) + 半径, 御路口留空。 */
  stoneLanternRing: Array<[number, number]>;
  lanterns: Array<[number, number]>;
}> = {
  yueyang: {
    crown: 'broad',
    pines: [[-10.5, 15.5, 0.8], [10.5, 15.5, 0.8], [-19, -8, 0.95], [19, -8, 0.95]],
    stoneLanternRing: [[0, 29.5], [45, 29.5], [135, 29.5], [180, 29.5], [225, 29.5], [270, 29.5], [315, 29.5], [72, 31], [108, 31]],
    lanterns: [[-8.4, 8.4], [8.4, 8.4], [-19, -19], [19, -19], [-22, 3], [22, 3]],
  },
  huanghe: {
    crown: 'narrow',
    pines: [[-11, 15, 0.85], [11, 15, 0.85], [-20, -7, 1.0], [20, -7, 1.0]],
    stoneLanternRing: [[0, 29.5], [45, 29.5], [135, 29.5], [180, 29.5], [225, 29.5], [270, 29.5], [315, 29.5], [72, 31], [108, 31]],
    lanterns: [[-9.5, 7], [9.5, 7], [-17, -17], [17, -17], [-24, -4], [24, -4]],
  },
  tengwang: {
    crown: 'broad',
    pines: [[-10, 16, 0.8], [10, 16, 0.8], [-21, -6, 0.9], [21, -6, 0.9]],
    stoneLanternRing: [[0, 29.5], [45, 29.5], [135, 29.5], [180, 29.5], [225, 29.5], [270, 29.5], [315, 29.5], [72, 31], [108, 31]],
    lanterns: [[-7, 9.5], [7, 9.5], [-20, -16], [20, -16], [-18, 16], [18, 16]],
  },
};

function createLandscape(
  id: PavilionId,
  quality: 'hero' | 'standard' | 'mobile',
  shared: { canopyWarm: THREE.MeshStandardMaterial; canopyCool: THREE.MeshStandardMaterial; canopyDark: THREE.MeshStandardMaterial; canopyWarmShade: THREE.MeshStandardMaterial; canopyCoolShade: THREE.MeshStandardMaterial; canopyDarkShade: THREE.MeshStandardMaterial; canopyDepthMaterial: THREE.MeshDepthMaterial; trunk: THREE.Material; rock: THREE.Material },
  glowMaterials: THREE.MeshStandardMaterial[],
  glowSpriteMaterials: THREE.SpriteMaterial[],
  glowTexture: THREE.Texture,
): LandscapeBuild {
  const root = new THREE.Group();
  root.name = `${id}-interpretive-landscape`;
  const materials: THREE.Material[] = [];
  const trees: THREE.Group[] = [];
  const near = new THREE.Group();
  near.name = `${id}-near-site-layer`;
  near.userData.sceneLayer = 'near';
  const mid = new THREE.Group();
  mid.name = `${id}-mid-site-layer`;
  mid.userData.sceneLayer = 'mid';
  root.add(near, mid);
  const boats: THREE.Group[] = [];

  // 迎客松: 四株对称, 御路两侧各一对近景、背后各一对远景。
  // 石灯笼: 沿缘环道, 御路口留空, 火袋暖光随暮色呼吸。
  const canopy = id === 'tengwang' ? shared.canopyWarm : id === 'huanghe' ? shared.canopyDark : shared.canopyCool;
  const canopyShade = id === 'tengwang' ? shared.canopyWarmShade : id === 'huanghe' ? shared.canopyDarkShade : shared.canopyCoolShade;
  const layout = LANDSCAPE_LAYOUTS[id];
  const pitStone = new THREE.MeshStandardMaterial({ color: 0xa8a191, roughness: 0.85, metalness: 0 });
  const pitSoil = new THREE.MeshStandardMaterial({ color: 0x4a3a2a, roughness: 1, metalness: 0 });
  const stoneLanternMat = new THREE.MeshStandardMaterial({ color: 0xb5ae9c, roughness: 0.82, metalness: 0, envMapIntensity: 0.4 });
  materials.push(pitStone, pitSoil, stoneLanternMat);
  layout.pines.forEach(([px, pz, pineScale], index) => {
    // 相邻两株深浅错开, 对称不呆板。
    const treeCanopy = index % 2 === 0 ? canopy : canopyShade;
    createTreePit(near, px, pz, 0.9 * pineScale, pitStone, pitSoil);
    trees.push(createTree(near, treeCanopy, canopyShade, shared.canopyDepthMaterial, shared.trunk, `${id}-pine-${index}`, [px, PLAZA_Y + 0.05, pz], pineScale, layout.crown));
  });
  layout.stoneLanternRing.forEach(([degrees, radius], index) => {
    const angle = (degrees * Math.PI) / 180;
    createStoneLantern(near, materials, stoneLanternMat, `${id}-stone-lantern-${index}`, Math.cos(angle) * radius, Math.sin(angle) * radius, glowMaterials);
  });

  layout.lanterns.forEach(([lanternX, lanternZ], index) => {
    createLantern(near, materials, `${id}-lantern-${index}`, [lanternX, 0, lanternZ], 0xd98e58, glowMaterials, glowSpriteMaterials, glowTexture);
  });

  if (id === 'yueyang') {
    boats.push(createBoat(mid, materials, `${id}-sail-1`, [-54, 0, -66], 0.4, 0x8b5d3f));
    boats.push(createBoat(mid, materials, `${id}-sail-2`, [44, 0, -82], -0.25, 0x9a6a45));
    // Junshan sits far enough out that the dawn fog grades it into the sky —
    // up close the bank sheet would break the 洞庭一碧 emptiness. The tones
    // stay pale grey-green: dark ridges mirror in the water as heavy black
    // smears, which reads wrong against a milky dawn lake.
  } else if (id === 'huanghe') {
    boats.push(createBoat(mid, materials, `${id}-river-boat-1`, [-50, 0, -64], 0.3, 0x8b5d3f));
    // Distant Wuhan-style river city silhouette across the water.
    const cityMaterial = new THREE.MeshStandardMaterial({ color: 0x4c545c, roughness: 1, metalness: 0 });
    materials.push(cityMaterial);
    for (let index = -9; index <= 9; index += 1) {
      const width = 3 + ((index + 9) % 3) * 1.6;
      const height = 4 + ((index * 13) % 7 + 7) * 1.35;
      const block = new THREE.Mesh(new THREE.BoxGeometry(width, height, 3.2), cityMaterial);
      block.name = `${id}-river-city-${index}`;
      block.position.set(index * 7.2, WATER_Y + height * 0.42, -96 - Math.abs(index % 2) * 6);
      mid.add(block);
    }
    const tower = new THREE.Mesh(new THREE.ConeGeometry(2.6, 9, 8), cityMaterial);
    tower.name = `${id}-landmark-pagoda`;
    tower.position.set(-14, WATER_Y + 4.4, -92);
    mid.add(tower);
  } else {
    boats.push(createBoat(mid, materials, `${id}-river-boat-1`, [-46, 0, -62], -0.2, 0x9a5c42));
    boats.push(createBoat(mid, materials, `${id}-river-boat-2`, [40, 0, -78], 0.35, 0x8b5d3f));
  }

  if (quality === 'mobile') mid.visible = false;
  root.userData.sceneLayers = { near, mid };
  root.userData.interpretive = true;
  root.userData.sourcePackageStatus = getSceneSpec(id).packageStatus;
  return { root, materials, boats, trees };
}

// ---------------------------------------------------------------------------
// Animated details: bird flock (孤鹜/雁阵), boat bobbing, lantern breathing.
// ---------------------------------------------------------------------------

type BirdFlock = { group: THREE.Group; update: (elapsed: number, deltaSeconds: number) => void };

// 官方高精飞鹳 (three.js Stork.glb, Draco 压缩): 专业建模 + 自带扇翅飞行动画,
// 作为孤鹜的具象载体; 程序化剪影鸟仅在加载失败时回退。
let storkLoader: GLTFLoader | null = null;
function loadStork(onDone: (gltf: { scene: THREE.Group; animations: THREE.AnimationClip[] }) => void, onError: () => void): void {
  if (!storkLoader) {
    storkLoader = new GLTFLoader();
    const draco = new DRACOLoader();
    draco.setDecoderPath(assetUrl('/assets/draco/'));
    storkLoader.setDRACOLoader(draco);
  }
    storkLoader.load(assetUrl('/assets/bird/stork.glb'), onDone, undefined, onError);
}

type BirdRecord = {
  pivot: THREE.Group;
  right: THREE.Mesh | null;
  left: THREE.Mesh | null;
  phase: number;
  mixer?: THREE.AnimationMixer;
};

function buildProceduralWings(material: THREE.MeshBasicMaterial, wingSpan: number): { right: THREE.Mesh; left: THREE.Mesh } {
  const wingGeometry = new THREE.BufferGeometry();
  wingGeometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array([
    0.3, 0, 0.14,   -0.4, 0, 0.24,   0.05, 0.1, wingSpan * 0.62,
    -0.4, 0, 0.24,  -0.12, 0.14, wingSpan,   0.05, 0.1, wingSpan * 0.62,
  ]), 3));
  wingGeometry.computeVertexNormals();
  const right = new THREE.Mesh(wingGeometry, material);
  const left = new THREE.Mesh(wingGeometry, material);
  left.scale.z = -1;
  return { right, left };
}

function buildProceduralSoloBird(pivot: THREE.Group, s: number, material: THREE.MeshBasicMaterial): { right: THREE.Mesh; left: THREE.Mesh } {
  const body = new THREE.Mesh(new THREE.SphereGeometry(0.5, 10, 8), material);
  body.scale.set(2.05 * s, 0.42 * s, 0.5 * s);
  pivot.add(body);
  const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.07 * s, 0.15 * s, 0.6 * s, 6), material);
  neck.position.set(0.9 * s, 0.3 * s, 0);
  neck.rotation.z = -0.75;
  pivot.add(neck);
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.16 * s, 8, 6), material);
  head.position.set(1.34 * s, 0.56 * s, 0);
  pivot.add(head);
  const tail = new THREE.Mesh(new THREE.ConeGeometry(0.2 * s, 0.85 * s, 6), material);
  tail.position.set(-1.1 * s, 0.1 * s, 0);
  tail.rotation.z = Math.PI / 2 + 0.22;
  pivot.add(tail);
  return buildProceduralWings(material, 1.55 * s);
}

function createBirdFlock(count: number, options: { solo?: boolean } = {}): BirdFlock {
  const solo = options.solo === true;
  const group = new THREE.Group();
  group.name = solo ? 'poetic-solo-duck' : 'poetic-bird-flock';
  const material = new THREE.MeshBasicMaterial({ color: 0x2c2521, side: THREE.DoubleSide, fog: false });
  const flapSpeed = solo ? 3.4 : 7.5;
  const birds: BirdRecord[] = [];
  for (let index = 0; index < count; index += 1) {
    const pivot = new THREE.Group();
    const bird: BirdRecord = { pivot, right: null, left: null, phase: index * 1.31 };
    if (solo) {
      // 官方 Stork 模型: 模型 +z 前向旋转到世界 +x 航向, 自带扇翅动画循环。
      void loadStork((gltf) => {
        const model = gltf.scene;
        // 该资产原始建模比例巨大 (~1500 单位): 按包围盒归一化到真实鸟尺寸。
        const raw = new THREE.Box3().setFromObject(model);
        const rawSpan = Math.max(raw.max.x - raw.min.x, raw.max.y - raw.min.y, raw.max.z - raw.min.z) || 1;
        model.scale.setScalar(2.4 / rawSpan);
        model.rotation.y = Math.PI / 2;
        const centred = new THREE.Box3().setFromObject(model);
        const centre = centred.getCenter(new THREE.Vector3());
        model.position.sub(centre);
        model.traverse((o) => { if ((o as THREE.Mesh).isMesh) o.castShadow = false; });
        pivot.add(model);
        if (gltf.animations.length > 0) {
          bird.mixer = new THREE.AnimationMixer(model);
          bird.mixer.clipAction(gltf.animations[0]).play();
        }
      }, () => {
        const wings = buildProceduralSoloBird(pivot, 2.1, material);
        bird.right = wings.right;
        bird.left = wings.left;
      });
    } else {
      const wings = buildProceduralWings(material, 1.05);
      bird.right = wings.right;
      bird.left = wings.left;
      // V formation trailing behind the leader.
      const rank = Math.ceil(index / 2);
      const side = index % 2 === 0 ? 1 : -1;
      pivot.position.set(-rank * 1.7, -rank * 0.18, side * rank * 1.1);
    }
    pivot.userData.phase = index * 1.31;
    group.add(pivot);
    birds.push(bird);
  }
  let baseX = -140;
  return {
    group,
    update: (elapsed: number, deltaSeconds: number) => {
      baseX += solo ? 0.01 : 0.016;
      if (baseX > 180) baseX = solo ? -120 : -200;
      if (solo) {
        group.position.set(baseX, 15.5 + Math.sin(elapsed * 0.2) * 1.4, -14);
        group.rotation.y = Math.PI * 0.03;
      } else {
        group.position.set(baseX, 20 + Math.sin(elapsed * 0.22) * 1.6, -26);
        group.rotation.y = Math.PI * 0.04;
      }
      for (const bird of birds) {
        if (bird.mixer) {
          bird.mixer.update(deltaSeconds);
          continue;
        }
        if (!bird.right || !bird.left) continue;
        // 扇展-滑翔节律: 振幅被慢周期包络调制, 峰值间翼面回到上扬滑翔位。
        const envelope = solo ? Math.max(0.15, Math.sin(elapsed * 0.85 + bird.phase) ** 2) : 1;
        const flap = Math.sin(elapsed * flapSpeed + bird.phase) * envelope + (solo ? 0.18 : 0);
        const amp = solo ? 0.6 : 0.55;
        bird.right.rotation.x = -flap * amp;
        bird.left.rotation.x = flap * amp;
        bird.pivot.position.y = bird.pivot.userData.baseY ?? (bird.pivot.userData.baseY = bird.pivot.position.y);
        bird.pivot.position.y = (bird.pivot.userData.baseY as number) + Math.sin(elapsed * 1.4 + bird.phase) * 0.24;
      }
    },
  };
}

// ---------------------------------------------------------------------------

export function createSceneEnvironment(
  scene: THREE.Scene,
  quality: 'hero' | 'standard' | 'mobile',
  renderer: THREE.WebGLRenderer,
): SceneEnvironmentRuntime {
  const root = new THREE.Group();
  root.name = 'source-backed-poetic-environment';

  const pmremGenerator = new THREE.PMREMGenerator(renderer);
  const hdriLoader = new RGBELoader();
  const hdriTextures = new Map<PavilionId, THREE.Texture>();
  const hdriEnvironments = new Map<PavilionId, THREE.Texture>();
  const hdriTargets = new Map<PavilionId, THREE.WebGLRenderTarget>();
  const skyLoads = new Map<PavilionId, Promise<void>>();
  let environmentDisposed = false;
  const skyMeshes = new Map<PavilionId, Sky>();

  // --- Terrace plaza (near field) --------------------------------------
  // Paving bakes cost real startup time (fbm per pixel), so hero gets the
  // 2048px master, standard stays at 1536, mobile drops to 768 — slab joints
  // and per-slab tone survive the difference, the bake does not quadruple.
  const stoneTextures = createStoneSurfaceTextures('#97907e', quality === 'hero' ? 2048 : quality === 'standard' ? 1536 : 768);
  const plazaWorldSize = PLAZA_RADIUS * 2;
  setWorldRepeat(stoneTextures.albedo, 4.25, plazaWorldSize);
  setWorldRepeat(stoneTextures.roughness, 4.25, plazaWorldSize);
  setWorldRepeat(stoneTextures.normal, 4.25, plazaWorldSize);
  const plaza = new THREE.Mesh(
    new THREE.CircleGeometry(PLAZA_RADIUS, 128),
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: stoneTextures.albedo,
      roughnessMap: stoneTextures.roughness,
      normalMap: stoneTextures.normal,
      normalScale: new THREE.Vector2(0.85, 0.85),
      roughness: 1,
      metalness: 0.02,
      envMapIntensity: 0.5,
    }),
  );
  plaza.name = 'scene-terrace-plaza';
  plaza.rotation.x = -Math.PI / 2;
  plaza.position.y = PLAZA_Y;
  plaza.receiveShadow = true;
  root.add(plaza);

  // --- 台基细腻化: 压边石环 + 同心御环 + 中央团花, 把“一张石皮”做成可读的铺装 ---
  // 三层同心环以毫米级抬升叠放(多边形偏移兜底), 近看有收边、远看有向心层次。
  {
    const curbMat = new THREE.MeshStandardMaterial({ color: 0x8a8272, roughness: 0.82, metalness: 0.02, envMapIntensity: 0.4 });
    const curb = new THREE.Mesh(new THREE.RingGeometry(PLAZA_RADIUS - 0.85, PLAZA_RADIUS - 0.05, 128), curbMat);
    curb.name = 'scene-plaza-curb';
    curb.rotation.x = -Math.PI / 2;
    curb.position.y = PLAZA_Y + 0.012;
    curb.receiveShadow = true;
    root.add(curb);
    const ringMat = new THREE.MeshStandardMaterial({ color: 0x7d7666, roughness: 0.9, metalness: 0, envMapIntensity: 0.3 });
    for (const [inner, outer, y] of [[21.5, 22.1, 0.008], [13.2, 13.55, 0.009], [6.4, 6.7, 0.01]] as Array<[number, number, number]>) {
      const ring = new THREE.Mesh(new THREE.RingGeometry(inner, outer, 96), ringMat);
      ring.name = 'scene-plaza-ring';
      ring.rotation.x = -Math.PI / 2;
      ring.position.y = PLAZA_Y + y;
      ring.receiveShadow = true;
      root.add(ring);
    }
    // 中央团花: 深色团龙底 + 浅色八瓣线, 纯程序化 Canvas, 不新增贴图资产。
    const medalCanvas = document.createElement('canvas');
    medalCanvas.width = 512;
    medalCanvas.height = 512;
    const mctx = medalCanvas.getContext('2d');
    if (mctx) {
      mctx.fillStyle = '#847c6a';
      mctx.fillRect(0, 0, 512, 512);
      mctx.translate(256, 256);
      for (let petal = 0; petal < 8; petal += 1) {
        mctx.save();
        mctx.rotate((petal / 8) * Math.PI * 2);
        mctx.strokeStyle = 'rgba(240,234,218,0.85)';
        mctx.lineWidth = 7;
        mctx.beginPath();
        mctx.ellipse(0, -118, 44, 96, 0, 0, Math.PI * 2);
        mctx.stroke();
        mctx.strokeStyle = 'rgba(60,52,42,0.5)';
        mctx.lineWidth = 3;
        mctx.beginPath();
        mctx.ellipse(0, -118, 30, 78, 0, 0, Math.PI * 2);
        mctx.stroke();
        mctx.restore();
      }
      mctx.strokeStyle = 'rgba(240,234,218,0.9)';
      mctx.lineWidth = 10;
      mctx.beginPath();
      mctx.arc(0, 0, 52, 0, Math.PI * 2);
      mctx.stroke();
      mctx.fillStyle = 'rgba(60,52,42,0.75)';
      mctx.beginPath();
      mctx.arc(0, 0, 30, 0, Math.PI * 2);
      mctx.fill();
    }
    const medalTex = new THREE.CanvasTexture(medalCanvas);
    medalTex.colorSpace = THREE.SRGBColorSpace;
    medalTex.anisotropy = 8;
    const medal = new THREE.Mesh(
      new THREE.CircleGeometry(5.2, 64),
      new THREE.MeshStandardMaterial({ map: medalTex, roughness: 0.8, metalness: 0.02, envMapIntensity: 0.45 }),
    );
    medal.name = 'scene-plaza-medallion';
    medal.rotation.x = -Math.PI / 2;
    medal.position.y = PLAZA_Y + 0.014;
    medal.receiveShadow = true;
    root.add(medal);
    // 水线泡沫: 台基与湖面交界的半透明碎浪环, 让“石盘浮于水”有呼吸感。
    const foamCanvas = document.createElement('canvas');
    foamCanvas.width = 256;
    foamCanvas.height = 16;
    const fctx = foamCanvas.getContext('2d');
    if (fctx) {
      fctx.clearRect(0, 0, 256, 16);
      for (let i = 0; i < 220; i += 1) {
        const x = hashNoise(i, 77) * 256;
        const w = 2 + hashNoise(i, 78) * 7;
        fctx.fillStyle = `rgba(235,242,238,${0.25 + hashNoise(i, 79) * 0.5})`;
        fctx.fillRect(x, 4 + hashNoise(i, 80) * 8, w, 1.5 + hashNoise(i, 81) * 2);
      }
    }
    const foamTex = new THREE.CanvasTexture(foamCanvas);
    foamTex.wrapS = THREE.RepeatWrapping;
    foamTex.repeat.set(24, 1);
    const foam = new THREE.Mesh(
      new THREE.RingGeometry(PLAZA_RADIUS + 0.35, PLAZA_RADIUS + 1.6, 128),
      new THREE.MeshBasicMaterial({ map: foamTex, transparent: true, opacity: 0.55, depthWrite: false, fog: true }),
    );
    foam.name = 'scene-shore-foam';
    foam.rotation.x = -Math.PI / 2;
    foam.position.y = WATER_Y + 0.06;
    foam.renderOrder = 3;
    root.add(foam);
  }

  const skirtMaterial = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.98, metalness: 0, side: THREE.DoubleSide });
  // 裙墙水渍：1x64 纵向渐变（上干下湿、底部微绿），圆柱 UV 的 v=0 在底部，
  // 正好对应画布底行。不动几何不动深度，只给 flat color 一层水线。
  {
    const gradCanvas = document.createElement('canvas');
    gradCanvas.width = 2;
    gradCanvas.height = 64;
    const gradCtx = gradCanvas.getContext('2d');
    if (gradCtx) {
      const grad = gradCtx.createLinearGradient(0, 0, 0, 64);
      grad.addColorStop(0, '#7b7566');
      grad.addColorStop(0.62, '#6e685c');
      grad.addColorStop(0.85, '#54503f');
      grad.addColorStop(1, '#424b38');
      gradCtx.fillStyle = grad;
      gradCtx.fillRect(0, 0, 2, 64);
      const gradTexture = new THREE.CanvasTexture(gradCanvas);
      gradTexture.colorSpace = THREE.SRGBColorSpace;
      skirtMaterial.map = gradTexture;
    }
  }
  const skirt = new THREE.Mesh(
    new THREE.CylinderGeometry(PLAZA_RADIUS + 0.15, PLAZA_RADIUS + 0.55, PLAZA_Y - (WATER_Y - 0.3), 96, 1, true),
    skirtMaterial,
  );
  skirt.name = 'scene-terrace-skirt';
  skirt.position.y = (PLAZA_Y + (WATER_Y - 0.3)) / 2;
  root.add(skirt);

  const rockTextures = createRockSurfaceTextures('#6f6a60', quality === 'hero' ? 1024 : 512);
  setWorldRepeat(rockTextures.albedo, 3, 6);
  setWorldRepeat(rockTextures.normal, 3, 6);
  const rockMaterial = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: rockTextures.albedo,
    normalMap: rockTextures.normal,
    roughness: 0.96,
    metalness: 0,
  });
  createRockShore(root, rockMaterial, 'scene-shore-rock');

  // --- Terrace balustrade (望柱 + 寻杖栏杆) & front stair ----------------
  // 细腻化重制: 车旋望柱(鼓镜+束腰+仰莲+宝珠)、宝瓶纹栏板、打磨寻杖、地栿压边。
  // 仍全实例化, 6 draw calls 内解决一圈 72 间。
  const balustradeStone = new THREE.MeshStandardMaterial({ color: 0xd6d0bf, roughness: 0.62, metalness: 0.02, envMapIntensity: 0.5 });
  const balustradeStoneDark = new THREE.MeshStandardMaterial({ color: 0xb9b2a0, roughness: 0.78, metalness: 0, envMapIntensity: 0.35 });
  const railPolish = new THREE.MeshStandardMaterial({ color: 0xded8c6, roughness: 0.42, metalness: 0.04, envMapIntensity: 0.65 });
  // 栏板宝瓶纹: 程序化浅浮雕 Canvas, 既是 albedo 也是 bump, 近看不再是白板。
  const panelTexCanvas = document.createElement('canvas');
  panelTexCanvas.width = 256;
  panelTexCanvas.height = 64;
  const pctx = panelTexCanvas.getContext('2d');
  if (pctx) {
    pctx.fillStyle = '#d6d0bf';
    pctx.fillRect(0, 0, 256, 64);
    pctx.strokeStyle = 'rgba(90,80,64,0.55)';
    pctx.lineWidth = 2;
    pctx.strokeRect(4, 4, 248, 56);
    for (let v = 0; v < 4; v += 1) {
      const cx = 32 + v * 64;
      pctx.beginPath();
      pctx.ellipse(cx, 32, 14, 20, 0, 0, Math.PI * 2);
      pctx.stroke();
      pctx.beginPath();
      pctx.arc(cx, 32, 5, 0, Math.PI * 2);
      pctx.stroke();
      pctx.beginPath();
      pctx.moveTo(cx - 22, 32);
      pctx.lineTo(cx - 12, 32);
      pctx.moveTo(cx + 12, 32);
      pctx.lineTo(cx + 22, 32);
      pctx.stroke();
    }
  }
  const panelTex = new THREE.CanvasTexture(panelTexCanvas);
  panelTex.colorSpace = THREE.SRGBColorSpace;
  panelTex.wrapS = THREE.RepeatWrapping;
  panelTex.anisotropy = 8;
  const panelMat = new THREE.MeshStandardMaterial({ map: panelTex, bumpMap: panelTex, bumpScale: 0.6, roughness: 0.7, metalness: 0, envMapIntensity: 0.4 });
  // 车旋望柱剖面: 方础→鼓镜→束腰→仰莲→柱身→宝珠, Lathe 一次车出。
  const postProfile: THREE.Vector2[] = [];
  postProfile.push(new THREE.Vector2(0.16, 0));
  postProfile.push(new THREE.Vector2(0.16, 0.08));
  postProfile.push(new THREE.Vector2(0.11, 0.12));
  postProfile.push(new THREE.Vector2(0.085, 0.3));
  postProfile.push(new THREE.Vector2(0.105, 0.52));
  postProfile.push(new THREE.Vector2(0.085, 0.72));
  postProfile.push(new THREE.Vector2(0.11, 0.82));
  postProfile.push(new THREE.Vector2(0.07, 0.88));
  postProfile.push(new THREE.Vector2(0.0, 1.02));
  const postGeo = new THREE.LatheGeometry(postProfile, 10);
  const bldRadius = PLAZA_RADIUS - 0.3;
  const postCount = 72;
  const angleStep = (Math.PI * 2) / postCount;
  const balusterDummy = new THREE.Object3D();
  const postMesh = new THREE.InstancedMesh(postGeo, balustradeStone, postCount);
  const capMesh = new THREE.InstancedMesh(new THREE.SphereGeometry(0.13, 12, 10), railPolish, postCount);
  const panelMesh = new THREE.InstancedMesh(new THREE.BoxGeometry(2.9, 0.42, 0.09), panelMat, postCount);
  const railMesh = new THREE.InstancedMesh(new THREE.BoxGeometry(2.96, 0.12, 0.16), railPolish, postCount);
  const plinthMesh = new THREE.InstancedMesh(new THREE.BoxGeometry(3.0, 0.16, 0.24), balustradeStoneDark, postCount);
  const stairAngle = Math.PI / 2; // +z front, facing the default camera corridor
  for (let index = 0; index < postCount; index += 1) {
    const angle = index * angleStep;
    const inStairGap = Math.abs(Math.atan2(Math.sin(angle - stairAngle), Math.cos(angle - stairAngle))) < angleStep * 2.6;
    const midAngle = angle + angleStep / 2;
    const chord = 2 * bldRadius * Math.sin(angleStep / 2);
    const faceTangent = -(midAngle + Math.PI / 2);
    balusterDummy.rotation.set(0, faceTangent, 0);
    balusterDummy.scale.set(1, 1, 1);
    const px = Math.cos(angle) * bldRadius;
    const pz = Math.sin(angle) * bldRadius;
    // 车旋望柱立于地栿之上, 柱础与地面齐平。
    balusterDummy.position.set(px, PLAZA_Y + 0.02, pz);
    balusterDummy.updateMatrix();
    postMesh.setMatrixAt(index, balusterDummy.matrix);
    if (inStairGap) {
      // Zero-scale hides the panel/rail across the stair opening while the
      // posts keep marking the rim.
      balusterDummy.scale.setScalar(0.0001);
      balusterDummy.updateMatrix();
    }
    balusterDummy.position.set(Math.cos(midAngle) * bldRadius, PLAZA_Y + 0.52, Math.sin(midAngle) * bldRadius);
    balusterDummy.scale.x = inStairGap ? 0.0001 : chord / 2.9;
    balusterDummy.scale.y = 1;
    balusterDummy.scale.z = 1;
    balusterDummy.updateMatrix();
    panelMesh.setMatrixAt(index, balusterDummy.matrix);
    // 地栿: 栏板之下的一圈压边石, 交圈收口。
    balusterDummy.position.y = PLAZA_Y + 0.1;
    balusterDummy.updateMatrix();
    plinthMesh.setMatrixAt(index, balusterDummy.matrix);
    balusterDummy.position.y = PLAZA_Y + 0.92;
    balusterDummy.updateMatrix();
    railMesh.setMatrixAt(index, balusterDummy.matrix);
    if (!inStairGap) {
      // 宝珠立于柱头仰莲之上。
      balusterDummy.position.set(px, PLAZA_Y + 1.12, pz);
      balusterDummy.scale.setScalar(1);
      balusterDummy.updateMatrix();
      capMesh.setMatrixAt(index, balusterDummy.matrix);
    } else {
      balusterDummy.scale.setScalar(0.0001);
      balusterDummy.updateMatrix();
      capMesh.setMatrixAt(index, balusterDummy.matrix);
    }
  }
  for (const mesh of [postMesh, capMesh, panelMesh, railMesh, plinthMesh]) {
    mesh.instanceMatrix.setUsage(THREE.StaticDrawUsage);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    root.add(mesh);
  }

  // 御路踏道: 五级 + 垂带 + 中央御路浮雕(团花), 不再是三块白板。
  const stepWidth = 7.2;
  const stepDepth = 0.62;
  const stepRiserMat = new THREE.MeshStandardMaterial({ color: 0x9a937f, roughness: 0.85, metalness: 0 });
  for (let index = 0; index < 5; index += 1) {
    const step = new THREE.Mesh(new THREE.BoxGeometry(stepWidth, 0.26, stepDepth), index === 2 ? panelMat : balustradeStone);
    step.name = `scene-front-step-${index}`;
    step.position.set(0, PLAZA_Y - 0.12 - index * 0.26, bldRadius + 0.3 + index * stepDepth);
    step.castShadow = true;
    step.receiveShadow = true;
    root.add(step);
  }
  for (const side of [-1, 1]) {
    const cheek = new THREE.Mesh(new THREE.BoxGeometry(0.6, 1.5, stepDepth * 5 + 0.4), balustradeStoneDark);
    cheek.position.set(side * (stepWidth / 2 + 0.3), PLAZA_Y - 0.3, bldRadius + 0.3 + stepDepth * 2);
    cheek.castShadow = true;
    cheek.receiveShadow = true;
    root.add(cheek);
    // 垂带端头小石狮(抽象): 球体 + 方座, 点到为止不抢戏。
    const lionBase = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.35, 0.55), balustradeStoneDark);
    lionBase.position.set(side * (stepWidth / 2 + 0.3), PLAZA_Y + 0.62, bldRadius + 0.1);
    lionBase.castShadow = true;
    root.add(lionBase);
    const lion = new THREE.Mesh(new THREE.SphereGeometry(0.24, 12, 10), balustradeStone);
    lion.position.set(side * (stepWidth / 2 + 0.3), PLAZA_Y + 0.98, bldRadius + 0.1);
    lion.scale.set(1, 1.15, 1);
    lion.castShadow = true;
    root.add(lion);
  }

  // --- Water (middle field, runs to the fogged horizon) -----------------
  let water: Water | null = null;
  if (quality === 'mobile') {
    // 移动廉价水：无镜面反射，只吃解析光高光 + 雾。 detachment-free：
    // 一片 MeshStandardMaterial 水色平面，掠射角仍有太阳碎光可读，
    // 代价是一次普通绘制，而不是整场景镜像重渲染。
    const cheapWater = new THREE.Mesh(
      new THREE.PlaneGeometry(WATER_HALF_EXTENT * 2, WATER_HALF_EXTENT * 2),
      new THREE.MeshStandardMaterial({
        color: new THREE.Color(TOWER_SKIES.yueyang.waterColor),
        roughness: 0.18,
        metalness: 0.55,
        transparent: true,
        opacity: 0.9,
        fog: true,
      }),
    );
    cheapWater.name = 'poetic-river-or-lake';
    cheapWater.rotation.x = -Math.PI / 2;
    cheapWater.position.y = WATER_Y;
    root.add(cheapWater);
  } else {
    water = new Water(new THREE.PlaneGeometry(WATER_HALF_EXTENT * 2, WATER_HALF_EXTENT * 2), {
      // Real-time planar reflection. Cost is bought back with *resolution*,
      // never with update rate — see the note on the mirror below.
      textureWidth: quality === 'hero' ? 1024 : 640,
      textureHeight: quality === 'hero' ? 1024 : 640,
      waterNormals: createWaterNormalTexture(quality),
      sunDirection: new THREE.Vector3(...TOWER_SKIES.yueyang.sunDirection).normalize(),
      sunColor: 0xd9c18d,
      waterColor: 0x496d75,
      distortionScale: 1.9,
      fog: true,
    });
    water.name = 'poetic-river-or-lake';
    water.rotation.x = -Math.PI / 2;
    water.position.y = WATER_Y;
    // Calm river/lake: the blend leans toward the mirror so roof silhouettes
    // and the sky gradient actually read in the surface; the base water colour
    // still dominates at glancing angles.
    // `size` rescales the normal lookup — higher = finer waves. The warped
    // multi-octave normal map holds detail at 1.6 without frosting into
    // glitter; lower tiers keep slightly broader swell.
    const waterMaterial = water.material as THREE.ShaderMaterial;
    waterMaterial.uniforms.alpha.value = 0.85;
    waterMaterial.uniforms.size.value = quality === 'hero' ? 1.6 : 1.25;
    waterMaterial.uniforms.distortionScale.value = 1.9;
    waterMaterial.transparent = true;
    // No mirror throttling — deliberately, and it has been tried three times.
    //
    // Water re-renders the whole scene into its mirror RT inside
    // onBeforeRender, the largest single per-frame cost here, so throttling it
    // is tempting. But a planar reflection is a *mirror of whatever is moving*:
    // petals falling, boats bobbing, crowns swaying, the lone bird crossing the
    // dusk. Hold the mirror for a frame and the reflection stops tracking that
    // content; hold it for three and the water judders at 20 Hz while the tower
    // above it stays smooth. Every past attempt (skip while moving, update
    // every other frame, update every third frame when parked) bought the frame
    // time back and paid for it in surface shimmer.
    //
    // Cost comes out of the mirror *resolution* instead (see textureWidth
    // above). Resolution is temporally stable — the reflection stays in sync
    // with the scene on every frame, it is just softer, and softness is what a
    // fogged lake surface wants anyway.
    root.add(water);
  }

  // --- Distant ranges (far field) ---------------------------------------
  // Three hazy ridge lines at ~0.6-1.7 km. They are the register between the
  // tower and the sky that the 意境 lines assume and the scene did not have:
  // 「衔远山，吞长江」 cannot be illustrated by a horizon with nothing on it.
  // See src/runtime/distantRanges.ts for the per-tower reasoning.
  const distantRanges = createDistantRanges(
    quality,
    WATER_Y,
    (id) => TOWER_SKIES[id].diskDirection ?? TOWER_SKIES[id].sunDirection,
  );
  root.add(distantRanges.root);

  // --- Per-pavilion fallback landscapes ---------------------------------
  const glowMaterials: THREE.MeshStandardMaterial[] = [];
  const glowSpriteMaterials: THREE.SpriteMaterial[] = [];
  const glowTexture = createGlowSpriteTexture();
  const trunkMaterial = new THREE.MeshStandardMaterial({ color: 0x4b3222, roughness: 0.95, metalness: 0 });
  // Canopy per tone: the leaf-cluster texture carries the greens, the tint
  // only biases warm/cool; alpha-tested depth material keeps tree shadows
  // leaf-shaped instead of solid quads.
  const leafClusterTexture = createLeafClusterTexture();
  const canopyDepthMaterial = new THREE.MeshDepthMaterial({
    depthPacking: THREE.RGBADepthPacking,
    map: leafClusterTexture,
    alphaTest: 0.45,
  });
  const makeCanopy = (tint: number) => new THREE.MeshStandardMaterial({
    color: tint,
    map: leafClusterTexture,
    alphaTest: 0.45,
    side: THREE.DoubleSide,
    roughness: 0.9,
    metalness: 0,
  });
  const canopyWarm = makeCanopy(0xfff2dc);
  const canopyCool = makeCanopy(0xe9f4e6);
  const canopyDark = makeCanopy(0xcfe0cf);
  const makeCanopyShade = (tint: number) => {
    const material = makeCanopy(tint);
    material.color.multiply(new THREE.Color(0.8, 0.82, 0.8));
    return material;
  };
  const canopyWarmShade = makeCanopyShade(0xfff2dc);
  const canopyCoolShade = makeCanopyShade(0xe9f4e6);
  const canopyDarkShade = makeCanopyShade(0xcfe0cf);
  const shared = {
    canopyWarm, canopyCool, canopyDark,
    canopyWarmShade, canopyCoolShade, canopyDarkShade,
    canopyDepthMaterial, trunk: trunkMaterial, rock: rockMaterial,
  };

  const fallbackLandscapes = new Map<PavilionId, LandscapeBuild>();
  for (const id of ['yueyang', 'huanghe', 'tengwang'] as PavilionId[]) {
    const landscape = createLandscape(id, quality, shared, glowMaterials, glowSpriteMaterials, glowTexture);
    landscape.root.visible = id === 'yueyang';
    fallbackLandscapes.set(id, landscape);
    root.add(landscape.root);
  }
  const activeBoats = (): THREE.Group[] => fallbackLandscapes.get(activePavilion)?.boats ?? [];
  const activeTrees = (): THREE.Group[] => fallbackLandscapes.get(activePavilion)?.trees ?? [];

  // Source packages replace the mid-field context (islands, city silhouettes)
  // but NOT the near-field dressing — trees and lanterns stay so the terrace
  // keeps its life. (The old behaviour hid the whole fallback landscape with
  // the package, leaving tengwang/huanghe plazas bare.)
  const setFallbackLayers = (id: PavilionId, nearVisible: boolean, midVisible: boolean): void => {
    const landscape = fallbackLandscapes.get(id);
    if (!landscape) return;
    const layers = landscape.root.userData.sceneLayers as { near?: THREE.Group; mid?: THREE.Group } | undefined;
    landscape.root.visible = nearVisible || midVisible;
    if (layers?.near) layers.near.visible = nearVisible;
    if (layers?.mid) layers.mid.visible = midVisible;
  };

  // --- Bird flock (tengwang dusk; 落霞与孤鹜齐飞) ------------------------
  // One duck, not a formation — the line says 孤鹜, and a single silhouette
  // gliding across the sunset horizon is the whole image.
  const birdFlock = createBirdFlock(1, { solo: true });
  birdFlock.group.visible = false;
  root.add(birdFlock.group);

  // --- 落霞 sunset bank ---------------------------------------------------
  // Low warm-lit cloud cards clustered toward the tengwang sun azimuth, near
  // the horizon where water and sky already merge — 熔金落霞 over 秋水.
  const sunsetBank = new THREE.Group();
  sunsetBank.name = 'poetic-sunset-bank';
  const cloudTexture = createCloudTexture();
  const sunsetMaterial = new THREE.MeshBasicMaterial({
    map: cloudTexture,
    transparent: true,
    opacity: 0.72,
    depthWrite: false,
    fog: true,
    side: THREE.DoubleSide,
    color: 0xff9d6e,
  });
  const sunsetAzimuth = Math.atan2(TOWER_SKIES.tengwang.sunDirection[0], TOWER_SKIES.tengwang.sunDirection[2]);
  // 六幅霞云、铺展 ±1.5 rad：落霞要连成带，不能是几块孤云。
  for (let index = 0; index < 6; index += 1) {
    const card = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), sunsetMaterial);
    card.name = `poetic-sunset-cloud-${index}`;
    const angle = sunsetAzimuth + (hashNoise(index, 141) - 0.5) * 1.5;
    const radius = 260 + hashNoise(index, 143) * 90;
    card.position.set(Math.sin(angle) * radius, 26 + hashNoise(index, 145) * 42, Math.cos(angle) * radius);
    const size = 200 + hashNoise(index, 147) * 140;
    card.scale.set(size, size * 0.36, 1);
    card.lookAt(0, card.position.y * 0.8, 0);
    sunsetBank.add(card);
  }
  sunsetBank.visible = false;
  root.add(sunsetBank);

  // --- 地平线辉光: 落日方位的暖光过渡带, 让日轮与水天交界融为一体 ------
  const horizonGlowMaterial = new THREE.ShaderMaterial({
    uniforms: {
      uColor: { value: new THREE.Color('#ff8a4a') },
      uIntensity: { value: 0 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      uniform float uIntensity;
      varying vec2 vUv;
      void main() {
        // 横向余弦聚在落日方位, 纵向贴地平线向上衰减。
        float lateral = pow(max(0.0, 1.0 - abs(vUv.x - 0.5) * 2.0), 2.2);
        // The clamp is load-bearing: when the camera sits at ground level the
        // 1600m billboard clips against the near plane and perspective-correct
        // interpolation pushes vUv.y outside [0,1] on the clipped scanline.
        // pow(negative, 1.6) = NaN there, one row of the scene buffer turns
        // NaN, and bloom smears that NaN across the whole frame — a full
        // black flash (measured: the flicker dips die with this clamp).
        float vertical = pow(clamp(1.0 - vUv.y, 0.0, 1.0), 1.6);
        gl_FragColor = vec4(uColor * (lateral * vertical * uIntensity), 1.0);
      }
    `,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const horizonGlow = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), horizonGlowMaterial);
  horizonGlow.name = 'poetic-horizon-glow';
  horizonGlow.renderOrder = 4;
  root.add(horizonGlow);

  // --- Visible sun disc (太阳具象) ---------------------------------------
  // HDR-driven additive quad parked 1600m along the tower's sun vector each
  // frame. Tengwang's is flattened to the horizon and vermilion (正赤如丹);
  // HDR intensity > bloom threshold so it actually glows.
  const sunDiskMaterial = new THREE.ShaderMaterial({
    uniforms: {
      uColor: { value: new THREE.Color('#ffedb0') },
      uIntensity: { value: 3 },
      uSoft: { value: 0 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      uniform float uIntensity;
      uniform float uSoft;
      varying vec2 vUv;
      void main() {
        float r = length(vUv - 0.5) * 2.0;
        // 硬边缘圆盘: 一轮明确的日面, 白热中心, 光晕收紧不散成泛白。
        float inner = mix(0.22, 0.34, uSoft);
        float edge = mix(0.26, 0.56, uSoft);
        float disc = 1.0 - smoothstep(inner, edge, r);
        float whiteHot = smoothstep(mix(0.18, 0.3, uSoft), 0.02, r);
        float halo = pow(max(0.0, 1.0 - r), uSoft > 0.5 ? 2.2 : 3.2) * mix(0.3, 0.5, uSoft);
        vec3 body = mix(uColor, vec3(1.6, 1.35, 1.05), whiteHot) * uIntensity;
        gl_FragColor = vec4(body * disc + uColor * halo * uIntensity * 0.4, 1.0);
      }
    `,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const sunDisk = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), sunDiskMaterial);
  sunDisk.name = 'poetic-sun-disc';
  sunDisk.renderOrder = 5;
  root.add(sunDisk);

  // --- Sun light path on the water (阳光反射光路) ------------------------
  // A broken additive glitter band laid along the sun azimuth from the plaza
  // edge toward the horizon — the classic 阳光洒在水面 streak, tinted per
  // tower (vermilion for tengwang's dusk).
  const sunStreakTexture = createSunStreakTexture();
  const sunStreakMaterial = new THREE.MeshBasicMaterial({
    map: sunStreakTexture,
    transparent: true,
    opacity: 0.4,
    // Normal blending: additive washes out over an already-bright dusk lake,
    // while a painted tint reads as an actual reflection path.
    blending: THREE.NormalBlending,
    depthWrite: false,
    fog: true,
    color: '#ffd9a0',
  });
  const sunStreak = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), sunStreakMaterial);
  sunStreak.name = 'poetic-sun-streak';
  sunStreak.rotation.order = 'YXZ';
  sunStreak.rotation.x = -Math.PI / 2;
  sunStreak.scale.set(190, 780, 1);
  // Explicit order, not left to depth sorting. See the inner band below.
  sunStreak.renderOrder = 1;
  root.add(sunStreak);
  // 内层亮带: 更短更亮, 与外层相位错开地闪烁, 合成波光粼粼。
  const sunStreakInnerMaterial = sunStreakMaterial.clone();
  const sunStreakInner = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), sunStreakInnerMaterial);
  sunStreakInner.name = 'poetic-sun-streak-inner';
  sunStreakInner.rotation.order = 'YXZ';
  sunStreakInner.rotation.x = -Math.PI / 2;
  sunStreakInner.scale.set(80, 380, 1);
  // Two large NormalBlending planes sitting almost on top of each other. Left
  // to depth sorting they tie — at ~344 m out a 1 cm height difference is
  // nothing, and three.js breaks ties by a centroid distance that wobbles as
  // the camera orbits, so the two could swap and repaint the whole band in the
  // other order. Normal blending is not commutative, so that swap is visible.
  // Pin the inner band after the outer one and lift it clear of the tie.
  sunStreakInner.renderOrder = 2;
  root.add(sunStreakInner);
  let streakBaseOpacity = 0.4;

  // --- HDRI sky + IBL ----------------------------------------------------
  // `?photobg=1` restores the photographic HDRI backdrop (far shores, city
  // skylines) as the visible background. Default is the procedural Sky: the
  // scene now owns a full ring of 3D mid/far field (shore rocks, islands,
  // foliage, boats, distant ranges), and the photo backdrop read as a pasted
  // print behind them (user call, 2026-09-03). The HDRI keeps its second job
  // either way — PMREM IBL for PBR lighting.
  const PHOTO_BACKDROP = new URLSearchParams(window.location.search).get('photobg') === '1';

  // Build the per-tower physical Sky once. Scale 4600 puts the box walls just
  // inside camera.far (2600) so the water plane (±2000) meets the sky ~2300 m
  // out, where fog is ~100% — a smaller box (the old fallback used 1000)
  // intersected the water at ~500 m and drew a hard, barely-fogged horizon
  // seam. The Sky shades by view direction, so scaling changes placement, not
  // appearance.
  function ensureSky(id: PavilionId): Sky {
    const existing = skyMeshes.get(id);
    if (existing) return existing;
    const config = TOWER_SKIES[id];
    const sky = new Sky();
    sky.scale.setScalar(4600);
    const uniforms = sky.material.uniforms;
    uniforms.turbidity.value = config.fallbackSky.turbidity;
    uniforms.rayleigh.value = config.fallbackSky.rayleigh;
    // 滕王让位日轮：mie 0.006→0.004，压薄太阳周围的亮晕，朱红盘面自己说话。
    uniforms.mieCoefficient.value = id === 'tengwang' ? 0.004 : 0.006;
    uniforms.mieDirectionalG.value = 0.8;
    uniforms.sunPosition.value.set(...config.sunDirection).normalize().multiplyScalar(100);
    skyMeshes.set(id, sky);
    return sky;
  }

  async function loadTowerSky(id: PavilionId): Promise<void> {
    if (environmentDisposed || hdriEnvironments.has(id)) return;
    const existing = skyLoads.get(id);
    if (existing) return existing;
    const task = loadTowerSkyInternal(id);
    skyLoads.set(id, task);
    try {
      await task;
    } finally {
      if (skyLoads.get(id) === task) skyLoads.delete(id);
    }
  }

  async function loadTowerSkyInternal(id: PavilionId): Promise<void> {
    const config = TOWER_SKIES[id];
    try {
      const texture = await hdriLoader.loadAsync(config.file);
      if (environmentDisposed) {
        texture.dispose();
        return;
      }
      texture.mapping = THREE.EquirectangularReflectionMapping;
      hdriTextures.set(id, texture);
      const target = pmremGenerator.fromEquirectangular(texture);
      hdriTargets.set(id, target);
      const environment = target.texture;
      hdriEnvironments.set(id, environment);
      if (activePavilion === id) {
        const sky = ensureSky(id);
        applyTowerLook(id, PHOTO_BACKDROP ? texture : null, environment, PHOTO_BACKDROP ? undefined : sky);
      }
    } catch (error) {
      if (environmentDisposed) return;
      console.warn(`[sceneEnvironment] HDRI unavailable for ${id}, using physical sky fallback.`, error);
      const fallbackScene = new THREE.Scene();
      const sky = ensureSky(id);
      fallbackScene.add(sky);
      const fallbackTarget = pmremGenerator.fromScene(fallbackScene, 0.04);
      hdriTargets.set(id, fallbackTarget);
      const fallbackEnvironment = fallbackTarget.texture;
      fallbackScene.remove(sky);
      hdriEnvironments.set(id, fallbackEnvironment);
      if (activePavilion === id) applyTowerLook(id, null, fallbackEnvironment, sky);
    }
  }

  let currentFog: THREE.FogExp2 = new THREE.FogExp2(new THREE.Color(TOWER_SKIES.yueyang.fogColor), TOWER_SKIES.yueyang.fogDensity);
  scene.fog = currentFog;
  // Placeholder until the HDRI arrives so the first frames are not black.
  scene.background = new THREE.Color(TOWER_SKIES.yueyang.fogColor);

  const sunTintTmp = new THREE.Color();
  function applyTowerLook(id: PavilionId, background: THREE.Texture | null, environment: THREE.Texture | null, visibleSky?: Sky): void {
    const config = TOWER_SKIES[id];
    scene.background = background ?? null;
    if (background) {
      scene.backgroundRotation = new THREE.Euler(0, config.backgroundRotationY, 0);
      // Full-strength backdrop: the photographic HDRI IS the distant scenery
      // (far shores, city skylines); dimming it reads as a washed-out print.
      // Opt-in only now (?photobg=1) — default far field is the procedural Sky.
      scene.backgroundIntensity = config.backgroundIntensity;
      // Per-tower exposure: dawn lakes wash out at the dusk-tuned default.
      renderer.toneMappingExposure = config.exposure;
      scene.backgroundBlurriness = config.backgroundBlurriness;
    }
    // IBL: keep the previous tower's environment until this tower's PMREM
    // finishes loading (setPavilion may run before loadTowerSky resolves).
    if (environment) scene.environment = environment;
    // Outdoor HDRI skies carry far more irradiance than the old indoor
    // RoomEnvironment: keep IBL below the analytic key so shadows keep their
    // direction, but high enough that shadow sides hold colour.
    scene.environmentIntensity = quality === 'hero' ? 0.5 : quality === 'standard' ? 0.44 : 0.38;
    if (visibleSky) {
      const existing = skyMeshes.get(id);
      if (existing && !existing.parent) root.add(existing);
    } else {
      for (const sky of skyMeshes.values()) sky.parent?.remove(sky);
    }
    currentFog = new THREE.FogExp2(new THREE.Color(config.fogColor), config.fogDensity);
    scene.fog = currentFog;
    // Sun light path: laid along the tower's sun azimuth from the plaza edge
    // toward the horizon, tinted and weighted by the disc config.
    const streakAzimuth = Math.atan2(config.sunDirection[0], config.sunDirection[2]);
    sunStreak.rotation.y = streakAzimuth + Math.PI;
    sunStreak.position.set(Math.sin(streakAzimuth) * 344, WATER_Y + 0.05, Math.cos(streakAzimuth) * 344);
    streakBaseOpacity = THREE.MathUtils.clamp(config.sunDisk.intensity * 0.15, 0.3, 0.85);
    sunStreakMaterial.color.set(config.sunDisk.color).lerp(new THREE.Color(1, 1, 1), 0.3);
    sunStreakMaterial.opacity = streakBaseOpacity;
    sunStreakInnerMaterial.color.set(config.sunDisk.color).lerp(new THREE.Color(1, 1, 1), 0.55);
    sunStreakInnerMaterial.opacity = streakBaseOpacity * 1.3;
    sunStreakInner.rotation.y = sunStreak.rotation.y;
    sunStreakInner.position.set(sunStreak.position.x, WATER_Y + 0.22, sunStreak.position.z);
    if (water) {
      const waterMaterial = water.material as THREE.ShaderMaterial;
      waterMaterial.uniforms.waterColor.value.set(config.waterColor);
      waterMaterial.uniforms.sunColor.value.set(config.sunColor);
      waterMaterial.uniforms.sunDirection.value.set(...config.sunDirection).normalize();
      waterMaterial.uniforms.distortionScale.value = 1.9;
    } else {
      // 移动廉价水没有 uniforms，换楼时直接改材质色，跟上每楼水色。
      const cheap = root.getObjectByName('poetic-river-or-lake');
      const cheapMaterial = (cheap as THREE.Mesh | null)?.material as THREE.MeshStandardMaterial | null;
      cheapMaterial?.color.set(config.waterColor);
    }
    birdFlock.group.visible = id === 'tengwang';
    sunsetBank.visible = id === 'tengwang';
    // Ridges take their wrap-light tint from the drawn disc, not the analytic
    // key, so the lit flank matches the colour actually in the sky.
    distantRanges.setActive(id, sunTintTmp.set(config.sunDisk.color));
  }

  // --- Source scene packages (tengwang/huanghe real environments) --------
  const packageRoots = new Map<PavilionId, THREE.Group>();
  const packagePromises = new Map<PavilionId, Promise<void>>();
  let loadController: AbortController | null = null;
  let activePavilion: PavilionId = 'yueyang';

  async function loadPackage(id: PavilionId): Promise<void> {
    const existingPromise = packagePromises.get(id);
    if (existingPromise) return existingPromise;
    const task = loadPackageInternal(id);
    packagePromises.set(id, task);
    try {
      await task;
    } finally {
      if (packagePromises.get(id) === task) packagePromises.delete(id);
    }
  }

  // ---------------------------------------------------------------------------
// Source-package calibration (tengwang): the audited 临江组团 package ships its
// auxiliary pavilion cluster on untextured placeholder materials — near-white
// clay plus one salmon roof tone — which reads as unfinished clay against the
// fully materialised main tower. Orientation-based semantic recolouring gives
// the cluster the same language as the tower: green glazed roofs, vermilion
// woodwork, warm plaster walls, stone courtyards.
// ---------------------------------------------------------------------------

const TENGAUX_SEMANTIC_PALETTE: SemanticPalette = {
  roof: 0x367052,
  timber: 0x4e241c,
  vermilion: 0x93352a,
  wall: 0xdcd0b4,
  stone: 0x94907f,
};

// The huanghe site pack (1202 audited meshes: 白玉栏杆、灯烛、场地石作) ships in
// source-scene coordinates that are already tower-relative. Keep
// the native transform and lift the texture-less placeholder greys to dressed
// marble so the balustrades read as the real 白石 railings instead of clay.
function settleHuanghePackageInPlace(packageRoot: THREE.Object3D): void {
  packageRoot.position.set(0, 0, 0);
  packageRoot.rotation.set(0, 0, 0);
  packageRoot.updateMatrixWorld(true);
  packageRoot.traverse((object) => {
    if (!(object instanceof THREE.Mesh)) return;
    const materials = Array.isArray(object.material) ? object.material : [object.material];
    for (const material of materials) {
      if (!(material instanceof THREE.MeshStandardMaterial || material instanceof THREE.MeshPhysicalMaterial)) continue;
      if (isPlaceholderTexture(material.map)) {
        material.color.set(0xd8d2c2);
        material.roughness = 0.68;
        material.metalness = 0;
        material.needsUpdate = true;
      }
    }
  });
}

function isPlaceholderTexture(map: THREE.Texture | null): boolean {
  if (!map) return true;
  const image = map.image as { width?: number; height?: number } | undefined;
  // A 1x1 ImageBitmap is a DCC export placeholder, not a real texture.
  return Boolean(image?.width !== undefined && image.width <= 2 && (image.height ?? 0) <= 2);
}

function recolorAuxiliaryPackageMeshes(packageRoot: THREE.Object3D, id: PavilionId): number {
  if (id !== 'tengwang') return 0;
  let recolored = 0;
  packageRoot.traverse((object) => {
    if (!(object instanceof THREE.Mesh)) return;
    const material = Array.isArray(object.material) ? object.material[0] : object.material;
    if (!(material instanceof THREE.MeshStandardMaterial) && !(material instanceof THREE.MeshPhysicalMaterial)) return;
    if (!isPlaceholderTexture(material.map)) return;
    // Only the near-white placeholders and the salmon roof tone are
    // placeholder-painted; the greys (#9ba1a8 etc.) are authored stone/wall
    // colours and keep their material. Tests run in sRGB because GLTF colours
    // are stored linear and the calibration thresholds are authored in sRGB.
    const srgb = material.color.clone().convertLinearToSRGB();
    const nearWhite = srgb.r > 0.78 && srgb.g > 0.78 && srgb.b > 0.78;
    const salmonRoof = srgb.r > 0.55 && srgb.r > srgb.b * 1.45 && srgb.g > 0.25 && srgb.g < 0.75;
    if (!nearWhite && !salmonRoof) return;
    if (!object.geometry.getAttribute('position')) return;
    if (recolorMeshSurfaces(object, TENGAUX_SEMANTIC_PALETTE, { slopeAsRoof: true })) recolored += 1;
  });
  if (recolored > 0) {
    console.info(`[sceneEnvironment] Recoloured ${recolored} auxiliary placeholder mesh(es) in the ${id} scene package.`);
  }
  return recolored;
}

async function loadPackageInternal(id: PavilionId): Promise<void> {
    const spec = getSceneSpec(id);
    if (quality === 'mobile' || spec.packageStatus !== 'source-backed' || !spec.packageUrl) return;
    const cached = packageRoots.get(id);
    if (cached) {
      cached.visible = true;
      applyQualityToPackage(cached, quality);
      setFallbackLayers(id, true, false);
      return;
    }
    loadController?.abort();
    const controller = new AbortController();
    loadController = controller;
    try {
      const gltf = await loadVerifiedGlb(spec.packageUrl, { signal: controller.signal });
      const packageRoot = gltf.scene;
      if (controller.signal.aborted || activePavilion !== id) {
        // GLB packages own their parsed textures. A shallow teardown leaves
        // those atlases resident after a cancelled pavilion switch.
        disposeObjectDeep(packageRoot);
        return;
      }
      packageRoot.name = `${id}-source-scene-package`;
      packageRoot.userData.provenance = {
        status: spec.packageStatus,
        sourceLabel: spec.sourceLabel,
        packageReport: spec.packageReport,
        availableLayers: spec.availableLayers,
      };
      configureEnvironmentMaterials(packageRoot, 'near');
      settleHuanghePackageInPlace(packageRoot);
      recolorAuxiliaryPackageMeshes(packageRoot, id);
      applyQualityToPackage(packageRoot, quality);
      packageRoots.set(id, packageRoot);
      root.add(packageRoot);
      setFallbackLayers(id, true, false);
    } catch (error) {
      if (!isAbortError(error)) console.warn(`[sceneEnvironment] ${id} source scene package unavailable`, error);
    }
  }

  let activeMood: SceneMood | null = null;
  // Cue-mood blending: while a poetic cue is active, fog and water drift
  // toward the cue's mood (each tower's three cues carry distinct dawn/clear/
  // dusk moods); on exit they ease back to the tower's base atmosphere.
  type MoodTarget = Pick<SceneMood, 'fogColor' | 'fogDensity' | 'waterColor' | 'sunColor'>;
  const moodTmpColor = new THREE.Color();
  const sunDirTmp = new THREE.Vector3();
  const setMood = (mood: SceneMood | null): void => {
    activeMood = mood;
  };

  const setPavilion = (id: PavilionId): void => {
    activePavilion = id;
    activeMood = null;
    for (const [landscapeId, landscape] of fallbackLandscapes) landscape.root.visible = landscapeId === id;
    for (const [packageId, packageRoot] of packageRoots) packageRoot.visible = packageId === id;
    // Package-backed towers get their mid-field from the audited package, so
    // pre-hide the interpretive mid layer before its async load resolves.
    const spec = getSceneSpec(id);
    if (spec.packageUrl && spec.packageStatus === 'source-backed') setFallbackLayers(id, true, false);
    const cached = packageRoots.get(id);
    if (cached) {
      applyQualityToPackage(cached, quality);
      setFallbackLayers(id, true, false);
    }
    const hdriTexture = hdriTextures.get(id);
    const environment = hdriEnvironments.get(id);
    const sky = ensureSky(id);
    if (environment) {
      const photoVisible = PHOTO_BACKDROP && Boolean(hdriTexture);
      applyTowerLook(id, photoVisible ? hdriTexture ?? null : null, environment, photoVisible ? undefined : sky);
    } else {
      // First visit before this tower's PMREM exists: show the procedural sky
      // now, keep the previous tower's IBL until the async load lands.
      scene.background = new THREE.Color(TOWER_SKIES[id].fogColor);
      applyTowerLook(id, null, null, sky);
    }
    void loadTowerSky(id);
    void loadPackage(id);
  };

  setPavilion('yueyang');

  const clockStart = performance.now() / 1000;
  const update = (deltaSeconds: number, camera?: THREE.Camera): void => {
    const elapsed = performance.now() / 1000 - clockStart;
    // Sun disc tracks the camera along the tower's sun vector so it sits at
    // infinity; tengwang's diskDirection flattens it onto the water line.
    if (camera) {
      const skyConfig = TOWER_SKIES[activePavilion];
      const diskDirection = skyConfig.diskDirection ?? skyConfig.sunDirection;
      sunDirTmp.set(diskDirection[0], diskDirection[1], diskDirection[2]).normalize();
      sunDisk.position.copy(camera.position).addScaledVector(sunDirTmp, 1600);
      sunDisk.quaternion.copy(camera.quaternion);
      if (skyConfig.sunDisk.soft) {
        // 落日椭圆：横向拉长、纵向压扁，比正圆更接近水天线上的真实落日。
        sunDisk.scale.set(skyConfig.sunDisk.size * 1.18, skyConfig.sunDisk.size * 0.8, 1);
        sunDiskMaterial.uniforms.uSoft.value = 1;
      } else {
        sunDisk.scale.setScalar(skyConfig.sunDisk.size);
        sunDiskMaterial.uniforms.uSoft.value = 0;
      }
      sunDiskMaterial.uniforms.uColor.value.set(skyConfig.sunDisk.color);
      sunDiskMaterial.uniforms.uIntensity.value = skyConfig.sunDisk.intensity;
      // 辉光幕竖在落日方位的地平线上, 只在低日轮楼 (滕王) 亮起。
      // 落霞带：横向铺展（6.5→8.0 倍盘径）、纵向收薄（1.6→1.15），霞光走长不走厚。
      const glowStrength = skyConfig.sunDisk.soft ? 1.0 : 0;
      horizonGlowMaterial.uniforms.uColor.value.set(skyConfig.sunDisk.color);
      horizonGlowMaterial.uniforms.uIntensity.value = glowStrength;
      horizonGlow.position.set(sunDisk.position.x, 30, sunDisk.position.z);
      horizonGlow.quaternion.copy(camera.quaternion);
      horizonGlow.scale.set(skyConfig.sunDisk.size * 8.0, skyConfig.sunDisk.size * 1.15, 1);
    }
    if (water && !document.hidden) {
      const uniforms = (water.material as THREE.ShaderMaterial).uniforms;
      uniforms.time.value += deltaSeconds * (quality === 'hero' ? 0.42 : 0.22);
    }
    // Mood blend: ~1.5s exponential ease toward the cue mood (or the tower's
    // base atmosphere when a cue ends).
    const moodBase = TOWER_SKIES[activePavilion];
    const moodTarget: MoodTarget = activeMood ?? {
      fogColor: moodBase.fogColor,
      fogDensity: moodBase.fogDensity,
      waterColor: moodBase.waterColor,
      sunColor: moodBase.sunColor,
    };
    const moodBlend = 1 - Math.exp(-deltaSeconds * 2.2);
    currentFog.color.lerp(moodTmpColor.set(moodTarget.fogColor), moodBlend);
    currentFog.density += (moodTarget.fogDensity - currentFog.density) * moodBlend;
    // Ridges ride the live fog colour, so a mood cue (or a tower switch)
    // re-tints them without a rebuild.
    distantRanges.syncHaze(currentFog.color);
    if (water) {
      const uniforms = (water.material as THREE.ShaderMaterial).uniforms;
      uniforms.waterColor.value.lerp(moodTmpColor.set(moodTarget.waterColor), moodBlend);
      uniforms.sunColor.value.lerp(moodTmpColor.set(moodTarget.sunColor), moodBlend);
    }
    // 波光粼粼: 内外两层光路以不同相位闪烁, 亮度微微摇曳。
    const glint = 0.8 + 0.2 * Math.sin(elapsed * 2.1) * Math.sin(elapsed * 3.7 + 1.1);
    sunStreakMaterial.opacity = streakBaseOpacity * glint;
    sunStreakInnerMaterial.opacity = streakBaseOpacity * 1.3 * (0.7 + 0.3 * Math.sin(elapsed * 3.3 + 0.6));
    for (const boat of activeBoats()) {
      boat.position.y = WATER_Y + 0.12 + Math.sin(elapsed * 0.7 + boat.position.x) * 0.07;
      boat.rotation.z = Math.sin(elapsed * 0.55 + boat.position.z) * 0.025;
    }
    if (birdFlock.group.visible) birdFlock.update(elapsed, deltaSeconds);
    const lanternGlow = 0.5 + Math.sin(elapsed * 1.8) * 0.18;
    for (const glow of glowMaterials) glow.emissiveIntensity = lanternGlow;
    // Halo opacity rides the same breath as the emissive lanterns.
    const haloOpacity = 0.26 + Math.sin(elapsed * 1.8) * 0.1;
    for (const halo of glowSpriteMaterials) halo.opacity = haloOpacity;
    // Wind: desynchronised crown sway on the active landscape's trees.
    for (const tree of activeTrees()) {
      const phase = tree.userData.swayPhase as number;
      tree.rotation.z = Math.sin(elapsed * 0.85 + phase) * 0.014;
      tree.rotation.x = Math.cos(elapsed * 0.62 + phase * 1.7) * 0.01;
    }
  };

  return {
    root,
    groundY: PLAZA_Y,
    setPavilion,
    setMood,
    update,
    dispose: () => {
      environmentDisposed = true;
      loadController?.abort();
      if (water) {
        (water.material as THREE.ShaderMaterial).uniforms.waterNormals?.value?.dispose?.();
        water.geometry.dispose();
        disposeMaterial(water.material);
      }
      for (const texture of hdriTextures.values()) texture.dispose();
      for (const target of hdriTargets.values()) target.dispose();
      stoneTextures.albedo.dispose();
      stoneTextures.roughness.dispose();
      stoneTextures.normal.dispose();
      rockTextures.albedo.dispose();
      rockTextures.normal.dispose();
      skirt.geometry.dispose();
      disposeMaterial(skirtMaterial);
      plaza.geometry.dispose();
      disposeMaterial(plaza.material as THREE.Material);
      trunkMaterial.dispose();
      canopyWarm.dispose();
      canopyCool.dispose();
      canopyDark.dispose();
      canopyDepthMaterial.dispose();
      leafClusterTexture.dispose();
      rockMaterial.dispose();
      glowTexture.dispose();
      for (const halo of glowSpriteMaterials) halo.dispose();
      sunsetMaterial.dispose();
      sunsetBank.traverse((object) => {
        if (object instanceof THREE.Mesh) object.geometry.dispose();
      });
      sunDisk.geometry.dispose();
      sunDiskMaterial.dispose();
      sunStreak.geometry.dispose();
      sunStreakMaterial.dispose();
      sunStreakInner.geometry.dispose();
      sunStreakInnerMaterial.dispose();
      sunStreakTexture.dispose();
      distantRanges.dispose();
      cloudTexture.dispose();
      for (const landscape of fallbackLandscapes.values()) {
        for (const material of landscape.materials) material.dispose();
        disposeObjectTree(landscape.root);
      }
      birdFlock.group.traverse((object) => {
        if (object instanceof THREE.Mesh) object.geometry.dispose();
      });
      for (const packageRoot of packageRoots.values()) disposeObjectDeep(packageRoot);
      packagePromises.clear();
      packageRoots.clear();
      // Each procedural Sky owns a box geometry and shader material. Removing
      // the environment root detaches these meshes, but does not release their
      // GPU allocations. Sky instances are cached per pavilion, so dispose
      // every cached variant when the runtime itself is torn down.
      for (const sky of skyMeshes.values()) {
        sky.geometry.dispose();
        sky.material.dispose();
      }
      skyMeshes.clear();
      pmremGenerator.dispose();
      scene.remove(root);
    },
  };
}
