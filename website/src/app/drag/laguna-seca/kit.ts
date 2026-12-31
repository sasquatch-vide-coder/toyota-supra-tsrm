import * as THREE from "three";
import { mesh } from "../geometry";
import type { Circuit, Point } from "./circuit";

// Ways to set things down on land that is nowhere level.

/** Notes where each corner of a part is seen from its own place, which its material goes by. */
function atHome(shape: THREE.BufferGeometry, where: (x: number, y: number, z: number) => [number, number, number, number]) {
  const { position } = shape.attributes;
  const home = new Float32Array(position.count * 4);
  for (let i = 0; i < position.count; i++) home.set(where(position.getX(i), position.getY(i), position.getZ(i)), i * 4);
  shape.setAttribute("home", new THREE.BufferAttribute(home, 4));
}

export function makeKit(group: THREE.Group, circuit: Circuit) {
  const level = (x: number, z: number) => circuit.height(x, z);
  /** Builds something round its own corner and then sets it down, turned. */
  function put(x: number, y: number, z: number, turn: number, build: (to: THREE.Group) => void) {
    const kit = new THREE.Group();
    build(kit);
    const matrix = new THREE.Matrix4().makeRotationY(turn).setPosition(x, y, z);
    for (const part of [...kit.children] as THREE.Mesh[]) {
      part.updateMatrix();
      const shape = part.geometry;
      shape.applyMatrix4(part.matrix);
      atHome(shape, (a, b, c) => [a, b, c, turn]);
      shape.applyMatrix4(matrix);
      part.matrix.identity().decompose(part.position, part.quaternion, part.scale);
      group.add(part);
    }
  }
  /** For parts that were set down by others: where they are in the world, and how high above the ground. */
  function settle() {
    for (const part of group.children as THREE.Mesh[]) {
      if (part.geometry.attributes.home) continue;
      part.updateMatrix();
      part.geometry.applyMatrix4(part.matrix);
      part.matrix.identity().decompose(part.position, part.quaternion, part.scale);
      part.geometry.computeBoundingSphere();
      const { x, z } = part.geometry.boundingSphere!.center;
      const foot = level(x, z);
      atHome(part.geometry, (a, b, c) => [a, b - foot, c, 0]);
    }
  }
  /** Points along a line, no further apart than `step`, with the way it runs there. */
  function trace(line: Point[], step = 3, closed = false) {
    const path = closed ? [...line, line[0]] : line;
    const at: { x: number; z: number; along: number; dx: number; dz: number }[] = [];
    let along = 0;
    path.slice(1).forEach(([bx, bz], i) => {
      const [ax, az] = path[i], long = Math.hypot(bx - ax, bz - az);
      if (long < 0.02) return;
      const parts = Math.ceil(long / step);
      for (let k = 0; k < parts; k++) at.push({ x: ax + ((bx - ax) * k) / parts, z: az + ((bz - az) * k) / parts, along: along + (long * k) / parts, dx: (bx - ax) / long, dz: (bz - az) / long });
      along += long;
    });
    const [ex, ez] = path[path.length - 1], last = at[at.length - 1];
    if (last) at.push({ ...last, x: ex, z: ez, along });
    // Corners are cut in half between both ways.
    return at.map((p, i) => {
      const q = at[i - 1] ?? (closed ? at[at.length - 2] : p), r = i === at.length - 1 && closed ? at[0] : p;
      const [dx, dz] = [q.dx + r.dx, q.dz + r.dz], long = Math.hypot(dx, dz) || 1;
      const mitre = Math.min(1.6, 2 / long);
      return { ...p, dx: dx / long, dz: dz / long, mitre };
    });
  }
  type Way = ReturnType<typeof trace>;
  /** Draws a cross-section, as pairs of out (to the left) and up, along a way over the land. */
  function sweep(way: Way, section: [out: number, up: number][], material: THREE.Material, foot = (x: number, z: number) => level(x, z)) {
    const places: number[] = [], homes: number[] = [], uv: number[] = [], index: number[] = [];
    const ground = way.map(({ x, z }) => foot(x, z));
    section.slice(1).forEach((to, s) => {
      const from = section[s], first = places.length / 3;
      way.forEach(({ x, z, dx, dz, along, mitre }, i) => {
        for (const [out, up] of [from, to]) {
          places.push(x + dz * out * mitre, ground[i] + up, z - dx * out * mitre);
          homes.push(out, up, along, Math.atan2(dx, dz));
          uv.push(along, up);
        }
        if (i) index.push(...[-2, 0, -1, -1, 0, 1].map((k) => first + i * 2 + k));
      });
    });
    const shape = new THREE.BufferGeometry();
    shape.setAttribute("position", new THREE.Float32BufferAttribute(places, 3));
    shape.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
    shape.setAttribute("home", new THREE.Float32BufferAttribute(homes, 4));
    shape.setIndex(index);
    shape.computeVertexNormals();
    return mesh(group, shape, material);
  }
  /** A flat cover over an outline, `up` above the land. */
  function cover(line: Point[], material: THREE.Material, height: (x: number, z: number) => number, turn = 0) {
    const flat = line.map(([x, z]) => new THREE.Vector2(x, z));
    const shape = new THREE.BufferGeometry();
    shape.setAttribute("position", new THREE.Float32BufferAttribute(line.flatMap(([x, z]) => [x, height(x, z), z]), 3));
    shape.setAttribute("uv", new THREE.Float32BufferAttribute(line.flat(), 2));
    const [c, s] = [Math.cos(turn), Math.sin(turn)];
    shape.setAttribute("home", new THREE.Float32BufferAttribute(line.flatMap(([x, z]) => [c * x - s * z, 1, s * x + c * z, turn]), 4));
    const faces = THREE.ShapeUtils.triangulateShape(flat, []);
    // Facing up: in this plane that is clockwise.
    shape.setIndex(faces.flatMap(([a, b, d]) => ((flat[b].x - flat[a].x) * (flat[d].y - flat[a].y) - (flat[b].y - flat[a].y) * (flat[d].x - flat[a].x) > 0 ? [a, d, b] : [a, b, d])));
    shape.computeVertexNormals();
    return mesh(group, shape, material);
  }
  /** A sheet between two uprights: from one place to another, each with its lower and upper edge. */
  function sheet(material: THREE.Material, [ax, az]: Point, [bx, bz]: Point, low: number, high: number, foot = level) {
    const [a, b] = [foot(ax, az), foot(bx, bz)], long = Math.hypot(bx - ax, bz - az), turn = Math.atan2(bx - ax, bz - az);
    const shape = new THREE.PlaneGeometry(1, 1);
    shape.setAttribute("position", new THREE.Float32BufferAttribute([ax, a + high, az, bx, b + high, bz, ax, a + low, az, bx, b + low, bz], 3));
    shape.setAttribute("home", new THREE.Float32BufferAttribute([0, high, 0, turn, 0, high, long, turn, 0, low, 0, turn, 0, low, long, turn], 4));
    shape.computeVertexNormals();
    return mesh(group, shape, material);
  }
  return { level, put, settle, trace, sweep, cover, sheet };
}
export type Kit = ReturnType<typeof makeKit>;

/** The rectangle round an outline, along its longest side: its middle, size and how it is turned. Its x looks towards `to`. */
export function boxOf(line: Point[], to: { x: number; z: number }) {
  let long = 0, turn = 0;
  line.forEach(([bx, bz], i) => {
    const [ax, az] = line[(i || line.length) - 1], size = Math.hypot(bx - ax, bz - az);
    if (size > long) [long, turn] = [size, Math.atan2(bx - ax, bz - az)];
  });
  const [c, s] = [Math.cos(turn), Math.sin(turn)];
  const across = line.map(([x, z]) => c * x - s * z), along = line.map(([x, z]) => s * x + c * z);
  const [a, b, d, e] = [Math.min(...across), Math.max(...across), Math.min(...along), Math.max(...along)];
  const [u, v] = [(a + b) / 2, (d + e) / 2];
  const middle = { x: c * u + s * v, z: c * v - s * u };
  if ((to.x - middle.x) * c - (to.z - middle.z) * s < 0) turn += Math.PI;
  return { ...middle, deep: b - a, long: e - d, turn };
}
