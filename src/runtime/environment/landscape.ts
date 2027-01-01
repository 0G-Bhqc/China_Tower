import * as THREE from 'three';
import type { PavilionId } from '../../createPavilionGalleryModel';
import { LANDSCAPE_LAYOUTS, PLAZA_Y, TENGAUX_SEMANTIC_PALETTE, WATER_Y } from '../../presets/towerSkies';
import { getSceneSpec, type SceneLayerId } from '../sceneCatalog';
import { isAbortError, loadVerifiedGlb } from '../loadVerifiedGlb';
import { disposeObjectDeep } from '../deepDispose';
import { recolorMeshSurfaces } from '../semanticSurfaceRecolor';
import { createLeafClusterTexture, createTree, createTreePit } from './trees';
import { createBoat, createGlowSpriteTexture, createLantern, createStoneLantern } from './props';

export { createLeafClusterTexture, createTree, createTreePit } from './trees';
export { createBoat, createGlowSpriteTexture, createLantern, createStoneLantern } from './props';

export type LandscapeBuild = {
  root: THREE.Group;
  materials: THREE.Material[];
  boats: THREE.Group[];
  trees: THREE.Group[];
};

export type LandscapeSystem = {
  setPavilion: (id: PavilionId) => void;
  update: (activePavilion: PavilionId, elapsed: number) => void;
  dispose: () => void;
};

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

function isPlaceholderTexture(map: THREE.Texture | null): boolean {
  if (!map) return true;
  const image = map.image as { width?: number; height?: number } | undefined;
  return Boolean(image?.width !== undefined && image.width <= 2 && (image.height ?? 0) <= 2);
}

