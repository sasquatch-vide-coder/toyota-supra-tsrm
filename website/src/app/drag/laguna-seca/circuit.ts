import type { Ground, Surface, Wall } from "../physics/ground";

// The circuit as scripts/laguna builds it from surveys, photographs and maps: where the road runs, the shape of
// the land, what covers it and what stands on it. Metres; x is north, y up and z east.

export type Point = [x: number, z: number];
export type CurbKind = "red" | "yellow" | "green";
export type Building = { id: number; kind: "tower" | "stand" | "garages" | "tank" | "post" | "hut" | "hall" | "house"; high: number; line: Point[]; name?: string };
type Head = {
  parts: Record<string, [type: "Int32Array" | "Int16Array" | "Uint8Array", offset: number, length: number]>;
  step: number;
  total: number;
  lanes: number;
  near: { cells: number; step: number; base: number; unit: number };
  far: { cells: number; step: number; base: number; unit: number };
  kinds: Record<"grass" | "dirt" | "gravel" | "paved" | "scrub" | "water", number>;
  buildings: Building[];
  walls: { kind: "wall" | "tires"; line: Point[] }[];
  bridges: { kind: "foot" | "road" | "service"; line: Point[] }[];
  water: { line: Point[] }[];
  roads: { kind: string; line: Point[] }[];
  curbs: [side: 1 | -1, from: number, to: number, kind: CurbKind][];
  corners: [number: string, name: string, from: number, apex: number, to: number][];
  braking: [corner: number, at: number][];
};
/** A place by the road: how far round the lap, m from the start line, and how far left of the middle. */
export type Spot = { along: number; off: number; station: number; share: number };

export const TRACK: Surface = { grip: 1, drag: 1 };
const SURFACES: Record<"curb" | "paint" | "paved" | "dirt" | "gravel" | "grass", Surface> = {
  curb: { grip: 0.95, drag: 1.1, feel: "curb" },
  paint: { grip: 0.96, drag: 1 },
  paved: { grip: 0.95, drag: 1.1 },
  dirt: { grip: 0.62, drag: 5, feel: "loose" },
  gravel: { grip: 0.6, drag: 24, feel: "loose" },
  grass: { grip: 0.56, drag: 6, feel: "loose" },
};
const LOW = 229; // m above the sea, the lowest place on the road, from which heights are counted here
const CURB = 1.15; // m, how wide a curb is
const VERGE = 5; // m beyond the edge of the road, where its surface has become that of the land

