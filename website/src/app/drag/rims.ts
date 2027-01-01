import * as THREE from "three";
import type { CarId } from "./cars";
import { pigment, PLAIN, type Design, type Look } from "./look";
import { isTire } from "./tires";

// Aftermarket wheels and brakes, built here to fit inside each car's own tires. A wheel faces +z with its
// axle through the origin, as the modelled ones do.

// Radius and depth of the outer lip, radius inside the barrel, and how many nuts hold it.
const FITS: Record<CarId, { lip: number; face: number; barrel: number; nuts: number; circle: number }> = {
  mk2: { lip: 0.1972, face: 0.1035, barrel: 0.163, nuts: 4, circle: 0.05715 },
  mk3: { lip: 0.2222, face: 0.0995, barrel: 0.186, nuts: 5, circle: 0.05715 },
  mk4: { lip: 0.2338, face: 0.1085, barrel: 0.193, nuts: 5, circle: 0.05715 },
};
type Fit = (typeof FITS)[CarId];
type Spot = [number, number, number];

/** Collects triangles, each run of them with normals of its own. */
class Shape {
  at: number[] = [];
  light: number[] = [];
  index: number[] = [];
  /** A sheet of rows of points, smooth along both ways. `round` joins the last column to the first. */
  sheet(rows: Spot[][], open: (p: Spot) => number, round = false) {
    const from = this.at.length / 3, across = rows[0].length;
    for (const row of rows) for (const p of row) {
      this.at.push(...p);
      this.light.push(0.5, 0.5, 0.5, open(p));
    }
    for (let i = 0; i < rows.length - 1; i++)
      for (let j = 0; j < across - (round ? 0 : 1); j++) {
        const [a, b] = [from + i * across + j, from + i * across + ((j + 1) % across)];
        this.index.push(a, b, a + across, b, b + across, a + across);
      }
  }
  /** A flat or domed face of points round a middle one. */
  fan(ring: Spot[], middle: Spot, open: (p: Spot) => number) {
    const from = this.at.length / 3;
    for (const p of [middle, ...ring]) {
      this.at.push(...p);
      this.light.push(0.5, 0.5, 0.5, open(p));
    }
    ring.forEach((_, i) => this.index.push(from, from + 1 + i, from + 1 + ((i + 1) % ring.length)));
  }
  done() {
    const made = new THREE.BufferGeometry();
    made.setAttribute("position", new THREE.Float32BufferAttribute(this.at, 3));
    made.setAttribute("color", new THREE.Float32BufferAttribute(this.light, 4));
    made.setAttribute("uv", new THREE.Float32BufferAttribute(new Float32Array((this.at.length / 3) * 2), 2));
    made.setIndex(this.index);
    made.computeVertexNormals();
    return made;
  }
}
const turn = (r: number, a: number, z: number): Spot => [r * Math.cos(a), r * Math.sin(a), z];
/** Turns a profile of (radius, depth) round the axle, with a crease wherever one profile ends and another starts. */
function lathe(shape: Shape, profile: [r: number, z: number][], open: (p: Spot) => number, sides = 72) {
  shape.sheet(Array.from({ length: sides + 1 }, (_, i) => profile.map(([r, z]) => turn(r, (i / sides) * 2 * Math.PI, z))), open);
}

