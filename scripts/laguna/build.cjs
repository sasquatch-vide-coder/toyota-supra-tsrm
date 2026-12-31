// Builds the circuit's files in website/public/drag/laguna. See README.md.
const fs = require("fs"), path = require("path"), zlib = require("zlib");
const { sharp, map, heights, photographs } = require("./sources.cjs");
const { lap: survey, straighten, smooth, wrap, LANES, PIXEL, WIDE } = require("./lap.cjs");
const { cover, SIZE, HALF, KIND } = require("./cover.cjs");
const { NEAR, FAR, grid, flatten, standing, light, hillLight } = require("./relief.cjs");
const { scenery } = require("./scenery.cjs");
const { racingLine } = require("./line.cjs");
const OUT = path.join(__dirname, "../../website/public/drag/laguna");

/** Numbers as differences from the one before, which pack far better. */
const packed = (values, base, unit) => {
  const out = new Int16Array(values.length);
  let last = 0;
  values.forEach((v, i) => {
    const now = Math.max(-32768, Math.min(32767, Math.round((v - base) / unit)));
    out[i] = now - last; // wraps round, and so does the sum
    last = now;
  });
  return out;
};
const linear = (v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
const display = (v) => (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055);
/** From a hazy photograph taken at noon to the colour of the ground itself, as the game's light wants it. */
function albedo(rgb) {
  const [r, g, b] = rgb.map((v, i) => Math.max(0, linear(v / 255) - [0.012, 0.018, 0.026][i])); // the air in between
  const grey = 0.3 * r + 0.59 * g + 0.11 * b;
  return [r * 1.16, g * 1.0, b * 0.86].map((v) => Math.max(0, Math.min(255, Math.round(255 * display(Math.max(0, grey + (v - grey) * 1.28) * 1.02)))));
}

(async () => {
  const time = (what) => console.log(((Date.now() - began) / 1000).toFixed(1).padStart(6), what);
  const began = Date.now();
  fs.mkdirSync(OUT, { recursive: true });
  const [world, ground, photo] = [map(), heights(), await photographs()];
  const lap = survey(photo.near);
  time(`lap of ${lap.total.toFixed(0)} m`);
  const place = scenery(world);
  const { kind, plants } = cover(photo.near, lap, world);
  time(`${plants.length} trees and bushes`);
  const near = grid(NEAR, ground.near, 1), far = grid(FAR, ground.far, 9);
  time(`${flatten(near, place.walls, lap)} places by the walls made even`);
  const { sun, sky } = light(near, far, standing(plants, place.buildings));
  time("light");
  const line = racingLine(lap, place.curbs);
  time("line");

  // The worn-in look of the road, from edge to edge: darker where rubber lies.
  const { data } = straighten(lap.middle.flatMap((p, i) => [p, p.map((v, k) => (v + lap.middle[wrap(i + 1, lap.n)][k]) / 2)]), photo.near);
  const worn = new Float32Array(lap.n * LANES);
  for (let i = 0; i < lap.n; i++)
    for (let k = 0; k < LANES; k++) {
      const off = -lap.right[i] + 0.5 + ((lap.left[i] + lap.right[i] - 1) * k) / (LANES - 1);
      const x = Math.round(WIDE / 2 - off / PIXEL - 0.5);
      let sum = 0;
      for (let row = 0; row < 4; row++) for (const s of [-1, 0, 1]) { const at = ((i * 4 + row) * WIDE + x + s) * 3; sum += data[at] + data[at + 1] + data[at + 2]; }
      worn[i * LANES + k] = sum / 36;
    }
  // Along the road it changes slowly; bridges and their shadows are left out.
  const columns = Array.from({ length: LANES }, (_, k) => {
    const row = Array.from({ length: lap.n }, (_, i) => worn[i * LANES + k]);
    return smooth(row.map((v, i) => { const round = []; for (let d = -9; d <= 9; d++) round.push(row[wrap(i + d, lap.n)]); return round.sort((a, b) => a - b)[9]; }), 2);
  });
  const level = smooth(Array.from({ length: lap.n }, (_, i) => columns.reduce((sum, c) => sum + c[i], 0) / LANES), 25);
  const groove = new Uint8Array(lap.n * LANES);
  for (let i = 0; i < lap.n; i++) for (let k = 0; k < LANES; k++) groove[i * LANES + k] = Math.max(0, Math.min(255, 128 + (columns[k][i] - level[i]) * 4));

  // ---------------------------------------------------------------- one file with all numbers
  const parts = {}, chunks = [];
  let size = 0;
  const add = (name, array) => {
    parts[name] = [array.constructor.name, size, array.length];
    const bytes = Buffer.from(array.buffer, array.byteOffset, array.byteLength), pad = Buffer.alloc((8 - (bytes.length % 8)) % 8);
    chunks.push(bytes, pad);
    size += bytes.length + pad.length;
  };
  const cm = (values) => Int32Array.from(values, (v) => Math.round(v * 1000));
  add("x", cm(lap.middle.map((p) => p[0])));
  add("z", cm(lap.middle.map((p) => p[1])));
  for (const key of ["left", "right", "a", "b", "c"]) add(key, cm(lap[key]));
  add("line", cm(line));
  add("groove", groove);
  add("near", packed(near, 290, 0.005));
  add("far", packed(far, 300, 0.02));
  add("kind", kind);
  add("sun", sun);
  add("sky", sky);
  add("hills", hillLight(far));
  // Those further away first, so that a slower computer can leave some out from the front.
  const shown = plants.filter(({ x, z }) => Math.hypot(x, z) < 1010);
  add("plants", Int16Array.from(shown.flatMap(({ x, z, r }) => [x * 20, z * 20, r * 100].map(Math.round))));
  const head = Buffer.from(JSON.stringify({ parts, step: lap.step, total: lap.total, lanes: LANES, near: { ...NEAR, base: 290, unit: 0.005 }, far: { ...FAR, base: 300, unit: 0.02 }, kinds: KIND, ...place }));
  const count = Buffer.alloc(8);
  count.writeUInt32LE(head.length, 0);
  const all = Buffer.concat([count, head, Buffer.alloc((8 - (head.length % 8)) % 8), ...chunks]);
  fs.writeFileSync(path.join(OUT, "circuit.bin"), zlib.gzipSync(all, { level: 9 }));
  time(`circuit.bin ${(fs.statSync(path.join(OUT, "circuit.bin")).size / 1e6).toFixed(2)} MB`);

  if (process.argv[2] === "numbers") return; // the pictures stay as they are

  // ---------------------------------------------------------------- the ground's colour from above, rows of x and columns of z
  const picture = async (name, pixels, wide, from, quality) => {
    const out = Buffer.alloc(pixels * pixels * 3);
    for (let y = 0; y < pixels; y++)
      for (let x = 0; x < pixels; x++) out.set(albedo(from(((y + 0.5) / pixels - 0.5) * wide, ((x + 0.5) / pixels - 0.5) * wide)), (y * pixels + x) * 3);
    await sharp(out, { raw: { width: pixels, height: pixels, channels: 3 } }).webp({ quality, effort: 5 }).toFile(path.join(OUT, name));
    time(`${name} ${(fs.statSync(path.join(OUT, name)).size / 1e6).toFixed(2)} MB`);
  };
  await Promise.all([picture("ground.webp", 4096, SIZE, photo.near, 74), picture("hills.webp", 2048, FAR.cells * FAR.step, photo.wide, 60)]);
})();
