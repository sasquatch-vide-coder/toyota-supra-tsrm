// What lies on the ground, read from the photographs: grass, bare earth, gravel and paving, and every tree and bush.
const SIZE = 2048, HALF = SIZE / 2; // the ground near the track, a metre to the cell, first x (north) then z (east)
const KIND = { grass: 0, dirt: 1, gravel: 2, paved: 3, scrub: 4, water: 5 };

/** Average over a square of so many cells to each side. */
function blur(field, reach, size = SIZE) {
  const pass = (from) => {
    const to = new Float32Array(from.length);
    for (let j = 0; j < size; j++) {
      let sum = 0;
      const at = (i) => from[j * size + Math.max(0, Math.min(size - 1, i))];
      for (let i = -reach; i <= reach; i++) sum += at(i);
      for (let i = 0; i < size; i++) {
        to[i * size + j] = sum / (2 * reach + 1); // turned over, so that two passes do both ways
        sum += at(i + reach + 1) - at(i - reach);
      }
    }
    return to;
  };
  return pass(pass(field));
}
const inside = (polygon, x, z) => {
  let within = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const [ax, az] = polygon[i], [bx, bz] = polygon[j];
    if (az > z !== bz > z && x < ((bx - ax) * (z - az)) / (bz - az) + ax) within = !within;
  }
  return within;
};
/** Calls back for every cell inside a polygon. */
function fill(polygon, each, grow = 0) {
  const xs = polygon.map((p) => p[0]), zs = polygon.map((p) => p[1]);
  for (let j = Math.max(0, Math.floor(Math.min(...zs) - grow + HALF)); j <= Math.min(SIZE - 1, Math.max(...zs) + grow + HALF); j++)
    for (let i = Math.max(0, Math.floor(Math.min(...xs) - grow + HALF)); i <= Math.min(SIZE - 1, Math.max(...xs) + grow + HALF); i++) {
      const [x, z] = [i + 0.5 - HALF, j + 0.5 - HALF];
      if (inside(polygon, x, z) || (grow && polygon.some(([ax, az], k) => {
        const [bx, bz] = polygon[(k + 1) % polygon.length], l = (bx - ax) ** 2 + (bz - az) ** 2;
        const t = l ? Math.max(0, Math.min(1, ((x - ax) * (bx - ax) + (z - az) * (bz - az)) / l)) : 0;
        return Math.hypot(x - ax - t * (bx - ax), z - az - t * (bz - az)) < grow;
      }))) each(j * SIZE + i);
    }
}

/**
 * The road's own paving fills whole cells and so would stick out past its edge like the teeth of a saw. Up to there, and a
 * little way under the road, the ground is what lies next to it.
 */
function beside(kind, { middle, course, left, right }) {
  const n = middle.length, wrap = (i) => (i + n) % n;
  const most = (votes) => votes.indexOf(Math.max(...votes));
  const [LEFT, RIGHT] = [1, -1].map((side) => {
    const next = middle.map(([x, z], i) => {
      const votes = [0, 0, 0, 0, 0, 0], { lx, lz } = course[i];
      for (let out = 1.8; out < 4.4; out += 0.4) {
        const off = side * ((side > 0 ? left : right)[i] + out);
        votes[kind[Math.floor(z + lz * off + HALF) * SIZE + Math.floor(x + lx * off + HALF)]]++;
      }
      return votes;
    });
    // No shorter than some 20 m of the same.
    const seen = next.map((_, i) => most(next[i].map((_, k) => { let sum = 0; for (let d = -4; d <= 4; d++) sum += next[wrap(i + d)][k]; return sum; })));
    return seen.map((_, i) => { const votes = [0, 0, 0, 0, 0, 0]; for (let d = -5; d <= 5; d++) votes[seen[wrap(i + d)]]++; return most(votes); });
  });
  const nearest = new Map();
  middle.forEach(([x, z], s) => {
    const { lx, lz } = course[s], reach = Math.max(left[s], right[s]) + 5;
    for (let j = Math.floor(z + HALF - reach); j <= z + HALF + reach; j++)
      for (let i = Math.floor(x + HALF - reach); i <= x + HALF + reach; i++) {
        const [dx, dz] = [i + 0.5 - HALF - x, j + 0.5 - HALF - z];
        const off = dx * lx + dz * lz, far = Math.hypot(dx, dz), k = j * SIZE + i;
        const out = off > 0 ? off - left[s] : -off - right[s];
        if (far < (nearest.get(k)?.[0] ?? Infinity)) nearest.set(k, [far, out, (off > 0 ? LEFT : RIGHT)[s]]);
      }
  });
  for (const [k, [, out, what]] of nearest) if (out > -4.5 && out < 2.4) kind[k] = what;
}

