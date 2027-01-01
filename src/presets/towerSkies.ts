import type { PavilionId } from '../createPavilionGalleryModel';
import { assetUrl } from '../runtime/loadVerifiedGlb';
import type { SemanticPalette } from '../runtime/semanticSurfaceRecolor';

export const PLAZA_RADIUS = 34;
export const PLAZA_Y = -0.02;
export const WATER_Y = -0.62;
// Extend past the exponential fog kill radius so no horizon seam shows.
export const WATER_HALF_EXTENT = 2000;

export type TowerSky = {
  file: string;
  fogColor: string;
  fogDensity: number;
  waterColor: string;
  waterOpacity: number;
  bloomStrength: number;
  sunDirection: [number, number, number];
  sunColor: string;
  sunIntensity: number;
  cloudColor: string;
  sunDisk: { size: number; color: string; intensity: number; soft?: boolean };
  diskDirection?: [number, number, number];
  backgroundIntensity: number;
  exposure: number;
  backgroundRotationY: number;
  backgroundBlurriness: number;
  fallbackSky: { turbidity: number; rayleigh: number };
};

export const TOWER_SKIES: Record<PavilionId, TowerSky> = {
  yueyang: {
    file: assetUrl('/assets/hdri/lakeside_dawn.hdr'),
    fogColor: '#a9b2a9',
    fogDensity: 0.0011,
    waterColor: '#35525c',
    waterOpacity: 0.92,
    bloomStrength: 0.22,
    sunDirection: [-0.6, 0.3, 0.74],
    sunColor: '#f6dcae',
    sunIntensity: 2.2,
    cloudColor: '#eef1ec',
    sunDisk: { size: 95, color: '#ffedb0', intensity: 2.2 },
    backgroundIntensity: 0.78,
    exposure: 0.93,
    backgroundRotationY: 2.4,
    backgroundBlurriness: 0.012,
    fallbackSky: { turbidity: 6, rayleigh: 1.8 },
  },
  huanghe: {
    file: assetUrl('/assets/hdri/shanghai_riverside.hdr'),
    fogColor: '#aab4bc',
    fogDensity: 0.0011,
    waterColor: '#3c5f72',
    waterOpacity: 0.88,
    bloomStrength: 0.14,
    sunDirection: [0.55, 0.85, 0.3],
    sunColor: '#fff3da',
    sunIntensity: 2.6,
    cloudColor: '#fdf5e6',
    sunDisk: { size: 130, color: '#fff3cf', intensity: 2.8 },
    // Lower the visible sun disc than the high-angle key light so it sits inside the default view.
    diskDirection: [0.55, 0.26, 0.3],
    backgroundIntensity: 1.0,
    exposure: 1.02,
    backgroundRotationY: 1.75,
    backgroundBlurriness: 0,
    fallbackSky: { turbidity: 4.2, rayleigh: 1.2 },
  },
  tengwang: {
    file: assetUrl('/assets/hdri/qwantani_dusk_2_puresky.hdr'),
    fogColor: '#c7a493',
    fogDensity: 0.0012,
    waterColor: '#4c4f63',
    waterOpacity: 0.9,
    bloomStrength: 0.3,
    sunDirection: [-0.85, 0.16, -0.35],
    sunColor: '#ffbe82',
    sunIntensity: 2.3,
    cloudColor: '#f2c4a2',
    sunDisk: { size: 460, color: '#f04a14', intensity: 7.5, soft: true },
    diskDirection: [-0.85, 0.024, -0.35],
    backgroundIntensity: 1.08,
    exposure: 1.05,
    backgroundRotationY: 0,
    backgroundBlurriness: 0.006,
    fallbackSky: { turbidity: 8, rayleigh: 2.4 },
  },
};

export const TOWER_SUN_PRESETS: Record<PavilionId, { direction: [number, number, number]; color: string; intensity: number }> = {
  yueyang: { direction: TOWER_SKIES.yueyang.sunDirection, color: TOWER_SKIES.yueyang.sunColor, intensity: TOWER_SKIES.yueyang.sunIntensity },
  huanghe: { direction: TOWER_SKIES.huanghe.sunDirection, color: TOWER_SKIES.huanghe.sunColor, intensity: TOWER_SKIES.huanghe.sunIntensity },
  tengwang: { direction: TOWER_SKIES.tengwang.sunDirection, color: TOWER_SKIES.tengwang.sunColor, intensity: TOWER_SKIES.tengwang.sunIntensity },
};

export const TOWER_GODRAY_STRENGTH: Record<PavilionId, number> = {
  yueyang: 0.32,
  huanghe: 0.05,
  tengwang: 0.5,
};

export function getTowerBloomStrength(id: PavilionId): number {
  return TOWER_SKIES[id].bloomStrength;
}

export function getTowerGodRayStrength(id: PavilionId): number {
  return TOWER_GODRAY_STRENGTH[id];
}

export const LANDSCAPE_LAYOUTS: Record<PavilionId, {
  crown: 'broad' | 'narrow';
  /** Symmetric greeting pines `[x, z, scale]` flanking the central axis. */
  pines: Array<[number, number, number]>;
  /** Stone lantern ring `[angleDeg, radius]` leaving the +z stair opening clear. */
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

export const TENGAUX_SEMANTIC_PALETTE: SemanticPalette = {
  roof: 0x367052,
  timber: 0x4e241c,
  vermilion: 0x93352a,
  wall: 0xdcd0b4,
  stone: 0x94907f,
};
