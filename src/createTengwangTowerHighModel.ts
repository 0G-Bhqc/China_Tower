import * as THREE from 'three';
import { disposeObjectDeep } from './runtime/deepDispose';
import { detectDeviceQualityProfile, selectAvailableLod, type RuntimeLod } from './runtime/DeviceQualityProfile';
import { assetUrl, isAbortError, loadVerifiedGlb, type PavilionModelLoadOptions } from './runtime/loadVerifiedGlb';
import { registerPavilionAssembly } from './runtime/PavilionAssemblyRuntime';
import { computeStructuralBaseY } from './runtime/grounding';
import { createPlaqueMesh, type PlaqueSpec } from './runtime/createPlaqueMesh';
import { needsSemanticRecolor, recolorMeshSurfaces, type SemanticPalette, isNearWhitePlaceholder } from './runtime/semanticSurfaceRecolor';
import { applySemanticRelief, applyTengwangTierDetail } from './runtime/semanticRelief';
import { admitHighPrecisionBudget, mergeAssemblyByMaterial } from './models/tengwang/highPrecisionAdmission';

const TENGWANG_LODS: Record<RuntimeLod, string> = {
  lod0: assetUrl('/assets/tengwang-main-tower-highmodel.glb'),
  lod1: assetUrl('/assets/tengwang-main-tower-lod1.glb'),
  lod2: assetUrl('/assets/tengwang-main-tower-lod2.glb'),
};

const TENGWANG_HIGH_PRECISION_GLB = assetUrl('/assets/tengwang-high-precision/tengwang-master-web.glb');

const TENGWANG_SEMANTIC_PALETTE: SemanticPalette = {
  roof: 0x3d4a44,
  timber: 0x4e241c,
  vermilion: 0x93352a,
  wall: 0xd8cbae,
  stone: 0x94907f,
};

const TENGWANG_PLAQUES: PlaqueSpec[] = [
  {
    text: '滕王阁',
    width: 3.6,
    height: 0.9,
    bgColor: '#0f1f4f',
    textColor: '#d4af37',
    position: [0, 13.8, 3.6],
    rotation: [0, Math.PI, 0],
    font: '"Noto Serif SC", "SimSun", "STSong", serif',
  },
];

function attachPlaques(root: THREE.Group, assembly: THREE.Group): void {
  // Raycast from the default corridor azimuth so the plaque seats flush on the visible facade regardless of asset unit scale.
  assembly.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(assembly);
  if (box.isEmpty()) return;
  const size = box.getSize(new THREE.Vector3());
  const centre = box.getCenter(new THREE.Vector3());
  const corridorAzimuth = 1.22;
  const rayDirection = new THREE.Vector3(Math.sin(corridorAzimuth), 0, Math.cos(corridorAzimuth));
  const rayOrigin = centre.clone()
    .addScaledVector(rayDirection, Math.max(size.x, size.z) * 2)
    .add(new THREE.Vector3(0, size.y * 0.12, 0));
  const rayTarget = centre.clone().add(new THREE.Vector3(0, size.y * 0.12, 0));
  const raycaster = new THREE.Raycaster(
    rayOrigin,
    rayTarget.clone().sub(rayOrigin).normalize(),
    0.1,
    Math.max(size.x, size.z) * 4,
  );
  const pickables: THREE.Object3D[] = [];
  assembly.traverse((object) => {
    if (object instanceof THREE.Mesh) pickables.push(object);
  });
  let hit: THREE.Intersection | null = null;
  for (const candidate of raycaster.intersectObjects(pickables, false)) {
    if (!candidate.face) continue;
    const facing = candidate.face.normal.clone().transformDirection(candidate.object.matrixWorld);
    if (facing.dot(rayDirection) < 0.34) continue;
    hit = candidate;
    break;
  }
  if (!hit || !hit.face) return;
  const width = THREE.MathUtils.clamp(size.y * 0.1, 2.2, 4.5);
  for (const spec of TENGWANG_PLAQUES) {
    const plaque = createPlaqueMesh({ ...spec, width, height: width * (spec.height / spec.width) });
    const normal = hit.face.normal.clone().transformDirection(hit.object.matrixWorld);
    plaque.position.copy(hit.point).addScaledVector(normal, 0.18);
    plaque.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), normal);
    plaque.userData.pavilionPlaque = { text: spec.text, bgColor: spec.bgColor, textColor: spec.textColor };
    root.add(plaque);
  }
}

