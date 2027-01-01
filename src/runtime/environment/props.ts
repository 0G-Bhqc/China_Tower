import * as THREE from 'three';
import { PLAZA_Y, WATER_Y } from '../../presets/towerSkies';
import { hashNoise } from './noise';

export function createGlowSpriteTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('Canvas 2D context unavailable for glow sprite texture');
  const gradient = context.createRadialGradient(64, 64, 0, 64, 64, 64);
  gradient.addColorStop(0, 'rgba(255, 226, 172, 0.9)');
  gradient.addColorStop(0.35, 'rgba(255, 202, 134, 0.32)');
  gradient.addColorStop(1, 'rgba(255, 192, 122, 0)');
  context.fillStyle = gradient;
  context.fillRect(0, 0, 128, 128);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

export function createStoneLantern(
  parent: THREE.Object3D,
  materials: THREE.Material[],
  stoneMat: THREE.Material,
  name: string,
  x: number,
  z: number,
  glowMaterials: THREE.MeshStandardMaterial[],
): void {
  const g = new THREE.Group();
  g.name = name;
  g.position.set(x, PLAZA_Y, z);
  g.rotation.y = hashNoise(x * 3.1, z * 1.7) * Math.PI;
  const add = (mesh: THREE.Mesh): void => {
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    g.add(mesh);
  };
  const base = new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.22, 0.52), stoneMat);
  base.position.y = 0.11;
  add(base);
  const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.11, 0.72, 6), stoneMat);
  shaft.position.y = 0.58;
  add(shaft);
  const mid = new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.12, 0.44), stoneMat);
  mid.position.y = 1.0;
  add(mid);
  const fireGlow = new THREE.MeshStandardMaterial({
    color: 0xe8b06a, roughness: 0.6, metalness: 0,
    emissive: 0xd98e58, emissiveIntensity: 0.4, transparent: true, opacity: 0.95,
  });
  materials.push(fireGlow);
  glowMaterials.push(fireGlow);
  const firebox = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.3, 0.3), fireGlow);
  firebox.name = `${name}-firebox`;
  firebox.position.y = 1.21;
  g.add(firebox);
  for (const [fx, fz] of [[-0.16, -0.16], [0.16, -0.16], [-0.16, 0.16], [0.16, 0.16]] as Array<[number, number]>) {
    const post = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.34, 0.06), stoneMat);
    post.position.set(fx, 1.21, fz);
    add(post);
  }
  const lid = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.1, 0.46), stoneMat);
  lid.position.y = 1.41;
  add(lid);
  const kasa = new THREE.Mesh(new THREE.ConeGeometry(0.44, 0.26, 6), stoneMat);
  kasa.position.y = 1.59;
  add(kasa);
  const jewel = new THREE.Mesh(new THREE.SphereGeometry(0.07, 8, 8), stoneMat);
  jewel.position.y = 1.76;
  add(jewel);
  parent.add(g);
}

export function createLantern(
  parent: THREE.Object3D,
  materials: THREE.Material[],
  name: string,
  position: [number, number, number],
  warmColor: number,
  glowMaterials: THREE.MeshStandardMaterial[],
  glowSpriteMaterials: THREE.SpriteMaterial[],
  glowTexture: THREE.Texture,
): void {
  const dark = new THREE.MeshStandardMaterial({ color: 0x2b241e, roughness: 0.72, metalness: 0.15 });
  const stoneBaseMat = new THREE.MeshStandardMaterial({ color: 0xb9b2a0, roughness: 0.85, metalness: 0 });
  materials.push(dark, stoneBaseMat);
  const base = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.36, 0.35, 8), stoneBaseMat);
  base.name = `${name}-base`;
  base.position.set(position[0], PLAZA_Y + 0.17, position[2]);
  base.castShadow = true;
  base.receiveShadow = true;
  parent.add(base);
  const post = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.075, 2.1, 8), dark);
  post.name = `${name}-post`;
  post.position.set(position[0], PLAZA_Y + 1.35, position[2]);
  post.castShadow = true;
  parent.add(post);
  for (const ry of [PLAZA_Y + 0.9, PLAZA_Y + 1.7]) {
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.07, 0.018, 6, 12), dark);
    ring.rotation.x = Math.PI / 2;
    ring.position.set(position[0], ry, position[2]);
    parent.add(ring);
  }
  const glow = new THREE.MeshStandardMaterial({
    color: warmColor, roughness: 0.5, metalness: 0,
    emissive: warmColor, emissiveIntensity: 0.85, transparent: true, opacity: 0.96,
  });
  materials.push(glow);
  glowMaterials.push(glow);
  const lantern = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.22, 0.52, 6), glow);
  lantern.name = `${name}-lantern`;
  lantern.position.set(position[0], PLAZA_Y + 2.62, position[2]);
  parent.add(lantern);
  for (let rib = 0; rib < 6; rib += 1) {
    const a = (rib / 6) * Math.PI * 2;
    const ribMesh = new THREE.Mesh(new THREE.BoxGeometry(0.025, 0.54, 0.025), dark);
    ribMesh.position.set(position[0] + Math.cos(a) * 0.245, PLAZA_Y + 2.62, position[2] + Math.sin(a) * 0.245);
    parent.add(ribMesh);
  }
  const trayTop = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.26, 0.06, 6), dark);
  trayTop.position.set(position[0], PLAZA_Y + 2.91, position[2]);
  parent.add(trayTop);
  const trayBottom = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.2, 0.06, 6), dark);
  trayBottom.position.set(position[0], PLAZA_Y + 2.33, position[2]);
  parent.add(trayBottom);
  const cap = new THREE.Mesh(new THREE.ConeGeometry(0.38, 0.22, 6), dark);
  cap.position.set(position[0], PLAZA_Y + 3.05, position[2]);
  cap.castShadow = true;
  parent.add(cap);
  const bead = new THREE.Mesh(new THREE.SphereGeometry(0.045, 8, 8), glow);
  bead.position.set(position[0], PLAZA_Y + 3.2, position[2]);
  parent.add(bead);
  const tasselLine = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.3, 5), dark);
  tasselLine.position.set(position[0], PLAZA_Y + 2.15, position[2]);
  parent.add(tasselLine);
  const tassel = new THREE.Mesh(new THREE.ConeGeometry(0.05, 0.16, 8), glow);
  tassel.position.set(position[0], PLAZA_Y + 1.95, position[2]);
  parent.add(tassel);
  const halo = new THREE.SpriteMaterial({
    map: glowTexture, color: warmColor, transparent: true, opacity: 0.4,
    blending: THREE.AdditiveBlending, depthWrite: false,
  });
  glowSpriteMaterials.push(halo);
  const haloSprite = new THREE.Sprite(halo);
  haloSprite.name = `${name}-halo`;
  haloSprite.position.set(position[0], PLAZA_Y + 2.62, position[2]);
  haloSprite.scale.setScalar(3.2);
  parent.add(haloSprite);
}