type Spoke = { at: (t: number) => number; wide: (t: number) => number }; // angle and width from the hub, 0, to the rim, 1
type Plan = { spokes: Spoke[]; deep: number; thick: number; dish: (t: number) => number; round: number; lip: number };
const TAU = 2 * Math.PI;
const around = (count: number, make: (angle: number) => Spoke[]) => Array.from({ length: count }, (_, i) => make((i / count) * TAU + TAU / 4)).flat();
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const PLANS: Record<Exclude<Design, "stock">, Plan> = {
  five: { spokes: around(5, (a) => [{ at: () => a, wide: (t) => lerp(0.056, 0.042, Math.sin(Math.min(1, t * 1.25) * Math.PI / 2)) + 0.03 * Math.max(0, t - 0.82) }]), deep: 0.012, thick: 0.03, dish: (t) => 0.013 * (1 - t) ** 1.6, round: 0.3, lip: 0 },
  six: { spokes: around(6, (a) => [{ at: () => a, wide: (t) => lerp(0.046, 0.029, Math.min(1, t * 1.6)) + 0.05 * Math.max(0, t - 0.8) }]), deep: 0.018, thick: 0.028, dish: (t) => 0.02 * (1 - t) ** 1.2, round: 0.16, lip: 0.006 },
  split: { spokes: around(5, (a) => [-1, 1].map((s) => ({ at: (t: number) => a + s * lerp(0.1, 0.235, t ** 0.9), wide: (t: number) => lerp(0.021, 0.0165, t) + 0.02 * Math.max(0, t - 0.85) }))), deep: 0.01, thick: 0.026, dish: (t) => 0.012 * (1 - t), round: 0.34, lip: 0 },
  mesh: { spokes: around(10, (a) => [-1, 1].map((s) => ({ at: (t: number) => a + s * lerp(-0.02, 0.33, t), wide: (t: number) => lerp(0.0125, 0.0105, t) + 0.016 * Math.max(0, t - 0.88) }))), deep: 0.02, thick: 0.02, dish: (t) => 0.008 * (1 - t) ** 2, round: 0.4, lip: 0.022 },
  turbine: { spokes: around(14, (a) => [{ at: (t) => a + 0.42 * t ** 1.3, wide: (t) => lerp(0.02, 0.027, t) }]), deep: 0.008, thick: 0.03, dish: (t) => 0.01 * (1 - t) ** 1.5, round: 0.22, lip: 0 },
  deep: { spokes: around(6, (a) => [{ at: () => a, wide: (t) => lerp(0.04, 0.03, Math.sin(Math.PI * Math.min(1, t))) + 0.03 * Math.max(0, t - 0.75) }]), deep: 0.03, thick: 0.02, dish: (t) => 0.006 * (1 - t), round: 0.24, lip: 0.03 },
};
const HUB = 0.07;