function calibratedMaterial(source: THREE.Material): THREE.Material {
  const clone = source.clone();
  clone.transparent = false;
  clone.opacity = 1;
  clone.depthWrite = true;
  if (clone instanceof THREE.MeshStandardMaterial || clone instanceof THREE.MeshPhysicalMaterial) {
    // Drop invalid texCoord bindings outside uv0..uv3 so Three.js shaders compile cleanly.
    if (clone.map && ![0, 1, 2, 3].includes(clone.map.channel)) clone.map = null;
    clone.roughness = Math.min(clone.roughness, 0.5);
    clone.metalness = Math.min(clone.metalness, 0.05);
    if (clone instanceof THREE.MeshPhysicalMaterial) {
      clone.clearcoat = 0.18;
      clone.clearcoatRoughness = 0.28;
    }
    clone.envMapIntensity = 0.85;
    clone.name = `${source.name}-source-preserved`;
  }
  return clone;
}

const MAX_IN_AREA_FOOTPRINT = 200;

function removeOutOfAreaGeometry(assembly: THREE.Object3D): number {
  assembly.updateMatrixWorld(true);
  const removals: Array<{ mesh: THREE.Mesh; parent: THREE.Object3D }> = [];
  assembly.traverse((object) => {
    if (!(object instanceof THREE.Mesh)) return;
    const bounds = new THREE.Box3().setFromObject(object);
    if (bounds.isEmpty()) return;
    const size = bounds.getSize(new THREE.Vector3());
    if (Math.max(size.x, size.z) > MAX_IN_AREA_FOOTPRINT) {
      removals.push({ mesh: object, parent: object.parent ?? assembly });
    }
  });
  for (const { mesh, parent } of removals) {
    parent.remove(mesh);
    mesh.geometry.dispose();
  }
  return removals.length;
}

