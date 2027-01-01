import * as THREE from 'three';
import { RGBELoader } from 'three/examples/jsm/loaders/RGBELoader.js';
import { Sky } from 'three/examples/jsm/objects/Sky.js';
import type { PavilionId } from '../../createPavilionGalleryModel';
import { TOWER_SKIES } from '../../presets/towerSkies';
import { hashNoise } from './noise';
import { createBirdFlock } from './birdFlock';

export type SkySystem = {
  applyTower: (id: PavilionId, applyLook: (background: THREE.Texture | null, environment: THREE.Texture | null, visibleSky?: Sky) => void) => void;
  update: (activePavilion: PavilionId, elapsed: number, deltaSeconds: number, camera?: THREE.Camera) => void;
  dispose: () => void;
};

function createCloudTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('Canvas 2D context unavailable for cloud texture');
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

export function createSkySystem(
  scene: THREE.Scene,
  parent: THREE.Object3D,
  renderer: THREE.WebGLRenderer,
): SkySystem {
  const pmremGenerator = new THREE.PMREMGenerator(renderer);
  const hdriLoader = new RGBELoader();
  const hdriTextures = new Map<PavilionId, THREE.Texture>();
  const hdriEnvironments = new Map<PavilionId, THREE.Texture>();
  const hdriTargets = new Map<PavilionId, THREE.WebGLRenderTarget>();
  const skyLoads = new Map<PavilionId, Promise<void>>();
  const skyMeshes = new Map<PavilionId, Sky>();
  let disposed = false;
  let currentId: PavilionId = 'yueyang';
  let currentApplyLook: ((background: THREE.Texture | null, environment: THREE.Texture | null, visibleSky?: Sky) => void) | null = null;
  const photoBackdrop = new URLSearchParams(window.location.search).get('photobg') === '1';

  const birdFlock = createBirdFlock(1, { solo: true });
  birdFlock.group.visible = false;
  parent.add(birdFlock.group);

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
  parent.add(sunsetBank);

  const horizonGlowMaterial = new THREE.ShaderMaterial({
    uniforms: { uColor: { value: new THREE.Color('#ff8a4a') }, uIntensity: { value: 0 } },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      uniform float uIntensity;
      varying vec2 vUv;
      void main() {
        float lateral = pow(max(0.0, 1.0 - abs(vUv.x - 0.5) * 2.0), 2.2);
        // Near-plane clipping pushes vUv.y outside [0,1]; clamp prevents pow(neg) NaN from poisoning bloom.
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
  parent.add(horizonGlow);

  const sunDiskMaterial = new THREE.ShaderMaterial({
    uniforms: { uColor: { value: new THREE.Color('#ffedb0') }, uIntensity: { value: 3 }, uSoft: { value: 0 } },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      uniform float uIntensity;
      uniform float uSoft;
      varying vec2 vUv;
      void main() {
        float r = length(vUv - 0.5) * 2.0;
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
  parent.add(sunDisk);

  const sunDirTmp = new THREE.Vector3();

  function ensureSky(id: PavilionId): Sky {
    const existing = skyMeshes.get(id);
    if (existing) return existing;
    const config = TOWER_SKIES[id];
    const sky = new Sky();
    // Scale 4600 keeps sky walls outside the fogged ±2000m water plane seam.
    sky.scale.setScalar(4600);
    const uniforms = sky.material.uniforms;
    uniforms.turbidity.value = config.fallbackSky.turbidity;
    uniforms.rayleigh.value = config.fallbackSky.rayleigh;
    uniforms.mieCoefficient.value = id === 'tengwang' ? 0.004 : 0.006;
    uniforms.mieDirectionalG.value = 0.8;
    uniforms.sunPosition.value.set(...config.sunDirection).normalize().multiplyScalar(100);
    skyMeshes.set(id, sky);
    return sky;
  }

  async function loadTowerSkyInternal(id: PavilionId): Promise<void> {
    const config = TOWER_SKIES[id];
    try {
      const texture = await hdriLoader.loadAsync(config.file);
      if (disposed) { texture.dispose(); return; }
      texture.mapping = THREE.EquirectangularReflectionMapping;
      hdriTextures.set(id, texture);
      const target = pmremGenerator.fromEquirectangular(texture);
      hdriTargets.set(id, target);
      hdriEnvironments.set(id, target.texture);
      if (currentId === id && currentApplyLook) {
        currentApplyLook(photoBackdrop ? texture : null, target.texture, photoBackdrop ? undefined : ensureSky(id));
      }
    } catch (error) {
      if (disposed) return;
      console.warn(`[sceneEnvironment] HDRI unavailable for ${id}, using physical sky fallback.`, error);
      const fallbackScene = new THREE.Scene();
      const sky = ensureSky(id);
      fallbackScene.add(sky);
      const fallbackTarget = pmremGenerator.fromScene(fallbackScene, 0.04);
      hdriTargets.set(id, fallbackTarget);
      fallbackScene.remove(sky);
      hdriEnvironments.set(id, fallbackTarget.texture);
      if (currentId === id && currentApplyLook) currentApplyLook(null, fallbackTarget.texture, sky);
    }
  }

  async function loadTowerSky(id: PavilionId): Promise<void> {
    if (disposed || hdriEnvironments.has(id)) return;
    const existing = skyLoads.get(id);
    if (existing) return existing;
    const task = loadTowerSkyInternal(id).finally(() => {
      if (skyLoads.get(id) === task) skyLoads.delete(id);
    });
    skyLoads.set(id, task);
    return task;
  }

  return {
    applyTower: (id, applyLook) => {
      currentId = id;
      currentApplyLook = applyLook;
      const hdriTexture = hdriTextures.get(id);
      const environment = hdriEnvironments.get(id);
      const sky = ensureSky(id);
      if (environment) {
        const photoVisible = photoBackdrop && Boolean(hdriTexture);
        applyLook(photoVisible ? hdriTexture ?? null : null, environment, photoVisible ? undefined : sky);
      } else {
        scene.background = new THREE.Color(TOWER_SKIES[id].fogColor);
        applyLook(null, null, sky);
      }
      birdFlock.group.visible = id === 'tengwang';
      sunsetBank.visible = id === 'tengwang';
      for (const [skyId, mesh] of skyMeshes) {
        if (skyId === id && !photoBackdrop && !mesh.parent) parent.add(mesh);
        else if (skyId !== id || photoBackdrop) mesh.parent?.remove(mesh);
      }
      void loadTowerSky(id);
    },
    update: (activePavilion, elapsed, deltaSeconds, camera) => {
      if (camera) {
        const skyConfig = TOWER_SKIES[activePavilion];
        const diskDirection = skyConfig.diskDirection ?? skyConfig.sunDirection;
        sunDirTmp.set(diskDirection[0], diskDirection[1], diskDirection[2]).normalize();
        sunDisk.position.copy(camera.position).addScaledVector(sunDirTmp, 1600);
        sunDisk.quaternion.copy(camera.quaternion);
        sunDisk.scale.set(
          skyConfig.sunDisk.size * (skyConfig.sunDisk.soft ? 1.18 : 1),
          skyConfig.sunDisk.size * (skyConfig.sunDisk.soft ? 0.8 : 1),
          1,
        );
        sunDiskMaterial.uniforms.uSoft.value = skyConfig.sunDisk.soft ? 1 : 0;
        sunDiskMaterial.uniforms.uColor.value.set(skyConfig.sunDisk.color);
        sunDiskMaterial.uniforms.uIntensity.value = skyConfig.sunDisk.intensity;
        horizonGlowMaterial.uniforms.uColor.value.set(skyConfig.sunDisk.color);
        horizonGlowMaterial.uniforms.uIntensity.value = skyConfig.sunDisk.soft ? 1.0 : 0;
        horizonGlow.position.set(sunDisk.position.x, 30, sunDisk.position.z);
        horizonGlow.quaternion.copy(camera.quaternion);
        horizonGlow.scale.set(skyConfig.sunDisk.size * 8.0, skyConfig.sunDisk.size * 1.15, 1);
      }
      if (birdFlock.group.visible) birdFlock.update(elapsed, deltaSeconds);
    },
    dispose: () => {
      disposed = true;
      for (const texture of hdriTextures.values()) texture.dispose();
      for (const target of hdriTargets.values()) target.dispose();
      sunsetMaterial.dispose();
      sunsetBank.traverse((object) => { if (object instanceof THREE.Mesh) object.geometry.dispose(); });
      cloudTexture.dispose();
      sunDisk.geometry.dispose();
      sunDiskMaterial.dispose();
      horizonGlow.geometry.dispose();
      horizonGlowMaterial.dispose();
      birdFlock.group.traverse((object) => { if (object instanceof THREE.Mesh) object.geometry.dispose(); });
      for (const sky of skyMeshes.values()) { sky.geometry.dispose(); sky.material.dispose(); }
      skyMeshes.clear();
      pmremGenerator.dispose();
    },
  };
}
