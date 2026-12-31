import * as THREE from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";

export type Point = [number, number, number];
export const PI = Math.PI;

export function finish(color: number, roughness = 0.6, metalness = 0) {
  return new THREE.MeshStandardMaterial({ color, roughness, metalness });
}

export function mesh<T extends THREE.Material>(
  parent: THREE.Object3D,
  shape: THREE.BufferGeometry,
  material: T,
  x = 0,
  y = 0,
  z = 0,
) {
  const part = new THREE.Mesh(shape, material);
  part.position.set(x, y, z);
  parent.add(part);
  return part;
}

export function box(
  parent: THREE.Object3D,
  material: THREE.Material,
  x: number,
  y: number,
  z: number,
  w: number,
  h: number,
  d: number,
  bevel = 0,
) {
  const shape = bevel ? new RoundedBoxGeometry(w, h, d, 2, bevel) : new THREE.BoxGeometry(w, h, d);
  return mesh(parent, shape, material, x, y, z);
}

export function rod(
  parent: THREE.Object3D,
  material: THREE.Material,
  radius: number,
  a: Point,
  b: Point,
  sides = 8,
) {
  const axis = new THREE.Vector3(...b).sub(new THREE.Vector3(...a));
  const part = mesh(parent, new THREE.CylinderGeometry(radius, radius, axis.length(), sides), material);
  part.position.set(...a).addScaledVector(axis, 0.5);
  part.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), axis.normalize());
  return part;
}

export function seam(parent: THREE.Object3D, material: THREE.Material, radius: number, ...points: Point[]) {
  for (let i = 1; i < points.length; i++) rod(parent, material, radius, points[i - 1], points[i], 6);
}

// Loft a surface through a set of cross-sections. Rows share vertices for smooth
// reflections along the body, separate surfaces meet at the stamped creases.
export function surface(parent: THREE.Object3D, material: THREE.Material, rows: Point[][]) {
  const shape = new THREE.BufferGeometry();
  const indices: number[] = [],
    uv: number[] = [];
  const cols = rows[0].length;
  rows.forEach((row, y) =>
    row.forEach((_, x) => {
      uv.push(x / (cols - 1), 1 - y / (rows.length - 1));
      const i = y * cols + x;
      if (x && y) indices.push(i - cols - 1, i - cols, i, i - cols - 1, i, i - 1);
    }),
  );
  shape.setAttribute("position", new THREE.Float32BufferAttribute(rows.flat(2), 3));
  shape.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  shape.setIndex(indices);
  shape.computeVertexNormals();
  material.side = THREE.DoubleSide;
  return mesh(parent, shape, material);
}

export function paint(width: number, height: number, draw: (ctx: CanvasRenderingContext2D) => void) {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  draw(canvas.getContext("2d")!);
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;
  return map;
}

export function decal(
  parent: THREE.Object3D,
  map: THREE.Texture,
  x: number,
  y: number,
  z: number,
  width: number,
  height: number,
  rotation = 0,
) {
  const material = new THREE.MeshBasicMaterial({
    map,
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetUnits: -2,
  });
  const part = mesh(parent, new THREE.PlaneGeometry(width, height), material, x, y, z);
  part.rotation.y = rotation;
  return part;
}

// Static parts share one draw per material, even for the railings and wheel hardware.
// Only call on groups of directly attached, independently constructed meshes.
// With `stretch` they are merged by that many metres along the strip, or `both` ways, so that what is out of sight is skipped.
export function batch(group: THREE.Group, stretch = Infinity, both = false) {
  const parts = new Map<string, { material: THREE.Material; shapes: THREE.BufferGeometry[] }>();
  for (const part of [...group.children]) {
    if (!(part instanceof THREE.Mesh)) continue;
    part.updateMatrix();
    const geometry = part.geometry.index ? part.geometry.toNonIndexed() : part.geometry;
    geometry.applyMatrix4(part.matrix);
    geometry.computeBoundingSphere();
    const { x, z } = geometry.boundingSphere!.center;
    const key = part.material.uuid + (stretch < Infinity ? Math.floor(z / stretch) + (both ? "/" + Math.floor(x / stretch) : "") : "");
    if (!parts.has(key)) parts.set(key, { material: part.material, shapes: [] });
    parts.get(key)!.shapes.push(geometry);
    part.geometry.dispose();
    group.remove(part);
  }
  for (const { material, shapes } of parts.values()) {
    const merged = mergeGeometries(shapes);
    mesh(group, merged, material);
    shapes.forEach((shape) => shape.dispose());
  }
}
