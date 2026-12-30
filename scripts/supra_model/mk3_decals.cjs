// Printed artwork of the MK3 cabin: gauge faces, heater panel, stereo, badges and plate.
// node mk3_decals.cjs <out.png>
const { D, pt, ln, tx, arc, render, seatbelt, tirepressure, emblem } = require("./decals.cjs");
const W = "#eeeeea", O = "#e8742a", RD = "#d8301f", G = "#d2d3d1";
const face = (w, h) => `<rect width="${w}" height="${h}" fill="#111214"/>`;

// Large dials run clockwise from 216 to -36 degrees.
const A0 = 216, SWEEP = 252;
const dial = (cx, cy, r) =>
  `<circle cx="${cx}" cy="${cy}" r="${r + 14}" fill="#0b0c0d" stroke="#2c2e31" stroke-width="6"/><circle cx="${cx}" cy="${cy}" r="${r * 0.44}" fill="#0f1012" stroke="#1c1e20" stroke-width="4"/>`;

function cluster() {
  const T = [375, 430], S = [1109, 430], R = 334;
  let s = face(2048, 824) + dial(...T, R) + dial(...S, R);
  const ta = (v) => A0 - (v / 8) * SWEEP;
  s += arc(...T, R - 9, ta(6.5), ta(8), 18, RD);
  for (let i = 0; i <= 40; i++) s += ln(...T, R - (i % 5 ? 24 : 46), R, ta(i / 5), i % 5 ? 5 : 11, i >= 33 ? RD : W);
  for (let i = 0; i <= 8; i++) {
    const [x, y] = pt(...T, R - 84, ta(i));
    s += tx(x, y + 23, 66, i, i >= 7 ? RD : W);
  }
  s += tx(T[0], T[1] - 128, 34, "x1000r/min") + tx(T[0], T[1] + 232, 32, "UNLEADED", W) + tx(T[0], T[1] + 266, 32, "FUEL ONLY", W);
  const sa = (v) => A0 - (v / 160) * SWEEP;
  for (let v = 0; v <= 160; v += 5) s += ln(...S, R - (v % 10 ? 22 : v % 20 ? 34 : 44), R, sa(v), v % 10 ? 5 : 10, W);
  for (let v = 0; v <= 160; v += 20) {
    const [x, y] = pt(...S, R - (v >= 100 ? 92 : 82), sa(v));
    s += tx(x, y + 20, v >= 100 ? 52 : 58, v);
  }
  for (let k = 0; k <= 240; k += 20) {
    s += ln(...S, R * 0.545, R * 0.59, sa(k / 1.609), 6, O);
    if (k % 40 === 0) {
      const [x, y] = pt(...S, R * 0.475, sa(k / 1.609));
      s += tx(x, y + 9, 25, k, O);
    }
  }
  s += tx(S[0], S[1] - 62, 30, "MPH") + tx(S[0], S[1] + 86, 26, "km/h", O);
  const odo = (x, y, d, w) => {
    let q = `<rect x="${x}" y="${y}" width="${d.length * w + 8}" height="44" rx="3" fill="#050505" stroke="#35373a" stroke-width="3"/>`;
    [...d].forEach((c, i) => {
      const last = i === d.length - 1;
      if (last) q += `<rect x="${x + 4 + i * w}" y="${y + 3}" width="${w}" height="38" fill="#d8d6cc"/>`;
      q += tx(x + 4 + (i + 0.5) * w, y + 35, 36, c, last ? "#181815" : "#dcdcd6", 'font-family="Consolas"');
    });
    return q;
  };
  s += odo(S[0] - 94, S[1] + 176, "061989", 30) + odo(S[0] - 64, S[1] + 236, "7140", 30);
  // turn arrows between the dials, high beam above
  const arrow = (x, d) => `<path d="M${x} 74l${34 * d} -28v17h${26 * d}v22h${-26 * d}v17z" fill="#28583a"/>`;
  s += arrow(660, 1) + arrow(824, -1);
  s += `<path d="M752 124c20 0 24 32 0 32z" fill="none" stroke="#4b6b96" stroke-width="5"/>` + [128, 140, 152].map((y) => `<line x1="718" x2="742" y1="${y}" y2="${y}" stroke="#4b6b96" stroke-width="4"/>`).join("");
  // fuel gauge with the warning lamps under it
  s += small(1730, 262, 158, "FUEL", "E", "F", 0.80);
  const lamp = (x, y, t, c = "#5a5b56") => `<rect x="${x}" y="${y}" width="176" height="52" rx="5" fill="#0b0c0d" stroke="#25272a" stroke-width="4"/>` + tx(x + 88, y + 37, 28, t, c);
  ["CHECK", "ABS", "BRAKE", "CHARGE", "BELTS", "DOOR", "REAR LIGHTS", "RADIATOR"].forEach((t, i) => (s += lamp(1546 + (i % 2) * 188, 494 + Math.floor(i / 2) * 64, t.length > 8 ? t.split(" ")[1] || t : t, i % 3 ? "#7a4a2a" : "#7a2f26")));
  return s;
}