const smoothstep = (x: number, a: number, b: number) => {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

export async function loadCircuit(signal?: AbortSignal) {
  const response = await fetch("/drag/laguna/circuit.bin", { signal });
  if (!response.ok || !response.body) throw new Error("The track did not load");
  return readCircuit(await new Response(response.body.pipeThrough(new DecompressionStream("gzip"))).arrayBuffer());
}

export function readCircuit(file: ArrayBuffer) {
  const size = new DataView(file).getUint32(0, true);
  const head: Head = JSON.parse(new TextDecoder().decode(new Uint8Array(file, 8, size)));
  const start = 8 + size + ((8 - (size % 8)) % 8);
  const part = (name: string) => {
    const [type, offset, length] = head.parts[name];
    return new { Int32Array, Int16Array, Uint8Array }[type](file, start + offset, length);
  };
  const metres = (name: string) => Float64Array.from(part(name), (v) => v / 1000);
  /** Heights come as steps from one to the next. */
  const relief = (name: "near" | "far") => {
    const { base, unit } = head[name];
    let last = 0;
    return Float32Array.from(part(name), (v) => (last = ((last + v) << 16) >> 16) * unit + base - LOW);
  };
  const [x, z, left, right, a, b, c, line] = ["x", "z", "left", "right", "a", "b", "c", "line"].map(metres);
  a.forEach((high, i) => (a[i] = high - LOW));
  const n = x.length;
  const at = (i: number) => (i >= n ? i - n : i < 0 ? i + n : i);
  const near = relief("near"),
    far = relief("far"),
    kind = part("kind") as Uint8Array;
  // Which way the road runs, and what is to its left.
  const tx = new Float64Array(n),
    tz = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const [dx, dz] = [x[at(i + 1)] - x[at(i - 1)], z[at(i + 1)] - z[at(i - 1)]];
    const long = Math.hypot(dx, dz);
    [tx[i], tz[i]] = [dx / long, dz / long];
  }

  // Which station is nearest, for every 4 metres of the land by the road.
  const CELL = 4, WIDE = 512, REACH = 34;
  const nearest = new Int16Array(WIDE * WIDE).fill(-1),
    gap = new Float32Array(WIDE * WIDE).fill(1e9);
  for (let s = 0; s < n; s++)
    for (let j = Math.floor((z[s] - REACH) / CELL); j <= (z[s] + REACH) / CELL; j++)
      for (let i = Math.floor((x[s] - REACH) / CELL); i <= (x[s] + REACH) / CELL; i++) {
        const k = (j + WIDE / 2) * WIDE + i + WIDE / 2;
        const d = Math.hypot((i + 0.5) * CELL - x[s], (j + 0.5) * CELL - z[s]);
        if (d < gap[k] && d < REACH) [gap[k], nearest[k]] = [d, s];
      }

  const spot: Spot = { along: 0, off: 0, station: 0, share: 0 };
  /** Where a point is by the road, if it is anywhere near. The answer is only good until the next call. */
  function locate(px: number, pz: number): Spot | undefined {
    const [ci, cj] = [Math.floor(px / CELL) + WIDE / 2, Math.floor(pz / CELL) + WIDE / 2];
    if (ci < 0 || cj < 0 || ci >= WIDE || cj >= WIDE) return;
    let i = nearest[cj * WIDE + ci];
    if (i < 0) return;
    const past = (k: number) => (px - x[k]) * tx[k] + (pz - z[k]) * tz[k];
    // On to the piece of road that the point is beside.
    for (let k = 0; k < 12 && past(i) < 0; k++) i = at(i - 1);
    for (let k = 0; k < 12 && past(at(i + 1)) >= 0; k++) i = at(i + 1);
    const j = at(i + 1);
    const [before, after] = [past(i), -past(j)];
    const share = Math.max(0, Math.min(1, before / (before + after || 1)));
    const [mx, mz] = [tx[i] + (tx[j] - tx[i]) * share, tz[i] + (tz[j] - tz[i]) * share];
    const [cx, cz] = [x[i] + (x[j] - x[i]) * share, z[i] + (z[j] - z[i]) * share];
    spot.station = i;
    spot.share = share;
    spot.along = (i + share) * head.step;
    spot.off = ((px - cx) * mz - (pz - cz) * mx) / Math.hypot(mx, mz);
    return spot;
  }

  const between = (row: Float64Array, i: number, share: number) => row[i] + (row[at(i + 1)] - row[i]) * share;
  /** Without corners from one station to the next. */
  const curved = (row: Float64Array, i: number, t: number) => {
    const [p, q, r, s] = [row[at(i - 1)], row[i], row[at(i + 1)], row[at(i + 2)]];
    return q + 0.5 * t * (r - p + t * (2 * p - 5 * q + 4 * r - s + t * (3 * (q - r) + s - p)));
  };
  const edge = (side: number, i: number, share: number) => between(side > 0 ? left : right, i, share);
  /** Height of the road itself, carried on in a straight line past its edges. */
  function roadHeight(i: number, share: number, off: number) {
    const [l, r] = [between(left, i, share), between(right, i, share)];
    const u = (2 * (off + r)) / (l + r) - 1, v = Math.max(-1, Math.min(1, u));
    const [sb, sc] = [between(b, i, share), between(c, i, share)];
    return curved(a, i, share) + sb * v + sc * v * v + (u - v) * (sb + 2 * sc * v);
  }
  const grid = (h: Float32Array, { cells, step }: Head["near"], px: number, pz: number) => {
    const [gx, gz] = [px / step + cells / 2, pz / step + cells / 2];
    const i = Math.max(0, Math.min(cells - 1, Math.floor(gx))), j = Math.max(0, Math.min(cells - 1, Math.floor(gz)));
    const [u, v, k] = [Math.max(0, Math.min(1, gx - i)), Math.max(0, Math.min(1, gz - j)), j * (cells + 1) + i];
    return (h[k] * (1 - u) + h[k + 1] * u) * (1 - v) + (h[k + cells + 1] * (1 - u) + h[k + cells + 2] * u) * v;
  };
  const inNear = (px: number, pz: number) => Math.abs(px) < 1022 && Math.abs(pz) < 1022;
  /** The land as surveyed, without the finer shape of the road. */
  const land = (px: number, pz: number) => (inNear(px, pz) ? grid(near, head.near, px, pz) : grid(far, head.far, px, pz));

  // Curbs, by station and side.
  const curbs = [1, -1].map((side) => {
    const row = new Uint8Array(n);
    for (const [s, from, to, what] of head.curbs) if (s === side) for (let i = Math.ceil(from / head.step); i * head.step < to; i++) row[at(i % n)] |= what === "red" ? 1 : what === "yellow" ? 2 : 4;
    return row;
  });
  const curbAt = (side: number, i: number) => curbs[side > 0 ? 0 : 1][i];
  /** How far a curb stands up, so many metres out from the edge line. */
  function curbHeight(side: number, i: number, share: number, out: number) {
    if (out <= 0 || out > 2.1) return 0;
    const [here, next] = [curbAt(side, i), curbAt(side, at(i + 1))];
    if (!((here | next) & 3)) return 0;
    const [red, yellow] = [0, 1].map((bit) => ((here >> bit) & 1) * (1 - share) + ((next >> bit) & 1) * share);
    const along = (i + share) * head.step;
    let high = 0;
    if (red) high += red * 0.045 * smoothstep(out, 0, 0.55) * (1 - smoothstep(out, 0.8, CURB)) * (0.72 + 0.28 * Math.cos(along * 5.24));
    if (yellow) high += yellow * 0.075 * smoothstep(out, CURB - 0.25, CURB + 0.1) * (1 - smoothstep(out, 1.65, 2));
    return high;
  }

  const ruts = (px: number, pz: number) => Math.sin(px * 1.9 + pz * 0.7) * Math.sin(pz * 1.3 - px * 0.6) + 0.6 * Math.sin(px * 0.53 - pz * 0.81);
  /** Height of whatever a wheel stands on. */
  function height(px: number, pz: number) {
    const by = locate(px, pz);
    if (!by) return land(px, pz) + 0.014 * ruts(px, pz);
    const { station: i, share, off, along } = by;
    const side = off < 0 ? -1 : 1;
    const out = Math.abs(off) - edge(side, i, share);
    if (out > VERGE) return land(px, pz) + 0.014 * ruts(px, pz);
    // No road is quite smooth: long waves, and shorter ones.
    const waves = 0.0024 * Math.sin(along * 0.61 + off * 0.35) + 0.0015 * Math.sin(along * 1.73 - off * 0.8);
    const road = roadHeight(i, share, off) + waves;
    if (out <= 0) return road;
    const wild = smoothstep(out, 0.9, VERGE);
    return road * (1 - wild) + (land(px, pz) + 0.014 * ruts(px, pz)) * wild + curbHeight(side, i, share, out);
  }

  const { kinds } = head;
  const byKind: Surface[] = [];
  byKind[kinds.grass] = byKind[kinds.scrub] = byKind[kinds.water] = SURFACES.grass;
  byKind[kinds.dirt] = SURFACES.dirt;
  byKind[kinds.gravel] = SURFACES.gravel;
  byKind[kinds.paved] = SURFACES.paved;
  const kindAt = (px: number, pz: number) => (inNear(px, pz) ? kind[Math.floor(pz + 1024) * 2048 + Math.floor(px + 1024)] : kinds.grass);
  function surface(px: number, pz: number): Surface {
    const by = locate(px, pz);
    if (by) {
      const { station: i, share, off } = by;
      const side = off < 0 ? -1 : 1;
      const out = Math.abs(off) - edge(side, i, share);
      if (out <= 0.1) return TRACK;
      const curb = curbAt(side, i);
      if (curb & 4 && out < 2) return SURFACES.paint;
      if (curb & 3 && out < CURB) return SURFACES.curb;
      // The photographs are too coarse to say right beside the road: there the earth is swept bare.
      if (out < 2) return kindAt(px, pz) === kinds.paved && by.along > 3000 ? SURFACES.paved : SURFACES.dirt;
    }
    return byKind[kindAt(px, pz)];
  }

  const E = 0.12;
  const ground: Ground = (px, pz, to) => {
    const here = height(px, pz);
    const [sx, sz] = [(height(px + E, pz) - here) / E, (height(px, pz + E) - here) / E];
    const size = 1 / Math.sqrt(1 + sx * sx + sz * sz);
    to.height = here;
    to.normal[0] = -sx * size;
    to.normal[1] = size;
    to.normal[2] = -sz * size;
    to.surface = surface(px, pz);
  };

  // Walls and buildings, sorted by where they are.
  const BLOCK = 24;
  const blocks = new Map<number, Wall[]>();
  const block = (i: number, j: number) => (i + 64) * 128 + j + 64;
  const solid = (from: Point, to: Point, soft = false) => {
    const wall: Wall = [from[0], from[1], to[0], to[1], soft];
    if (Math.hypot(to[0] - from[0], to[1] - from[1]) < 0.05) return;
    for (let i = Math.floor((Math.min(from[0], to[0]) - 4) / BLOCK); i <= (Math.max(from[0], to[0]) + 4) / BLOCK; i++)
      for (let j = Math.floor((Math.min(from[1], to[1]) - 4) / BLOCK); j <= (Math.max(from[1], to[1]) + 4) / BLOCK; j++) {
        const key = block(i, j);
        if (!blocks.has(key)) blocks.set(key, []);
        blocks.get(key)!.push(wall);
      }
  };
  for (const { kind, line } of head.walls) line.slice(1).forEach((to, i) => solid(line[i], to, kind === "tires"));
  for (const { line } of head.buildings) line.forEach((to, i) => solid(line[(i || line.length) - 1], to));
  const none: Wall[] = [];

  return {
    ...head,
    wet: false,
    n, x, z, tx, tz, left, right, line, near: { ...head.near, height: near }, far: { ...head.far, height: far }, kind,
    groove: part("groove") as Uint8Array,
    sun: part("sun") as Uint8Array,
    sky: part("sky") as Uint8Array,
    hills: part("hills") as Uint8Array,
    plants: part("plants") as Int16Array,
    at, locate, edge, land, height, roadHeight, curbAt, curbHeight, kindAt, ground,
    walls: head.walls,
    wallsNear: (px: number, pz: number) => blocks.get(block(Math.floor(px / BLOCK), Math.floor(pz / BLOCK))) ?? none,
    /** A place so far round the lap and so far left of its middle, and the heading of the road there. */
    place(along: number, off = 0) {
      const s = ((((along / head.step) % n) + n) % n), i = Math.floor(s) % n, j = at(i + 1), t = s - Math.floor(s);
      const [mx, mz] = [tx[i] + (tx[j] - tx[i]) * t, tz[i] + (tz[j] - tz[i]) * t], size = Math.hypot(mx, mz);
      return { x: x[i] + (x[j] - x[i]) * t + (mz / size) * off, z: z[i] + (z[j] - z[i]) * t - (mx / size) * off, yaw: Math.atan2(-mx, -mz) };
    },
  };
}
export type Circuit = ReturnType<typeof readCircuit>;

const SLIPPERY = new Map<Surface, Surface>(
  Object.entries({ curb: 0.72, paint: 0.7, paved: 0.95, dirt: 0.85, gravel: 1, grass: 0.72 }).map(([name, share]) => {
    const dry = SURFACES[name as keyof typeof SURFACES];
    return [dry, { ...dry, grip: dry.grip * share, wet: true }];
  }),
);
SLIPPERY.set(TRACK, { ...TRACK, wet: true });
/** The same circuit in the rain. What the water takes of the grip depends on the tires, and painted ground is the worst. */
export const soaked = (circuit: Circuit): Circuit => ({
  ...circuit,
  wet: true,
  ground: (x, z, to) => {
    circuit.ground(x, z, to);
    to.surface = SLIPPERY.get(to.surface) ?? to.surface;
  },
});
export { CURB, VERGE };
