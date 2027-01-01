import * as THREE from 'three';
import type { ProceduralModelOptions } from './materials';

export { createSculptMaterial, type ProceduralModelOptions, type SculptMaterialSpec } from './materials';

export type ProceduralModelRuntime = {
  nodes: Record<string, THREE.Object3D>;
  meshes: Record<string, THREE.Mesh>;
  sockets: Record<string, THREE.Object3D>;
  colliders: Record<string, unknown>;
  destructionGroups: Record<string, THREE.Object3D[]>;
};

export type YueyangBuildContext = {
  root: THREE.Group;
  materials: Record<string, THREE.Material>;
  runtime: ProceduralModelRuntime;
  options: ProceduralModelOptions;
};

export type ArchitecturalMassSpec = {
  id: string;
  name: string;
  material: string;
  primitive: 'box' | 'plane' | 'extrude' | 'lathe' | 'helmet';
  dimensions: [number, number, number];
  position: [number, number, number];
  rotation?: [number, number, number];
  scale?: [number, number, number];
  profilePoints?: [number, number][];
  latheSegments?: number;
  role?: string;
};

export function buildExtrudeShape(points: [number, number][], holes?: [number, number][][]): THREE.Shape {
  const shape = new THREE.Shape();
  if (points.length > 0) {
    shape.moveTo(points[0][0], points[0][1]);
    for (let i = 1; i < points.length; i += 1) shape.lineTo(points[i][0], points[i][1]);
  }
  for (const loop of holes ?? []) {
    if (loop.length < 3) continue;
    const path = new THREE.Path();
    path.moveTo(loop[0][0], loop[0][1]);
    for (let i = 1; i < loop.length; i += 1) path.lineTo(loop[i][0], loop[i][1]);
    path.closePath();
    shape.holes.push(path);
  }
  return shape;
}

export function ovalLoop(cx: number, cy: number, rx: number, ry: number, seg = 24): [number, number][] {
  const loop: [number, number][] = [];
  for (let i = 0; i < seg; i += 1) {
    const a = (i / seg) * Math.PI * 2;
    loop.push([cx + Math.cos(a) * rx, cy + Math.sin(a) * ry]);
  }
  return loop;
}

export function buildExtrudeGeometry(profile: {
  points: [number, number][];
  depth: number;
  holes?: [number, number][][];
  ovalHoles?: { cx: number; cy: number; rx: number; ry: number }[];
}): THREE.ExtrudeGeometry {
  const holes = [...(profile.holes ?? []), ...(profile.ovalHoles ?? []).map((o) => ovalLoop(o.cx, o.cy, o.rx, o.ry))];
  // Keep bevelEnabled false so sharp roof/eave silhouettes converge cleanly.
  return new THREE.ExtrudeGeometry(buildExtrudeShape(profile.points, holes), {
    depth: profile.depth,
    bevelEnabled: false,
    steps: 1,
  });
}

export function buildLatheGeometry(profile: { points: [number, number][]; segments?: number }): THREE.LatheGeometry {
  const points = profile.points.map(([x, y]) => new THREE.Vector2(Math.max(0.0001, x), y));
  return new THREE.LatheGeometry(points, profile.segments ?? 24);
}