/** Small gauge: 120 degree scale over the hub. f is the painted needle's place, or null for a live one. */
function small(cx, cy, r, name, a, b, f, extra = "") {
  const an = (t) => 158 - t * 136;
  let s = `<circle cx="${cx}" cy="${cy}" r="${r + 10}" fill="#0b0c0d" stroke="#2c2e31" stroke-width="6"/>`;
  s += arc(cx, cy, r - 14, an(0), an(1), 5, W);
  for (let i = 0; i <= 8; i++) s += ln(cx, cy, r - (i % 4 ? 32 : 44), r - 12, an(i / 8), i % 4 ? 5 : 9, W);
  const [x0, y0] = pt(cx, cy, r - 66, an(0)), [x1, y1] = pt(cx, cy, r - 66, an(1));
  s += tx(x0 + 6, y0 + 26, 44, a) + tx(x1 - 6, y1 + 26, 44, b, name === "FUEL" ? W : W) + tx(cx, cy + r * 0.66, 32, name) + extra;
  if (f != null) {
    const [x, y] = pt(cx, cy, r - 30, an(f)), [u, v] = pt(cx, cy, -26, an(f));
    s += `<line x1="${u}" y1="${v}" x2="${x}" y2="${y}" stroke="${O}" stroke-width="10"/><circle cx="${cx}" cy="${cy}" r="25" fill="#1a1b1d" stroke="#2f3134" stroke-width="4"/>`;
  }
  return s;
}
const gaugeL = () => face(700, 380) + small(420, 214, 158, "TURBO", "−", "+", null, tx(420, 150, 40, "0"));
const gaugeR = () => face(1080, 380) + small(300, 214, 158, "TEMP", "C", "H", 0.46, arc(300, 214, 137, 44, 22, 14, RD)) + small(760, 214, 158, "OIL", "L", "H", 0.6);

function climate() {
  let s = `<rect width="1080" height="330" fill="#0c0d0e"/><rect x="5" y="5" width="1070" height="320" rx="8" fill="none" stroke="#2b2d30" stroke-width="5"/>`;
  const key = (x, y, w, t, on) => `<rect x="${x}" y="${y}" width="${w}" height="66" rx="6" fill="#1f2124" stroke="#45484c" stroke-width="3"/><rect x="${x + w / 2 - 14}" y="${y + 9}" width="28" height="7" fill="${on ? "#57c06a" : "#33362f"}"/>` + tx(x + w / 2, y + 52, 26, t, G);
  s += key(30, 28, 96, "A/C", 1) + key(30, 128, 96, "REC") + key(30, 228, 96, "FRS", 1);
  s += tx(330, 62, 27, "TEMP", G) + `<rect x="160" y="112" width="340" height="16" fill="#000" stroke="#3a3d40" stroke-width="3"/>`;
  for (let i = 0; i <= 16; i++) s += `<line x1="${166 + i * 20.5}" x2="${166 + i * 20.5}" y1="${i % 4 ? 88 : 78}" y2="104" stroke="${i < 5 ? "#5d8fd0" : i > 11 ? "#d2553c" : G}" stroke-width="4"/>`;
  s += tx(330, 212, 27, "FAN", G) + `<path d="M160 266h340l0 -26z" fill="#2c2f32"/><rect x="160" y="272" width="340" height="16" fill="#000" stroke="#3a3d40" stroke-width="3"/>`;
  ["AUTO", "OFF", "LO", "HI", "FACE", "BI", "FOOT", "DEF"].forEach((t, i) => (s += key(544 + (i % 4) * 128, 60 + Math.floor(i / 4) * 128, 114, t, i === 0 || i === 4)));
  return s;
}

