import * as THREE from 'three';
import { PLAZA_Y } from '../../presets/towerSkies';
import { hashNoise } from './noise';

export function createLeafClusterTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('Canvas 2D context unavailable for leaf cluster texture');
  context.clearRect(0, 0, size, size);
  for (let cluster = 0; cluster < 14; cluster += 1) {
    const cx = size * (0.14 + hashNoise(cluster, 201) * 0.72);
    const cy = size * (0.14 + hashNoise(cluster, 211) * 0.72);
    const spread = size * (0.06 + hashNoise(cluster, 217) * 0.06);
    for (let leaf = 0; leaf < 30; leaf += 1) {
      const angle = hashNoise(cluster * 31 + leaf, 221) * Math.PI * 2;
      const distance = Math.pow(hashNoise(cluster * 17 + leaf, 227), 0.55) * spread;
      const x = cx + Math.cos(angle) * distance;
      const y = cy + Math.sin(angle) * distance * 0.85;
      const tone = hashNoise(cluster * 7 + leaf, 229);
      const green = tone > 0.66 ? '#5d8a4a' : tone > 0.33 ? '#47703c' : '#365a30';
      context.save();
      context.translate(x, y);
      context.rotate(angle + hashNoise(leaf, cluster) * 1.2);
      context.globalAlpha = 0.94;
      context.fillStyle = green;
      context.beginPath();
      context.ellipse(0, 0, size * 0.042, size * 0.017, 0, 0, Math.PI * 2);
      context.fill();
      context.restore();
    }
  }
  const mask = context.createRadialGradient(size / 2, size / 2, size * 0.2, size / 2, size / 2, size * 0.5);
  mask.addColorStop(0, 'rgba(0,0,0,1)');
  mask.addColorStop(0.8, 'rgba(0,0,0,1)');
  mask.addColorStop(1, 'rgba(0,0,0,0)');
  context.globalCompositeOperation = 'destination-in';
  context.fillStyle = mask;
  context.fillRect(0, 0, size, size);
  context.globalCompositeOperation = 'source-over';
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

