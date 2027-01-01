import { Vector3 } from "three";
import type { Site } from "../reel";
import type { Circuit } from "./circuit";

const APART = 205; // m from one camera to the next, about
const [BEFORE, AFTER] = [125, 105]; // m of the track that each should see
const FENCE = 3.7; // m, the highest along the track
const HOUSE = 9;

/** Stands cameras round the lap, each where neither hills, trees, fences nor houses hide the cars. */
export function cameras(circuit: Circuit): Site {
  const { total, plants, height } = circuit;
  // Trees by where they stand, in squares.
  const BLOCK = 16, trees = new Map<string, [number, number, number][]>();
  for (let i = 0; i < plants.length; i += 3) {
    const [x, z, r] = [plants[i] / 20, plants[i + 1] / 20, plants[i + 2] / 100];
    if (r < 1) continue;
    for (let a = Math.floor((x - r) / BLOCK); a <= (x + r) / BLOCK; a++)
      for (let b = Math.floor((z - r) / BLOCK); b <= (z + r) / BLOCK; b++) {
        const key = `${a},${b}`;
        if (!trees.has(key)) trees.set(key, []);
        trees.get(key)!.push([x, z, r]);
      }
  }
  const solid = [
    ...circuit.walls.map(({ line }) => ({ line, high: FENCE, closed: false })),
    ...circuit.buildings.map(({ line }) => ({ line, high: HOUSE, closed: true })),
  ].flatMap(({ line, high, closed }) => line.slice(closed ? 0 : 1).map((to, i) => ({ high, from: closed ? line[(i || line.length) - 1] : line[i], to })));

  const signs = solid.length;
  // The boards before the corners stand just outside the white line, on the outside of the bend.
  const heading = (along: number) => circuit.place(along).yaw;
  const sign = (along: number, side: number, more: number, high: number) => {
    const { x, z } = circuit.place(along);
    const { station, share } = circuit.locate(x, z)!;
    const out = circuit.edge(side, station, share) + more;
    const [a, b] = [circuit.place(along, side * (out - 1.6)), circuit.place(along, side * (out + 1.6))];
    solid.push({ high, from: [a.x, a.z], to: [b.x, b.z] });
  };
  for (const [corner, from] of circuit.braking) {
    const turnIn = circuit.corners.find(([no]) => parseInt(no) === corner)![2];
    const side = Math.sin(heading(turnIn + 60) - heading(turnIn)) > 0 ? -1 : 1;
    for (let i = 0; i < 3; i++) sign(from + ((turnIn - from) * i) / 3, side, 3, 2.1);
  }
  for (const [, , from, apex] of circuit.corners) sign(from + (apex - from) * 0.35, Math.sin(heading(apex + 30) - heading(apex - 30)) > 0 ? -1 : 1, 6, 2.9);

  /** Whether a car at a place can be seen from a camera. */
  function sees(camera: Vector3, x: number, y: number, z: number, near: typeof solid) {
    const [dx, dy, dz] = [x - camera.x, y - camera.y, z - camera.z], far = Math.hypot(dx, dz);
    for (let s = 3; s < far - 2; s += 4) {
      const t = s / far, [px, py, pz] = [camera.x + dx * t, camera.y + dy * t, camera.z + dz * t];
      const floor = height(px, pz);
      if (py < floor + 0.25) return false;
      for (const [tx, tz, r] of trees.get(`${Math.floor(px / BLOCK)},${Math.floor(pz / BLOCK)}`) ?? []) if (Math.hypot(tx - px, tz - pz) < r && py < floor + r * 2.6) return false;
    }
    for (const { from, to, high } of near) {
      const [ex, ez] = [to[0] - from[0], to[1] - from[1]], [fx, fz] = [from[0] - camera.x, from[1] - camera.z];
      const cross = dx * ez - dz * ex;
      if (Math.abs(cross) < 1e-9) continue;
      const [t, u] = [(fx * ez - fz * ex) / cross, (fx * dz - fz * dx) / cross];
      if (t > 0 && t < 1 && u >= 0 && u <= 1 && camera.y + dy * t < height(camera.x + dx * t, camera.z + dz * t) + high) return false;
    }
    return true;
  }

  const count = Math.round(total / APART);
  const spots: Vector3[] = [],
    places: number[] = [];
  const camera = new Vector3();
  for (let i = 0; i < count; i++) {
    const middle = (i * total) / count;
    let most = -Infinity, best = new Vector3(), at = middle;
    for (const along of [middle - 30, middle, middle + 30])
      for (const side of [-1, 1])
        for (const out of [2.5, 5, 9, 14]) {
          const { station, share } = circuit.locate(circuit.place(along).x, circuit.place(along).z)!;
          const { x, z } = circuit.place(along, side * (circuit.edge(side, station, share) + out));
          // Nor does a camera stand right at a board, which would fill half the picture.
          if (solid.slice(signs).some(({ from, to }) => Math.hypot((from[0] + to[0]) / 2 - x, (from[1] + to[1]) / 2 - z) < 9)) continue;
          const near = solid.filter(({ from, to }) => Math.min(Math.hypot(from[0] - x, from[1] - z), Math.hypot(to[0] - x, to[1] - z)) < 190);
          for (const up of [1.5, 3.4, 5.6]) {
            camera.set(x, height(x, z) + up, z);
            let seen = 0;
            for (let s = -BEFORE; s <= AFTER; s += 15) {
              const car = circuit.place(along + s);
              if (sees(camera, car.x, height(car.x, car.z) + 0.8, car.z, near)) seen += 1;
              else if (Math.abs(s) < 40) seen -= 3;
            }
            // From low down and close by a car looks fastest.
            const good = seen - up * 0.35 - Math.abs(out - 5) * 0.12 + ((i * 7 + (side > 0 ? 3 : 0)) % 5) * 0.12;
            if (good > most) [most, best, at] = [good, camera.clone(), along];
          }
        }
    spots.push(best);
    places.push(at);
  }
  const gap = (along: number, i: number) => {
    const d = along - places[i];
    return d - Math.round(d / total) * total;
  };
  return {
    spots,
    height,
    best(x, z, now) {
      const along = circuit.locate(x, z)?.along;
      if (along === undefined && now >= 0) return now;
      const here = along ?? 0;
      let best = 0;
      // A car is watched a little longer coming than going.
      const from = (i: number) => Math.abs(gap(here, i) + 12);
      for (let i = 1; i < count; i++) if (from(i) < from(best)) best = i;
      return now >= 0 && from(now) < from(best) + 14 ? now : best;
    },
  };
}
