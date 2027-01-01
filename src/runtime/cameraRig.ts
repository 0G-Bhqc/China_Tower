import * as THREE from 'three';
import type { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import type { PavilionId } from '../createPavilionGalleryModel';
import type { SceneCue } from './sceneCatalog';
import { TOWER_SUN_PRESETS } from './sceneEnvironment';

export type CameraObstacle = { center: THREE.Vector3; radius: number };

export type SunMood = {
  color: string;
  intensity: number;
  ambient: string;
  ambientIntensity: number;
};

type CueFlight = {
  fromPos: THREE.Vector3;
  toPos: THREE.Vector3;
  midPos: THREE.Vector3;
  fromTarget: THREE.Vector3;
  midTarget: THREE.Vector3;
  toTarget: THREE.Vector3;
  fromFov: number;
  toFov: number;
  drift: THREE.Vector3;
  start: number;
  duration: number;
};

export type CameraRig = {
  frameModel: (model: THREE.Group | null, pavilionId: PavilionId, view: string) => void;
  updateControlDistances: (bounds: THREE.Box3, pavilionId: PavilionId) => void;
  constrainInspectionCamera: (pavilionId: PavilionId) => void;
  flyToCue: (
    cue: SceneCue,
    pavilionId: PavilionId,
    onMoodStart: (sunMood: SunMood, moodSunRatio: number, isWaterCue: boolean) => void,
  ) => void;
  cancelCueFlight: (onCancel?: () => void) => void;
  updateCueFlight: (deltaSeconds: number) => void;
  getActiveCueId: () => string | null;
  getSunMood: () => SunMood | null;
};

const easeInOutCubic = (t: number): number => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

export function createCameraRig(
  camera: THREE.PerspectiveCamera,
  controls: OrbitControls,
  sunKey: THREE.DirectionalLight,
  groundY: number,
  obstacles: CameraObstacle[],
): CameraRig {
  let safetyBounds: THREE.Box3 | null = null;
  let collisionBounds: THREE.Box3 | null = null;
  let safetySpan = 1;
  let cameraGroundY = groundY;
  let cameraClearance = 0.35;
  let cueFlight: CueFlight | null = null;
  let cueHold: { drift: THREE.Vector3; settledAt: number } | null = null;
  let activeCueId: string | null = null;
  let sunMood: SunMood | null = null;

  const constrainScratch = new THREE.Vector3();
  const flightScratchA = new THREE.Vector3();
  const flightScratchB = new THREE.Vector3();
  const holdAnchorPos = new THREE.Vector3();

  const updateControlDistances = (bounds: THREE.Box3, pavilionId: PavilionId): void => {
    const size = bounds.getSize(new THREE.Vector3());
    const span = Math.max(size.x, size.y, size.z);
    controls.minDistance = pavilionId === 'tengwang' ? Math.max(3, span * 0.015) : Math.max(12, span * 0.18);
    controls.maxDistance = Math.max(68, span * 1.6);
  };

  const frameModel = (model: THREE.Group | null, pavilionId: PavilionId, view: string): void => {
    if (!model) return;
    const bounds = new THREE.Box3().setFromObject(model);
    const useFocusBox = pavilionId !== 'tengwang' && model.userData.focusBounds instanceof THREE.Box3;
    const focusBounds = useFocusBox ? model.userData.focusBounds : bounds;
    const centre = focusBounds.getCenter(new THREE.Vector3());
    const size = focusBounds.getSize(new THREE.Vector3());
    const span = Math.max(size.x, size.y, size.z);

    safetyBounds = bounds.clone();
    cameraGroundY = Math.max(groundY, bounds.min.y);
    cameraClearance = Math.max(0.2, Math.min(0.6, span * 0.012));
    collisionBounds = bounds.clone().expandByScalar(cameraClearance);
    safetySpan = bounds.getSize(new THREE.Vector3()).length();

    const distanceMultiplier = pavilionId === 'tengwang'
      ? (window.innerWidth < 720 ? 1.15 : 1.45)
      : (window.innerWidth < 720 ? 1.96 : 1.62);
    const distance = Math.max(span * distanceMultiplier, 12);
    const reviewDirections: Record<string, THREE.Vector3> = {
      front: new THREE.Vector3(0, 0.22, 1),
      right: new THREE.Vector3(1, 0.22, 0),
      rear: new THREE.Vector3(0, 0.22, -1),
      left: new THREE.Vector3(-1, 0.22, 0),
      elevated: new THREE.Vector3(0.72, 0.92, 0.72),
      'three-quarter': new THREE.Vector3(0.82, 0.54, 0.82),
    };
    const reviewDirection = reviewDirections[view];
    sunKey.shadow.needsUpdate = true;
    updateControlDistances(bounds, pavilionId);

    if (view === 'low-angle') {
      const eyeHeight = THREE.MathUtils.clamp(size.y * 0.065, 1.2, 2.2);
      const horizontalDirection = new THREE.Vector3(0.72, 0, 1).normalize();
      camera.position.copy(centre).addScaledVector(horizontalDirection, distance * 0.72);
      camera.position.y = cameraGroundY + eyeHeight;
      controls.target.set(centre.x, bounds.min.y + size.y * 0.58, centre.z);
    } else if (reviewDirection) {
      camera.position.copy(centre).addScaledVector(reviewDirection.normalize(), distance);
      controls.target.copy(centre).add(new THREE.Vector3(0, size.y * 0.06, 0));
    } else {
      const defaultAzimuth = pavilionId === 'tengwang' ? 1.22 : pavilionId === 'huanghe' ? 1.15 : Math.PI * 0.25;
      const camHeight = pavilionId === 'huanghe' ? 0.32 : 0.34;
      camera.position.set(
        centre.x + Math.sin(defaultAzimuth) * distance * 1.16,
        centre.y + distance * camHeight,
        centre.z + Math.cos(defaultAzimuth) * distance * 1.16,
      );
      const targetLift = pavilionId === 'tengwang' ? 0.2 : pavilionId === 'huanghe' ? 0.04 : pavilionId === 'yueyang' ? 0.02 : 0.14;
      controls.target.copy(centre).add(new THREE.Vector3(0, size.y * targetLift, 0));
    }

    camera.near = view === 'low-angle'
      ? THREE.MathUtils.clamp(span / 500, 0.03, 0.12)
      : Math.max(0.1, span / 100);
    camera.far = Math.max(2600, span * 12);
    camera.updateProjectionMatrix();

    const shadowExtent = Math.max(12, span * 0.78);
    const sunDirection = new THREE.Vector3(...TOWER_SUN_PRESETS[pavilionId].direction).normalize();
    sunKey.position.copy(centre).addScaledVector(sunDirection, span * 1.3);
    sunKey.target.position.copy(centre).add(new THREE.Vector3(0, size.y * 0.12, 0));
    const shadowCamera = sunKey.shadow.camera as THREE.OrthographicCamera;
    shadowCamera.left = -shadowExtent;
    shadowCamera.right = shadowExtent;
    shadowCamera.top = shadowExtent;
    shadowCamera.bottom = -shadowExtent;
    const baseShadowNear = Math.max(0.1, span * 0.02);
    shadowCamera.near = pavilionId === 'tengwang' ? Math.max(baseShadowNear, span * 0.06, 1.2) : baseShadowNear;
    shadowCamera.far = span * 4.2;
    shadowCamera.updateProjectionMatrix();
    controls.update();
  };

  const constrainInspectionCamera = (pavilionId: PavilionId): void => {
    if (!safetyBounds) return;
    const minimumY = Math.max(groundY, cameraGroundY) + cameraClearance;
    if (camera.position.y < minimumY) camera.position.y = minimumY;

    for (const obstacle of obstacles) {
      constrainScratch.copy(camera.position).sub(obstacle.center);
      const distance = constrainScratch.length();
      const clearance = obstacle.radius + Math.max(cameraClearance, 0.6);
      if (distance >= clearance) continue;
      if (distance < 1e-4) {
        camera.position.x = obstacle.center.x + clearance;
        continue;
      }
      camera.position.copy(obstacle.center).addScaledVector(constrainScratch.divideScalar(distance), clearance);
      if (camera.position.y < minimumY) camera.position.y = minimumY;
    }
    if (pavilionId === 'tengwang') return;

    const bounds = collisionBounds ?? safetyBounds;
    if (bounds.containsPoint(camera.position)) {
      let exitAxis: 'x' | 'z' = 'x';
      let exitValue = bounds.min.x;
      let exitDistance = Math.abs(camera.position.x - exitValue);
      const maxXDist = Math.abs(camera.position.x - bounds.max.x);
      if (maxXDist < exitDistance) { exitDistance = maxXDist; exitAxis = 'x'; exitValue = bounds.max.x; }
      const minZDist = Math.abs(camera.position.z - bounds.min.z);
      if (minZDist < exitDistance) { exitDistance = minZDist; exitAxis = 'z'; exitValue = bounds.min.z; }
      const maxZDist = Math.abs(camera.position.z - bounds.max.z);
      if (maxZDist < exitDistance) { exitDistance = maxZDist; exitAxis = 'z'; exitValue = bounds.max.z; }
      camera.position[exitAxis] = exitDistance < 0.05
        ? exitValue
        : THREE.MathUtils.lerp(camera.position[exitAxis], exitValue, 0.25);
    }

    const distanceToModel = safetyBounds.distanceToPoint(camera.position);
    const desiredNear = THREE.MathUtils.clamp(distanceToModel * 0.08, 0.03, Math.max(0.08, safetySpan / 100));
    // 20% hysteresis avoids reshuffling logarithmic depth precision on every orbit frame.
    if (Math.abs(desiredNear - camera.near) > camera.near * 0.2) {
      camera.near = desiredNear;
      camera.updateProjectionMatrix();
    }
  };

  const flyToCue: CameraRig['flyToCue'] = (cue, pavilionId, onMoodStart) => {
    const toPos = new THREE.Vector3(...cue.camera.position);
    const toTarget = new THREE.Vector3(...cue.camera.target);
    const fromPos = camera.position.clone();
    const fromTarget = controls.target.clone();
    const preset = TOWER_SUN_PRESETS[pavilionId];
    const sunFlat = new THREE.Vector3(preset.direction[0], 0, preset.direction[2]).normalize();
    const lateral = new THREE.Vector3(-sunFlat.z, 0, sunFlat.x);
    const camDistance = toPos.distanceTo(toTarget);
    const isWaterCue = cue.focus === 'water' || cue.focus === 'horizon';
    const composesLandscape = cue.focus === 'water' || cue.focus === 'horizon' || cue.focus === 'platform';
    const frameShift = composesLandscape
      ? (cue.mood.name === 'clearDay' ? 1.8 : 4) * THREE.MathUtils.clamp(camDistance / 40, 0.35, 1.1)
      : 0;
    toPos.addScaledVector(lateral, frameShift);
    toTarget.addScaledVector(lateral, frameShift * 0.55);

    const dist = fromPos.distanceTo(toPos);
    const lift = THREE.MathUtils.clamp(dist * 0.1, 1.2, 5);
    const midPos = fromPos.clone().lerp(toPos, 0.5);
    midPos.y += lift;
    midPos.addScaledVector(lateral, -frameShift * 0.25);
    const midTarget = fromTarget.clone().lerp(toTarget, 0.5);
    midTarget.y += lift * 0.3;

    cueFlight = {
      fromPos,
      toPos,
      midPos,
      fromTarget,
      midTarget,
      toTarget,
      fromFov: camera.fov,
      toFov: cue.camera.fov ?? 42,
      drift: new THREE.Vector3(...(cue.drift ?? [0, 0, 0])),
      start: performance.now(),
      duration: THREE.MathUtils.clamp(2100 + dist * 22, 2400, 3400),
    };
    cueHold = null;
    activeCueId = cue.id;
    document.body.classList.add('in-cue');
    controls.enabled = false;
    controls.autoRotate = false;

    const moodSunRatio = cue.mood.sunIntensity / preset.intensity;
    sunMood = {
      color: cue.mood.sunColor,
      intensity: cue.mood.sunIntensity * 0.88,
      ambient: cue.mood.ambientColor,
      ambientIntensity: cue.mood.ambientIntensity * 0.28,
    };
    onMoodStart(sunMood, moodSunRatio, isWaterCue);
  };

  const cancelCueFlight = (onCancel?: () => void): void => {
    if (!cueFlight && !sunMood && !cueHold) return;
    cueFlight = null;
    cueHold = null;
    activeCueId = null;
    document.body.classList.remove('in-cue');
    if (Math.abs(camera.fov - 42) > 0.1) {
      camera.fov = 42;
      camera.updateProjectionMatrix();
    }
    sunMood = null;
    controls.autoRotate = false;
    onCancel?.();
    controls.enabled = true;
  };

  const updateCueFlight = (deltaSeconds: number): void => {
    if (cueFlight) {
      const progress = Math.min(1, (performance.now() - cueFlight.start) / cueFlight.duration);
      const eased = easeInOutCubic(progress);
      flightScratchA.copy(cueFlight.fromPos).lerp(cueFlight.midPos, eased);
      flightScratchB.copy(cueFlight.midPos).lerp(cueFlight.toPos, eased);
      camera.position.copy(flightScratchA.lerp(flightScratchB, eased));
      flightScratchA.copy(cueFlight.fromTarget).lerp(cueFlight.midTarget, eased);
      flightScratchB.copy(cueFlight.midTarget).lerp(cueFlight.toTarget, eased);
      controls.target.copy(flightScratchA.lerp(flightScratchB, eased));
      // Enforce lookAt directly so OrbitControls damping cannot pull the camera off the cue target.
      camera.lookAt(controls.target);
      camera.fov = THREE.MathUtils.lerp(cueFlight.fromFov, cueFlight.toFov, eased);
      camera.updateProjectionMatrix();
      if (progress >= 1) {
        cueHold = { drift: cueFlight.drift.clone(), settledAt: performance.now() };
        holdAnchorPos.copy(cueFlight.toPos);
        cueFlight = null;
        controls.enabled = true;
      }
      return;
    }
    if (cueHold && controls.enabled) {
      const dt = Math.min(0.05, Math.max(0.001, deltaSeconds || 0.016));
      const t = (performance.now() - cueHold.settledAt) / 1000;
      const breathe = 1 + Math.sin(t * 0.5) * 0.15;
      flightScratchA.copy(cueHold.drift).multiplyScalar(dt * breathe);
      if (camera.position.distanceTo(holdAnchorPos) < 3.5) {
        camera.position.add(flightScratchA);
        controls.target.addScaledVector(flightScratchA, 0.82);
        camera.lookAt(controls.target);
      }
    }
  };

  return {
    frameModel,
    updateControlDistances,
    constrainInspectionCamera,
    flyToCue,
    cancelCueFlight,
    updateCueFlight,
    getActiveCueId: () => activeCueId,
    getSunMood: () => sunMood,
  };
}
