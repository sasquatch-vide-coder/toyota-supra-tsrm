// What the circuit is made from, all of it public:
//   heights  USGS 3DEP bare-earth elevation, 1 m near the track and 8 m for the hills around (public domain)
//   photos   USGS / USDA NAIP aerial photographs, 30 cm near the track, 1.9 m and 7.6 m further out (public domain)
//   map      OpenStreetMap: the lap, walls, buildings, bridges and roads (© OpenStreetMap contributors, ODbL)
// They live outside the repository, in the folder that LAGUNA_DATA names; README.md says how to fetch them.
const fs = require("fs"), path = require("path");
const sharp = require("../../website/node_modules/sharp");
const DATA = process.env.LAGUNA_DATA;
if (!DATA) throw new Error("Set LAGUNA_DATA to the folder with the maps, heights and photographs");
const file = (name) => path.join(DATA, name);

// The game's own axes: x to the north, y up and z to the east, in metres from the middle of the track.
const EAST = 611500, NORTH = 4049500;
const toGame = ([e, n]) => [n - NORTH, e - EAST];

// ------------------------------------------------------------------ latitude and longitude to metres (UTM zone 10)
const A = 6378137, F = 1 / 298.257222101, K0 = 0.9996, n = F / (2 - F);
const RADIUS = (A / (1 + n)) * (1 + (n * n) / 4 + n ** 4 / 64);
const ALPHA = [n / 2 - (2 / 3) * n * n + (5 / 16) * n ** 3, (13 / 48) * n * n - (3 / 5) * n ** 3, (61 / 240) * n ** 3];
function utm(lat, lon) {
  const [p, l] = [(lat * Math.PI) / 180, ((lon + 123) * Math.PI) / 180];
  const s = Math.sin(p), q = (2 * Math.sqrt(n)) / (1 + n);
  const t = Math.sinh(Math.atanh(s) - q * Math.atanh(q * s));
  const xi = Math.atan2(t, Math.cos(l)), eta = Math.atanh(Math.sin(l) / Math.sqrt(1 + t * t));
  let [e, north] = [eta, xi];
  ALPHA.forEach((c, i) => {
    const j = 2 * (i + 1);
    e += c * Math.cos(j * xi) * Math.sinh(j * eta);
    north += c * Math.sin(j * xi) * Math.cosh(j * eta);
  });
  return [500000 + K0 * RADIUS * e, K0 * RADIUS * north];
}
function degrees(e, north) {
  let [lat, lon] = [36.58, -121.75];
  for (let k = 0; k < 6; k++) {
    const p = utm(lat, lon);
    lat += (north - p[1]) / 110950;
    lon += (e - p[0]) / (111320 * Math.cos((lat * Math.PI) / 180));
  }
  return [lat, lon];
}

// ------------------------------------------------------------------ the map
function map() {
  const text = fs.readFileSync(file("laguna.osm"), "utf8");
  const plain = (s) => s.replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, "&");
  const tagsIn = (s = "") => Object.fromEntries([...s.matchAll(/<tag k="([^"]*)" v="([^"]*)"/g)].map((m) => [m[1], plain(m[2])]));
  const nodes = new Map();
  for (const m of text.matchAll(/<node ([^>]*?)(\/>|>([\s\S]*?)<\/node>)/g)) {
    const get = (key) => (m[1].match(new RegExp(`(?:^| )${key}="([^"]*)"`)) || [])[1];
    nodes.set(get("id"), { at: toGame(utm(+get("lat"), +get("lon"))), tags: tagsIn(m[3]) });
  }
  const ways = [];
  for (const m of text.matchAll(/<way id="(\d+)"[^>]*>([\s\S]*?)<\/way>/g)) {
    const refs = [...m[2].matchAll(/<nd ref="(\d+)"/g)].map((r) => r[1]).filter((r) => nodes.has(r));
    ways.push({ id: m[1], refs, tags: tagsIn(m[2]), line: refs.map((r) => nodes.get(r).at) });
  }
  return { nodes, ways };
}

// ------------------------------------------------------------------ heights
function heights() {
  const load = (name) => new Float32Array(fs.readFileSync(file(name)).buffer.slice(0));
  const grid = (h, w, e0, n1, size) => (x, z) => {
    const px = (z + EAST - e0) / size - 0.5, py = (n1 - x - NORTH) / size - 0.5;
    const i = Math.max(0, Math.min(w - 2, Math.floor(px))), j = Math.max(0, Math.min(w - 2, Math.floor(py)));
    const u = Math.max(0, Math.min(1, px - i)), v = Math.max(0, Math.min(1, py - j));
    const at = (a, b) => h[(j + b) * w + i + a];
    return (at(0, 0) * (1 - u) + at(1, 0) * u) * (1 - v) + (at(0, 1) * (1 - u) + at(1, 1) * u) * v;
  };
  return { near: grid(load("height.f32"), 2400, 610300, 4050600, 1), far: grid(load("hills.f32"), 1750, 604500, 4056500, 8) };
}

