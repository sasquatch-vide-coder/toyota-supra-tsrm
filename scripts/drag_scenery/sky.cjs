// Composes the sunset over the strip from two CC0 photographs: the clouds of one above the mountains of the other.
// node sky.cjs <clouds.jpg> <mountains.jpg> <output.webp>
//
// The picture runs all the way round, with the strip's far end in the middle. Up and down it covers BOTTOM to 90
// degrees, closer together near the horizon, where the eye is. Alpha tells the mountains (half) from the sky (full).
const path = require("path");
const sharp = require(path.join(__dirname, "../../website/node_modules/sharp"));
const [, , clouds, mountains, out] = process.argv;

const [W, H, BOTTOM, BEND] = [8192, 1280, -5, 1.7]; // repeated in website/src/app/drag/sky.ts
// Places where the clouds look like a hole or a tear in the picture: turn, up, half width and height in degrees, and how
// far beside them the clouds are that cover them.
const COVERS = [[-154, 9.8, 11, 4.6, 21], [29.6, 11, 10, 5, 13], [-50.5, 7.6, 10, 6.5, 14]];
const SUN = { turn: 15.95, up: 11.6 }; // degrees, as in website/src/app/drag/light.ts
const linear = Float32Array.from({ length: 256 }, (_, i) => (i / 255 <= 0.04045 ? i / 255 / 12.92 : ((i / 255 + 0.055) / 1.055) ** 2.4));
const encode = (v) => (v <= 0.0031308 ? v * 12.92 : 1.055 * Math.min(1, v) ** (1 / 2.4) - 0.055) * 255;
const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const smooth = (v, a, b) => ((v = clamp((v - a) / (b - a))), v * v * (3 - 2 * v));
const mix = (a, b, t) => a + (b - a) * t;

async function photo(file) {
  const { data, info } = await sharp(file, { limitInputPixels: false }).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const { width: w, height: h } = info;
  const cubic = (t) => [((-0.5 * t + 1) * t - 0.5) * t, (1.5 * t - 2.5) * t * t + 1, ((-1.5 * t + 2) * t + 0.5) * t, (0.5 * t - 0.5) * t * t];
  /** Catmull-Rom, in linear light. */
  const at = (u, up, into) => {
    const x = (((u % 1) + 1) % 1) * w - 0.5, y = clamp((0.5 - up / 180) * h - 0.5, 1, h - 3);
    const [ix, iy] = [Math.floor(x), Math.floor(y)];
    const [cx, cy] = [cubic(x - ix), cubic(y - iy)];
    into[0] = into[1] = into[2] = 0;
    for (let j = 0; j < 4; j++) for (let i = 0; i < 4; i++) {
      const p = ((iy + j - 1) * w + ((ix + i - 1 + w) % w)) * 3, k = cx[i] * cy[j];
      for (let c = 0; c < 3; c++) into[c] += linear[data[p + c]] * k;
    }
    for (let c = 0; c < 3; c++) into[c] = Math.max(0, into[c]);
  };
  return { w, h, data, at };
}

// Smooth noise that joins up round the circle.
const cell = (x, y, s) => { let n = Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(s, 2147483647 ^ 0x5bd1e995); n = Math.imul(n ^ (n >>> 13), 1274126177); return ((n ^ (n >>> 16)) >>> 0) / 4294967295; };
const noise = (x, y, wrap, s) => {
  const [ix, iy] = [Math.floor(x), Math.floor(y)];
  let [fx, fy] = [x - ix, y - iy];
  fx = fx * fx * (3 - 2 * fx); fy = fy * fy * (3 - 2 * fy);
  const a = ((ix % wrap) + wrap) % wrap, b = (a + 1) % wrap;
  return mix(mix(cell(a, iy, s), cell(b, iy, s), fx), mix(cell(a, iy + 1, s), cell(b, iy + 1, s), fx), fy) - 0.5;
};
const wisps = (turn, up, s) => { let v = 0, k = 1, f = 720; for (let o = 0; o < 4; o++, f *= 2, k *= 0.55) v += k * noise((turn / 360) * f, (up / 360) * f * 1.7, f, s + o); return v; };