/** The parts of a wheel: those in its own color, the polished ones, and the nuts. */
function build({ lip, face, barrel, nuts, circle }: Fit, { spokes, deep, thick, dish, round, lip: wide }: Plan) {
  const [painted, polished, dark] = [new Shape(), new Shape(), new Shape()];
  const edge = Math.max(barrel + 0.006, lip - 0.02) - wide; // where the spokes run into the rim
  const front = face - deep - 0.004;
  const open = ([, , z]: Spot) => 0.28 + 0.72 * Math.min(1, Math.max(0, (z + 0.03) / (front + 0.02)));
  const high = (t: number) => front - dish(t);

  // The lip, stepped down to where the spokes meet it, and the barrel behind them.
  const bright = wide > 0.012 ? polished : painted;
  lathe(bright, [[lip - 0.009, face - 0.0075], [lip - 0.0078, face - 0.002], [lip - 0.005, face], [lip - 0.0018, face - 0.0004], [lip, face - 0.0035], [lip - 0.0006, face - 0.009]], open);
  lathe(bright, [[edge + 0.0005, high(1) + 0.001], [edge + 0.0035, high(1) + 0.0035], [lip - 0.0115, face - 0.0105], [lip - 0.009, face - 0.0075]], open);
  lathe(painted, [[edge - 0.0045, high(1) - thick * 0.8], [edge - 0.004, high(1) - 0.0035], [edge - 0.002, high(1) - 0.0005], [edge + 0.0005, high(1) + 0.001]], open);
  lathe(painted, [[lip - 0.021, -0.095], [barrel + 0.005, -0.08], [barrel, -0.03], [barrel, 0.02], [Math.max(barrel, edge - 0.008), Math.min(0.06, high(1) - thick)], [edge - 0.0045, high(1) - thick * 0.8]], open);

  // Every spoke is a bar with rolled shoulders and sides that lean in towards the back.
  const ring: [x: number, z: number][] = [[-0.36, -1], [-0.46, -0.45], [-0.5, -round], [-0.47, -round * 0.45], [-0.4, -round * 0.12], [-0.2, 0], [0.2, 0], [0.4, -round * 0.12], [0.47, -round * 0.45], [0.5, -round], [0.46, -0.45], [0.36, -1]];
  const from = HUB - 0.016, to = edge + 0.001;
  for (const { at, wide: width } of spokes) {
    const rows: Spot[][] = [];
    for (let i = 0; i <= 14; i++) {
      const t = i / 14, r = from + (to - from) * t;
      const a = at(t), w = width(t), z = high(t);
      const slope = ((at(Math.min(1, t + 0.02)) - at(Math.max(0, t - 0.02))) / (0.04 * (to - from))) * r; // across from straight out
      const long = Math.hypot(1, slope);
      const [ux, uy] = [Math.cos(a), Math.sin(a)], [px, py] = [(-uy + slope * -ux * 1) / long, (ux + slope * -uy) / long];
      rows.push(ring.map(([x, d]) => [ux * r + px * x * w, uy * r + py * x * w, z + d * thick]));
    }
    painted.sheet(rows, open);
  }
  // The hub with its nuts, and a cap in the middle.
  const flat = high(0) + 0.0015, cap = 0.031;
  lathe(painted, [[HUB - 0.003, flat - thick - 0.004], [HUB, flat - 0.006], [HUB - 0.0012, flat - 0.0012], [HUB - 0.0045, flat], [cap + 0.002, flat]], open, 56);
  lathe(painted, [[cap, flat], [cap, flat + 0.0035], [cap - 0.0015, flat + 0.005], [cap - 0.008, flat + 0.0062], [0.0001, flat + 0.0068]], open, 40);
  for (let i = 0; i < nuts; i++) {
    const a = (i / nuts) * TAU + TAU / 4 + TAU / nuts / 2, [cx, cy] = [circle * Math.cos(a), circle * Math.sin(a)];
    const hex = (r: number, z: number) => Array.from({ length: 6 }, (_, k): Spot => [cx + r * Math.cos((k / 6) * TAU), cy + r * Math.sin((k / 6) * TAU), z]);
    const sides = [hex(0.0104, flat - 0.001), hex(0.0104, flat + 0.014), hex(0.0088, flat + 0.0172)];
    for (let k = 0; k < 6; k++) polished.sheet(sides.map((row) => [row[k], row[(k + 1) % 6]]), () => 0.9);
    polished.fan(sides[2], [cx, cy, flat + 0.0172], () => 0.9);
    const well = (r: number, z: number) => Array.from({ length: 20 }, (_, k): Spot => [cx + r * Math.cos((k / 20) * TAU), cy + r * Math.sin((k / 20) * TAU), z]);
    dark.sheet([well(0.0135, flat + 0.0004), well(0.0104, flat + 0.0004)], () => 0.3, true);
  }
  // Bolts that hold a wheel of several pieces together.
  if (wide > 0.02)
    for (let i = 0; i < 30; i++) {
      const a = (i / 30) * TAU, r = edge + 0.0062, z = high(1) + 0.0062;
      const disc = (q: number, h: number) => Array.from({ length: 8 }, (_, k): Spot => [r * Math.cos(a) + q * Math.cos((k / 8) * TAU), r * Math.sin(a) + q * Math.sin((k / 8) * TAU), z + h]);
      polished.sheet([disc(0.0026, -0.004), disc(0.0026, 0.0012), disc(0.0019, 0.0022)], () => 0.9, true);
      polished.fan(disc(0.0019, 0.0022), [r * Math.cos(a), r * Math.sin(a), z + 0.0022], () => 0.9);
    }
  return { rimcoat: painted.done(), polish: polished.done(), void: dark.done() };
}

