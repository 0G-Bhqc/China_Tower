import * as THREE from 'three';
import { addArchitecturalMass, addPerimeterCluster, type YueyangBuildContext } from './primitives';

const STOREY_CORES = [
  {
    id: 'storey-one',
    name: 'First storey mass',
    dimensions: [15, 4.596449704142012, 12.4] as [number, number, number],
    position: [0, 3.991653690439116, 0] as [number, number, number],
  },
  {
    id: 'storey-two',
    name: 'Second storey gallery mass',
    dimensions: [12.8, 3.628776082217378, 10.3] as [number, number, number],
    position: [0, 8.950981002802866, 0] as [number, number, number],
  },
  {
    id: 'storey-three',
    name: 'Third storey mass',
    dimensions: [9.9, 3.2054188726253505, 7.9] as [number, number, number],
    position: [0, 13.48695110557459, 0] as [number, number, number],
  },
];

const BEAM_BANDS = [
  {
    id: 'beam-band-one',
    name: 'First-storey beam band',
    dimensions: [15.5, 0.508028651510433, 12.9] as [number, number, number],
    position: [0, 6.072151977577079, 0] as [number, number, number],
  },
  {
    id: 'beam-band-two',
    name: 'Second-storey beam band',
    dimensions: [13.1, 0.45964497041420127, 10.6] as [number, number, number],
    position: [0, 10.62021800062286, 0] as [number, number, number],
  },
  {
    id: 'beam-band-three',
    name: 'Third-storey beam band',
    dimensions: [10.2, 0.42335720959202744, 8.2] as [number, number, number],
    position: [0, 15.05942074120212, 0] as [number, number, number],
  },
];

const FACADE_TRIMS = [
  {
    id: 'upper-plaque',
    name: 'Upper plaque carrier',
    material: 'gold-accent',
    primitive: 'plane' as const,
    dimensions: [3.6, 0.9434817813765184, 0.03] as [number, number, number],
    position: [0, 14.212706322018064, 4.02] as [number, number, number],
    role: 'plaque',
  },
  {
    id: 'door-lattice-carrier',
    name: 'Door lattice carrier',
    material: 'gold-accent',
    primitive: 'plane' as const,
    dimensions: [9.4, 2.782061663033323, 0.03] as [number, number, number],
    position: [0, 3.6892556835876675, 6.22] as [number, number, number],
    role: 'lattice',
  },
];

export function buildColumns(ctx: YueyangBuildContext): void {
  for (const core of STOREY_CORES) {
    const mesh = addArchitecturalMass(ctx, { ...core, material: 'dark-timber', primitive: 'box', role: 'storey' });
    // Inset inner wall cores so the exterior column grid stands proud of the timber volume.
    mesh.scale.set(0.84, 0.95, 0.82);
  }
  for (const beam of BEAM_BANDS) {
    addArchitecturalMass(ctx, { ...beam, material: 'dark-timber', primitive: 'box', role: 'beam' });
  }
  for (const trim of FACADE_TRIMS) {
    addArchitecturalMass(ctx, trim);
  }

  const red = ctx.materials['red-lacquer'] ?? new THREE.MeshStandardMaterial({ color: '#641a18' });
  const postGeometry = new THREE.CylinderGeometry(0.5, 0.5, 1, 20, 1);
  addPerimeterCluster(ctx, 'first-storey-columns', 24, 14.5, 11.8, 3.99, [0.42, 4.29, 0.42], postGeometry, red);
  addPerimeterCluster(ctx, 'second-storey-columns', 20, 12.2, 9.7, 8.95, [0.34, 3.33, 0.34], postGeometry, red);
  addPerimeterCluster(ctx, 'third-storey-columns', 16, 9.3, 7.3, 13.49, [0.3, 2.84, 0.3], postGeometry, red);
}
