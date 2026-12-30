// Packs square pictures with an outline into one sheet, row by row, and gives the cut-out parts the colour of their
// neighbours so that no dark rim shows when the sheet is drawn small.
// node sheet.cjs <work dir> <output.webp> <cell> <columns> <quality> name name ...     each <name>.png, linear 16 bit
const path = require("path");
const sharp = require(path.join(__dirname, "../../website/node_modules/sharp"));
const [, , work, out, cellText, columnText, quality, ...names] = process.argv;
const [cell, columns] = [+cellText, +columnText];
const encode = (v) => (v <= 0.0031308 ? v * 12.92 : 1.055 * Math.min(1, v) ** (1 / 2.4) - 0.055) * 255;
(async () => {
  const rows = Math.ceil(names.length / columns);
  const [W, H] = [cell * columns, cell * rows];
  const sheet = Buffer.alloc(W * H * 4);
  await Promise.all(names.map(async (name, n) => {
    const { data } = await sharp(path.join(work, name + ".png")).toColourspace("rgb16").raw({ depth: "ushort" }).toBuffer({ resolveWithObject: true });
    const px = new Uint16Array(data.buffer, data.byteOffset, data.length / 2);
    const [N, flat] = [cell * cell, process.env.FLAT === "1"];
    const rgb = new Float32Array(N * 3), a = new Float32Array(N);
    for (let i = 0; i < N; i++) { a[i] = px[i * 4 + 3] / 65535; for (let c = 0; c < 3; c++) rgb[i * 3 + c] = px[i * 4 + c] / 65535; }
    // Ever larger neighbourhoods fill what is empty.
    let [w, colour, weight] = [cell, rgb.map((v, i) => v * a[(i / 3) | 0]), a.slice()];
    const levels = [];
    while (w > 1) {
      levels.push([w, colour, weight]);
      const h = w >> 1, c2 = new Float32Array(h * h * 3), w2 = new Float32Array(h * h);
      for (let y = 0; y < h; y++) for (let x = 0; x < h; x++) for (const [dx, dy] of [[0, 0], [1, 0], [0, 1], [1, 1]]) {
        const from = (y * 2 + dy) * w + x * 2 + dx, to = y * h + x;
        w2[to] += weight[from] / 4;
        for (let c = 0; c < 3; c++) c2[to * 3 + c] += colour[from * 3 + c] / 4;
      }
      [w, colour, weight] = [h, c2, w2];
    }
    for (let y = 0; y < cell; y++) for (let x = 0; x < cell; x++) {
      const i = y * cell + x, sum = [0, 0, 0];
      let k = 0;
      for (const [size, c2, w2] of levels) {
        const s = cell / size, j = Math.floor(y / s) * size + Math.floor(x / s), room = 1 - k;
        if (w2[j] <= 0.002) continue;
        const take = Math.min(room, room * Math.min(1, w2[j] * 1.02 + (s > 2 ? 0.2 : 0)));
        for (let c = 0; c < 3; c++) sum[c] += (c2[j * 3 + c] / w2[j]) * take;
        if ((k += take) > 0.995) break;
      }
      const p = ((Math.floor(n / columns) * cell + y) * W + (n % columns) * cell + x) * 4;
      for (let c = 0; c < 3; c++) sheet[p + c] = Math.max(0, Math.min(255, Math.round(flat ? (sum[c] / (k || 1)) * 255 : encode(sum[c] / (k || 1)))));
      sheet[p + 3] = Math.max(1, Math.round(a[i] * 255)); // never quite clear, or browsers drop the colour
    }
  }));
  const image = sharp(sheet, { raw: { width: W, height: H, channels: 4 } });
  await image.clone().webp({ quality: +quality, alphaQuality: 85, effort: 5, exact: true }).toFile(out);
  if (process.env.PEEK) await image.flatten({ background: process.env.BACK || "#8d8a94" }).jpeg({ quality: 90 }).toFile(process.env.PEEK);
  console.log(out, W + "x" + H, require("fs").statSync(out).size, "bytes");
})();
