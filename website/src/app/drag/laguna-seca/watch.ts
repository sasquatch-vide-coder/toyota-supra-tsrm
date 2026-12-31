import type { Seat } from "../raceway";
import type { Circuit, Point } from "./circuit";

// Where people, tents and campers may be at the circuit: only where a wall stands between them and the cars.

const PI = Math.PI;
const REACH = 90; // m, how far from the road a car may still get to

export function watch(circuit: Circuit) {
  const { kinds } = circuit;
  type Piece = [ax: number, az: number, bx: number, bz: number, tires: boolean];
  const pieces = circuit.walls.flatMap(({ kind, line }) => line.slice(1).map((to, i): Piece => [...line[i], ...to, kind === "tires"]));
  /** How far along the way from one place to another a wall is met, from 0 to 1, or nothing. */
  const met = (x: number, z: number, tx: number, tz: number, [ax, az, bx, bz]: Piece) => {
    const [dx, dz, ex, ez] = [tx - x, tz - z, bx - ax, bz - az];
    const area = dx * ez - dz * ex;
    if (!area) return;
    const t = ((ax - x) * ez - (az - z) * ex) / area, u = ((ax - x) * dz - (az - z) * dx) / area;
    return t >= 0 && t <= 1 && u >= 0 && u <= 1 ? t : undefined;
  };
  const gap = (x: number, z: number, [ax, az, bx, bz]: Piece) => {
    const [dx, dz] = [bx - ax, bz - az];
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
    return Math.hypot(ax + dx * t - x, az + dz * t - z);
  };
  // The walls that anything within reach of a place could meet, noted for each square of the land once it is asked for.
  const BLOCK = 32;
  const about = new Map<number, Piece[]>();
  const near = (x: number, z: number) => {
    const [i, j] = [Math.floor(x / BLOCK), Math.floor(z / BLOCK)];
    const key = i * 4096 + j, known = about.get(key);
    if (known) return known;
    const found = pieces.filter((piece) => gap((i + 0.5) * BLOCK, (j + 0.5) * BLOCK, piece) < REACH + BLOCK * 0.71);
    about.set(key, found);
    return found;
  };
  // What grows, by squares of 16 m: the widest brush reaches into the next one at most.
  const SQUARE = 16;
  const growth = new Map<number, number[]>();
  const square = (x: number, z: number) => Math.floor(x / SQUARE) * 4096 + Math.floor(z / SQUARE);
  for (let i = 0; i < circuit.plants.length; i += 3) {
    const key = square(circuit.plants[i] / 20, circuit.plants[i + 1] / 20);
    if (growth.has(key)) growth.get(key)!.push(i);
    else growth.set(key, [i]);
  }

  let last = pieces[0];
  /** Whether a wall stands between a place and all of the road from which a car could come straight at it. */
  function sheltered(x: number, z: number) {
    const walls = near(x, z);
    for (let i = 0; i < circuit.n; i += 2) {
      const rx = circuit.x[i], rz = circuit.z[i];
      if ((rx - x) ** 2 + (rz - z) ** 2 > REACH * REACH) continue;
      // Most often it is the same wall as for the last piece of road.
      if (met(rx, rz, x, z, last) !== undefined) continue;
      const wall = walls.find((piece) => met(rx, rz, x, z, piece) !== undefined);
      if (!wall) return false;
      last = wall;
    }
    return true;
  }

  /** The first wall beside the road: how far out its far side is, and what it is. */
  function wallAt(along: number, side: number) {
    const from = circuit.place(along), to = circuit.place(along, side * REACH);
    const all: { near: number; far: number; tires: boolean }[] = [];
    for (const piece of near(from.x, from.z)) {
      const t = met(from.x, from.z, to.x, to.z, piece);
      if (t !== undefined) all.push({ near: t * REACH, far: t * REACH, tires: piece[4] });
    }
    all.sort((a, b) => a.near - b.near);
    const first = all[0];
    // Tires stand in front of concrete, and have two sides themselves.
    for (const { near, tires } of all) if (near - first.far < 3) [first.far, first.tires] = [near, tires];
    return first;
  }

  const inside = (x: number, z: number, line: Point[]) =>
    line.reduce((odd, [bx, bz], i) => {
      const [ax, az] = line[(i || line.length) - 1];
      return az > z !== bz > z && x < ax + ((z - az) / (bz - az)) * (bx - ax) ? !odd : odd;
    }, false);
  /** Whether something so wide can be there: on grass or asphalt, level enough, and in nothing's way. */
  function fits(x: number, z: number, room = 0.4, steep = 0.55) {
    const corners = [[0, 0], [room, room], [room, -room], [-room, room], [-room, -room]].map(([dx, dz]): Point => [x + dx, z + dz]);
    for (const [px, pz] of corners) if (![kinds.grass, kinds.scrub, kinds.paved].includes(circuit.kindAt(px, pz))) return false;
    const heights = corners.map(([px, pz]) => circuit.land(px, pz));
    if (Math.max(...heights) - Math.min(...heights) > steep * room * 2) return false;
    for (const a of [-SQUARE, 0, SQUARE]) for (const b of [-SQUARE, 0, SQUARE]) for (const i of growth.get(square(x + a, z + b)) ?? []) {
      const r = circuit.plants[i + 2] / 100;
      // Under a tree there is room beside its trunk, in brush there is none.
      if (Math.hypot(circuit.plants[i] / 20 - x, circuit.plants[i + 1] / 20 - z) < room + (r < 1.6 ? r : 0.8)) return false;
    }
    if (circuit.buildings.some(({ line }) => corners.some(([px, pz]) => inside(px, pz, line)) || line.some(([bx, bz]) => Math.hypot(bx - x, bz - z) < room + 1.5))) return false;
    if (near(x, z).some((piece) => gap(x, z, piece) < room + 1)) return false;
    return corners.every(([px, pz]) => sheltered(px, pz));
  }
  return { sheltered, wallAt, fits };
}