export function settleHuanghePackageInPlace(packageRoot: THREE.Object3D): void {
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

export function recolorAuxiliaryPackageMeshes(packageRoot: THREE.Object3D, id: PavilionId): number {
  if (id !== 'tengwang') return 0;
  let recolored = 0;
  packageRoot.traverse((object) => {
    if (!(object instanceof THREE.Mesh)) return;
    const material = Array.isArray(object.material) ? object.material[0] : object.material;
    if (!(material instanceof THREE.MeshStandardMaterial) && !(material instanceof THREE.MeshPhysicalMaterial)) return;
    if (!isPlaceholderTexture(material.map)) return;
    const srgb = material.color.clone().convertLinearToSRGB();
    const nearWhite = srgb.r > 0.78 && srgb.g > 0.78 && srgb.b > 0.78;
    const salmonRoof = srgb.r > 0.55 && srgb.r > srgb.b * 1.45 && srgb.g > 0.25 && srgb.g < 0.75;
    if (!nearWhite && !salmonRoof) return;
    if (!object.geometry.getAttribute('position')) return;
    if (recolorMeshSurfaces(object, TENGAUX_SEMANTIC_PALETTE, { slopeAsRoof: true })) recolored += 1;
  });
  return recolored;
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
  const layerVisibility = (layer: SceneLayerId): boolean => (
    quality === 'hero' ? true : quality === 'standard' ? layer !== 'far' : layer === 'near'
  );
  root.traverse((object) => {
    const layer = object.userData.sceneLayer as SceneLayerId | undefined;
    if (layer) object.visible = layerVisibility(layer);
  });
}

export function createLandscape(
  id: PavilionId,
  quality: 'hero' | 'standard' | 'mobile',
  shared: {
    canopyWarm: THREE.MeshStandardMaterial;
    canopyCool: THREE.MeshStandardMaterial;
    canopyDark: THREE.MeshStandardMaterial;
    canopyWarmShade: THREE.MeshStandardMaterial;
    canopyCoolShade: THREE.MeshStandardMaterial;
    canopyDarkShade: THREE.MeshStandardMaterial;
    canopyDepthMaterial: THREE.MeshDepthMaterial;
    trunk: THREE.Material;
  },
  glowMaterials: THREE.MeshStandardMaterial[],
  glowSpriteMaterials: THREE.SpriteMaterial[],
  glowTexture: THREE.Texture,
): LandscapeBuild {
  const root = new THREE.Group();
  root.name = `${id}-interpretive-landscape`;
  const materials: THREE.Material[] = [];
  const trees: THREE.Group[] = [];
  const boats: THREE.Group[] = [];
  const near = new THREE.Group();
  near.name = `${id}-near-site-layer`;
  near.userData.sceneLayer = 'near';
  const mid = new THREE.Group();
  mid.name = `${id}-mid-site-layer`;
  mid.userData.sceneLayer = 'mid';
  root.add(near, mid);

  const canopy = id === 'tengwang' ? shared.canopyWarm : id === 'huanghe' ? shared.canopyDark : shared.canopyCool;
  const canopyShade = id === 'tengwang' ? shared.canopyWarmShade : id === 'huanghe' ? shared.canopyDarkShade : shared.canopyCoolShade;
  const layout = LANDSCAPE_LAYOUTS[id];
  const pitStone = new THREE.MeshStandardMaterial({ color: 0xa8a191, roughness: 0.85, metalness: 0 });
  const pitSoil = new THREE.MeshStandardMaterial({ color: 0x4a3a2a, roughness: 1, metalness: 0 });
  const stoneLanternMat = new THREE.MeshStandardMaterial({ color: 0xb5ae9c, roughness: 0.82, metalness: 0, envMapIntensity: 0.4 });
  materials.push(pitStone, pitSoil, stoneLanternMat);

  layout.pines.forEach(([px, pz, pineScale], index) => {
    createTreePit(near, px, pz, 0.9 * pineScale, pitStone, pitSoil);
    trees.push(createTree(near, index % 2 === 0 ? canopy : canopyShade, canopyShade, shared.canopyDepthMaterial, shared.trunk, `${id}-pine-${index}`, [px, PLAZA_Y + 0.05, pz], pineScale, layout.crown));
  });
  layout.stoneLanternRing.forEach(([degrees, radius], index) => {
    const angle = (degrees * Math.PI) / 180;
    createStoneLantern(near, materials, stoneLanternMat, `${id}-stone-lantern-${index}`, Math.cos(angle) * radius, Math.sin(angle) * radius, glowMaterials);
  });
  layout.lanterns.forEach(([lx, lz], index) => {
    createLantern(near, materials, `${id}-lantern-${index}`, [lx, 0, lz], 0xd98e58, glowMaterials, glowSpriteMaterials, glowTexture);
  });

  if (id === 'yueyang') {
    boats.push(createBoat(mid, materials, `${id}-sail-1`, [-54, 0, -66], 0.4));
    boats.push(createBoat(mid, materials, `${id}-sail-2`, [44, 0, -82], -0.25));
  } else if (id === 'huanghe') {
    boats.push(createBoat(mid, materials, `${id}-river-boat-1`, [-50, 0, -64], 0.3));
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
    boats.push(createBoat(mid, materials, `${id}-river-boat-1`, [-46, 0, -62], -0.2));
    boats.push(createBoat(mid, materials, `${id}-river-boat-2`, [40, 0, -78], 0.35));
  }

  if (quality === 'mobile') mid.visible = false;
  root.userData.sceneLayers = { near, mid };
  root.userData.interpretive = true;
  root.userData.sourcePackageStatus = getSceneSpec(id).packageStatus;
  return { root, materials, boats, trees };
}

export function createLandscapeSystem(parent: THREE.Object3D, quality: 'hero' | 'standard' | 'mobile'): LandscapeSystem {
  const glowMaterials: THREE.MeshStandardMaterial[] = [];
  const glowSpriteMaterials: THREE.SpriteMaterial[] = [];
  const glowTexture = createGlowSpriteTexture();
  const trunkMaterial = new THREE.MeshStandardMaterial({ color: 0x4b3222, roughness: 0.95, metalness: 0 });
  const leafClusterTexture = createLeafClusterTexture();
  const canopyDepthMaterial = new THREE.MeshDepthMaterial({
    depthPacking: THREE.RGBADepthPacking,
    map: leafClusterTexture,
    alphaTest: 0.45,
  });
  const makeCanopy = (tint: number) => new THREE.MeshStandardMaterial({
    color: tint, map: leafClusterTexture, alphaTest: 0.45, side: THREE.DoubleSide, roughness: 0.9, metalness: 0,
  });
  const makeCanopyShade = (tint: number) => {
    const material = makeCanopy(tint);
    material.color.multiply(new THREE.Color(0.8, 0.82, 0.8));
    return material;
  };
  const shared = {
    canopyWarm: makeCanopy(0xfff2dc),
    canopyCool: makeCanopy(0xe9f4e6),
    canopyDark: makeCanopy(0xcfe0cf),
    canopyWarmShade: makeCanopyShade(0xfff2dc),
    canopyCoolShade: makeCanopyShade(0xe9f4e6),
    canopyDarkShade: makeCanopyShade(0xcfe0cf),
    canopyDepthMaterial,
    trunk: trunkMaterial,
  };

  const fallbackLandscapes = new Map<PavilionId, LandscapeBuild>();
  for (const id of ['yueyang', 'huanghe', 'tengwang'] as PavilionId[]) {
    const landscape = createLandscape(id, quality, shared, glowMaterials, glowSpriteMaterials, glowTexture);
    landscape.root.visible = id === 'yueyang';
    fallbackLandscapes.set(id, landscape);
    parent.add(landscape.root);
  }

  const packageRoots = new Map<PavilionId, THREE.Group>();
  const packagePromises = new Map<PavilionId, Promise<void>>();
  let loadController: AbortController | null = null;
  let activePavilion: PavilionId = 'yueyang';

  const setFallbackLayers = (id: PavilionId, nearVisible: boolean, midVisible: boolean): void => {
    const landscape = fallbackLandscapes.get(id);
    if (!landscape) return;
    const layers = landscape.root.userData.sceneLayers as { near?: THREE.Group; mid?: THREE.Group } | undefined;
    landscape.root.visible = nearVisible || midVisible;
    if (layers?.near) layers.near.visible = nearVisible;
    if (layers?.mid) layers.mid.visible = midVisible;
  };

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
      parent.add(packageRoot);
      setFallbackLayers(id, true, false);
    } catch (error) {
      if (!isAbortError(error)) console.warn(`[sceneEnvironment] ${id} source scene package unavailable`, error);
    }
  }

  return {
    setPavilion: (id) => {
      activePavilion = id;
      for (const [landscapeId, landscape] of fallbackLandscapes) landscape.root.visible = landscapeId === id;
      for (const [packageId, packageRoot] of packageRoots) packageRoot.visible = packageId === id;
      const spec = getSceneSpec(id);
      if (spec.packageUrl && spec.packageStatus === 'source-backed') setFallbackLayers(id, true, false);
      const cached = packageRoots.get(id);
      if (cached) {
        applyQualityToPackage(cached, quality);
        setFallbackLayers(id, true, false);
      }
      if (!packagePromises.has(id)) {
        const task = loadPackageInternal(id).finally(() => {
          if (packagePromises.get(id) === task) packagePromises.delete(id);
        });
        packagePromises.set(id, task);
      }
    },
    update: (id, elapsed) => {
      const active = fallbackLandscapes.get(id);
      if (active) {
        for (const boat of active.boats) {
          boat.position.y = WATER_Y + 0.12 + Math.sin(elapsed * 0.7 + boat.position.x) * 0.07;
          boat.rotation.z = Math.sin(elapsed * 0.55 + boat.position.z) * 0.025;
        }
        for (const tree of active.trees) {
          const phase = tree.userData.swayPhase as number;
          tree.rotation.z = Math.sin(elapsed * 0.85 + phase) * 0.014;
          tree.rotation.x = Math.cos(elapsed * 0.62 + phase * 1.7) * 0.01;
        }
      }
      const lanternGlow = 0.5 + Math.sin(elapsed * 1.8) * 0.18;
      for (const glow of glowMaterials) glow.emissiveIntensity = lanternGlow;
      const haloOpacity = 0.26 + Math.sin(elapsed * 1.8) * 0.1;
      for (const halo of glowSpriteMaterials) halo.opacity = haloOpacity;
    },
    dispose: () => {
      loadController?.abort();
      trunkMaterial.dispose();
      shared.canopyWarm.dispose();
      shared.canopyCool.dispose();
      shared.canopyDark.dispose();
      shared.canopyWarmShade.dispose();
      shared.canopyCoolShade.dispose();
      shared.canopyDarkShade.dispose();
      canopyDepthMaterial.dispose();
      leafClusterTexture.dispose();
      glowTexture.dispose();
      for (const halo of glowSpriteMaterials) halo.dispose();
      for (const landscape of fallbackLandscapes.values()) {
        for (const material of landscape.materials) material.dispose();
        disposeObjectTree(landscape.root);
      }
      for (const packageRoot of packageRoots.values()) disposeObjectDeep(packageRoot);
      packagePromises.clear();
      packageRoots.clear();
    },
  };
}
