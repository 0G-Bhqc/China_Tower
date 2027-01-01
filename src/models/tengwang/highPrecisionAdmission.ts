import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { flipWindingIfMirrored } from '../../runtime/mergeAssemblyByMaterial';
import { MeshoptSimplifier } from '../../vendor/meshopt_simplifier.module';

const HP_TRIANGLE_BUDGET = 3_200_000;
const HP_MAX_ERROR = 0.02;
const HP_MIN_SIMPLIFY_TRIANGLES = 600;

export function compactGeometry(geometry: THREE.BufferGeometry, newIndices: Uint32Array): void {
  const position = geometry.getAttribute('position');
  const oldVertexCount = position.count;
  const remap = new Uint32Array(oldVertexCount).fill(0xffffffff);
  const indices = new Uint32Array(newIndices.length);
  let next = 0;
  for (let i = 0; i < newIndices.length; i += 1) {
    const source = newIndices[i];
    if (remap[source] === 0xffffffff) {
      remap[source] = next;
      next += 1;
    }
    indices[i] = remap[source];
  }
  for (const name of Object.keys(geometry.attributes)) {
    const attribute = geometry.getAttribute(name);
    const itemSize = attribute.itemSize;
    const ArrayCtor = (attribute.array as Float32Array).constructor as new (length: number) => Float32Array;
    const compacted = new ArrayCtor(next * itemSize);
    const source = attribute.array as ArrayLike<number>;
    for (let v = 0; v < oldVertexCount; v += 1) {
      const target = remap[v];
      if (target === 0xffffffff) continue;
      for (let c = 0; c < itemSize; c += 1) compacted[target * itemSize + c] = source[v * itemSize + c];
    }
    geometry.setAttribute(name, new THREE.BufferAttribute(compacted, itemSize));
  }
  geometry.setIndex(new THREE.BufferAttribute(indices, 1));
}

export async function admitHighPrecisionBudget(assembly: THREE.Group): Promise<string> {
  if (!MeshoptSimplifier.supported) return 'simplifier unavailable, master kept whole';
  await MeshoptSimplifier.ready;
  const records: Array<{ geometry: THREE.BufferGeometry; triangleCount: number }> = [];
  let totalTriangles = 0;
  const meshList: THREE.Mesh[] = [];
  assembly.traverse((object) => {
    if ((object as THREE.Mesh).isMesh) meshList.push(object as THREE.Mesh);
  });
  // Deduplicate shared geometries so instanced parts are simplified once.
  const seenAdmissionGeometries = new Set<THREE.BufferGeometry>();
  for (const mesh of meshList) {
    const geometry = mesh.geometry;
    if (seenAdmissionGeometries.has(geometry)) continue;
    seenAdmissionGeometries.add(geometry);
    const index = geometry.getIndex();
    const position = geometry.getAttribute('position');
    if (!index || !position) continue;
    const triangleCount = index.count / 3;
    if (triangleCount < HP_MIN_SIMPLIFY_TRIANGLES) continue;
    records.push({ geometry, triangleCount });
    totalTriangles += triangleCount;
  }
  if (totalTriangles <= HP_TRIANGLE_BUDGET) return `within budget (${Math.round(totalTriangles)} tris)`;
  const ratio = HP_TRIANGLE_BUDGET / totalTriangles;
  let before = 0;
  let after = 0;
  for (const [recordIndex, { geometry, triangleCount }] of records.entries()) {
    before += triangleCount;
    const targetTriangles = Math.max(3, Math.floor(triangleCount * ratio));
    const sourceIndices = new Uint32Array(geometry.getIndex()!.array);
    const positions = geometry.getAttribute('position').array as Float32Array;
    const [simplified] = MeshoptSimplifier.simplify(sourceIndices, positions, 3, targetTriangles * 3, HP_MAX_ERROR, ['LockBorder']);
    if (simplified.length < sourceIndices.length) {
      compactGeometry(geometry, simplified);
      after += simplified.length / 3;
    } else {
      after += triangleCount;
    }
    if ((recordIndex & 7) === 7) await new Promise((resolve) => setTimeout(resolve, 0));
  }
  return `simplified ${Math.round(before)} → ${Math.round(after)} tris (error ≤ ${(HP_MAX_ERROR * 100).toFixed(1)}% of extent, borders locked)`;
}

