// Writes the evening sky as the game shows it, for lighting the plants: 512 x 256 linear floats all the way round, the
// strip's far end in the middle and the top row first.
// node skylight.cjs <sky.f32>
const path = require("path"), fs = require("fs");
const sharp = require(path.join(__dirname, "../../website/node_modules/sharp"));
const [W2, H2] = [512, 256];
const linear = (v) => ((v /= 255) <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
const SUN = [21, 15.75, -73.5].map((v, _, all) => v / Math.hypot(...all)); // as in website/src/app/drag/light.ts
(async () => {
  const { data, info } = await sharp(path.join(__dirname, "../../website/public/drag/sky.webp")).raw().toBuffer({ resolveWithObject: true });
  const { width: W, height: H, channels: C } = info;
  const out = new Float32Array(W2 * H2 * 3);
  for (let y = 0; y < H2; y++)
    for (let x = 0; x < W2; x++) {
      const [turn, up] = [((x + 0.5) / W2) * 360 - 180, 90 - ((y + 0.5) / H2) * 180];
      const sum = [0, 0, 0];
      if (up <= -1) sum.splice(0, 3, 0.17, 0.125, 0.09); // the ground
      else
        for (let j = 0; j < 4; j++)
          for (let i = 0; i < 8; i++) {
            const e = up + ((j + 0.5) / 4 - 0.5) * 0.7;
            // The picture's own scale: see BOTTOM and BEND in sky.cjs.
            const row = Math.min(H - 1, Math.max(0, Math.floor((1 - Math.max(0, (e + 5) / 95) ** (1 / 1.7)) * H)));
            const at = (row * W + (Math.floor(((x + (i + 0.5) / 8) / W2) * W) % W)) * C;
            const c = [0, 1, 2].map((k) => linear(data[at + k]));
            const [E, T] = [(e * Math.PI) / 180, (turn * Math.PI) / 180];
            const d = Math.max(0, Math.sin(T) * Math.cos(E) * SUN[0] + Math.sin(E) * SUN[1] - Math.cos(T) * Math.cos(E) * SUN[2]);
            const l = 0.3 * c[0] + 0.59 * c[1] + 0.11 * c[2];
            for (let k = 0; k < 3; k++) sum[k] += (c[k] * (1 + 1.6 * l ** 3 + 1.1 * d ** 24 * l) + [1, 0.66, 0.32][k] * 0.3 * d ** 40) / 32;
          }
      out.set(sum, (y * W2 + x) * 3);
    }
  fs.writeFileSync(process.argv[2], Buffer.from(out.buffer));
})();
