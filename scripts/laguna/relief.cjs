// The lie of the land, and how the evening sun and the sky reach it past hills, trees and buildings.
const { smooth, wrap } = require("./lap.cjs");
const { fill } = require("./cover.cjs");

const NEAR = { cells: 1024, step: 2 }, FAR = { cells: 512, step: 24 };
const SUN = [21, 15.75, -73.5]; // as in website/src/app/drag/light.ts

/** Heights at the corners of the cells, x first and then z, around the middle of the track. */
function grid({ cells, step }, height, reach) {
  const wide = cells + 1, out = new Float32Array(wide * wide), half = (cells * step) / 2;
  const round = [[0, 0, 4], [reach, 0, 2], [-reach, 0, 2], [0, reach, 2], [0, -reach, 2], [reach, reach, 1], [-reach, reach, 1], [reach, -reach, 1], [-reach, -reach, 1]];
  for (let j = 0; j < wide; j++)
    for (let i = 0; i < wide; i++) {
      let sum = 0;
      for (const [dx, dz, w] of round) sum += w * height(i * step - half + dx, j * step - half + dz);
      out[j * wide + i] = sum / 16;
    }
  return out;
}

/** The survey has a wall as a sudden rise of the ground. The land runs on evenly to its foot, and a step past it. */
function flatten(near, walls, { middle, n }) {
  const { cells, step } = NEAR, half = (cells * step) / 2, wide = cells + 1;
  const at = (x, z) => {
    const [px, pz] = [(x + half) / step, (z + half) / step], [i, j] = [Math.floor(px), Math.floor(pz)], [u, v] = [px - i, pz - j], k = j * wide + i;
    return (near[k] * (1 - u) + near[k + 1] * u) * (1 - v) + (near[k + wide] * (1 - u) + near[k + wide + 1] * u) * v;
  };
  const sum = new Map();
  for (const { line } of walls)
    line.slice(1).forEach(([bx, bz], s) => {
      const [ax, az] = line[s], long = Math.hypot(bx - ax, bz - az);
      for (let d = 0; d < long; d += 0.5) {
        const [x, z] = [ax + ((bx - ax) * d) / long, az + ((bz - az) * d) / long];
        let gap = 36, by = -1;
        for (let i = 0; i < n; i++) {
          const far = Math.hypot(middle[i][0] - x, middle[i][1] - z);
          if (far < gap) [gap, by] = [far, i];
        }
        if (by < 0) continue;
        // Towards the road.
        const [nx, nz] = [(middle[by][0] - x) / gap, (middle[by][1] - z) / gap];
        const [foot, before] = [2.8, 4.8].map((out) => at(x + nx * out, z + nz * out));
        const slope = Math.max(-0.12, Math.min(0.12, (foot - before) / 2));
        for (let j = Math.floor((z + half) / step) - 1; j <= (z + half) / step + 2; j++)
          for (let i = Math.floor((x + half) / step) - 1; i <= (x + half) / step + 2; i++) {
            const [dx, dz] = [i * step - half - x, j * step - half - z];
            const out = dx * nx + dz * nz, aside = Math.abs(dx * nz - dz * nx);
            if (aside > 1.5 || out > 2.4 || out < -2.1) continue;
            const k = j * wide + i, w = 1.55 - aside, old = sum.get(k) ?? [0, 0];
            sum.set(k, [old[0] + w * (foot + slope * (2.8 - out)), old[1] + w]);
          }
      }
    });
  for (const [k, [total, w]] of sum) near[k] += Math.max(-1, Math.min(1, total / w - near[k]));
  return sum.size;
}

/** What stands on the ground near the track: how high above it each cell is filled, and how thickly. */
function standing(plants, buildings) {
  const { cells, step } = NEAR, half = (cells * step) / 2;
  const top = new Float32Array(cells * cells), foot = new Float32Array(cells * cells), thick = new Float32Array(cells * cells);
  for (const { x, z, r } of plants) {
    if (r < 1.6) continue;
    const reach = Math.ceil(r / step);
    const [ci, cj] = [(x + half) / step, (z + half) / step];
    for (let j = Math.floor(cj - reach); j <= cj + reach; j++)
      for (let i = Math.floor(ci - reach); i <= ci + reach; i++) {
        if (i < 0 || j < 0 || i >= cells || j >= cells) continue;
        const d = Math.hypot((i + 0.5 - ci) * step, (j + 0.5 - cj) * step) / r;
        if (d > 1) continue;
        const k = j * cells + i, high = r * 1.75 * (0.55 + 0.45 * Math.sqrt(1 - d * d));
        if (high > top[k]) [top[k], foot[k], thick[k]] = [high, r * 0.28, 0.9 * Math.min(1, 1.5 * (1 - d) + 0.35)];
      }
  }
  // The outlines come in cells of a metre.
  for (const { line, high } of buildings) fill(line, (at) => {
    const k = (Math.floor(at / 2048) >> 1) * cells + ((at % 2048) >> 1);
    if (high > top[k] || thick[k] < 1) [top[k], foot[k], thick[k]] = [Math.max(high, top[k]), 0, 1];
  });
  return { top, foot, thick };
}