function radio() {
  let s = `<rect width="1080" height="486" fill="#0b0c0d"/><rect x="5" y="5" width="1070" height="476" rx="6" fill="none" stroke="#2b2d30" stroke-width="5"/>`;
  s += `<rect x="28" y="26" width="500" height="112" fill="#101512"/><rect x="38" y="36" width="480" height="92" fill="#1d2a23"/>` + tx(258, 108, 72, "FM  98.1", "#7fd8a0", 'font-family="Consolas"');
  for (let i = 0; i < 6; i++) s += `<rect x="${28 + i * 84}" y="156" width="78" height="62" rx="5" fill="#212326" stroke="#4a4d51" stroke-width="3"/>` + tx(67 + i * 84, 198, 34, i + 1, G);
  s += ["AM", "FM", "SEEK", "SCAN"].map((t, i) => `<rect x="${28 + i * 126}" y="236" width="118" height="46" rx="5" fill="#1b1d20" stroke="#4a4d51" stroke-width="3"/>` + tx(87 + i * 126, 269, 26, t, G)).join("");
  s += ["VOL", "BASS", "TREBLE"].map((t, i) => tx(100 + i * 172, 316, 22, t, G)).join("");
  s += `<rect x="560" y="26" width="492" height="154" rx="6" fill="#060708" stroke="#3a3d40" stroke-width="4"/><rect x="586" y="66" width="440" height="80" fill="#020202" stroke="#1d1f21" stroke-width="6"/>` + tx(806, 172, 20, "FULL LOGIC CASSETTE  ·  DOLBY B NR", G);
  s += ["◄◄", "►", "■", "►►", "▲"].map((t, i) => `<rect x="${560 + i * 100}" y="198" width="92" height="56" rx="5" fill="#212326" stroke="#4a4d51" stroke-width="3"/>` + tx(606 + i * 100, 236, 28, t, G)).join("");
  s += `<rect x="560" y="276" width="492" height="184" fill="#070809" stroke="#303336" stroke-width="4"/>`;
  [0.35, 0.5, 0.62, 0.45, 0.35, 0.5, 0.3].forEach((v, i) => {
    const x = 604 + i * 67, y = 296 + v * 100;
    s += `<rect x="${x - 4}" y="292" width="8" height="118" fill="#000" stroke="#33363a" stroke-width="2"/><rect x="${x - 17}" y="${y - 11}" width="34" height="22" rx="3" fill="#9fa19f"/><rect x="${x - 17}" y="${y - 2}" width="34" height="4" fill="#222"/>` + tx(x, 444, 22, ["60", "150", "400", "1K", "2.5K", "6K", "15K"][i], G);
  });
  return s;
}

const plate = () =>
  `<rect width="680" height="340" fill="#e8e6dc"/><rect x="8" y="8" width="664" height="324" rx="26" fill="none" stroke="#7a1218" stroke-width="7"/>` +
  tx(340, 66, 40, "SUPRA TURBO", "#7a1218", 'letter-spacing="8"') + `<g transform="translate(340 242) scale(0.82 1.18)">${tx(0, 0, 150, "A70 MK3", "#26262a", 'letter-spacing="6"')}</g>` + tx(340, 304, 30, "1986 – 1992", "#7a1218", 'letter-spacing="8"');
const wheelbadge = () => `<rect width="420" height="120" fill="#141416"/><text transform="translate(210 84) scale(1.35 1)" font-size="66" font-family="Arial" font-weight="700" text-anchor="middle" fill="#b9bbbd">SUPRA</text>`;
const shift = () =>
  `<rect width="240" height="240" fill="#0d0d0e"/><g fill="none" stroke="${W}" stroke-width="7"><path d="M60 70V170M120 70V170M180 70V170M60 120H180"/></g>` +
  [["1", 60, 56], ["3", 120, 56], ["5", 180, 56], ["2", 60, 216], ["4", 120, 216], ["R", 180, 216]].map(([t, x, y]) => tx(x, y, 46, t, W)).join("");
// pop-up lamps, fog lamps, rear defogger, suspension
const switches = () =>
  `<rect width="640" height="160" fill="#101011"/><g fill="none" stroke="${G}" stroke-width="7"><path d="M44 96h58l12 -34h-46zM56 44l-14 -14M80 40v-18M104 44l14 -14"/><path d="M236 50c30 0 34 56 0 56zM222 58h-28M222 78h-32M222 98h-28M206 50v56"/><path d="M362 50h76l12 56h-100zM384 98q-8 -10 0 -18t0 -18M402 98q-8 -10 0 -18t0 -18M420 98q-8 -10 0 -18t0 -18"/></g>` + tx(560, 72, 30, "TEMS", G) + tx(560, 108, 26, "SPORT", G);

render(require("./mk3_decals.json"), { cluster, gaugeL, gaugeR, climate, radio, plate, wheelbadge, shift, emblem, switches, tirepressure, seatbelt }, process.argv[2]);
