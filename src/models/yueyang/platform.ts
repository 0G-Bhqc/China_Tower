import * as THREE from 'three';
import { addArchitecturalMass, addPerimeterCluster, type YueyangBuildContext } from './primitives';

const PLATFORM_MASSES = [
  {
    id: 'granite-base',
    name: 'Granite platform',
    material: 'granite-stone',
    primitive: 'box' as const,
    dimensions: [17.8, 1.6934288383681098, 15.1] as [number, number, number],
    position: [0, 0.8467144191840549, 0] as [number, number, number],
    role: 'platform',
  },
  {
    id: 'first-floor-deck',
    name: 'First floor deck',
    material: 'dark-timber',
    primitive: 'box' as const,
    dimensions: [15.4, 0.338685767673622, 12.8] as [number, number, number],
    position: [0, 1.8748676424789787, 0] as [number, number, number],
    role: 'deck',
  },
  {
    id: 'second-floor-gallery',
    name: 'Second floor gallery deck',
    material: 'dark-timber',
    primitive: 'box' as const,
    dimensions: [14.4, 0.38706944876985366, 11.8] as [number, number, number],
    position: [0, 7.35431952662722, 0] as [number, number, number],
    role: 'deck',
  },
  {
    id: 'third-floor-deck',
    name: 'Third floor deck',
    material: 'dark-timber',
    primitive: 'box' as const,
    dimensions: [10.7, 0.3144939271255061, 8.7] as [number, number, number],
    position: [0, 11.793522267206479, 0] as [number, number, number],
    role: 'deck',
  },
  {
    id: 'front-steps',
    name: 'Front stone step mass',
    material: 'granite-stone',
    primitive: 'box' as const,
    dimensions: [5.6, 0.6652756150731861, 2.2] as [number, number, number],
    position: [0, 0.42335720959202744, 8.05] as [number, number, number],
    role: 'stair',
  },
];

const RAILING_MASSES = [
  { id: 'railing-front', name: 'Front gallery railing carrier', dimensions: [13.4, 1.1128246652133293, 0.14] as [number, number, number], position: [0, 8.104266583618811, 5.78] as [number, number, number] },
  { id: 'railing-back', name: 'Rear gallery railing carrier', dimensions: [13.4, 1.1128246652133293, 0.14] as [number, number, number], position: [0, 8.104266583618811, -5.78] as [number, number, number] },
  { id: 'railing-left', name: 'Left gallery railing carrier', dimensions: [0.14, 1.1128246652133293, 11.4] as [number, number, number], position: [-7.08, 8.104266583618811, 0] as [number, number, number] },
  { id: 'railing-right', name: 'Right gallery railing carrier', dimensions: [0.14, 1.1128246652133293, 11.4] as [number, number, number], position: [7.08, 8.104266583618811, 0] as [number, number, number] },
];

export function buildPlatform(ctx: YueyangBuildContext): void {
  for (const spec of PLATFORM_MASSES) addArchitecturalMass(ctx, spec);

  for (const rail of RAILING_MASSES) {
    const railingMesh = addArchitecturalMass(ctx, {
      ...rail,
      material: 'dark-timber',
      primitive: 'box',
      role: 'railing',
    });
    railingMesh.visible = true;
    railingMesh.scale.y = 0.13;
    railingMesh.position.y = 0.46;
    railingMesh.userData.explodeWithParent = true;
  }

  const timber = ctx.materials['dark-timber'] ?? new THREE.MeshStandardMaterial({ color: '#211817' });
  addPerimeterCluster(ctx, 'balcony-lattice-bays', 44, 13.6, 11.5, 8.09, [0.09, 1.02, 0.09], new THREE.BoxGeometry(1, 1, 1), timber);
}