const HILLS: [from: number, to: number, side: 1 | -1, many: number, wide: number][] = [
  [40, 330, -1, 170, 16], [380, 600, -1, 260, 20], [760, 900, -1, 90, 14], [1470, 1620, -1, 170, 18], [1850, 2010, -1, 120, 18],
  [2380, 2470, 1, 190, 18], [2430, 2560, -1, 200, 20], [2620, 2800, -1, 170, 18], [2900, 3060, 1, 120, 14], [3130, 3320, -1, 170, 16],
];
const BACK = 3.2; // m behind a tire wall, where the fence for those who watch stands

/** Those who came to watch: people in small groups on the hills, looking at the road, with tents, and fences before them. */
export function gather(circuit: Circuit, { wallAt, fits, sheltered }: ReturnType<typeof watch>, random: () => number) {
  const seats: Seat[] = [], tents: { x: number; z: number; turn: number }[] = [], fences: Point[][] = [];
  for (const [from, to, side, many, wide] of HILLS) {
    const start = (tires: boolean) => (tires ? BACK + 0.9 : 1.6);
    // A fence where there are only tires: on the walls of concrete one stands already.
    let fence: Point[] = [];
    const close = () => {
      if (fence.length > 5) fences.push(fence);
      fence = [];
    };
    for (let s = from; s <= to; s += 2.5) {
      const near = [-5, -2.5, 0, 2.5, 5].map((d) => wallAt(s + d, side));
      const here = near[2];
      const off = near.reduce((sum, wall) => sum + (wall?.far ?? 0), 0) / 5;
      const { x, z } = circuit.place(s, side * (off + BACK));
      const goes = here?.tires && near.every((wall) => wall && Math.abs(wall.far - here.far) < 5) && circuit.kindAt(x, z) !== circuit.kinds.paved && sheltered(x, z);
      const before = fence[fence.length - 1];
      if (!goes || (before && Math.hypot(before[0] - x, before[1] - z) > 9)) close();
      if (goes) fence.push([x, z]);
    }
    close();

    const spot = () => {
      const s = from + random() * (to - from), wall = wallAt(s, side), back = wide * random() ** 1.7;
      if (!wall) return;
      const { x, z, yaw } = circuit.place(s, side * (wall.far + start(wall.tires) + back));
      return { x, z, turn: yaw + (side > 0 ? -PI / 2 : PI / 2) };
    };
    const clear = (x: number, z: number, room: number) =>
      tents.every((tent) => Math.hypot(tent.x - x, tent.z - z) > room + 2.1) && seats.every(({ at }) => Math.hypot(at[0] - x, at[2] - z) > room);
    for (let tries = 0, left = Math.round(many / 24); tries < 120 && left; tries++) {
      const at = spot();
      if (!at || !clear(at.x, at.z, 4) || !fits(at.x, at.z, 1.7, 0.12)) continue;
      tents.push(at);
      left--;
    }
    for (let tries = 0, left = many; tries < many * 3 && left > 0; tries++) {
      const at = spot();
      if (!at) continue;
      const sits = random() < 0.35;
      for (let k = Math.floor(1 + 4 * random() ** 1.6); k > 0 && left; k--) {
        const [x, z] = [at.x + (random() - 0.5) * 2.6, at.z + (random() - 0.5) * 2.6];
        if (!fits(x, z) || !clear(x, z, sits ? 0.85 : 0.6)) continue;
        seats.push({ at: [x, circuit.height(x, z) + (sits ? 0.42 : 0), z], turn: at.turn + (random() - 0.5) * 0.8, sits });
        left--;
      }
    }
  }
  return { seats, tents, fences };
}
