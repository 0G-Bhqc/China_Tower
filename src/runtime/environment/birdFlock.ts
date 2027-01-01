import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';
import { assetUrl } from '../loadVerifiedGlb';

type BirdRecord = {
  pivot: THREE.Group;
  right: THREE.Mesh | null;
  left: THREE.Mesh | null;
  phase: number;
  mixer?: THREE.AnimationMixer;
};

export type BirdFlock = { group: THREE.Group; update: (elapsed: number, deltaSeconds: number) => void };

let storkLoader: GLTFLoader | null = null;
function loadStork(
  onDone: (gltf: { scene: THREE.Group; animations: THREE.AnimationClip[] }) => void,
  onError: () => void,
): void {
  if (!storkLoader) {
    storkLoader = new GLTFLoader();
    const draco = new DRACOLoader();
    draco.setDecoderPath(assetUrl('/assets/draco/'));
    storkLoader.setDRACOLoader(draco);
  }
  storkLoader.load(assetUrl('/assets/bird/stork.glb'), onDone, undefined, onError);
}

function buildProceduralWings(material: THREE.MeshBasicMaterial, wingSpan: number): { right: THREE.Mesh; left: THREE.Mesh } {
  const wingGeometry = new THREE.BufferGeometry();
  wingGeometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array([
    0.3, 0, 0.14, -0.4, 0, 0.24, 0.05, 0.1, wingSpan * 0.62,
    -0.4, 0, 0.24, -0.12, 0.14, wingSpan, 0.05, 0.1, wingSpan * 0.62,
  ]), 3));
  wingGeometry.computeVertexNormals();
  const right = new THREE.Mesh(wingGeometry, material);
  const left = new THREE.Mesh(wingGeometry, material);
  left.scale.z = -1;
  return { right, left };
}

function buildProceduralSoloBird(pivot: THREE.Group, s: number, material: THREE.MeshBasicMaterial): { right: THREE.Mesh; left: THREE.Mesh } {
  const body = new THREE.Mesh(new THREE.SphereGeometry(0.5, 10, 8), material);
  body.scale.set(2.05 * s, 0.42 * s, 0.5 * s);
  pivot.add(body);
  const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.07 * s, 0.15 * s, 0.6 * s, 6), material);
  neck.position.set(0.9 * s, 0.3 * s, 0);
  neck.rotation.z = -0.75;
  pivot.add(neck);
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.16 * s, 8, 6), material);
  head.position.set(1.34 * s, 0.56 * s, 0);
  pivot.add(head);
  const tail = new THREE.Mesh(new THREE.ConeGeometry(0.2 * s, 0.85 * s, 6), material);
  tail.position.set(-1.1 * s, 0.1 * s, 0);
  tail.rotation.z = Math.PI / 2 + 0.22;
  pivot.add(tail);
  return buildProceduralWings(material, 1.55 * s);
}

export function createBirdFlock(count: number, options: { solo?: boolean } = {}): BirdFlock {
  const solo = options.solo === true;
  const group = new THREE.Group();
  group.name = solo ? 'poetic-solo-duck' : 'poetic-bird-flock';
  const material = new THREE.MeshBasicMaterial({ color: 0x2c2521, side: THREE.DoubleSide, fog: false });
  const flapSpeed = solo ? 3.4 : 7.5;
  const birds: BirdRecord[] = [];
  for (let index = 0; index < count; index += 1) {
    const pivot = new THREE.Group();
    const bird: BirdRecord = { pivot, right: null, left: null, phase: index * 1.31 };
    if (solo) {
      void loadStork((gltf) => {
        const model = gltf.scene;
        const raw = new THREE.Box3().setFromObject(model);
        const rawSpan = Math.max(raw.max.x - raw.min.x, raw.max.y - raw.min.y, raw.max.z - raw.min.z) || 1;
        model.scale.setScalar(2.4 / rawSpan);
        model.rotation.y = Math.PI / 2;
        model.position.sub(new THREE.Box3().setFromObject(model).getCenter(new THREE.Vector3()));
        model.traverse((o) => { if ((o as THREE.Mesh).isMesh) o.castShadow = false; });
        pivot.add(model);
        if (gltf.animations.length > 0) {
          bird.mixer = new THREE.AnimationMixer(model);
          bird.mixer.clipAction(gltf.animations[0]).play();
        }
      }, () => {
        const wings = buildProceduralSoloBird(pivot, 2.1, material);
        bird.right = wings.right;
        bird.left = wings.left;
      });
    } else {
      const wings = buildProceduralWings(material, 1.05);
      bird.right = wings.right;
      bird.left = wings.left;
      const rank = Math.ceil(index / 2);
      const side = index % 2 === 0 ? 1 : -1;
      pivot.position.set(-rank * 1.7, -rank * 0.18, side * rank * 1.1);
    }
    pivot.userData.phase = index * 1.31;
    group.add(pivot);
    birds.push(bird);
  }
  let baseX = -140;
  return {
    group,
    update: (elapsed: number, deltaSeconds: number) => {
      baseX += solo ? 0.01 : 0.016;
      if (baseX > 180) baseX = solo ? -120 : -200;
      if (solo) {
        group.position.set(baseX, 15.5 + Math.sin(elapsed * 0.2) * 1.4, -14);
        group.rotation.y = Math.PI * 0.03;
      } else {
        group.position.set(baseX, 20 + Math.sin(elapsed * 0.22) * 1.6, -26);
        group.rotation.y = Math.PI * 0.04;
      }
      for (const bird of birds) {
        if (bird.mixer) {
          bird.mixer.update(deltaSeconds);
          continue;
        }
        if (!bird.right || !bird.left) continue;
        const envelope = solo ? Math.max(0.15, Math.sin(elapsed * 0.85 + bird.phase) ** 2) : 1;
        const flap = Math.sin(elapsed * flapSpeed + bird.phase) * envelope + (solo ? 0.18 : 0);
        const amp = solo ? 0.6 : 0.55;
        bird.right.rotation.x = -flap * amp;
        bird.left.rotation.x = flap * amp;
        bird.pivot.position.y = bird.pivot.userData.baseY ?? (bird.pivot.userData.baseY = bird.pivot.position.y);
        bird.pivot.position.y = (bird.pivot.userData.baseY as number) + Math.sin(elapsed * 1.4 + bird.phase) * 0.24;
      }
    },
  };
}
