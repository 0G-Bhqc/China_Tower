import * as THREE from 'three';
import { PLAZA_RADIUS, PLAZA_Y, WATER_Y } from '../../presets/towerSkies';
import { createStoneSurfaceTextures, createRockSurfaceTextures, setWorldRepeat } from '../proceduralSurfaces';
import { disposeMaterial, hashAngle, hashNoise } from './noise';
import {
  createBalustradePanelTexture,
  createFoamTexture,
  createMedallionTexture,
  createWaterlineGradientTexture,
} from './plazaTextures';

export type PlazaBuild = {
  rockMaterial: THREE.MeshStandardMaterial;
  dispose: () => void;
};

function createRockShore(
  parent: THREE.Object3D,
  rockMaterial: THREE.MeshStandardMaterial,
  name: string,
  extraMaterials: THREE.Material[],
  geometries: THREE.BufferGeometry[],
): void {
  const mossMat = new THREE.MeshStandardMaterial({ color: 0x5a6b46, roughness: 1, metalness: 0 });
  extraMaterials.push(mossMat);
  for (let index = 0; index < 26; index += 1) {
    const angle = (index / 26) * Math.PI * 2 + hashAngle(index);
    const radius = PLAZA_RADIUS + 0.4 + hashNoise(index, 3) * 2.8;
    const scale = 0.7 + hashNoise(index, 7) * 1.6;
    const geometry = new THREE.DodecahedronGeometry(scale, 1);
    const position = geometry.getAttribute('position');
    const vertex = new THREE.Vector3();
    const colors = new Float32Array(position.count * 3);
    const tint = 0.88 + hashNoise(index, 13) * 0.24;
    const wetLine = -0.25 + hashNoise(index, 15) * 0.2;
    for (let v = 0; v < position.count; v += 1) {
      vertex.fromBufferAttribute(position, v);
      const displacement = 1
        + (hashNoise(index * 131 + Math.round(vertex.x * 37), Math.round(vertex.y * 41 + vertex.z * 53)) - 0.5) * 0.5;
      vertex.multiplyScalar(displacement);
      vertex.y *= 0.62;
      position.setXYZ(v, vertex.x, vertex.y, vertex.z);
      const moss = THREE.MathUtils.clamp((vertex.y - 0.35) * 0.9, 0, 1) * (hashNoise(v, index) > 0.55 ? 1 : 0.25);
      const wet = vertex.y < wetLine ? 0.55 : 1;
      colors[v * 3] = tint * wet * (1 - moss * 0.25);
      colors[v * 3 + 1] = tint * wet * (1 - moss * 0.08);
      colors[v * 3 + 2] = tint * wet * (1 - moss * 0.3);
    }
    geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geometry.computeVertexNormals();
    geometries.push(geometry);

    const tinted = rockMaterial.clone();
    tinted.vertexColors = true;
    tinted.roughness = 0.93 + hashNoise(index, 17) * 0.06;
    extraMaterials.push(tinted);

    const rock = new THREE.Mesh(geometry, tinted);
    // Preserve `scene-shore-rock-${index}` names for camera obstacle sphere collection.
    rock.name = `${name}-${index}`;
    rock.position.set(Math.cos(angle) * radius, WATER_Y + 0.12 + hashNoise(index, 11) * 0.5, Math.sin(angle) * radius);
    rock.rotation.set(hashAngle(index * 3), hashAngle(index * 5), hashAngle(index * 7));
    const bulk = index % 5 === 0 ? 1.35 : 1;
    rock.scale.set(1.5 * bulk, 0.62 * bulk, 1.05 * bulk);
    rock.castShadow = true;
    rock.receiveShadow = true;
    parent.add(rock);

    if (index % 4 === 0) {
      const mossGeo = new THREE.IcosahedronGeometry(scale * 0.42, 1);
      geometries.push(mossGeo);
      const mossMesh = new THREE.Mesh(mossGeo, mossMat);
      mossMesh.position.set(rock.position.x, rock.position.y + scale * 0.42, rock.position.z);
      mossMesh.scale.set(1.2, 0.35, 1);
      parent.add(mossMesh);
    }
  }
}

