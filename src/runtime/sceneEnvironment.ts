import * as THREE from 'three';
import type { PavilionId } from '../createPavilionGalleryModel';
import type { SceneMood } from './sceneCatalog';
import { createDistantRanges } from './distantRanges';
import {
  PLAZA_Y,
  TOWER_SKIES,
  TOWER_SUN_PRESETS,
  WATER_Y,
  getTowerBloomStrength,
  getTowerGodRayStrength,
} from '../presets/towerSkies';
import { createPlaza } from './environment/plaza';
import { createWaterSystem } from './environment/water';
import { createSkySystem } from './environment/sky';
import { createLandscapeSystem } from './environment/landscape';

export { TOWER_SUN_PRESETS, getTowerBloomStrength, getTowerGodRayStrength };

export type SceneEnvironmentRuntime = {
  root: THREE.Group;
  groundY: number;
  setPavilion: (id: PavilionId) => void;
  setMood: (mood: SceneMood | null) => void;
  update: (deltaSeconds: number, camera?: THREE.Camera) => void;
  dispose: () => void;
};

type MoodTarget = Pick<SceneMood, 'fogColor' | 'fogDensity' | 'waterColor' | 'sunColor'>;

export function createSceneEnvironment(
  scene: THREE.Scene,
  quality: 'hero' | 'standard' | 'mobile',
  renderer: THREE.WebGLRenderer,
): SceneEnvironmentRuntime {
  const root = new THREE.Group();
  root.name = 'source-backed-poetic-environment';

  const plaza = createPlaza(root, quality);
  const waterSystem = createWaterSystem(root, quality);
  const distantRanges = createDistantRanges(
    quality,
    WATER_Y,
    (id) => TOWER_SKIES[id].diskDirection ?? TOWER_SKIES[id].sunDirection,
  );
  root.add(distantRanges.root);

  const landscape = createLandscapeSystem(root, quality);
  const skySystem = createSkySystem(scene, root, renderer);

  let currentFog = new THREE.FogExp2(new THREE.Color(TOWER_SKIES.yueyang.fogColor), TOWER_SKIES.yueyang.fogDensity);
  scene.fog = currentFog;
  scene.background = new THREE.Color(TOWER_SKIES.yueyang.fogColor);

  let activePavilion: PavilionId = 'yueyang';
  let activeMood: SceneMood | null = null;
  const moodTmpColor = new THREE.Color();
  const sunTmpColor = new THREE.Color();
  const sunTintTmp = new THREE.Color();

  const applyTowerLook = (
    id: PavilionId,
    background: THREE.Texture | null,
    environment: THREE.Texture | null,
    visibleSky?: THREE.Object3D,
  ): void => {
    const config = TOWER_SKIES[id];
    scene.background = background ?? null;
    if (background) {
      scene.backgroundRotation = new THREE.Euler(0, config.backgroundRotationY, 0);
      scene.backgroundIntensity = config.backgroundIntensity;
      renderer.toneMappingExposure = config.exposure;
      scene.backgroundBlurriness = config.backgroundBlurriness;
    }
    if (environment) scene.environment = environment;
    scene.environmentIntensity = quality === 'hero' ? 0.5 : quality === 'standard' ? 0.44 : 0.38;
    if (visibleSky && !visibleSky.parent) root.add(visibleSky);
    currentFog = new THREE.FogExp2(new THREE.Color(config.fogColor), config.fogDensity);
    scene.fog = currentFog;
    waterSystem.applyTower(id);
    distantRanges.setActive(id, sunTintTmp.set(config.sunDisk.color));
  };

  const setMood = (mood: SceneMood | null): void => {
    activeMood = mood;
  };

  const setPavilion = (id: PavilionId): void => {
    activePavilion = id;
    activeMood = null;
    landscape.setPavilion(id);
    skySystem.applyTower(id, (background, environment, visibleSky) => {
      applyTowerLook(id, background, environment, visibleSky);
    });
  };

  setPavilion('yueyang');

  const clockStart = performance.now() / 1000;
  const update = (deltaSeconds: number, camera?: THREE.Camera): void => {
    const elapsed = performance.now() / 1000 - clockStart;
    skySystem.update(activePavilion, elapsed, deltaSeconds, camera);

    const moodBase = TOWER_SKIES[activePavilion];
    const moodTarget: MoodTarget = activeMood ?? {
      fogColor: moodBase.fogColor,
      fogDensity: moodBase.fogDensity,
      waterColor: moodBase.waterColor,
      sunColor: moodBase.sunColor,
    };
    const moodBlend = 1 - Math.exp(-deltaSeconds * 2.2);
    currentFog.color.lerp(moodTmpColor.set(moodTarget.fogColor), moodBlend);
    currentFog.density += (moodTarget.fogDensity - currentFog.density) * moodBlend;
    distantRanges.syncHaze(currentFog.color);
    waterSystem.update(
      deltaSeconds,
      elapsed,
      moodTmpColor.set(moodTarget.waterColor),
      sunTmpColor.set(moodTarget.sunColor),
      moodBlend,
    );
    landscape.update(activePavilion, elapsed);
  };

  return {
    root,
    groundY: PLAZA_Y,
    setPavilion,
    setMood,
    update,
    dispose: () => {
      waterSystem.dispose();
      plaza.dispose();
      distantRanges.dispose();
      landscape.dispose();
      skySystem.dispose();
      scene.remove(root);
    },
  };
}