export function mergeAssemblyByMaterial(assembly: THREE.Group): number {
  assembly.updateMatrixWorld(true);
  // Bake transforms relative to the assembly so merged meshes do not double-apply root scale/offset.
  const inverseAssembly = new THREE.Matrix4().copy(assembly.matrixWorld).invert();
  const meshList: THREE.Mesh[] = [];
  assembly.traverse((object) => {
    if ((object as THREE.Mesh).isMesh) meshList.push(object as THREE.Mesh);
  });
  type MergeGroup = { material: THREE.Material; attributesKey: string; geometries: THREE.BufferGeometry[] };
  const groups = new Map<string, MergeGroup>();
  const kept: THREE.Mesh[] = [];
  const bakedGeometries: THREE.BufferGeometry[] = [];
  for (const mesh of meshList) {
    const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    const geometry = mesh.geometry;
    if (materials.length !== 1 || !geometry.index) {
      kept.push(mesh);
      continue;
    }
    const attributesKey = Object.keys(geometry.attributes).sort()
      .map((name) => `${name}:${geometry.getAttribute(name).itemSize}`)
      .join('|');
    const key = `${materials[0].uuid}::${attributesKey}`;
    let group = groups.get(key);
    if (!group) {
      group = { material: materials[0], attributesKey, geometries: [] };
      groups.set(key, group);
    }
    // Always clone before baking shared geometries and flip winding on mirrored transforms.
    const baked = geometry.clone();
    const bakeMatrix = new THREE.Matrix4().multiplyMatrices(inverseAssembly, mesh.matrixWorld);
    baked.applyMatrix4(bakeMatrix);
    flipWindingIfMirrored(baked, bakeMatrix);
    bakedGeometries.push(baked);
    group.geometries.push(baked);
  }

  for (const mesh of meshList) {
    mesh.parent?.remove(mesh);
    if (!kept.includes(mesh)) mesh.geometry.dispose();
  }

  let mergedIndex = 0;
  let fallbackMeshes = 0;
  const consumedBaked = new Set<THREE.BufferGeometry>();
  for (const group of groups.values()) {
    if (group.geometries.length === 0) continue;
    let merged: THREE.BufferGeometry | null = null;
    if (group.geometries.length === 1) {
      merged = group.geometries[0];
    } else {
      try {
        merged = mergeGeometries(group.geometries, false);
      } catch {
        merged = null;
      }
    }
    if (!merged) {
      for (const single of group.geometries) {
        const mesh = new THREE.Mesh(single, group.material);
        mesh.name = `tengwang-unmerged-${String(mergedIndex).padStart(3, '0')}-${String(fallbackMeshes).padStart(3, '0')}`;
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        assembly.add(mesh);
        fallbackMeshes += 1;
      }
      mergedIndex += 1;
      continue;
    }
    merged.computeBoundingBox();
    merged.computeBoundingSphere();
    const mesh = new THREE.Mesh(merged, group.material);
    mesh.name = `tengwang-merged-${String(mergedIndex).padStart(3, '0')}`;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    assembly.add(mesh);
    mergedIndex += 1;
    if (group.geometries.length > 1) {
      for (const baked of group.geometries) consumedBaked.add(baked);
    }
  }
  if (fallbackMeshes > 0) {
    console.warn(`[Tengwang] ${fallbackMeshes} mesh(es) kept unmerged (merge incompatible).`);
  }
  for (const mesh of kept) assembly.add(mesh);
  for (const geometry of bakedGeometries) {
    if (consumedBaked.has(geometry)) geometry.dispose();
  }
  return mergedIndex + kept.length;
}