function cover(photo, lap, { ways }) {
  const count = SIZE * SIZE;
  const [light, warm, green, leaf] = [0, 0, 0, 0].map(() => new Float32Array(count)); // leaf: green and not merely in the shade, which is blue
  for (let j = 0; j < SIZE; j++)
    for (let i = 0; i < SIZE; i++) {
      const [r, g, b] = photo(i + 0.5 - HALF, j + 0.5 - HALF);
      const at = j * SIZE + i;
      light[at] = (r + g + b) / 3;
      warm[at] = r - b;
      green[at] = g - r;
      leaf[at] = Math.max(0, Math.min(1, (g - r - 2) / 7)) * Math.max(0, Math.min(1, (g - b - 1) / 5));
    }
  // How far every cell is from the edge of the road, up to 60 m.
  const away = new Float32Array(count).fill(99);
  lap.middle.forEach(([x, z], n) => {
    for (let j = Math.floor(z + HALF - 70); j < z + HALF + 70; j++)
      for (let i = Math.floor(x + HALF - 70); i < x + HALF + 70; i++) {
        if (i < 0 || j < 0 || i >= SIZE || j >= SIZE) continue;
        const [dx, dz] = [i + 0.5 - HALF - x, j + 0.5 - HALF - z];
        const side = dx * lap.course[n].lx + dz * lap.course[n].lz > 0 ? lap.left[n] : lap.right[n];
        const d = Math.hypot(dx, dz) - side;
        if (d < away[j * SIZE + i]) away[j * SIZE + i] = d;
      }
  });
  const [l2, w2, g2] = [light, warm, green].map((f) => blur(f, 1));
  const kind = new Uint8Array(count);
  for (let k = 0; k < count; k++) {
    const [l, w, g] = [l2[k], w2[k], g2[k]];
    kind[k] = w < 9 && l > 118 ? KIND.paved : l > 146 && w > 12 ? KIND.dirt : away[k] < 60 && l > 122 && w < 20 && g > -3 ? KIND.gravel : l < 118 && g > -4 ? KIND.scrub : KIND.grass;
  }
  // The odd cell goes along with those round it.
  for (let pass = 0; pass < 2; pass++) {
    const was = kind.slice();
    for (let j = 2; j < SIZE - 2; j++)
      for (let i = 2; i < SIZE - 2; i++) {
        const votes = [0, 0, 0, 0, 0, 0];
        for (let b = -2; b <= 2; b++) for (let a = -2; a <= 2; a++) votes[was[(j + b) * SIZE + i + a]]++;
        kind[j * SIZE + i] = votes.indexOf(Math.max(...votes));
      }
  }
  beside(kind, lap);
  const outlines = ways.filter(({ tags, line }) => line.length > 3 && (tags.building || tags.natural === "water"));
  const built = new Uint8Array(count);
  for (const { tags, line } of outlines)
    if (tags.building) fill(line, (k) => { built[k] = 1; kind[k] = KIND.paved; }, 2);
    else fill(line, (k) => void (kind[k] = KIND.water));

  // Tire walls are dark as well, but no trees.
  for (const { tags, line } of ways) if (tags.barrier === "wall") line.slice(1).forEach((b, i) => fill([line[i], b], (k) => { built[k] = 1; kind[k] = KIND.dirt; }, 2.5));

  // ---------------------------------------------------------------- crowns: dark, green and round, the widest first
  const dark = new Float32Array(count);
  for (let k = 0; k < count; k++) dark[k] = Math.max(0, Math.min(1, (104 - light[k]) / 22)) * leaf[k];
  const taken = new Float32Array(count); // how far the nearest crown so far reaches
  const plants = [];
  let state = 99;
  const random = () => (state = (state * 16807) % 2147483647) / 2147483647;
  for (const r of [6.6, 5.4, 4.3, 3.4, 2.6, 1.9]) {
    const full = blur(blur(dark, Math.max(1, Math.round(r * 0.45))), Math.max(1, Math.round(r * 0.35)));
    const spots = [];
    for (let j = 8; j < SIZE - 8; j++)
      for (let i = 8; i < SIZE - 8; i++) {
        const k = j * SIZE + i, v = full[k];
        if (v < (r > 3 ? 0.6 : 0.55) || taken[k] || built[k] || away[k] < 5 || kind[k] === KIND.water) continue;
        if (v < full[k - 1] || v < full[k + 1] || v < full[k - SIZE] || v < full[k + SIZE]) continue;
        spots.push([v, i, j]);
      }
    // In a wood the whole canopy is dark, so there is hardly a peak in it: fill it up as well.
    for (let n = 0; n < 160000; n++) {
      const [i, j] = [8 + Math.floor(random() * (SIZE - 16)), 8 + Math.floor(random() * (SIZE - 16))];
      const k = j * SIZE + i;
      if (full[k] > 0.72 && !taken[k] && !built[k] && away[k] > 5 && kind[k] !== KIND.water) spots.push([full[k] - 0.3, i, j]);
    }
    spots.sort((a, b) => b[0] - a[0]);
    for (const [, i, j] of spots) {
      if (taken[j * SIZE + i]) continue;
      const wide = r * (0.9 + 0.22 * random());
      plants.push({ x: i + 0.5 - HALF, z: j + 0.5 - HALF, r: wide });
      const clear = Math.ceil(r * 1.3);
      for (let b = -clear; b <= clear; b++) for (let a = -clear; a <= clear; a++) if (a * a + b * b < clear * clear && i + a >= 0 && i + a < SIZE && j + b >= 0 && j + b < SIZE) taken[(j + b) * SIZE + i + a] = 1;
    }
  }
  // Brush: low, and too much of it to tell apart.
  const leafy = blur(leaf, 1);
  for (let n = 0; n < 420000; n++) {
    const [i, j] = [4 + Math.floor(random() * (SIZE - 8)), 4 + Math.floor(random() * (SIZE - 8))];
    const k = j * SIZE + i;
    if (kind[k] !== KIND.scrub || taken[k] || built[k] || away[k] < 6 || leafy[k] < 0.2 || random() > 0.35) continue;
    plants.push({ x: i + random() - HALF, z: j + random() - HALF, r: 0.7 + 0.8 * random() });
    for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) taken[(j + b) * SIZE + i + a] = 1;
  }
  return { kind, away, plants, light };
}
module.exports = { cover, KIND, SIZE, HALF, blur, inside, fill };