/** A vented disc with slots or holes in it, and the bell it is bolted to. `level` 0 is a plain one. */
function buildDisc({ barrel }: Fit, level: number) {
  const r = barrel - [0.034, 0.021, 0.015][level], inside = r * 0.62;
  const [iron, dark, bell] = [new Shape(), new Shape(), new Shape()];
  const shade = () => 0.75;
  lathe(iron, [[inside, 0.0155], [r - 0.001, 0.0155], [r, 0.0145], [r, 0.007]], shade);
  lathe(iron, [[r, -0.0005], [r, -0.008], [r - 0.001, -0.009], [inside, -0.009]], shade);
  lathe(dark, [[r - 0.004, 0.0072], [r - 0.004, -0.0007]], () => 0.2);
  lathe(bell, [[inside + 0.004, 0.0162], [inside - 0.004, 0.0175], [inside - 0.008, 0.032], [inside - 0.012, 0.0365], [0.02, 0.0365]], shade, 56);
  const flat = (points: [number, number][]) => dark.fan(points.map(([x, y]): Spot => [x, y, 0.01585]), [points.reduce((s, p) => s + p[0], 0) / points.length, points.reduce((s, p) => s + p[1], 0) / points.length, 0.01585], () => 0.25);
  if (level === 1)
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * TAU, [p, q] = [inside + 0.01, r - 0.007];
      const side = (w: number, back: boolean) => Array.from({ length: 5 }, (_, k): [number, number] => {
        const t = back ? 1 - k / 4 : k / 4, rr = lerp(p, q, t), aa = a + 0.34 * t + w / rr;
        return [rr * Math.cos(aa), rr * Math.sin(aa)];
      });
      flat([...side(0.0011, false), ...side(-0.0011, true)]);
    }
  if (level === 2)
    for (let i = 0; i < 24; i++)
      for (let k = 0; k < 3; k++) {
        const a = ((i + k * 0.33) / 24) * TAU, rr = lerp(inside + 0.011, r - 0.008, k / 2);
        flat(Array.from({ length: 10 }, (_, n): [number, number] => [rr * Math.cos(a) + 0.0031 * Math.cos((n / 10) * TAU), rr * Math.sin(a) + 0.0031 * Math.sin((n / 10) * TAU)]));
      }
  return { disc: iron.done(), void: dark.done(), [level === 2 ? "bell" : "under"]: bell.done() };
}

/** What squeezes it, in front of the axle on one side: it stays put while the wheel turns. */
function buildCaliper({ barrel }: Fit, level: number) {
  const body = new Shape(), steel = new Shape();
  const half = [0.4, 0.5, 0.62][level], outer = barrel - 0.0035, inner = barrel * [0.7, 0.66, 0.66][level];
  const tall = [0.04, 0.046, 0.048][level];
  const n = 16;
  // A section across the disc, swept along it: full in the middle and lower at both ends.
  const rows = Array.from({ length: n + 1 }, (_, i) => {
    const t = i / n, a = Math.PI - half + 2 * half * t;
    const end = Math.min(1, Math.min(t, 1 - t) * 7), out = lerp(0.9, 1, Math.sin((end * Math.PI) / 2));
    const [o, k] = [lerp(inner, outer, out), lerp(0.72, 1, Math.sin((end * Math.PI) / 2))];
    const bump = level ? 0.0022 * Math.cos(t * TAU * (level + 1)) : 0;
    const section: [number, number][] = [[inner, 0.019], [inner, tall * k - 0.006], [inner + 0.005, tall * k], [lerp(inner, o, 0.6), tall * k + bump], [o - 0.008, tall * k - 0.003], [o - 0.001, tall * k - 0.012], [o, 0.012], [o, -0.02], [o - 0.006, -0.034], [inner, -0.034]];
    return section.map(([r, z]) => turn(r, a, z));
  });
  body.sheet(rows, () => 0.8);
  for (const row of [rows[0], [...rows[n]].reverse()]) body.fan(row, row.reduce((s, p) => s.map((v, i) => v + p[i] / row.length) as Spot, [0, 0, 0] as Spot), () => 0.5);
  for (const a of level ? [Math.PI - half * 0.84, Math.PI + half * 0.84] : []) {
    const [cx, cy] = [inner * 1.12 * Math.cos(a), inner * 1.12 * Math.sin(a)];
    const disc = (q: number, z: number) => Array.from({ length: 12 }, (_, k): Spot => [cx + q * Math.cos((k / 12) * TAU), cy + q * Math.sin((k / 12) * TAU), z]);
    steel.sheet([disc(0.0058, 0.03), disc(0.0058, tall * 0.98), disc(0.0045, tall * 1.02)], () => 0.9, true);
    steel.fan(disc(0.0045, tall * 1.02), [cx, cy, tall * 1.02], () => 0.9);
  }
  return { caliper: body.done(), steel: steel.done() };
}

