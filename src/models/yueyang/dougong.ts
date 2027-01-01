import * as THREE from 'three';
import { addPerimeterCluster, type YueyangBuildContext } from './primitives';

const DOUGONG_TIERS: Array<{ name: string; count: number; width: number; depth: number; y: number; scale: [number, number, number] }> = [
  { name: 'dougong-level-one', count: 16, width: 15.2, depth: 12.5, y: 6.22, scale: [0.55, 0.29, 0.36] },
  { name: 'dougong-level-two', count: 16, width: 12.9, depth: 10.4, y: 10.72, scale: [0.48, 0.27, 0.32] },
  { name: 'dougong-level-three', count: 12, width: 10.0, depth: 7.9, y: 15.13, scale: [0.42, 0.25, 0.3] },
];

export function buildDougong(ctx: YueyangBuildContext): void {
  const timber = ctx.materials['dark-timber'] ?? new THREE.MeshStandardMaterial({ color: '#211817' });
  const bracketGeometry = new THREE.BoxGeometry(1, 1, 1);
  for (const tier of DOUGONG_TIERS) {
    addPerimeterCluster(ctx, tier.name, tier.count, tier.width, tier.depth, tier.y, tier.scale, bracketGeometry, timber);
  }
}
