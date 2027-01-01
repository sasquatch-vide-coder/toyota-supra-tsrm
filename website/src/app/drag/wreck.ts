import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import type { Damage } from "./physics/damage";
import { swap } from "./slim";

// What of a car comes apart in a crash. Its body is told apart into the panels it is made of, with more corners
// to fold at; behind the bumpers and the hood stands what a real one has there; and what hangs on by a few
// clips comes loose, drags along, and is left on the road.

export const PARTS = { rest: 0, hood: 1, front: 2, rear: 3, leftMirror: 4, rightMirror: 5, leftLamp: 6, rightLamp: 7, bones: 8, leftFender: 9, rightFender: 10, leftDoor: 11, rightDoor: 12 } as const;
export const PART_COUNT = 13;
const { clamp, smoothstep } = THREE.MathUtils;

/** What a panel is, by the room it takes up in the car. */
function named({ min, max }: THREE.Box3, painted: boolean) {
  const wide = max.x - min.x, [x, y, z] = [(min.x + max.x) / 2, (min.y + max.y) / 2, (min.z + max.z) / 2];
  const side = x < 0 ? 0 : 1;
  if (Math.max(-min.x, max.x) > 0.92 && y > 0.8 && wide < 0.34) return PARTS.leftMirror + side;
  if (wide > 1.2 && max.z < -1.5 && max.y < 0.7) return PARTS.front;
  if (wide > 1.2 && min.z > 1.5 && max.y < 0.7) return PARTS.rear;
  if (z < -1.8 && Math.abs(x) > 0.3 && y > 0.52 && y < 0.78 && wide < 0.5 && max.z < -1.75) return PARTS.leftLamp + side;
  if (!painted) return;
  if (wide > 1.2 && min.z > 1.9 && max.y < 0.85) return PARTS.rear;
  if (wide > 1.2 && min.z < -1.9 && max.z > -0.95 && max.z < -0.4 && min.y > 0.55) return PARTS.hood;
  if (wide < 0.4 && min.z < -1.85 && max.z > -0.75 && max.z < -0.4) return PARTS.leftFender + side;
  if (wide < 0.4 && min.z > -0.8 && min.z < -0.5 && max.z > 0.55 && max.z < 0.95 && max.y - min.y > 0.5) return PARTS.leftDoor + side;
}

type Attribute = THREE.BufferAttribute | THREE.InterleavedBufferAttribute;
type Kind = { what: Uint8Array; places: Float32Array };
const kinds = new WeakMap<object, Kind>(), shapes = new WeakMap<THREE.BufferGeometry, THREE.BufferGeometry>();

/** Which part every corner belongs to: corners that triangles link are one panel. */
function sort(meshes: THREE.Mesh[], painted: boolean, near?: (x: number, y: number, z: number) => number): Kind {
  const at = meshes[0].geometry.getAttribute("position"), count = at.count;
  const { position, scale } = meshes[0];
  const places = new Float32Array(count * 3), link = new Int32Array(count), first = new Map<number, number>();
  for (let i = 0; i < count; i++) {
    places[i * 3] = at.getX(i) * scale.x + position.x;
    places[i * 3 + 1] = at.getY(i) * scale.y + position.y;
    places[i * 3 + 2] = at.getZ(i) * scale.z + position.z;
    const [a, b, c] = [0, 1, 2].map((k) => Math.round(places[i * 3 + k] * 1e4) + 30000);
    const key = (a * 60000 + b) * 60000 + c, same = first.get(key);
    if (same === undefined) first.set(key, i);
    link[i] = same ?? i;
  }
  const root = (i: number) => {
    while (link[i] !== i) i = link[i] = link[link[i]];
    return i;
  };
  for (const { geometry: { index } } of meshes)
    for (let i = 0; i < index!.count; i += 3) {
      const a = root(index!.getX(i));
      link[root(index!.getX(i + 1))] = a;
      link[root(index!.getX(i + 2))] = a;
    }
  const panels = new Map<number, { box: THREE.Box3; corners: number[]; is?: number }>();
  for (let i = 0; i < count; i++) {
    const r = root(i);
    if (!panels.has(r)) panels.set(r, { box: new THREE.Box3(), corners: [] });
    const { box, corners } = panels.get(r)!;
    box.expandByPoint(new THREE.Vector3().fromArray(places, i * 3));
    corners.push(i);
  }
  for (const panel of panels.values()) {
    panel.is = named(panel.box, painted);
    if (panel.is !== undefined || !near) continue;
    // Trim and lamps go with the sheet they sit on.
    const votes = new Map<number, number>(), step = Math.max(1, Math.floor(panel.corners.length / 24));
    for (let n = 0; n < panel.corners.length; n += step) {
      const i = panel.corners[n] * 3, is = near(places[i], places[i + 1], places[i + 2]);
      votes.set(is, (votes.get(is) ?? 0) + 1);
    }
    const [is] = [...votes].sort((a, b) => b[1] - a[1])[0];
    // The wipers and the dark boxes inside stay where they are.
    if (panel.box.max.z - panel.box.min.z < 1 && !(is === PARTS.hood && panel.box.max.z > -0.72)) panel.is = is;
  }
  const what = new Uint8Array(count);
  for (let i = 0; i < count; i++) what[i] = panels.get(root(i))!.is ?? 0;
  return { what, places };
}