export function buildHelmetRoofGeometry(segments = 40): THREE.BufferGeometry {
  const stride = segments + 1;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  const shellThickness = 0.07;
  const heightAt = (u: number, v: number): number => {
    const nx = Math.abs(u * 2 - 1);
    const nz = Math.abs(v * 2 - 1);
    const ring = Math.max(nx, nz);
    const eased = ring * ring * (3 - 2 * ring);
    return THREE.MathUtils.lerp(0.36, -0.23, eased) + 0.22 * Math.pow(nx * nz, 2.4);
  };
  for (let layer = 0; layer < 2; layer += 1) {
    for (let z = 0; z <= segments; z += 1) {
      const v = z / segments;
      for (let x = 0; x <= segments; x += 1) {
        const u = x / segments;
        positions.push(u - 0.5, heightAt(u, v) - layer * shellThickness, v);
        uvs.push(u, v);
      }
    }
  }
  const offset = stride * stride;
  for (let z = 0; z < segments; z += 1) {
    for (let x = 0; x < segments; x += 1) {
      const a = z * stride + x;
      const b = a + 1;
      const c = a + stride;
      const d = c + 1;
      indices.push(a, c, b, b, c, d, a + offset, b + offset, c + offset, b + offset, d + offset, c + offset);
    }
  }
  const perimeter: number[] = [];
  for (let x = 0; x <= segments; x += 1) perimeter.push(x);
  for (let z = 1; z <= segments; z += 1) perimeter.push(z * stride + segments);
  for (let x = segments - 1; x >= 0; x -= 1) perimeter.push(segments * stride + x);
  for (let z = segments - 1; z > 0; z -= 1) perimeter.push(z * stride);
  for (let i = 0; i < perimeter.length; i += 1) {
    const a = perimeter[i];
    const b = perimeter[(i + 1) % perimeter.length];
    indices.push(a, b + offset, a + offset, a, b, b + offset);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  return geometry;
}

export function perimeterSamples(count: number, width: number, depth: number, y: number): Array<{ position: THREE.Vector3; rotationY: number }> {
  const result: Array<{ position: THREE.Vector3; rotationY: number }> = [];
  const perimeter = 2 * (width + depth);
  for (let index = 0; index < count; index += 1) {
    let distance = (index / count) * perimeter;
    let x = -width / 2;
    let z = -depth / 2;
    let rotationY = 0;
    if (distance < width) {
      x += distance;
    } else if ((distance -= width) < depth) {
      x = width / 2;
      z += distance;
      rotationY = Math.PI / 2;
    } else if ((distance -= depth) < width) {
      x = width / 2 - distance;
      z = depth / 2;
      rotationY = Math.PI;
    } else {
      distance -= width;
      z = depth / 2 - distance;
      rotationY = -Math.PI / 2;
    }
    result.push({ position: new THREE.Vector3(x, y, z), rotationY });
  }
  return result;
}

export function addPerimeterCluster(
  ctx: YueyangBuildContext,
  name: string,
  count: number,
  width: number,
  depth: number,
  y: number,
  scale: [number, number, number],
  geometry: THREE.BufferGeometry,
  material: THREE.Material,
): THREE.InstancedMesh {
  const cluster = new THREE.InstancedMesh(geometry, material, count);
  const matrix = new THREE.Matrix4();
  const quaternion = new THREE.Quaternion();
  const instanceScale = new THREE.Vector3(...scale);
  perimeterSamples(count, width, depth, y).forEach((sample, index) => {
    quaternion.setFromAxisAngle(new THREE.Vector3(0, 1, 0), sample.rotationY);
    matrix.compose(sample.position, quaternion, instanceScale);
    cluster.setMatrixAt(index, matrix);
  });
  cluster.instanceMatrix.needsUpdate = true;
  cluster.castShadow = ctx.options.castShadow ?? true;
  cluster.receiveShadow = ctx.options.receiveShadow ?? true;
  cluster.name = name;
  ctx.root.add(cluster);
  return cluster;
}

export function addArchitecturalMass(ctx: YueyangBuildContext, spec: ArchitecturalMassSpec): THREE.Mesh {
  const [w, h, d] = spec.dimensions;
  let geometry: THREE.BufferGeometry;
  if (spec.primitive === 'extrude') geometry = buildExtrudeGeometry({ points: spec.profilePoints ?? [], depth: 1 });
  else if (spec.primitive === 'lathe') geometry = buildLatheGeometry({ points: spec.profilePoints ?? [], segments: spec.latheSegments ?? 20 });
  else if (spec.primitive === 'helmet') geometry = buildHelmetRoofGeometry();
  else if (spec.primitive === 'plane') geometry = new THREE.PlaneGeometry(1, 1, 24, 24);
  else geometry = new THREE.BoxGeometry(1, 1, 1, 12, 12, 12);
  geometry.scale(w, h, d);

  const pivot = new THREE.Group();
  pivot.name = `${spec.name}__pivot`;
  pivot.position.set(...spec.position);
  pivot.rotation.set(...(spec.rotation ?? [0, 0, 0]));
  pivot.scale.set(...(spec.scale ?? [1, 1, 1]));

  const material = ctx.materials[spec.material] ?? new THREE.MeshStandardMaterial({ color: 0x888888 });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = spec.name;
  mesh.castShadow = ctx.options.castShadow ?? true;
  mesh.receiveShadow = ctx.options.receiveShadow ?? true;
  mesh.userData.componentId = spec.id;
  if (spec.role) mesh.userData.role = spec.role;

  pivot.add(mesh);
  ctx.root.add(pivot);
  ctx.runtime.nodes[spec.id] = pivot;
  ctx.runtime.meshes[spec.id] = mesh;
  ctx.runtime.colliders[spec.id] = { type: 'box', offset: [0, 0, 0], scale: [1, 1, 1], isTrigger: false };
  ctx.runtime.destructionGroups[spec.id] = [pivot];
  return mesh;
}