export function createBoat(
  parent: THREE.Object3D,
  materials: THREE.Material[],
  name: string,
  position: [number, number, number],
  rotationY: number,
): THREE.Group {
  const hullMaterial = new THREE.MeshStandardMaterial({ color: 0x3a2c20, roughness: 0.78, metalness: 0 });
  const canopyMaterial = new THREE.MeshStandardMaterial({ color: 0x2c2620, roughness: 0.88, metalness: 0, side: THREE.DoubleSide });
  const ribMaterial = new THREE.MeshStandardMaterial({ color: 0x503c28, roughness: 0.85, metalness: 0 });
  const sailMaterial = new THREE.MeshStandardMaterial({ color: 0xd9cfb4, roughness: 0.92, metalness: 0, side: THREE.DoubleSide });
  materials.push(hullMaterial, canopyMaterial, ribMaterial, sailMaterial);
  const group = new THREE.Group();
  group.name = name;
  group.position.set(position[0], WATER_Y + 0.1, position[2]);
  group.rotation.y = rotationY;

  const hull = new THREE.Mesh(new THREE.SphereGeometry(1, 18, 12, 0, Math.PI * 2, 0, Math.PI / 2), hullMaterial);
  hull.scale.set(2.9, 0.62, 0.95);
  hull.rotation.x = Math.PI;
  hull.position.y = 0.18;
  group.add(hull);
  const gunwale = new THREE.Mesh(new THREE.TorusGeometry(1, 0.045, 6, 24), hullMaterial);
  gunwale.scale.set(2.62, 0.8, 1);
  gunwale.rotation.x = Math.PI / 2;
  gunwale.position.y = 0.16;
  group.add(gunwale);
  for (const benchX of [-1.2, 0.3, 1.4]) {
    const bench = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.05, 1.5), ribMaterial);
    bench.position.set(benchX, 0.12, 0);
    group.add(bench);
  }
  const canopy = new THREE.Mesh(new THREE.CylinderGeometry(0.62, 0.68, 2.0, 12, 1, true, 0, Math.PI), canopyMaterial);
  canopy.rotation.z = Math.PI / 2;
  canopy.rotation.y = Math.PI / 2;
  canopy.position.set(-0.75, 0.42, 0);
  group.add(canopy);
  for (const ribX of [-1.55, -0.75, 0.05]) {
    const rib = new THREE.Mesh(new THREE.TorusGeometry(0.6, 0.025, 5, 12, Math.PI), ribMaterial);
    rib.rotation.y = Math.PI / 2;
    rib.position.set(ribX, 0.42, 0);
    group.add(rib);
  }
  const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.055, 2.9, 6), ribMaterial);
  mast.position.set(1.15, 1.35, 0);
  group.add(mast);
  const sailGeometry = new THREE.PlaneGeometry(1.35, 1.9, 6, 6);
  const sailPosition = sailGeometry.getAttribute('position');
  for (let v = 0; v < sailPosition.count; v += 1) {
    const localX = sailPosition.getX(v);
    const localY = sailPosition.getY(v);
    sailPosition.setZ(v, Math.cos(localX * 1.15) * 0.16 - Math.abs(localY) * 0.05);
    sailPosition.setY(v, localY * (1 - Math.max(0, localX) * 0.18));
  }
  sailGeometry.computeVertexNormals();
  const sail = new THREE.Mesh(sailGeometry, sailMaterial);
  sail.position.set(1.15, 1.85, 0.02);
  sail.rotation.y = 0.12;
  group.add(sail);
  for (const batten of [-0.7, -0.15, 0.4, 0.85]) {
    const battenMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.016, 1.28, 5), ribMaterial);
    battenMesh.rotation.z = Math.PI / 2;
    battenMesh.position.set(1.15 + Math.sin(batten * 1.15) * 0.1, 1.85 + batten, 0.02 + Math.cos(batten * 1.15) * 0.14);
    group.add(battenMesh);
  }
  const oar = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.04, 2.6, 5), ribMaterial);
  oar.position.set(-2.1, 0.35, 0.3);
  oar.rotation.z = 0.9;
  oar.rotation.x = 0.25;
  group.add(oar);
  parent.add(group);
  return group;
}
