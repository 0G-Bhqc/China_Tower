import * as THREE from 'three';
import {
  createSculptMaterial,
  type ProceduralModelOptions,
  type ProceduralModelRuntime,
  type SculptMaterialSpec,
  type YueyangBuildContext,
} from './models/yueyang/primitives';
import { buildPlatform } from './models/yueyang/platform';
import { buildColumns } from './models/yueyang/columns';
import { buildDougong } from './models/yueyang/dougong';
import { buildRoof } from './models/yueyang/roof';

export type { ProceduralModelOptions, ProceduralModelRuntime } from './models/yueyang/primitives';
export {
  configureYueyangTowerRenderer,
  createYueyangTowerEnvironment,
  createYueyangTowerInspectControls,
  createYueyangTowerLookDevLights,
  createYueyangTowerPresentationComposer,
  frameYueyangTowerCamera,
} from './models/yueyang/rig';

const MATERIAL_SPECS: SculptMaterialSpec[] = [
  { id: 'granite-stone', name: 'Weathered pale granite', baseColor: '#8F8C82', palette: ['#8F8C82', '#68664F', '#B4B0A4'], roughness: 0.78, metalness: 0 },
  { id: 'red-lacquer', name: 'Dark red lacquered columns', baseColor: '#641A18', palette: ['#641A18', '#2F1716', '#8C2C27'], roughness: 0.3, metalness: 0, clearcoat: 0.35, clearcoatRoughness: 0.28 },
  { id: 'dark-timber', name: 'Dark stained timber frame', baseColor: '#211817', palette: ['#211817', '#4B2D23', '#0E0B0B'], roughness: 0.56, metalness: 0 },
  { id: 'glazed-tile', name: 'Warm yellow glazed roof tiles', baseColor: '#D5962F', palette: ['#D5962F', '#8F4D1F', '#EDB84F'], roughness: 0.34, metalness: 0, clearcoat: 0.24, clearcoatRoughness: 0.3 },
  { id: 'gold-accent', name: 'Muted gold ornamental accents', baseColor: '#B47D23', palette: ['#B47D23', '#513311', '#D2A84A'], roughness: 0.38, metalness: 0.72 },
];

export function createYueyangTowerModel(options: ProceduralModelOptions = {}): THREE.Group {
  const root = new THREE.Group();
  root.name = 'Yueyang Tower';

  const materials: Record<string, THREE.Material> = {};
  for (const spec of MATERIAL_SPECS) {
    materials[spec.id] = createSculptMaterial(spec, options);
  }

  const runtime: ProceduralModelRuntime = {
    nodes: { root },
    meshes: {},
    sockets: {},
    colliders: {},
    destructionGroups: {},
  };

  const ctx: YueyangBuildContext = { root, materials, runtime, options };
  buildPlatform(ctx);
  buildColumns(ctx);
  buildDougong(ctx);
  buildRoof(ctx);

  root.userData.sculptRuntime = runtime;
  return root;
}