/** The part of the nearest paint to a place. */
function paintBy({ what, places }: Kind) {
  const SIZE = 0.06, cells = new Map<number, number[]>();
  const cell = (x: number, y: number, z: number) => ((Math.floor(x / SIZE) + 100) * 1000 + Math.floor(y / SIZE) + 100) * 1000 + Math.floor(z / SIZE) + 100;
  for (let i = 0; i < what.length; i++) {
    const key = cell(places[i * 3], places[i * 3 + 1], places[i * 3 + 2]);
    if (!cells.has(key)) cells.set(key, []);
    cells.get(key)!.push(i);
  }
  return (x: number, y: number, z: number) => {
    let least = 0.01, is = 0;
    for (const a of [-1, 0, 1]) for (const b of [-1, 0, 1]) for (const c of [-1, 0, 1])
      for (const i of cells.get(cell(x + a * SIZE, y + b * SIZE, z + c * SIZE)) ?? []) {
        const far = (places[i * 3] - x) ** 2 + (places[i * 3 + 1] - y) ** 2 + (places[i * 3 + 2] - z) ** 2;
        if (far < least) [least, is] = [far, what[i]];
      }
    return is;
  };
}

/** How long an edge may be where metal has to fold, m. */
const longest = (part: number, z: number) =>
  part === PARTS.hood ? 0.032 : part === PARTS.leftDoor || part === PARTS.rightDoor ? 0.05 : part ? 0.036 : Math.abs(z) > 1.5 ? 0.045 : 0.075;

/** The same shape with long edges cut in half until all are short. Both sides of an edge cut it alike, so nothing opens. */
function finer(whole: THREE.BufferGeometry, { what, places }: Kind) {
  const names = Object.keys(whole.attributes), from = names.map((name) => whole.getAttribute(name) as Attribute);
  const values = from.map((a) => {
    const row: number[] = new Array(a.count * a.itemSize);
    for (let i = 0; i < a.count; i++) for (let k = 0; k < a.itemSize; k++) row[i * a.itemSize + k] = a.getComponent(i, k);
    return row;
  });
  const parts: number[] = Array.from(what), spots: number[] = Array.from(places);
  const done: number[] = [];
  let left: number[] = Array.from(whole.index!.array);
  for (let round = 0; round < 6 && left.length; round++) {
    const next: number[] = [], halves = new Map<number, number>();
    const half = (a: number, b: number) => {
      const [i, j] = a < b ? [a, b] : [b, a];
      const key = i * 4194304 + j, known = halves.get(key);
      if (known !== undefined) return known;
      let [far, z] = [0, 0];
      for (let k = 0; k < 3; k++) far += (spots[i * 3 + k] - spots[j * 3 + k]) ** 2;
      z = (spots[i * 3 + 2] + spots[j * 3 + 2]) / 2;
      let made = -1;
      if (far > longest(parts[i], z) ** 2) {
        made = parts.length;
        parts.push(parts[i]);
        for (let k = 0; k < 3; k++) spots.push((spots[i * 3 + k] + spots[j * 3 + k]) / 2);
        from.forEach(({ itemSize }, n) => {
          for (let k = 0; k < itemSize; k++) values[n].push((values[n][i * itemSize + k] + values[n][j * itemSize + k]) / 2);
        });
      }
      halves.set(key, made);
      return made;
    };
    for (let t = 0; t < left.length; t += 3) {
      const [a, b, c] = [left[t], left[t + 1], left[t + 2]];
      const [ab, bc, ca] = [half(a, b), half(b, c), half(c, a)];
      const cuts = +(ab >= 0) + +(bc >= 0) + +(ca >= 0);
      if (!cuts) done.push(a, b, c);
      else if (cuts === 3) next.push(a, ab, ca, ab, b, bc, ca, bc, c, ab, bc, ca);
      else {
        // Turned until the cut is where it is wanted: the first edge, or all but the last.
        const [p, q, r, pq, qr] = cuts === 1 ? (ab >= 0 ? [a, b, c, ab, -1] : bc >= 0 ? [b, c, a, bc, -1] : [c, a, b, ca, -1]) : ca < 0 ? [a, b, c, ab, bc] : ab < 0 ? [b, c, a, bc, ca] : [c, a, b, ca, ab];
        if (cuts === 1) next.push(p, pq, r, pq, q, r);
        else next.push(p, pq, qr, pq, q, qr, p, qr, r);
      }
    }
    left = next;
  }
  const all = new Uint32Array(done.length + left.length);
  all.set(done);
  all.set(left, done.length);
  const shape = new THREE.BufferGeometry();
  names.forEach((name, n) => {
    const { itemSize } = from[n];
    shape.setAttribute(name, name === "color" ? new THREE.Uint8BufferAttribute(Uint8Array.from(values[n], (v) => Math.round(v * 255)), itemSize, true) : name === "normal" ? new THREE.Int8BufferAttribute(Int8Array.from(values[n], (v) => Math.round(clamp(v, -1, 1) * 127)), itemSize, true) : new THREE.Float32BufferAttribute(values[n], itemSize));
  });
  shape.setAttribute("what", new THREE.Uint8BufferAttribute(Uint8Array.from(parts), 1));
  shape.setIndex(new THREE.BufferAttribute(all, 1));
  return shape;
}