// ------------------------------------------------------------------ photographs
const TILE = 300, ACROSS = 1000, FINE = { e: 610800, n: 4048700, tiles: 6 };
/** 30 cm to the pixel, or undefined where there is no square of it. */
async function fine() {
  const wide = FINE.tiles * ACROSS, all = Buffer.alloc(wide * wide * 3);
  for (let a = 0; a < FINE.tiles; a++)
    for (let b = 0; b < FINE.tiles; b++) {
      const square = file(`t/${FINE.e + a * TILE}_${FINE.n + b * TILE}.jpg`);
      if (!fs.existsSync(square)) continue;
      const raw = await sharp(square).removeAlpha().raw().toBuffer();
      for (let y = 0; y < ACROSS; y++) raw.copy(all, (((FINE.tiles - 1 - b) * ACROSS + y) * wide + a * ACROSS) * 3, y * ACROSS * 3, (y + 1) * ACROSS * 3);
    }
  const at = sampler(all, wide, wide, (x, z) => [((z + EAST - FINE.e) * ACROSS) / TILE, wide - ((x + NORTH - FINE.n) * ACROSS) / TILE]);
  return (x, z) => {
    const c = at(x, z);
    return c && c[0] + c[1] + c[2] > 3 ? c : undefined;
  };
}
/** Web map tiles, stitched together: zoom 16 or 14. */
async function tiles(zoom) {
  const { x0, y0 } = JSON.parse(fs.readFileSync(file(`z${zoom}.json`)));
  const { data, info } = await sharp(file(`z${zoom}.png`)).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const place = (x, z) => {
    const [lat, lon] = degrees(z + EAST, x + NORTH);
    return [((lon + 180) / 360) * 2 ** zoom * 256 - x0 * 256, ((1 - Math.asinh(Math.tan((lat * Math.PI) / 180)) / Math.PI) / 2) * 2 ** zoom * 256 - y0 * 256];
  };
  // Straight enough over a few kilometres to work it out once.
  const [o, north, east] = [place(0, 0), place(1000, 0), place(0, 1000)];
  return sampler(data, info.width, info.height, (x, z) => [0, 1].map((i) => o[i] + ((north[i] - o[i]) * x + (east[i] - o[i]) * z) / 1000));
}
function sampler(data, w, h, place) {
  return (x, z) => {
    const [px, py] = place(x, z).map((v) => v - 0.5);
    const i = Math.floor(px), j = Math.floor(py);
    if (i < 0 || j < 0 || i > w - 2 || j > h - 2) return undefined;
    const [u, v] = [px - i, py - j], at = (j * w + i) * 3, below = at + w * 3;
    return [0, 1, 2].map((k) => (data[at + k] * (1 - u) + data[at + 3 + k] * u) * (1 - v) + (data[below + k] * (1 - u) + data[below + 3 + k] * u) * v);
  };
}

/** Every photograph as one, the sharpest there is of each place, all in the tones of the sharpest set. */
async function photographs() {
  const [best, near, far] = await Promise.all([fine(), tiles(16), tiles(14)]);
  const matched = (other) => {
    const pairs = [];
    for (let x = -780; x < 780; x += 11) for (let z = -690; z < 480; z += 11) {
      const [a, b] = [best(x, z), other(x, z)];
      if (a && b) pairs.push([a, b]);
    }
    const tone = [0, 1, 2].map((k) => {
      const [a, b] = [0, 1].map((side) => {
        const mean = pairs.reduce((sum, p) => sum + p[side][k], 0) / pairs.length;
        return [mean, Math.sqrt(pairs.reduce((sum, p) => sum + (p[side][k] - mean) ** 2, 0) / pairs.length)];
      });
      return (v) => Math.max(0, Math.min(255, ((v - b[0]) * a[1]) / b[1] + a[0]));
    });
    return (x, z) => other(x, z)?.map((v, k) => tone[k](v));
  };
  const [closer, wide] = [matched(near), matched(far)];
  return { near: (x, z) => best(x, z) ?? closer(x, z) ?? wide(x, z) ?? [110, 105, 85], wide: (x, z) => wide(x, z) ?? [110, 105, 85] };
}

module.exports = { sharp, file, map, heights, photographs, toGame };
