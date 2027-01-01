import * as THREE from 'three';

export type ProceduralModelOptions = {
  wireframe?: boolean;
  castShadow?: boolean;
  receiveShadow?: boolean;
  textureSize?: number;
  textureAnisotropy?: number;
  qualityPriority?: 'reference-fidelity' | 'balanced';
};

export type SculptMaterialSpec = {
  id: string;
  name: string;
  baseColor: string;
  palette: string[];
  roughness: number;
  metalness: number;
  clearcoat?: number;
  clearcoatRoughness?: number;
  normalStrength?: number;
  bumpAmplitude?: number;
  aoStrength?: number;
  colorAmplitude?: number;
  heightCorrelation?: number;
  roughnessVariation?: number;
  repeat?: [number, number];
  anisotropy?: number;
  textureResolution?: number;
  envMapIntensity?: number;
};

const BANDS: Array<{ freq: number; amp: number }> = [
  { freq: 2, amp: 0.12 },
  { freq: 12, amp: 0.06 },
  { freq: 54, amp: 0.025 },
];

function hashString(value: string): number {
  let hash = 2166136261;
  for (let i = 0; i < value.length; i += 1) {
    hash ^= value.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function periodicHash(x: number, y: number, seed: number, period: number): number {
  const wx = ((x % period) + period) % period;
  const wy = ((y % period) + period) % period;
  let v = Math.imul(wx + seed * 17, 374761393) ^ Math.imul(wy + seed * 31, 668265263);
  v = Math.imul(v ^ (v >>> 13), 1274126177);
  return ((v ^ (v >>> 16)) >>> 0) / 4294967295;
}

function sampleNoise(u: number, v: number, seed: number): number {
  let total = 0;
  let weight = 0;
  for (let i = 0; i < BANDS.length; i += 1) {
    const p = BANDS[i].freq;
    const x = u * p;
    const y = v * p;
    const x0 = Math.floor(x);
    const y0 = Math.floor(y);
    const fx = x - x0;
    const fy = y - y0;
    const tx = fx * fx * (3 - 2 * fx);
    const ty = fy * fy * (3 - 2 * fy);
    const s = seed + i * 1013;
    const n0 = THREE.MathUtils.lerp(periodicHash(x0, y0, s, p), periodicHash(x0 + 1, y0, s, p), tx);
    const n1 = THREE.MathUtils.lerp(periodicHash(x0, y0 + 1, s, p), periodicHash(x0 + 1, y0 + 1, s, p), tx);
    total += THREE.MathUtils.lerp(n0, n1, ty) * BANDS[i].amp;
    weight += BANDS[i].amp;
  }
  return weight > 0 ? THREE.MathUtils.clamp(total / weight, 0, 1) : 0.5;
}

function parseHex(hex: string): [number, number, number] {
  const v = /^#[0-9a-f]{6}$/i.test(hex) ? Number.parseInt(hex.slice(1), 16) : 0x8a7a5f;
  const clampByte = (c: number) => Math.max(30, Math.min(240, Math.round(c)));
  return [clampByte((v >> 16) & 255), clampByte((v >> 8) & 255), clampByte(v & 255)];
}

export function createSculptMaterial(spec: SculptMaterialSpec, options: ProceduralModelOptions): THREE.MeshPhysicalMaterial {
  let maps: { albedo: THREE.CanvasTexture; roughness: THREE.CanvasTexture; normal: THREE.CanvasTexture; ao: THREE.CanvasTexture; height: THREE.CanvasTexture } | null = null;
  if (typeof document !== 'undefined') {
    const requested = options.textureSize ?? spec.textureResolution ?? ((options.qualityPriority ?? 'reference-fidelity') === 'reference-fidelity' ? 1024 : 512);
    const size = Math.max(256, Math.min(2048, 2 ** Math.round(Math.log2(requested))));
    const makeCanvas = () => {
      const c = document.createElement('canvas');
      c.width = size;
      c.height = size;
      return c;
    };
    const canvases = { albedo: makeCanvas(), roughness: makeCanvas(), height: makeCanvas(), normal: makeCanvas(), ao: makeCanvas() };
    const ctxs = {
      albedo: canvases.albedo.getContext('2d'),
      roughness: canvases.roughness.getContext('2d'),
      height: canvases.height.getContext('2d'),
      normal: canvases.normal.getContext('2d'),
      ao: canvases.ao.getContext('2d'),
    };
    if (ctxs.albedo && ctxs.roughness && ctxs.height && ctxs.normal && ctxs.ao) {
      const imgs = {
        albedo: ctxs.albedo.createImageData(size, size),
        roughness: ctxs.roughness.createImageData(size, size),
        height: ctxs.height.createImageData(size, size),
        normal: ctxs.normal.createImageData(size, size),
        ao: ctxs.ao.createImageData(size, size),
      };
      const seed = hashString(spec.id);
      const colors = (spec.palette.length >= 2 ? spec.palette : [spec.baseColor, '#6E614B', '#A08F70']).map(parseHex);
      const heights = new Float32Array(size * size);
      const roughs = new Float32Array(size * size);
      const colorAmp = spec.colorAmplitude ?? 0.06;
      const heightCorr = spec.heightCorrelation ?? 0.1;
      const roughVar = spec.roughnessVariation ?? 0.1;
      for (let y = 0; y < size; y += 1) {
        const v = y / size;
        for (let x = 0; x < size; x += 1) {
          const u = x / size;
          const idx = y * size + x;
          const h = sampleNoise(u, v, seed + 101);
          const rn = sampleNoise(u, v, seed + 7001);
          const cn = sampleNoise(u, v, seed + 15013);
          heights[idx] = h;
          roughs[idx] = THREE.MathUtils.clamp(spec.roughness + (rn - 0.5) * roughVar * 2, 0, 1);
          const t = THREE.MathUtils.clamp(0.5 + (cn - 0.5) * colorAmp * 2 + (h - 0.5) * heightCorr, 0, 1) * (colors.length - 1);
          const i0 = Math.min(colors.length - 2, Math.floor(t));
          const mix = t - i0;
          const o = idx * 4;
          imgs.albedo.data[o] = Math.round(THREE.MathUtils.lerp(colors[i0][0], colors[i0 + 1][0], mix));
          imgs.albedo.data[o + 1] = Math.round(THREE.MathUtils.lerp(colors[i0][1], colors[i0 + 1][1], mix));
          imgs.albedo.data[o + 2] = Math.round(THREE.MathUtils.lerp(colors[i0][2], colors[i0 + 1][2], mix));
          imgs.albedo.data[o + 3] = 255;
        }
      }
      const normalStrength = Math.max(0.05, spec.normalStrength ?? 0.22);
      const aoStrength = spec.aoStrength ?? 0.28;
      const writeGray = (d: Uint8ClampedArray, o: number, b: number) => { d[o] = b; d[o + 1] = b; d[o + 2] = b; d[o + 3] = 255; };
      for (let y = 0; y < size; y += 1) {
        const up = ((y - 1 + size) % size) * size;
        const down = ((y + 1) % size) * size;
        for (let x = 0; x < size; x += 1) {
          const left = (x - 1 + size) % size;
          const right = (x + 1) % size;
          const idx = y * size + x;
          const center = heights[idx];
          const dx = (heights[y * size + right] - heights[y * size + left]) * normalStrength * 6;
          const dy = (heights[down + x] - heights[up + x]) * normalStrength * 6;
          const inv = 1 / Math.sqrt(dx * dx + dy * dy + 1);
          const avg = (heights[y * size + left] + heights[y * size + right] + heights[up + x] + heights[down + x]) * 0.25;
          const ao = THREE.MathUtils.clamp(1 - aoStrength * (Math.max(0, avg - center) * 12 + (1 - center) * 0.16), 0, 1);
          const o = idx * 4;
          writeGray(imgs.height.data, o, Math.round(center * 255));
          writeGray(imgs.roughness.data, o, Math.round(roughs[idx] * 255));
          writeGray(imgs.ao.data, o, Math.round(ao * 255));
          imgs.normal.data[o] = Math.round((-dx * inv * 0.5 + 0.5) * 255);
          imgs.normal.data[o + 1] = Math.round((-dy * inv * 0.5 + 0.5) * 255);
          imgs.normal.data[o + 2] = Math.round((inv * 0.5 + 0.5) * 255);
          imgs.normal.data[o + 3] = 255;
        }
      }
      const makeTex = (canvas: HTMLCanvasElement, img: ImageData, ctx: CanvasRenderingContext2D, cs: THREE.ColorSpace) => {
        ctx.putImageData(img, 0, 0);
        const tex = new THREE.CanvasTexture(canvas);
        tex.colorSpace = cs;
        tex.wrapS = THREE.RepeatWrapping;
        tex.wrapT = THREE.RepeatWrapping;
        tex.repeat.set(...(spec.repeat ?? [2, 2]));
        tex.anisotropy = Math.max(1, Math.round(options.textureAnisotropy ?? spec.anisotropy ?? 8));
        tex.needsUpdate = true;
        return tex;
      };
      maps = {
        albedo: makeTex(canvases.albedo, imgs.albedo, ctxs.albedo, THREE.SRGBColorSpace),
        roughness: makeTex(canvases.roughness, imgs.roughness, ctxs.roughness, THREE.NoColorSpace),
        height: makeTex(canvases.height, imgs.height, ctxs.height, THREE.NoColorSpace),
        normal: makeTex(canvases.normal, imgs.normal, ctxs.normal, THREE.NoColorSpace),
        ao: makeTex(canvases.ao, imgs.ao, ctxs.ao, THREE.NoColorSpace),
      };
    }
  }
  const [r, g, b] = parseHex(spec.baseColor);
  const material = new THREE.MeshPhysicalMaterial({
    color: maps ? 0xffffff : new THREE.Color(r / 255, g / 255, b / 255),
    roughness: maps ? 1 : spec.roughness,
    metalness: spec.metalness >= 0.5 ? 1 : 0,
    clearcoat: spec.clearcoat ?? 0,
    clearcoatRoughness: spec.clearcoatRoughness ?? 0.25,
    wireframe: options.wireframe ?? false,
  });
  if (maps) {
    material.map = maps.albedo;
    material.roughnessMap = maps.roughness;
    material.normalMap = maps.normal;
    material.normalScale.setScalar(Math.max(0.05, spec.normalStrength ?? 0.22));
    material.aoMap = maps.ao;
    material.aoMap.channel = 0;
    material.aoMapIntensity = spec.aoStrength ?? 0.28;
    if ((spec.bumpAmplitude ?? 0) > 0) {
      material.bumpMap = maps.height;
      material.bumpScale = spec.bumpAmplitude!;
    }
  }
  material.envMapIntensity = spec.envMapIntensity ?? 0.8;
  material.needsUpdate = true;
  return material;
}