(async () => {
  const [sky, land] = await Promise.all([photo(clouds), photo(mountains)]);
  const turnOf = (x) => ((x + 0.5) / W) * 360 - 180;
  const upOf = (y) => BOTTOM + (90 - BOTTOM) * (1 - (y + 0.5) / H) ** BEND;
  const LAND = { sun: 0.6167 }, SKY = { sun: 0.6006 };
  const uLand = (turn) => LAND.sun + (turn - SUN.turn) / 360, uSky = (turn) => SKY.sun + (turn - SUN.turn) / 360;

  // The skyline: going down each column, where the sky's smooth blue or gold gives way to rock.
  const c = [0, 0, 0], d = [0, 0, 0], e = [0, 0, 0];
  const ridge = new Float32Array(W);
  for (let x = 0; x < W; x++) {
    const u = uLand(turnOf(x));
    let last = -1, found = 1.2;
    for (let up = 13; up > 0.6; up -= 0.044) {
      land.at(u, up, c);
      const light = c[0] * 0.3 + c[1] * 0.55 + c[2] * 0.15;
      if (last > 0 && light < last * 0.74) { found = up; break; }
      if (last < 0) last = light;
      last = mix(last, light, 0.12);
    }
    ridge[x] = found;
  }
  // In the glare of the sun the ridge was read off the photograph by eye. Then drop stray hits.
  const seen = [[4638, 2022], [4700, 2003], [4765, 1984], [4906, 1988], [5000, 1999], [5085, 2004], [5158, 1998], [5240, 1972], [5315, 1944], [5385, 1955]].map(([x, y]) => [(x / 8192 - LAND.sun) * 360 + SUN.turn, (0.5 - y / 4096) * 180]);
  for (let x = 0; x < W; x++) {
    const i = seen.findIndex(([turn]) => turn > turnOf(x));
    if (i > 0) ridge[x] = mix(seen[i - 1][1], seen[i][1], (turnOf(x) - seen[i - 1][0]) / (seen[i][0] - seen[i - 1][0])) + 0.16 * wisps(turnOf(x) * 0.3, 3, 5);
  }
  const line = ridge.map((_, x) => { const few = []; for (let k = -6; k <= 6; k++) few.push(ridge[(x + k + W) % W]); return few.sort((a, b) => a - b)[6]; });

  const out_ = Buffer.alloc(W * H * 4);
  for (let y = 0; y < H; y++) {
    const up = upOf(y);
    for (let x = 0; x < W; x++) {
      const turn = turnOf(x), away = Math.abs(turn - SUN.turn) > 180 ? 360 - Math.abs(turn - SUN.turn) : Math.abs(turn - SUN.turn);
      // Clouds, a few degrees higher than they were, with fine wisps where the photograph runs out of detail.
      const blur = smooth(up, 1, 9);
      const lift = up > 40 ? mix(33, 90, (up - 40) / 50) : up > 11.6 ? mix(4.9, 33, (up - 11.6) / 28.4) : mix(0.7, 4.9, clamp((up - 1) / 10.6));
      const [u, v_] = [turn + 0.28 * blur * wisps(turn, up, 1), lift + 0.2 * blur * wisps(turn, up, 11)];
      sky.at(uSky(u), v_, c);
      sky.at(uSky(turn), Math.min(89, lift + 0.5), d);
      for (const [at, high, wide, tall, beside] of COVERS) {
        const cover = 1 - smooth(Math.hypot((turn - at) / wide, (up - high) / tall), 0.55, 1);
        if (cover <= 0) continue;
        for (const [into, a, b] of [[c, u, v_], [d, turn, lift + 0.5]]) {
          sky.at(uSky(a + beside), b, e);
          for (let i = 0; i < 3; i++) into[i] = mix(into[i], e[i], cover);
        }
      }
      const lum = c[0] * 0.3 + c[1] * 0.59 + c[2] * 0.11, soft = d[0] * 0.3 + d[1] * 0.59 + d[2] * 0.11;
      // Contrast and colour the haze of the day had taken out.
      const toSun = Math.exp(-((away / 62) ** 2)), low = Math.exp(-((up / 21) ** 2));
      const punch = clamp(1 + 1.1 * (lum - soft) / (soft + 0.05), 0.6, 1.5) * (lum / 0.33) ** 0.32;
      const warm = [mix(0.97, 1.42, toSun * low), mix(0.985, 0.96, toSun * low), mix(1.1, 0.58, toSun * low)];
      const blush = 0.42 * low * (1 - toSun) * (0.3 + 0.7 * smooth(away, 90, 180)); // the pink belt opposite the sun
      // The sun itself is drawn by the game, so its picture is only a bright patch of cloud.
      const deep = mix(1.36, 0.45, smooth(lum, 0.42, 0.75));
      const v = c.map((q, i) => Math.max(lum * 0.2, mix(lum, q, deep)) * punch * warm[i] * [1 + blush * 0.42, 1 - blush * 0.05, 1 + blush * 0.03][i] * 0.98);
      // Mountains.
      const top = line[x] + 0.02;
      const rock = 1 - smooth(up, top - 0.035, top + 0.035);
      if (rock > 0) {
        land.at(uLand(turn), Math.min(up, top - 0.1), d);
        const l = d[0] * 0.3 + d[1] * 0.59 + d[2] * 0.11;
        const glare = Math.exp(-((Math.hypot(turn - SUN.turn, (up - 3.5) * 1.1) / 8) ** 2)); // the sun has moved up since
        const plain = l * mix(1, 0.24, glare);
        const rgb = [0, 1, 2].map((i) => mix(mix(l, d[i], 0.86) * (plain / l), [0.2, 0.125, 0.082][i], glare) * [1.04, 0.95, 0.96][i]);
        for (let i = 0; i < 3; i++) v[i] = mix(v[i], rgb[i], rock);
      }
      const p = (y * W + x) * 4;
      for (let i = 0; i < 3; i++) out_[p + i] = clamp(encode(Math.max(0, v[i])) + cell(x, y, i) - 0.5, 0, 255);
      out_[p + 3] = 255 - 127 * rock;
    }
  }
  const image = sharp(out_, { raw: { width: W, height: H, channels: 4 }, limitInputPixels: false });
  await image.clone().webp({ quality: 84, alphaQuality: 90, effort: 5, smartSubsample: true }).toFile(out);
  if (process.env.PEEK) await image.removeAlpha().jpeg({ quality: 90 }).toFile(process.env.PEEK);
  console.log(require("fs").statSync(out).size, "bytes, skyline", Math.min(...line).toFixed(1), "to", Math.max(...line).toFixed(1));
})();