const shapes = new Map<string, Record<string, THREE.BufferGeometry>>();
function shapeOf(key: string, make: () => Record<string, THREE.BufferGeometry | undefined>) {
  if (!shapes.has(key)) shapes.set(key, Object.fromEntries(Object.entries(make()).filter((one): one is [string, THREE.BufferGeometry] => !!one[1]?.index?.count)));
  return shapes.get(key)!;
}

/**
 * Hangs whatever wheels and brakes a car has chosen on its four hubs. The modelled wheel stays there, hidden,
 * and its tires stay in use. `finish` gives the material of a name.
 */
export function makeRims(id: CarId, wheels: THREE.Object3D[], finish: (name: string) => THREE.MeshPhysicalMaterial) {
  const fit = FITS[id];
  const hubs = wheels.map((wheel) => {
    const hub = new THREE.Group();
    wheel.parent!.add(hub);
    return hub;
  });
  const sets = new Map<string, THREE.Object3D[]>();
  /** The same pieces on all four, made when they are first wanted. */
  function pieces(key: string, parents: THREE.Object3D[], make: () => Record<string, THREE.BufferGeometry | undefined>) {
    let set = sets.get(key);
    if (!set) {
      const made = shapeOf(id + key, make);
      set = parents.map((parent) => {
        const group = new THREE.Group();
        for (const [name, shape] of Object.entries(made)) {
          const mesh = new THREE.Mesh(shape, finish(name));
          mesh.castShadow = mesh.receiveShadow = true;
          // Lights and shadows are on layers, which a part that comes later must be on as well.
          mesh.layers.mask = (parents === hubs ? wheels[0].children[0] : parent.children[0]).children[0]?.layers.mask ?? parent.layers.mask;
          group.add(mesh);
        }
        group.userData.key = key;
        parent.add(group);
        return group;
      });
      sets.set(key, set);
    }
    return set;
  }
  function show(look: Look = PLAIN, brakes = 0) {
    const wanted = new Set<string>();
    const own = look.wheels !== "stock";
    if (own) wanted.add("rim-" + look.wheels), pieces("rim-" + look.wheels, wheels, () => build(fit, PLANS[look.wheels as Exclude<Design, "stock">]));
    if (own || brakes) {
      wanted.add("disc-" + brakes), pieces("disc-" + brakes, wheels, () => buildDisc(fit, brakes));
      wanted.add("caliper-" + brakes), pieces("caliper-" + brakes, hubs, () => buildCaliper(fit, brakes));
    }
    for (const [key, set] of sets) for (const piece of set) piece.visible = wanted.has(key);
    for (const wheel of wheels)
      for (const part of wheel.children) {
        if (isTire(part.name) || part.userData.key) continue;
        // The factory disc is a part of the factory wheel.
        part.visible = !own && !(brakes && part.name.startsWith("wheel_steel"));
      }
    if (own) {
      const coat = finish("rimcoat"), color = pigment(look.metal);
      coat.color.setRGB(...color);
      // Silver, gold and bronze shine like metal; black and white are paint.
      const plain = Math.max(...color) < 0.03 || look.metal === "#ececea";
      coat.metalness = plain ? 0.1 : 0.45;
      coat.roughness = plain ? 0.36 : 0.32;
    }
    if (own || brakes) finish("caliper").color.setRGB(...pigment(brakes ? look.calipers : "#5b5e62"));
  }
  /** Keeps the calipers beside the wheels, which steer and ride up and down but leave them standing still. */
  function follow() {
    wheels.forEach((wheel, i) => {
      hubs[i].position.copy(wheel.position);
      // Towards the middle of the car from the axle at both ends.
      const side = Math.sign(wheel.position.x);
      hubs[i].rotation.set(0, wheel.rotation.y, (i < 2) === side > 0 ? 0 : Math.PI);
    });
  }
  follow();
  return { show, follow };
}