/** What stands behind the nose, under the hood and behind the rear bumper: for each finish, its shape. */
function bones(hood: THREE.Box3) {
  const sets = new Map<string, THREE.BufferGeometry[]>();
  const add = (finish: string, shape: THREE.BufferGeometry, x: number, y: number, z: number, turn: [number, number, number] = [0, 0, 0]) => {
    shape.applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(...turn)).setPosition(x, y, z));
    shape.deleteAttribute("uv");
    if (!sets.has(finish)) sets.set(finish, []);
    sets.get(finish)!.push(shape);
  };
  const box = (finish: string, x: number, y: number, z: number, a: number, b: number, c: number, turn?: [number, number, number]) =>
    add(finish, new THREE.BoxGeometry(a, b, c, Math.ceil(a / 0.06), Math.ceil(b / 0.06), Math.ceil(c / 0.06)), x, y, z, turn);
  const rod = (finish: string, x: number, y: number, z: number, r: number, long: number, turn?: [number, number, number], sides = 14) => add(finish, new THREE.CylinderGeometry(r, r, long, sides, Math.ceil(long / 0.06)), x, y, z, turn);
  const pipe = (finish: string, r: number, ...points: [number, number, number][]) =>
    add(finish, new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(...p))), 20, r, 9), 0, 0, 0);
  const front = hood.min.z, flat = Math.PI / 2;
  // The bar that takes the blow, bowed as the bumper is, on the ends of the two frame rails.
  for (let i = 0; i < 22; i++) {
    const x = -0.63 + 0.06 * i, z = front + 0.05 + 0.34 * x * x;
    box("steel", x, 0.5, z, 0.064, 0.105, 0.05, [0, -0.68 * x, 0]);
    box("iron", x, 0.5, z - 0.027, 0.064, 0.03, 0.02, [0, -0.68 * x, 0]);
  }
  for (const s of [-1, 1]) {
    box("iron", 0.47 * s, 0.47, front + 0.5, 0.07, 0.11, 0.85);
    box("iron", 0.6 * s, 0.5, front + 0.19, 0.16, 0.24, 0.02); // what the lamp is screwed to
    box("hard", 0.63 * s, 0.56, front + 0.72, 0.02, 0.26, 1);
    rod("iron", 0.55 * s, 0.6, -1.32, 0.095, 0.2);
    rod("steel", 0.55 * s, 0.71, -1.32, 0.045, 0.02);
    pipe("hose", 0.012, [0.5 * s, 0.56, front + 0.16], [0.42 * s, 0.6, front + 0.22], [0.5 * s, 0.63, front + 0.42], [0.56 * s, 0.6, -1.3]);
  }
  box("iron", 0, 0.635, front + 0.16, 1.24, 0.035, 0.05);
  box("iron", 0, 0.31, front + 0.15, 1.1, 0.04, 0.05);
  for (const x of [-0.37, 0, 0.37]) box("iron", x, 0.48, front + 0.12, 0.026, 0.32, 0.02);
  // The air conditioner's thin radiator in front of the big one: rows of fins.
  for (let i = 0; i < 15; i++) box(i % 2 ? "alu" : "under", 0, 0.34 + 0.019 * i, front + 0.16 + 0.004 * (i % 2), 0.7, 0.0185, 0.014);
  box("alu", 0, 0.48, front + 0.2, 0.74, 0.3, 0.03);
  box("void", 0, 0.48, front + 0.24, 0.9, 0.33, 0.03);
  for (const x of [-0.18, 0.18]) rod("hard", x, 0.48, front + 0.27, 0.15, 0.03, [flat, 0, 0], 24);
  rod("steel", 0.1, 0.655, front + 0.2, 0.03, 0.014);
  // The engine, its covers, and what is packed round it.
  const mid = -1.24;
  box("iron", 0, 0.47, mid, 0.4, 0.3, 0.72);
  for (const s of [-1, 1]) {
    box("cast", 0.075 * s, 0.645, mid + 0.02, 0.11, 0.06, 0.62);
    rod("cast", 0.075 * s, 0.67, mid + 0.02, 0.05, 0.62, [flat, 0, 0]);
  }
  box("valve", 0, 0.66, mid + 0.02, 0.05, 0.05, 0.56);
  for (let i = 0; i < 6; i++) pipe("alu", 0.021, [0.14, 0.6, mid - 0.25 + 0.1 * i], [0.25, 0.63, mid - 0.25 + 0.1 * i], [0.32, 0.58, mid - 0.25 + 0.1 * i]);
  rod("alu", 0.33, 0.57, mid, 0.05, 0.62, [flat, 0, 0]);
  pipe("hose", 0.028, [0.05, 0.6, mid - 0.34], [0.12, 0.66, mid - 0.42], [0.22, 0.62, front + 0.24]);
  pipe("alu", 0.032, [-0.2, 0.5, mid - 0.1], [-0.34, 0.58, mid - 0.2], [-0.36, 0.56, front + 0.36], [-0.3, 0.48, front + 0.28]);
  box("lead", -0.5, 0.57, front + 0.44, 0.17, 0.17, 0.22);
  box("hard", 0.5, 0.57, front + 0.44, 0.2, 0.16, 0.26);
  rod("plastic", 0.52, 0.62, -0.98, 0.05, 0.12);
  for (let i = 0; i < 5; i++) pipe("hose", 0.008, [-0.45 + 0.2 * i, 0.6, front + 0.24], [-0.3 + 0.13 * i, 0.68, front + 0.5], [-0.5 + 0.24 * i, 0.64, -1.1], [-0.3 + 0.1 * i, 0.66, -0.9]);
  box("hard", 0, 0.56, -0.8, 1.24, 0.3, 0.02);
  // Behind the rear bumper: its bar, and the back of the floor.
  for (let i = 0; i < 20; i++) {
    const x = -0.57 + 0.06 * i;
    box("steel", x, 0.47, 2.09 - 0.16 * x * x, 0.064, 0.1, 0.045, [0, 0.32 * x, 0]);
  }
  box("hard", 0, 0.53, 1.97, 1.2, 0.42, 0.02);
  for (const s of [-1, 1]) box("iron", 0.45 * s, 0.42, 1.99, 0.07, 0.1, 0.14);
  return [...sets].map(([finish, list]) => {
    const shape = mergeGeometries(list.map((one) => (one.index ? one.toNonIndexed() : one)))!;
    const { count } = shape.getAttribute("position"), color = new Uint8Array(count * 4), at = shape.getAttribute("position");
    // Little light gets in there, and less the lower it is.
    for (let i = 0; i < count; i++) {
      const light = 42 + 52 * smoothstep(at.getY(i), 0.35, 0.72);
      color.set([light, light, light, light * 0.25], i * 4);
    }
    shape.setAttribute("color", new THREE.BufferAttribute(color, 4, true));
    shape.setAttribute("what", new THREE.BufferAttribute(new Uint8Array(count).fill(PARTS.bones), 1));
    return { finish, shape };
  });
}