/** Sun and sky, 0 to 255, for every cell near the track. */
function light(ground, far, { top, foot, thick }) {
  const { cells, step } = NEAR, wide = cells + 1;
  const base = new Float32Array(cells * cells);
  for (let j = 0; j < cells; j++) for (let i = 0; i < cells; i++) base[j * cells + i] = (ground[j * wide + i] + ground[j * wide + i + 1] + ground[(j + 1) * wide + i] + ground[(j + 1) * wide + i + 1]) / 4;
  const flat = Math.hypot(SUN[0], SUN[2]), way = [SUN[0] / flat, SUN[2] / flat], rise = SUN[1] / flat;
  const farAt = (x, z) => {
    const h = (FAR.cells * FAR.step) / 2, px = (x + h) / FAR.step, pz = (z + h) / FAR.step, i = Math.floor(px), j = Math.floor(pz), w = FAR.cells + 1;
    if (i < 0 || j < 0 || i >= FAR.cells || j >= FAR.cells) return -1e3;
    const [u, v] = [px - i, pz - j];
    return (far[j * w + i] * (1 - u) + far[j * w + i + 1] * u) * (1 - v) + (far[(j + 1) * w + i] * (1 - u) + far[(j + 1) * w + i + 1] * u) * v;
  };
  const sun = new Uint8Array(cells * cells), sky = new Uint8Array(cells * cells);
  for (let j = 0; j < cells; j++)
    for (let i = 0; i < cells; i++) {
      const h0 = base[j * cells + i];
      let seen = 1;
      for (let d = 3; d < 2600 && seen > 0.02; d += d < 90 ? 2 : d * 0.05) {
        const [a, b] = [i + (way[0] * d) / step, j + (way[1] * d) / step], ray = h0 + 0.3 + rise * d;
        const [ia, jb] = [Math.round(a), Math.round(b)];
        if (ia < 0 || jb < 0 || ia >= cells || jb >= cells) {
          const over = farAt((i + 0.5) * step - cells + way[0] * d, (j + 0.5) * step - cells + way[1] * d) - ray;
          if (over > 0) seen *= Math.max(0, 1 - over / (0.012 * d + 0.4));
          continue;
        }
        const k = jb * cells + ia, soft = 0.012 * d + 0.25;
        const hill = base[k] - ray;
        if (hill > -soft) seen = Math.min(seen, Math.max(0, 0.5 - hill / soft / 2));
        if (top[k] && ray < base[k] + top[k] && ray > base[k] + foot[k]) seen *= 1 - thick[k] * (thick[k] < 1 ? 0.42 : 1);
      }
      sun[j * cells + i] = Math.round(255 * seen);
      let open = 0;
      const WAYS = 14;
      for (let w = 0; w < WAYS; w++) {
        const turn = ((w + 0.5 * ((i ^ j) & 1)) / WAYS) * 2 * Math.PI, [dx, dz] = [Math.cos(turn), Math.sin(turn)];
        let least = 0;
        for (let d = 1.6; d < 70; d *= 1.45) {
          const [ia, jb] = [Math.round(i + (dx * d) / step), Math.round(j + (dz * d) / step)];
          if (ia < 0 || jb < 0 || ia >= cells || jb >= cells) break;
          const k = jb * cells + ia, up = (base[k] - h0 + top[k] * (thick[k] < 1 ? 0.8 * thick[k] : 1)) / d;
          if (up > least) least = up;
        }
        open += 1 / (1 + least * least);
      }
      // Under a crown it is darker still.
      const own = j * cells + i;
      sky[own] = Math.round(255 * Math.min(1, (open / WAYS) * (thick[own] && thick[own] < 1 ? 1 - 0.55 * thick[own] : 1)));
    }
  return { sun, sky };
}
/** The sun on the hills further out. */
function hillLight(far) {
  const { cells, step } = FAR, wide = cells + 1, out = new Uint8Array(cells * cells);
  const flat = Math.hypot(SUN[0], SUN[2]), way = [SUN[0] / flat, SUN[2] / flat], rise = SUN[1] / flat;
  const at = (a, b) => far[Math.max(0, Math.min(cells, Math.round(b))) * wide + Math.max(0, Math.min(cells, Math.round(a)))];
  for (let j = 0; j < cells; j++)
    for (let i = 0; i < cells; i++) {
      const h = at(i + 0.5, j + 0.5);
      let seen = 1;
      for (let d = step * 1.5; d < 4000 && seen > 0; d += step * (d < 600 ? 0.7 : 2)) {
        const over = at(i + 0.5 + (way[0] * d) / step, j + 0.5 + (way[1] * d) / step) - h - 2 - rise * d;
        if (over > 0) seen = Math.min(seen, Math.max(0, 1 - over / (0.02 * d + 3)));
      }
      out[j * cells + i] = Math.round(255 * seen);
    }
  return out;
}
module.exports = { NEAR, FAR, grid, flatten, standing, light, hillLight, smooth, wrap };