function prepareHighModel(assembly: THREE.Group, tierDetail = false): void {
  removeOutOfAreaGeometry(assembly);
  const materials = new Map<string, THREE.Material>();
  let meshIndex = 0;
  const rawBounds = new THREE.Box3().setFromObject(assembly);
  const modelHeight = Math.max(rawBounds.max.y - rawBounds.min.y, 0.001);

  const foundationLayers: Array<{ minY: number; layerIndex: number }> = [];
  const baseLayerHeight = modelHeight * 0.25;
  const layerThreshold = 0.15;
  assembly.traverse((object) => {
    if (!(object instanceof THREE.Mesh)) return;
    object.geometry.computeBoundingBox();
    const localMinY = (object.geometry.boundingBox ?? new THREE.Box3()).min.y;
    if (localMinY < baseLayerHeight) foundationLayers.push({ minY: localMinY, layerIndex: 0 });
  });
  foundationLayers.sort((a, b) => a.minY - b.minY);
  let currentLayer = 0;
  let lastMinY = -Infinity;
  for (const entry of foundationLayers) {
    if (entry.minY - lastMinY > layerThreshold) currentLayer += 1;
    entry.layerIndex = currentLayer;
    lastMinY = entry.minY;
  }

  assembly.traverse((object) => {
    if (!(object instanceof THREE.Mesh)) return;
    const sourceMaterials = Array.isArray(object.material) ? object.material : [object.material];
    const calibratedMaterials = sourceMaterials.map((source) => {
      let calibrated = materials.get(source.name);
      if (!calibrated) {
        calibrated = calibratedMaterial(source);
        materials.set(source.name, calibrated);
      }
      return calibrated;
    });
    // Preserve scalar material when source has one slot so Three.js ignores geometry groups.
    object.material = Array.isArray(object.material) ? calibratedMaterials : calibratedMaterials[0];
    object.castShadow = true;
    object.receiveShadow = true;

    object.geometry.computeBoundingBox();
    const geometryBox = object.geometry.boundingBox ?? new THREE.Box3();
    const localCenterY = (geometryBox.min.y + geometryBox.max.y) / 2;
    const isFoundationName = /deck|platform|step mass|terrace|foundation|base|step|stair|granite|stone|plinth|台基|底座|踏步|台阶|石作|podium|铺砖/i.test(object.name);
    const isLowTier = localCenterY < baseLayerHeight;
    const isFlatSlab = (geometryBox.max.y - geometryBox.min.y) < (geometryBox.max.x - geometryBox.min.x) * 0.6
      && (geometryBox.max.y - geometryBox.min.y) < (geometryBox.max.z - geometryBox.min.z) * 0.6;

    if (isFoundationName || isLowTier || isFlatSlab) {
      const effectiveMaterials = Array.isArray(object.material) ? object.material : [object.material];
      const matchedLayer = foundationLayers.find((layer) => Math.abs(layer.minY - geometryBox.min.y) < layerThreshold * 2);
      const layerEscalation = (matchedLayer ? matchedLayer.layerIndex : 0) * 3;
      // Keep native podium alignment and separate stacked layers via polygonOffset.
      effectiveMaterials.forEach((material) => {
        material.polygonOffset = true;
        material.polygonOffsetFactor = -(20 + layerEscalation);
        material.polygonOffsetUnits = -(40 + layerEscalation * 6);
        material.depthWrite = true;
        material.depthTest = true;
        material.side = THREE.FrontSide;
        material.depthFunc = THREE.LessEqualDepth;
      });
    }
  });

  assembly.traverse((object) => {
    if (!(object instanceof THREE.Mesh)) return;
    const effective = Array.isArray(object.material) ? object.material[0] : object.material;
    if (needsSemanticRecolor(effective)) {
      recolorMeshSurfaces(object, TENGWANG_SEMANTIC_PALETTE);
    } else if (isNearWhitePlaceholder(effective)) {
      object.name = `${object.name ?? 'tengwang-mesh'}-untextured-placeholder`;
    }
    object.name = `tengwang-highmodel-component-${String(++meshIndex).padStart(3, '0')}`;
    object.userData.pickingPart = object.name;
  });

  applySemanticRelief(assembly);
  if (tierDetail && detectDeviceQualityProfile().id !== 'mobile') {
    applyTengwangTierDetail(assembly);
  }

  const normalizeBounds = new THREE.Box3().setFromObject(assembly);
  assembly.updateMatrixWorld(true);
  let maxHeight = 0;
  const meshBoxes: THREE.Box3[] = [];
  assembly.traverse((object) => {
    if (!(object instanceof THREE.Mesh)) return;
    const box = new THREE.Box3().setFromObject(object);
    if (!box.isEmpty() && box.max.y - box.min.y > 0.5) {
      meshBoxes.push(box);
      maxHeight = Math.max(maxHeight, box.max.y - box.min.y);
    }
  });
  const focus = new THREE.Box3();
  let hasFocus = false;
  for (const box of meshBoxes) {
    if (box.max.y - box.min.y >= maxHeight * 0.55) {
      if (!hasFocus) {
        focus.copy(box);
        hasFocus = true;
      } else {
        focus.union(box);
      }
    }
  }
  const focusSpan = hasFocus
    ? Math.max(focus.max.x - focus.min.x, focus.max.z - focus.min.z, focus.max.y - focus.min.y)
    : 0;
  const horizontalSpan = Math.max(normalizeBounds.max.x - normalizeBounds.min.x, normalizeBounds.max.z - normalizeBounds.min.z);
  const scale = focusSpan > 0 ? 30 / focusSpan : horizontalSpan > 0 ? 28 / horizontalSpan : 0.4;
  assembly.scale.setScalar(scale);
  const scaledFocus = focus.clone();
  scaledFocus.min.multiplyScalar(scale);
  scaledFocus.max.multiplyScalar(scale);
  assembly.updateMatrixWorld(true);
  const bounds = new THREE.Box3().setFromObject(assembly);
  const centre = bounds.getCenter(new THREE.Vector3());

  assembly.position.x -= centre.x;
  assembly.position.z -= centre.z;
  assembly.position.y -= computeStructuralBaseY(assembly);

  assembly.updateWorldMatrix(true, false);
  assembly.userData.focusBounds = new THREE.Box3().set(
    scaledFocus.min.clone().applyMatrix4(assembly.matrixWorld),
    scaledFocus.max.clone().applyMatrix4(assembly.matrixWorld),
  );

  // Separate coplanar thin podium slabs vertically because polygonOffset is ineffective under logarithmicDepthBuffer.
  assembly.updateMatrixWorld(true);
  const slabProbe = new THREE.Box3();
  const slabRecords: Array<{ mesh: THREE.Mesh; minY: number }> = [];
  assembly.traverse((object) => {
    if (!(object instanceof THREE.Mesh)) return;
    slabProbe.setFromObject(object);
    if (slabProbe.isEmpty()) return;
    if (slabProbe.getCenter(new THREE.Vector3()).y > 10) return;
    if (slabProbe.max.y - slabProbe.min.y >= 0.8) return;
    slabRecords.push({ mesh: object, minY: slabProbe.min.y });
  });
  if (slabRecords.length > 1) {
    slabRecords.sort((a, b) => a.minY - b.minY);
    let slabLevel = 0;
    let slabAnchorY = slabRecords[0].minY;
    for (const record of slabRecords) {
      if (record.minY - slabAnchorY > 0.12) slabLevel += 1;
      slabAnchorY = Math.max(slabAnchorY, record.minY);
      record.mesh.position.y += slabLevel * 0.006;
    }
  }
  assembly.updateMatrixWorld(true);

  const annexes: THREE.Mesh[] = [];
  assembly.traverse((object) => {
    if (!(object instanceof THREE.Mesh)) return;
    const box = new THREE.Box3().setFromObject(object);
    if (box.isEmpty()) return;
    const boxCentre = box.getCenter(new THREE.Vector3());
    if (Math.hypot(boxCentre.x, boxCentre.z) > 24) annexes.push(object);
  });
  for (const mesh of annexes) {
    mesh.parent?.remove(mesh);
    mesh.geometry.dispose();
  }
  assembly.updateMatrixWorld(true);
}