type Piece = { part: number; state: "on" | "off"; p: THREE.Vector3; v: THREE.Vector3; turn: THREE.Quaternion; axis: THREE.Vector3; spin: number; box: THREE.Box3; still: boolean };
type Moving = { velocity: ArrayLike<number>; right: ArrayLike<number>; back: ArrayLike<number> };

/** All that can come apart of one car. */
export function makeWreck() {
  let body: THREE.Object3D, finish: (name: string) => THREE.Material, shadow: THREE.Material;
  const at = Array.from({ length: PART_COUNT }, () => new THREE.Matrix4());
  const hoodAt = new THREE.Vector4(-0.62, -2.07, 0, 0); // z of its back and its front edge
  const middle = Array.from({ length: PART_COUNT }, () => new THREE.Vector3());
  const uniforms = { loose: { value: at }, middle: { value: middle }, hoodAt: { value: hoodAt } };
  const inside = new THREE.Group();
  inside.visible = false;
  let meshes: THREE.Mesh[] = [], shown = false, ready: Promise<void> | undefined, trial = 3;
  const boxes = Array.from({ length: PART_COUNT }, () => new THREE.Box3());
  const wholeOf = (mesh: THREE.Mesh) => (mesh.userData.whole ?? mesh.userData.sound ?? mesh.geometry) as THREE.BufferGeometry;
  const list = () => body.children.filter((item): item is THREE.Mesh => item instanceof THREE.Mesh && !!item.geometry.index);

  /** Works all of it out ahead, a little at a time. Cars of one kind share it. */
  async function prepare() {
    let since = performance.now();
    const rest = async () => {
      if (performance.now() - since < 9) return;
      await new Promise((resolve) => setTimeout(resolve));
      since = performance.now();
    };
    const all = list(), groups = new Map<object, THREE.Mesh[]>();
    for (const mesh of all) {
      const key = mesh.geometry.getAttribute("position");
      groups.set(key, [...(groups.get(key) ?? []), mesh]);
    }
    const paints = (mesh: THREE.Mesh) => /^(paint|carbon)$/.test((mesh.material as THREE.Material).name);
    const order = [...groups].sort(([, a], [, b]) => +paints(b[0]) - +paints(a[0]));
    let near: ReturnType<typeof paintBy> | undefined;
    for (const [key, same] of order) {
      const painted = paints(same[0]);
      if (!kinds.has(key)) {
        if (!painted) near ??= paintBy(kinds.get(order[0][0])!);
        kinds.set(key, sort(same, painted, painted ? undefined : near));
        await rest();
      }
      const kind = kinds.get(key)!;
      if (painted) for (let i = 0; i < kind.what.length; i++) boxes[kind.what[i]].expandByPoint(new THREE.Vector3().fromArray(kind.places, i * 3));
      for (const mesh of same) {
        const whole = wholeOf(mesh);
        if (!shapes.has(whole)) shapes.set(whole, finer(whole, kind));
        await rest();
      }
    }
    // Not all of these are painted.
    for (const part of [PARTS.leftMirror, PARTS.rightMirror, PARTS.leftLamp, PARTS.rightLamp, PARTS.front, PARTS.rear])
      for (const key of groups.keys()) {
        const { what, places } = kinds.get(key)!;
        for (let i = 0; i < what.length; i += 3) if (what[i] === part) boxes[part].expandByPoint(new THREE.Vector3().fromArray(places, i * 3));
      }
    boxes.forEach((box, i) => box.isEmpty() || box.getCenter(middle[i]));
    const hood = boxes[PARTS.hood];
    if (!hood.isEmpty()) hoodAt.set(hood.max.z, hood.min.z, 0, 0);
    if (!inside.children.length) {
      for (const { finish: name, shape } of bones(hood)) {
        const mesh = new THREE.Mesh(shape, finish(name));
        mesh.castShadow = mesh.receiveShadow = true;
        mesh.customDepthMaterial = shadow;
        mesh.frustumCulled = false;
        inside.add(mesh);
      }
      body.add(inside);
    }
    meshes = all;
    if (shown) show(true, true);
  }
  /** Puts in the shapes that can fold, or takes them out again. */
  function show(hurt: boolean, again = false) {
    // Shown for a moment before anything happens: the graphics card would otherwise have to get ready for them in the
    // middle of the first crash, and the picture would stop.
    if (!hurt && trial > 0 && meshes.length) [hurt, trial] = [true, trial - 1];
    if (hurt === shown && !again) return;
    // An upgrade may have put in another part since.
    if (hurt && !ready) void (ready = prepare());
    else if (hurt && meshes.length && list().some((mesh) => !shapes.has(wholeOf(mesh)))) void prepare();
    shown = hurt;
    inside.visible = hurt && meshes.length > 0;
    for (const mesh of meshes) {
      swap(mesh, hurt ? shapes.get(wholeOf(mesh)) : undefined);
      mesh.frustumCulled = !hurt;
    }
  }

  const pieces: Piece[] = [PARTS.front, PARTS.rear, PARTS.leftMirror, PARTS.rightMirror].map((part) => ({
    part, state: "on", p: new THREE.Vector3(), v: new THREE.Vector3(), turn: new THREE.Quaternion(), axis: new THREE.Vector3(), spin: 0, box: new THREE.Box3(), still: false,
  }));
  const spot = new THREE.Vector3(), corner = new THREE.Vector3(), rests = new THREE.Vector3(), turned = new THREE.Quaternion(), euler = new THREE.Euler(), move = new THREE.Matrix4(), world = new THREE.Matrix4(), one = new THREE.Vector3(1, 1, 1);
  const moved: [number, number] = [0, 0];
  /** Turns a panel about a place in the car. */
  const hinge = (part: number, x: number, y: number, z: number, a: number, b: number, c: number, dx = 0, dy = 0, dz = 0) =>
    at[part].makeRotationFromEuler(euler.set(a, b, c)).multiply(move.makeTranslation(-x, -y, -z)).premultiply(move.makeTranslation(x + dx, y + dy, z + dz));

  /** Moves what has come loose. `height` is that of the ground. */
  function loosen(damage: Damage | undefined, car: Moving, time: number, seconds: number, height: (x: number, z: number) => number) {
    if (!damage || !shown || !meshes.length) return;
    const deep = (x: number, z: number) => Math.hypot(...damage.at(x, z, moved));
    const nose = [-0.7, 0, 0.7].map((x) => deep(x, -2.15)), tail = [-0.7, 0, 0.7].map((x) => deep(x, 2.15));
    const speed = Math.hypot(car.velocity[0], car.velocity[2]), shake = Math.sin(time * 0.021) * Math.min(1, speed / 25);
    const torn = (x: number) => deep(x, -0.3) > 0.045 || damage.roof.some((v) => v > 0.08);
    const falls = [Math.max(...nose) > 0.45, Math.max(...tail) > 0.42, torn(-0.85), torn(0.85)];
    pieces.forEach((piece, n) => {
      const { part, p, v, turn, box } = piece;
      if (!falls[n]) piece.state = "on";
      else if (piece.state === "on") {
        // It lets go where it is now.
        piece.state = "off";
        piece.still = false;
        box.copy(boxes[part]);
        if (box.isEmpty()) return;
        box.getCenter(spot);
        damage.at(clamp(spot.x, -0.85, 0.85), spot.z, moved);
        box.translate(spot.clone().negate());
        p.copy(spot).add(corner.set(moved[0] * 0.8, 0, moved[1] * 0.8)).applyMatrix4(body.matrixWorld);
        turn.setFromRotationMatrix(body.matrixWorld);
        const end = n === 0 ? -1 : n === 1 ? 1 : 0, side = n === 2 ? -1 : n === 3 ? 1 : 0;
        v.set(0, 1 + Math.random(), 0);
        for (const k of [0, 2]) v.setComponent(k, car.velocity[k] * 0.55 + car.back[k] * end * 1.2 + car.right[k] * side * 2);
        piece.axis.set(car.right[0], 0.25 * (Math.random() - 0.5), car.right[2]).normalize();
        piece.spin = end * (1.5 + 1.5 * Math.random()) || 9;
      }
      if (piece.state === "on") return;
      if (!piece.still && seconds) {
        v.y -= 9.81 * seconds;
        v.multiplyScalar(Math.exp(-0.25 * seconds));
        p.addScaledVector(v, seconds);
        turn.premultiply(turned.setFromAxisAngle(piece.axis, piece.spin * seconds));
        // Its lowest corners scrape the ground.
        let under = 0, on = 0;
        rests.set(0, 0, 0);
        for (let k = 0; k < 8; k++) {
          corner.set(k & 1 ? box.max.x : box.min.x, k & 2 ? box.max.y : box.min.y, k & 4 ? box.max.z : box.min.z).applyQuaternion(turn).add(p);
          const low = height(corner.x, corner.z) + 0.005 - corner.y;
          under = Math.max(under, low);
          if (low > -0.02) on = rests.add(corner.sub(p)) && on + 1;
        }
        if (under > 0) {
          p.y += under;
          v.y = Math.abs(v.y) > 0.6 ? Math.abs(v.y) * 0.25 : 0;
          const drag = Math.exp(-4.2 * seconds);
          v.x *= drag;
          v.z *= drag;
          piece.spin *= Math.exp(-7 * seconds);
          // Nothing stands on a corner: it tips over, away from where it touches.
          if (on) rests.divideScalar(on).setY(0);
          const off = rests.length();
          if (off > 0.02) turn.premultiply(turned.setFromAxisAngle(rests.set(rests.z, 0, -rests.x).divideScalar(off), -Math.min(off * 9, 2.6) * seconds));
          else if (v.lengthSq() < 0.02 && Math.abs(piece.spin) < 0.05) piece.still = true;
        }
      }
      boxes[part].getCenter(spot);
      damage.at(clamp(spot.x, -0.85, 0.85), spot.z, moved);
      at[part].copy(body.matrixWorld).invert().multiply(world.compose(p, turn, one)).multiply(move.makeTranslation(-spot.x - moved[0] * 0.8, -spot.y, -spot.z - moved[1] * 0.8));
    });
    // Clips give way at the side that was hit, and that end of the bumper hangs.
    const [front, rear] = pieces;
    if (front.state === "on") {
      const give = smoothstep(Math.max(...nose), 0.07, 0.26), side = nose[0] > nose[2] ? 1 : -1;
      hinge(PARTS.front, 0.8 * side, 0.45, -1.6, 0.05 * give, 0.05 * give * side, side * give * (0.085 + 0.012 * shake), 0, -0.02 * give, -0.03 * give);
    }
    if (rear.state === "on") {
      const give = smoothstep(Math.max(...tail), 0.08, 0.36), side = tail[0] > tail[2] ? 1 : -1;
      hinge(PARTS.rear, 0.78 * side, 0.55, 1.7, -0.04 * give, -0.04 * give * side, side * give * (0.07 + 0.012 * shake), 0, -0.015 * give, 0.03 * give);
    }
    for (const side of [-1, 1]) {
      const n = side < 0 ? 0 : 1;
      if (pieces[2 + n].state === "on") at[PARTS.leftMirror + n].identity();
      // A lamp is knocked back into its hole, and a hard blow takes it out altogether.
      const lamp = deep(0.55 * side, -2.05);
      hinge(PARTS.leftLamp + n, 0.53 * side, 0.62, -1.98, 0.3 * smoothstep(lamp, 0.06, 0.4), side * 0.25 * smoothstep(lamp, 0.08, 0.4), -0.22 * side * smoothstep(lamp, 0.05, 0.3), -0.02 * side * smoothstep(lamp, 0.05, 0.3), -0.055 * smoothstep(lamp, 0.05, 0.3), 0.09 * smoothstep(lamp, 0.04, 0.25));
      const wing = deep(0.8 * side, -1.9), door = deep(0.86 * side, 0) + 0.5 * deep(0.84 * side, -0.9);
      hinge(PARTS.leftFender + n, 0.8 * side, 0.6, -0.55, 0.05 * smoothstep(wing, 0.05, 0.6), side * 0.07 * smoothstep(wing, 0.04, 0.5), 0);
      hinge(PARTS.leftDoor + n, 0.8 * side, 0.6, -0.58, 0.022 * smoothstep(door, 0.03, 0.4), side * 0.03 * smoothstep(door, 0.04, 0.35), 0);
    }
  }

  return {
    uniforms,
    /** `of` holds the outer panels of the car. */
    take(of: THREE.Object3D, by: typeof finish, shade: THREE.Material) {
      [body, finish, shadow] = [of, by, shade];
    },
    /** Gets ready for a crash; until then only the coarse shape would bend. */
    prepare: () => (ready ??= prepare()),
    show,
    loosen,
  };
}
