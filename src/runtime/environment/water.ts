import * as THREE from 'three';
import { Water } from 'three/examples/jsm/objects/Water.js';
import type { PavilionId } from '../../createPavilionGalleryModel';
import { TOWER_SKIES, WATER_HALF_EXTENT, WATER_Y } from '../../presets/towerSkies';
import { disposeMaterial, hashNoise } from './noise';

export type WaterSystem = {
  water: Water | null;
  applyTower: (id: PavilionId) => void;
  update: (deltaSeconds: number, elapsed: number, moodColor: THREE.Color, sunColor: THREE.Color, moodBlend: number) => void;
  dispose: () => void;
};

/** Tileable domain-warped FBM wave normal map using integer lattice periods. */
export function createWaterNormalTexture(quality: 'hero' | 'standard' | 'mobile'): THREE.CanvasTexture {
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

  const field = (u: number, v: number, salt: number): number => {
    const patch = noise(u, v, 2, 2, salt + 77) * 0.65 + noise(u, v, 3, 3, salt + 91) * 0.35;
    const patchGain = 0.3 + patch * 1.2;
    let sum = 0;
    let amplitude = 0.53;
    let cx = 2;
    let cy = 5;
    for (let octave = 0; octave < 6; octave += 1) {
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
      const wu = u + field(u, v, 91) * 0.09;
      const wv = v + field(u, v, 137) * 0.09;
      height[y * size + x] = field(wu, wv, 7);
    }
  }

  const image = context.createImageData(size, size);
  const sample = (x: number, y: number): number => height[((y + size) % size) * size + ((x + size) % size)];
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

export function createSunStreakTexture(): THREE.CanvasTexture {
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

export function createWaterSystem(
  parent: THREE.Object3D,
  quality: 'hero' | 'standard' | 'mobile',
): WaterSystem {
  let water: Water | null = null;
  let cheapWater: THREE.Mesh | null = null;

  if (quality === 'mobile') {
    cheapWater = new THREE.Mesh(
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
    parent.add(cheapWater);
  } else {
    // Keep planar mirror updated every frame; cost is traded via textureWidth instead of throttling.
    water = new Water(new THREE.PlaneGeometry(WATER_HALF_EXTENT * 2, WATER_HALF_EXTENT * 2), {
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
    const waterMaterial = water.material as THREE.ShaderMaterial;
    waterMaterial.uniforms.alpha.value = 0.85;
    waterMaterial.uniforms.size.value = quality === 'hero' ? 1.6 : 1.25;
    waterMaterial.uniforms.distortionScale.value = 1.9;
    waterMaterial.transparent = true;
    parent.add(water);
  }

  const sunStreakTexture = createSunStreakTexture();
  const sunStreakMaterial = new THREE.MeshBasicMaterial({
    map: sunStreakTexture,
    transparent: true,
    opacity: 0.4,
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
  // Pin explicit renderOrder so coplanar NormalBlending bands cannot swap order on orbit.
  sunStreak.renderOrder = 1;
  parent.add(sunStreak);

  const sunStreakInnerMaterial = sunStreakMaterial.clone();
  const sunStreakInner = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), sunStreakInnerMaterial);
  sunStreakInner.name = 'poetic-sun-streak-inner';
  sunStreakInner.rotation.order = 'YXZ';
  sunStreakInner.rotation.x = -Math.PI / 2;
  sunStreakInner.scale.set(80, 380, 1);
  sunStreakInner.renderOrder = 2;
  parent.add(sunStreakInner);

  let streakBaseOpacity = 0.4;

  const applyTower = (id: PavilionId): void => {
    const config = TOWER_SKIES[id];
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
    } else if (cheapWater) {
      (cheapWater.material as THREE.MeshStandardMaterial).color.set(config.waterColor);
    }
  };

  const update = (deltaSeconds: number, elapsed: number, moodColor: THREE.Color, sunColor: THREE.Color, moodBlend: number): void => {
    if (water) {
      const uniforms = (water.material as THREE.ShaderMaterial).uniforms;
      if (!document.hidden) {
        uniforms.time.value += deltaSeconds * (quality === 'hero' ? 0.42 : 0.22);
      }
      uniforms.waterColor.value.lerp(moodColor, moodBlend);
      uniforms.sunColor.value.lerp(sunColor, moodBlend);
    }
    const glint = 0.8 + 0.2 * Math.sin(elapsed * 2.1) * Math.sin(elapsed * 3.7 + 1.1);
    sunStreakMaterial.opacity = streakBaseOpacity * glint;
    sunStreakInnerMaterial.opacity = streakBaseOpacity * 1.3 * (0.7 + 0.3 * Math.sin(elapsed * 3.3 + 0.6));
  };

  const dispose = (): void => {
    if (water) {
      (water.material as THREE.ShaderMaterial).uniforms.waterNormals?.value?.dispose?.();
      water.geometry.dispose();
      disposeMaterial(water.material);
    }
    if (cheapWater) {
      cheapWater.geometry.dispose();
      disposeMaterial(cheapWater.material);
    }
    sunStreak.geometry.dispose();
    sunStreakMaterial.dispose();
    sunStreakInner.geometry.dispose();
    sunStreakInnerMaterial.dispose();
    sunStreakTexture.dispose();
  };

  return { water, applyTower, update, dispose };
}