type TengwangStage = { url: string; lod: string; source: string; plaques: boolean };

export function createTengwangTowerHighModel(loadOptions: PavilionModelLoadOptions = {}): THREE.Group {
  const root = new THREE.Group();
  root.name = 'tengwang-highmodel-root';
  root.userData.sculptRuntime = { nodes: { root }, meshes: {}, sockets: {}, colliders: {}, destructionGroups: { tower: [] } };

  const forcedLod = new URLSearchParams(window.location.search).get('lod') as RuntimeLod | null;
  const qualityId = detectDeviceQualityProfile().id;
  const useHighPrecision = qualityId !== 'mobile' && !forcedLod;
  const preferredLod = forcedLod ?? selectAvailableLod(TENGWANG_LODS);
  root.userData.runtimeLod = useHighPrecision ? 'master' : preferredLod;
  const semanticFallbacks = (['lod0', 'lod1', 'lod2'] as RuntimeLod[])
    .filter((lod) => lod !== preferredLod)
    .map((lod) => ({ url: TENGWANG_LODS[lod], lod, source: `${lod}-fallback`, plaques: lod !== 'lod2' } satisfies TengwangStage));
  const stages: TengwangStage[] = useHighPrecision
    ? [
        { url: TENGWANG_HIGH_PRECISION_GLB, lod: 'master', source: 'high-precision', plaques: true },
        { url: TENGWANG_LODS.lod0, lod: 'lod0', source: 'semantic-hierarchy', plaques: true },
        ...semanticFallbacks.filter((stage) => stage.lod !== 'lod0'),
      ]
    : [
        { url: TENGWANG_LODS[preferredLod], lod: preferredLod, source: preferredLod === 'lod0' ? 'semantic-hierarchy' : `${preferredLod}-tier`, plaques: true },
        ...semanticFallbacks,
      ];
  let stageIndex = 0;

  const loadStage = (): void => {
    const stage = stages[stageIndex++];
    let pendingAssembly: THREE.Group | null = null;
    loadVerifiedGlb(stage.url, loadOptions)
      .then(async (gltf) => {
        const assembly = gltf.scene;
        pendingAssembly = assembly;
        assembly.name = 'tengwang-highmodel-admitted-core';
        root.userData.runtimeLod = stage.lod;
        prepareHighModel(assembly, stage.source !== 'high-precision');
        if (stage.source === 'high-precision') {
          await admitHighPrecisionBudget(assembly);
          if (loadOptions.signal?.aborted) {
            disposeObjectDeep(assembly);
            pendingAssembly = null;
            return;
          }
          mergeAssemblyByMaterial(assembly);
        }
        if (loadOptions.signal?.aborted) {
          disposeObjectDeep(assembly);
          pendingAssembly = null;
          return;
        }
        registerPavilionAssembly(root, assembly, 'tengwang');
        if (assembly.userData.focusBounds instanceof THREE.Box3) {
          root.userData.focusBounds = assembly.userData.focusBounds;
          if (stage.plaques) attachPlaques(root, assembly);
        }
        root.add(assembly);
        pendingAssembly = null;
        root.userData.highModelReady = true;
        root.userData.highModelSource = stage.source;
        window.dispatchEvent(new CustomEvent('china-towers-model-ready', { detail: 'tengwang' }));
      })
      .catch((error: unknown) => {
        if (pendingAssembly) disposeObjectDeep(pendingAssembly);
        if (isAbortError(error) || loadOptions.signal?.aborted) return;
        if (stageIndex < stages.length) {
          console.warn(`Tengwang GLB ${stage.url} failed, degrading.`, error);
          loadStage();
          return;
        }
        root.userData.highModelReady = false;
        root.userData.highModelLoadError = true;
        root.userData.highModelLoadErrorReason = 'asset-fetch-or-parse-failed';
        window.dispatchEvent(new CustomEvent('china-towers-model-ready', { detail: 'tengwang' }));
        console.error('Tengwang runtime GLB failed to load.', error);
      });
  };
  loadStage();
  return root;
}