export function createTree(
  parent: THREE.Object3D,
  canopyMaterial: THREE.MeshStandardMaterial,
  canopyShadeMaterial: THREE.MeshStandardMaterial,
  canopyDepthMaterial: THREE.MeshDepthMaterial,
  trunkMaterial: THREE.Material,
  name: string,
  position: [number, number, number],
  scale: number,
  crown: 'broad' | 'narrow' = 'broad',
): THREE.Group {
  const group = new THREE.Group();
  group.name = name;
  group.position.set(...position);
  group.scale.setScalar(scale);
  group.rotation.y = hashNoise(position[0] * 13.7 + position[2] * 7.1, 2) * Math.PI * 2;
  group.userData.swayPhase = hashNoise(position[0] * 3.7 + position[2] * 9.1, 17) * Math.PI * 2;

  const trunkHeight = 3.2;
  const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.36, trunkHeight, 7), trunkMaterial);
  trunk.position.y = trunkHeight * 0.5;
  trunk.castShadow = true;
  group.add(trunk);

  const branchCount = 4 + Math.floor(hashNoise(position[0] + 3.1, position[2] - 1.7) * 2);
  const branchTips: Array<{ x: number; y: number; z: number }> = [];
  for (let branch = 0; branch < branchCount; branch += 1) {
    const angle = (branch / branchCount) * Math.PI * 2 + hashNoise(branch * 7.3, position[0] + position[2]) * 0.9;
    const tilt = 0.62 + hashNoise(branch, position[2]) * 0.25;
    const limb = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.09, 2.2, 5), trunkMaterial);
    limb.position.set(Math.cos(angle) * 0.5, trunkHeight * (0.82 + branch * 0.05), Math.sin(angle) * 0.5);
    limb.rotation.z = -Math.cos(angle) * tilt;
    limb.rotation.x = Math.sin(angle) * tilt;
    limb.castShadow = true;
    group.add(limb);
    branchTips.push({
      x: Math.cos(angle) * (0.5 + Math.sin(tilt) * 1.6),
      y: trunkHeight * (0.82 + branch * 0.05) + Math.cos(tilt) * 1.6,
      z: Math.sin(angle) * (0.5 + Math.sin(tilt) * 1.6),
    });
  }

  const cardGeometry = new THREE.PlaneGeometry(1.45, 1.45);
  const puffCount = branchTips.length + 3;
  for (let puff = 0; puff < puffCount; puff += 1) {
    const radius = (puff < branchTips.length ? 1.0 : 0.7) + hashNoise(puff * 3.7, position[0] + puff) * 0.5;
    const centre = puff < branchTips.length
      ? { x: branchTips[puff].x * 0.9, y: branchTips[puff].y + 0.4, z: branchTips[puff].z * 0.9 }
      : (() => {
          const angle = hashNoise(puff * 5.9, position[2]) * Math.PI * 2;
          const layer = puff - branchTips.length;
          return { x: Math.cos(angle) * (0.55 - layer * 0.12), y: trunkHeight + 2.1 + layer * 0.75, z: Math.sin(angle) * (0.55 - layer * 0.12) };
        })();
    const blobGeometry = new THREE.IcosahedronGeometry(radius, 2);
    const posAttr = blobGeometry.getAttribute('position');
    const vertex = new THREE.Vector3();
    const colors = new Float32Array(posAttr.count * 3);
    const blobSeed = puff * 13.1 + position[0] * 0.7 + position[2] * 1.3;
    for (let v = 0; v < posAttr.count; v += 1) {
      vertex.fromBufferAttribute(posAttr, v);
      const displacement = 1
        + (hashNoise(Math.round(vertex.x * 11) + blobSeed, Math.round(vertex.y * 13) - Math.round(vertex.z * 7)) - 0.5) * 0.5;
      vertex.multiplyScalar(displacement);
      posAttr.setXYZ(v, vertex.x, vertex.y, vertex.z);
      const heightT = THREE.MathUtils.clamp((vertex.y / radius) * 0.5 + 0.5, 0, 1);
      const shade = 0.5 + heightT * 0.45 + (hashNoise(v, blobSeed) - 0.5) * 0.1;
      colors[v * 3] = shade * 0.72;
      colors[v * 3 + 1] = shade;
      colors[v * 3 + 2] = shade * 0.68;
    }
    posAttr.needsUpdate = true;
    blobGeometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    blobGeometry.computeVertexNormals();
    const blob = new THREE.Mesh(blobGeometry, puff % 2 === 0 ? canopyShadeMaterial : canopyMaterial);
    blob.position.set(centre.x, centre.y, centre.z);
    blob.castShadow = true;
    group.add(blob);

    const layerCount = crown === 'narrow' ? 5 : 4;
    for (let layer = 0; layer < layerCount; layer += 1) {
      const t = layer / (layerCount - 1);
      const layerRadius = radius * (crown === 'narrow' ? 0.85 - t * 0.55 : 1.15 - t * 0.7);
      const disc = new THREE.Mesh(cardGeometry, layer % 2 === 0 ? canopyMaterial : canopyShadeMaterial);
      disc.rotation.x = -Math.PI / 2;
      disc.rotation.z = hashNoise(puff * 3.3 + layer, position[0]) * Math.PI;
      disc.scale.set(layerRadius * 1.42, layerRadius * 1.06, 1);
      disc.position.set(centre.x, centre.y - radius * 0.35 + (1 - t) * radius * 1.15, centre.z);
      disc.castShadow = true;
      disc.customDepthMaterial = canopyDepthMaterial;
      group.add(disc);
    }
    for (let card = 0; card < 2; card += 1) {
      const cardAngle = hashNoise(puff * 7.7 + card, position[2]) * Math.PI * 2;
      const leaf = new THREE.Mesh(cardGeometry, card % 2 === 0 ? canopyMaterial : canopyShadeMaterial);
      leaf.position.set(centre.x + Math.cos(cardAngle) * radius * 0.3, centre.y + radius * 0.1, centre.z + Math.sin(cardAngle) * radius * 0.3);
      leaf.rotation.y = cardAngle + hashNoise(card, puff) * 1.4;
      leaf.rotation.x = (hashNoise(card, puff) - 0.5) * 0.5;
      leaf.scale.setScalar(radius * 0.72);
      leaf.castShadow = true;
      leaf.customDepthMaterial = canopyDepthMaterial;
      group.add(leaf);
    }
  }
  parent.add(group);
  return group;
}

export function createTreePit(parent: THREE.Object3D, x: number, z: number, radius: number, stoneMat: THREE.Material, soilMat: THREE.Material): void {
  const curbH = 0.28;
  const half = radius + 0.55;
  const mkBar = (w: number, d: number, px: number, pz: number): void => {
    const bar = new THREE.Mesh(new THREE.BoxGeometry(w, curbH, d), stoneMat);
    bar.position.set(px, PLAZA_Y + curbH / 2, pz);
    bar.castShadow = true;
    bar.receiveShadow = true;
    parent.add(bar);
  };
  mkBar(half * 2 + 0.3, 0.3, x, z - half);
  mkBar(half * 2 + 0.3, 0.3, x, z + half);
  mkBar(0.3, half * 2 - 0.3, x - half, z);
  mkBar(0.3, half * 2 - 0.3, x + half, z);
  const soil = new THREE.Mesh(new THREE.CircleGeometry(radius + 0.35, 20), soilMat);
  soil.rotation.x = -Math.PI / 2;
  soil.position.set(x, PLAZA_Y + 0.03, z);
  soil.receiveShadow = true;
  parent.add(soil);
}