export function createPlaza(parent: THREE.Object3D, quality: 'hero' | 'standard' | 'mobile'): PlazaBuild {
  const geometries: THREE.BufferGeometry[] = [];
  const materials: THREE.Material[] = [];
  const textures: THREE.Texture[] = [];

  const stoneTextures = createStoneSurfaceTextures('#97907e', quality === 'hero' ? 2048 : quality === 'standard' ? 1536 : 768);
  const plazaWorldSize = PLAZA_RADIUS * 2;
  setWorldRepeat(stoneTextures.albedo, 4.25, plazaWorldSize);
  setWorldRepeat(stoneTextures.roughness, 4.25, plazaWorldSize);
  setWorldRepeat(stoneTextures.normal, 4.25, plazaWorldSize);
  textures.push(stoneTextures.albedo, stoneTextures.roughness, stoneTextures.normal);

  const plazaGeo = new THREE.CircleGeometry(PLAZA_RADIUS, 128);
  const plazaMat = new THREE.MeshStandardMaterial({
    color: 0xffffff, map: stoneTextures.albedo, roughnessMap: stoneTextures.roughness, normalMap: stoneTextures.normal,
    normalScale: new THREE.Vector2(0.85, 0.85), roughness: 1, metalness: 0.02, envMapIntensity: 0.5,
  });
  geometries.push(plazaGeo);
  materials.push(plazaMat);
  const plaza = new THREE.Mesh(plazaGeo, plazaMat);
  plaza.name = 'scene-terrace-plaza';
  plaza.rotation.x = -Math.PI / 2;
  plaza.position.y = PLAZA_Y;
  plaza.receiveShadow = true;
  parent.add(plaza);

  const curbMat = new THREE.MeshStandardMaterial({ color: 0x8a8272, roughness: 0.82, metalness: 0.02, envMapIntensity: 0.4 });
  const curbGeo = new THREE.RingGeometry(PLAZA_RADIUS - 0.85, PLAZA_RADIUS - 0.05, 128);
  const curb = new THREE.Mesh(curbGeo, curbMat);
  curb.name = 'scene-plaza-curb';
  curb.rotation.x = -Math.PI / 2;
  curb.position.y = PLAZA_Y + 0.012;
  curb.receiveShadow = true;
  parent.add(curb);
  geometries.push(curbGeo);
  materials.push(curbMat);

  const ringMat = new THREE.MeshStandardMaterial({ color: 0x7d7666, roughness: 0.9, metalness: 0, envMapIntensity: 0.3 });
  materials.push(ringMat);
  for (const [inner, outer, y] of [[21.5, 22.1, 0.008], [13.2, 13.55, 0.009], [6.4, 6.7, 0.01]] as Array<[number, number, number]>) {
    const ringGeo = new THREE.RingGeometry(inner, outer, 96);
    geometries.push(ringGeo);
    const ring = new THREE.Mesh(ringGeo, ringMat);
    ring.name = 'scene-plaza-ring';
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = PLAZA_Y + y;
    ring.receiveShadow = true;
    parent.add(ring);
  }

  const medalTex = createMedallionTexture();
  const medalGeo = new THREE.CircleGeometry(5.2, 64);
  const medalMat = new THREE.MeshStandardMaterial({ map: medalTex, roughness: 0.8, metalness: 0.02, envMapIntensity: 0.45 });
  textures.push(medalTex);
  geometries.push(medalGeo);
  materials.push(medalMat);
  const medal = new THREE.Mesh(medalGeo, medalMat);
  medal.name = 'scene-plaza-medallion';
  medal.rotation.x = -Math.PI / 2;
  medal.position.y = PLAZA_Y + 0.014;
  medal.receiveShadow = true;
  parent.add(medal);

  const foamTex = createFoamTexture();
  const foamGeo = new THREE.RingGeometry(PLAZA_RADIUS + 0.35, PLAZA_RADIUS + 1.6, 128);
  const foamMat = new THREE.MeshBasicMaterial({ map: foamTex, transparent: true, opacity: 0.55, depthWrite: false, fog: true });
  textures.push(foamTex);
  geometries.push(foamGeo);
  materials.push(foamMat);
  const foam = new THREE.Mesh(foamGeo, foamMat);
  foam.name = 'scene-shore-foam';
  foam.rotation.x = -Math.PI / 2;
  foam.position.y = WATER_Y + 0.06;
  foam.renderOrder = 3;
  parent.add(foam);

  const gradTexture = createWaterlineGradientTexture();
  const skirtMaterial = new THREE.MeshStandardMaterial({ color: 0xffffff, map: gradTexture, roughness: 0.98, metalness: 0, side: THREE.DoubleSide });
  const skirtGeo = new THREE.CylinderGeometry(PLAZA_RADIUS + 0.15, PLAZA_RADIUS + 0.55, PLAZA_Y - (WATER_Y - 0.3), 96, 1, true);
  textures.push(gradTexture);
  geometries.push(skirtGeo);
  materials.push(skirtMaterial);
  const skirt = new THREE.Mesh(skirtGeo, skirtMaterial);
  skirt.name = 'scene-terrace-skirt';
  skirt.position.y = (PLAZA_Y + (WATER_Y - 0.3)) / 2;
  parent.add(skirt);

  const rockTextures = createRockSurfaceTextures('#6f6a60', quality === 'hero' ? 1024 : 512);
  setWorldRepeat(rockTextures.albedo, 3, 6);
  setWorldRepeat(rockTextures.normal, 3, 6);
  textures.push(rockTextures.albedo, rockTextures.normal);
  const rockMaterial = new THREE.MeshStandardMaterial({ color: 0xffffff, map: rockTextures.albedo, normalMap: rockTextures.normal, roughness: 0.96, metalness: 0 });
  materials.push(rockMaterial);
  createRockShore(parent, rockMaterial, 'scene-shore-rock', materials, geometries);

  // 72-bay instanced Lathe balustrade + 5-step front stair.
  const balustradeStone = new THREE.MeshStandardMaterial({ color: 0xd6d0bf, roughness: 0.62, metalness: 0.02, envMapIntensity: 0.5 });
  const balustradeStoneDark = new THREE.MeshStandardMaterial({ color: 0xb9b2a0, roughness: 0.78, metalness: 0, envMapIntensity: 0.35 });
  const railPolish = new THREE.MeshStandardMaterial({ color: 0xded8c6, roughness: 0.42, metalness: 0.04, envMapIntensity: 0.65 });
  const panelTex = createBalustradePanelTexture();
  const panelMat = new THREE.MeshStandardMaterial({ map: panelTex, bumpMap: panelTex, bumpScale: 0.6, roughness: 0.7, metalness: 0, envMapIntensity: 0.4 });
  textures.push(panelTex);
  materials.push(balustradeStone, balustradeStoneDark, railPolish, panelMat);

  const postProfile = [
    new THREE.Vector2(0.16, 0), new THREE.Vector2(0.16, 0.08),
    new THREE.Vector2(0.11, 0.12), new THREE.Vector2(0.085, 0.3),
    new THREE.Vector2(0.105, 0.52), new THREE.Vector2(0.085, 0.72),
    new THREE.Vector2(0.11, 0.82), new THREE.Vector2(0.07, 0.88),
    new THREE.Vector2(0.0, 1.02),
  ];
  const postGeo = new THREE.LatheGeometry(postProfile, 10);
  const capGeo = new THREE.SphereGeometry(0.13, 12, 10);
  const panelGeo = new THREE.BoxGeometry(2.9, 0.42, 0.09);
  const railGeo = new THREE.BoxGeometry(2.96, 0.12, 0.16);
  const plinthGeo = new THREE.BoxGeometry(3.0, 0.16, 0.24);
  geometries.push(postGeo, capGeo, panelGeo, railGeo, plinthGeo);

  const bldRadius = PLAZA_RADIUS - 0.3;
  const postCount = 72;
  const angleStep = (Math.PI * 2) / postCount;
  const dummy = new THREE.Object3D();
  const postMesh = new THREE.InstancedMesh(postGeo, balustradeStone, postCount);
  const capMesh = new THREE.InstancedMesh(capGeo, railPolish, postCount);
  const panelMesh = new THREE.InstancedMesh(panelGeo, panelMat, postCount);
  const railMesh = new THREE.InstancedMesh(railGeo, railPolish, postCount);
  const plinthMesh = new THREE.InstancedMesh(plinthGeo, balustradeStoneDark, postCount);
  const stairAngle = Math.PI / 2;

  for (let index = 0; index < postCount; index += 1) {
    const angle = index * angleStep;
    const inStairGap = Math.abs(Math.atan2(Math.sin(angle - stairAngle), Math.cos(angle - stairAngle))) < angleStep * 2.6;
    const midAngle = angle + angleStep / 2;
    const chord = 2 * bldRadius * Math.sin(angleStep / 2);
    dummy.rotation.set(0, -(midAngle + Math.PI / 2), 0);
    dummy.scale.set(1, 1, 1);
    const px = Math.cos(angle) * bldRadius;
    const pz = Math.sin(angle) * bldRadius;
    dummy.position.set(px, PLAZA_Y + 0.02, pz);
    dummy.updateMatrix();
    postMesh.setMatrixAt(index, dummy.matrix);

    dummy.position.set(Math.cos(midAngle) * bldRadius, PLAZA_Y + 0.52, Math.sin(midAngle) * bldRadius);
    dummy.scale.set(inStairGap ? 0.0001 : chord / 2.9, inStairGap ? 0.0001 : 1, inStairGap ? 0.0001 : 1);
    dummy.updateMatrix();
    panelMesh.setMatrixAt(index, dummy.matrix);
    dummy.position.y = PLAZA_Y + 0.1;
    dummy.updateMatrix();
    plinthMesh.setMatrixAt(index, dummy.matrix);
    dummy.position.y = PLAZA_Y + 0.92;
    dummy.updateMatrix();
    railMesh.setMatrixAt(index, dummy.matrix);
    if (inStairGap) dummy.scale.setScalar(0.0001);
    else { dummy.position.set(px, PLAZA_Y + 1.12, pz); dummy.scale.setScalar(1); }
    dummy.updateMatrix();
    capMesh.setMatrixAt(index, dummy.matrix);
  }
  for (const mesh of [postMesh, capMesh, panelMesh, railMesh, plinthMesh]) {
    mesh.instanceMatrix.setUsage(THREE.StaticDrawUsage);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    parent.add(mesh);
  }

  const stepWidth = 7.2;
  const stepDepth = 0.62;
  const stepGeo = new THREE.BoxGeometry(stepWidth, 0.26, stepDepth);
  const cheekGeo = new THREE.BoxGeometry(0.6, 1.5, stepDepth * 5 + 0.4);
  const lionBaseGeo = new THREE.BoxGeometry(0.55, 0.35, 0.55);
  const lionGeo = new THREE.SphereGeometry(0.24, 12, 10);
  geometries.push(stepGeo, cheekGeo, lionBaseGeo, lionGeo);
  for (let index = 0; index < 5; index += 1) {
    const step = new THREE.Mesh(stepGeo, index === 2 ? panelMat : balustradeStone);
    step.name = `scene-front-step-${index}`;
    step.position.set(0, PLAZA_Y - 0.12 - index * 0.26, bldRadius + 0.3 + index * stepDepth);
    step.castShadow = true;
    step.receiveShadow = true;
    parent.add(step);
  }
  for (const side of [-1, 1]) {
    const cheek = new THREE.Mesh(cheekGeo, balustradeStoneDark);
    cheek.position.set(side * (stepWidth / 2 + 0.3), PLAZA_Y - 0.3, bldRadius + 0.3 + stepDepth * 2);
    cheek.castShadow = true;
    cheek.receiveShadow = true;
    parent.add(cheek);
    const lionBase = new THREE.Mesh(lionBaseGeo, balustradeStoneDark);
    lionBase.position.set(side * (stepWidth / 2 + 0.3), PLAZA_Y + 0.62, bldRadius + 0.1);
    lionBase.castShadow = true;
    parent.add(lionBase);
    const lion = new THREE.Mesh(lionGeo, balustradeStone);
    lion.position.set(side * (stepWidth / 2 + 0.3), PLAZA_Y + 0.98, bldRadius + 0.1);
    lion.scale.set(1, 1.15, 1);
    lion.castShadow = true;
    parent.add(lion);
  }

  return {
    rockMaterial,
    dispose: () => {
      for (const g of geometries) g.dispose();
      for (const m of materials) disposeMaterial(m);
      for (const t of textures) t.dispose();
    },
  };
}
