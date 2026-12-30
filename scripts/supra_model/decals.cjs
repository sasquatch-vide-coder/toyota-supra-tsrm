// Draws the printed artwork of the cabin (gauge face, heater panel, stereo,
// badges and plate) into one atlas shared by Blender and the website.
// node decals.cjs <out.png>
const path = require("path");
const sharp = require(path.join(__dirname, "../../website/node_modules/sharp"));
const D = Math.PI / 180;
const pt = (cx, cy, r, a) => [cx + r * Math.cos(a * D), cy - r * Math.sin(a * D)];
const ln = (cx, cy, r0, r1, a, w, c) => {
  const [x0, y0] = pt(cx, cy, r0, a), [x1, y1] = pt(cx, cy, r1, a);
  return `<line x1="${x0}" y1="${y0}" x2="${x1}" y2="${y1}" stroke="${c}" stroke-width="${w}"/>`;
};
const tx = (x, y, s, t, c = "#e9e7d6", o = "") =>
  `<text x="${x}" y="${y}" font-size="${s}" fill="${c}" ${o.includes("font-family") ? "" : 'font-family="Arial"'} font-weight="700" text-anchor="middle" ${o}>${t}</text>`;
const arc = (cx, cy, r, a0, a1, w, c) => {
  const [x0, y0] = pt(cx, cy, r, a0), [x1, y1] = pt(cx, cy, r, a1);
  return `<path d="M${x0} ${y0}A${r} ${r} 0 ${Math.abs(a0 - a1) > 180 ? 1 : 0} 1 ${x1} ${y1}" fill="none" stroke="${c}" stroke-width="${w}"/>`;
};
const W = "#ecead8", O = "#f39a1e", RD = "#d9452a";

function cluster() {
  const T = [615, 418], S = [1418, 418], R = 344;
  let s = `<defs><linearGradient id="f" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#23241c"/><stop offset="1" stop-color="#191a15"/></linearGradient></defs>
  <rect width="2048" height="846" fill="url(#f)"/>`;
  // tachometer
  const ta = (v) => 180 - v * 24.6;
  for (let i = 0; i <= 80; i++) {
    const v = i / 10, big = i % 10 === 0, mid = i % 5 === 0;
    s += ln(...T, R - (big ? 46 : mid ? 34 : 26), R, ta(v), big ? 11 : 4.4, v >= 6.5 ? RD : W);
  }
  for (let i = 0; i <= 8; i++) {
    const [x, y] = pt(...T, R - 84, ta(i));
    s += tx(x, y + 21, 60, i, i >= 7 ? "#ecd9c6" : W);
  }
  s += tx(T[0] - 292, T[1] + 70, 34, "x1000RPM");
  s += `<rect x="${T[0] - 58}" y="${T[1] - 24}" width="170" height="50" rx="3" fill="#121310" stroke="#070705" stroke-width="3"/>`;
  // speedometer
  const sa = (v) => (v < 20 ? 181 - v * 0.9 : 163 - (v - 20) * 1.5545);
  for (let v = 0; v <= 130; v += 5) s += ln(...S, R - (v % 10 ? 22 : 36), R, sa(v), v % 10 ? 5 : 10.5, W);
  for (let v = 0; v <= 130; v += 10) {
    const [x, y] = pt(...S, R + (v > 95 ? 50 : 38), sa(v));
    s += tx(x + (v < 20 ? 10 : 0), y + 17 + (v === 0 ? 20 : v === 10 ? -4 : 0), 50, v);
  }
  s += arc(...S, R - 84, sa(0), sa(125), 5, O);
  for (let k = 0; k <= 200; k += 10) s += ln(...S, R - 98, R - 82, sa(k / 1.609), k % 20 ? 4 : 7, O);
  for (let k = 20; k <= 200; k += 20) {
    const [x, y] = pt(...S, R - 132, sa(k / 1.609));
    s += tx(x, y + 13, 37, k, O);
  }
  s += tx(S[0] - 330, S[1] + 76, 38, "MPH") + tx(S[0] - 232, S[1] + 76, 34, "km/h", O);
  const odo = (x, y, d, w) => {
    let q = `<rect x="${x}" y="${y}" width="${d.length * w + 8}" height="42" rx="3" fill="#050505" stroke="#35362d" stroke-width="3"/>`;
    [...d].forEach((c, i) => {
      const last = i === d.length - 1;
      if (last) q += `<rect x="${x + 4 + i * w}" y="${y + 3}" width="${w}" height="36" fill="#d8d4c2"/>`;
      q += tx(x + 4 + (i + 0.5) * w, y + 34, 35, c, last ? "#181815" : "#dcd9ca", 'font-family="Consolas"');
    });
    return q;
  };
  s += odo(S[0] - 62, S[1] - 182, "2648", 33) + odo(S[0] - 84, S[1] - 88, "084127", 30);
  s += `<rect x="${S[0] - 112}" y="${S[1] - 24}" width="224" height="50" rx="3" fill="#121310" stroke="#070705" stroke-width="3"/>`;
  // telltales
  const arrow = (x, d) => `<path d="M${x} 78l${36 * d} -30v18h${34 * d}v24h${-34 * d}v18z" fill="#2f5b3a"/>`;
  s += arrow(882, 1) + arrow(1152, -1);
  s += `<rect x="976" y="50" width="82" height="56" rx="8" fill="#33352c"/><path d="M1020 62c22 0 26 32 0 32z" fill="none" stroke="#6b7a8a" stroke-width="5"/>`;
  for (const y of [66, 78, 90]) s += `<line x1="986" x2="1010" y1="${y}" y2="${y - 4}" stroke="#6b7a8a" stroke-width="4"/>`;
  s += tx(1018, 610, 30, "UNLEADED FUEL ONLY", W, 'letter-spacing="2"');
  // four auxiliary gauges: bar, pivot and needle
  const aux = (x0, x1, y, l, m, r, px, f, hot) => {
    let q = `<path d="M${x0} ${y + 22}L${x0 + 12} ${y}H${x1}L${x1 - 14} ${y + 26}" fill="none" stroke="${W}" stroke-width="7"/>`;
    for (const t of [0.25, 0.5, 0.75]) q += `<line x1="${x0 + (x1 - x0) * t}" x2="${x0 + (x1 - x0) * t}" y1="${y}" y2="${y + 14}" stroke="${W}" stroke-width="5"/>`;
    if (hot) q += `<path d="M${x1 - 44} ${y}H${x1 + 3}L${x1 - 14} ${y + 28}L${x1 - 20} ${y + 9}H${x1 - 44}z" fill="${RD}"/>`;
    q += tx(x0 + 10, y - 14, 38, l) + tx(x1 - 4, y - 14, 38, r) + (m ? tx((x0 + x1) / 2 + 22, y - 14, 34, m) : "");
    const nx = x0 + (x1 - x0) * f;
    q += `<rect x="${px - 44}" y="${y + 128}" width="88" height="68" rx="3" fill="#121310"/>`;
    q += `<line x1="${px}" y1="${y + 172}" x2="${nx}" y2="${y + 14}" stroke="#f0a51c" stroke-width="13"/>`;
    return q;
  };
  const Y = 566;
  s += aux(206, 420, Y, "0", "12", "18", 330, 0.72);
  s += aux(520, 730, Y, "E", "", "F", 588, 0.78);
  s += aux(1300, 1510, Y, "C", "", "H", 1428, 0.42, true);
  s += aux(1612, 1822, Y, "L", "", "H", 1740, 0.55);
  // battery, pump, coolant and oil symbols
  const st = `fill="none" stroke="${W}" stroke-width="5"`;
  s += `<g ${st}><rect x="388" y="${Y + 116}" width="58" height="36"/><path d="M398 ${Y + 116}v-9h12v9M424 ${Y + 116}v-9h12v9M398 ${Y + 134}h12M424 ${Y + 134}h12M430 ${Y + 128}v12"/></g>`;
  s += `<g ${st}><rect x="668" y="${Y + 104}" width="32" height="50"/><path d="M674 ${Y + 122}h20M662 ${Y + 154}h44M700 ${Y + 112}l14 12v26q-7 10 -7 -4v-14h-7"/></g>`;
  s += `<g ${st}><path d="M1342 ${Y + 98}v46M1342 ${Y + 104}h20M1342 ${Y + 118}h16M1318 ${Y + 152}q8 -9 16 0t16 0t16 0M1318 ${Y + 164}q8 -9 16 0t16 0t16 0"/></g>`;
  s += `<g ${st}><path d="M1606 ${Y + 122}l18 -8 8 10h34l30 -14M1626 ${Y + 124}v26h38l24 -30M1640 ${Y + 122}v-12h16"/></g><circle cx="1702" cy="${Y + 140}" r="6" fill="${W}"/>`;
  return s;
}

function climate() {
  const g = "#d9d8d0";
  let s = `<rect width="1120" height="308" fill="#0b0b0c"/>`;
  s += `<rect y="112" width="1120" height="62" fill="#b9bbbb"/><rect y="112" width="1120" height="5" fill="#eceeee"/><rect y="168" width="1120" height="6" fill="#6d6f70"/>`;
  s += tx(560, 156, 37, "AUTOMATIC AIR-CONDITIONER", "#101010", 'letter-spacing="3"');
  for (let i = 0; i <= 22; i++) s += `<line x1="${120 + i * 17}" x2="${120 + i * 17}" y1="${i % 5 === 2 ? 30 : 38}" y2="68" stroke="${g}" stroke-width="${i % 5 === 2 ? 5 : 3}"/>`;
  s += [["70", 154], ["75", 239], ["80", 324], ["85", 409]].map(([t, x]) => `<rect x="${x - 28}" y="28" width="56" height="44" fill="#0b0b0c"/>` + tx(x, 64, 38, t, g)).join("");
  s += tx(566, 63, 34, "TEMP", g);
  for (let i = 0; i <= 19; i++) s += `<line x1="${690 + i * 19}" x2="${690 + i * 19}" y1="42" y2="64" stroke="${g}" stroke-width="3"/>`;
  s += [760, 890, 1010].map((x) => `<rect x="${x - 30}" y="26" width="60" height="52" fill="#0b0b0c"/><path d="M${x - 16} 72v-26l16 -10l16 10v26M${x} 40v26" fill="none" stroke="${g}" stroke-width="5"/>`).join("");
  s += `<rect x="60" y="214" width="100" height="50" fill="none" stroke="${g}" stroke-width="4"/>` + tx(110, 253, 34, "AUTO", g) + tx(204, 253, 36, "LO", g) + tx(326, 253, 36, "HI", g) + `<circle cx="264" cy="240" r="6" fill="${g}"/>`;
  s += `<g stroke="${g}" stroke-width="7">` + [0, 60, 120].map((a) => `<line x1="${386 + 18 * Math.cos(a * D)}" y1="${240 + 18 * Math.sin(a * D)}" x2="${386 - 18 * Math.cos(a * D)}" y2="${240 - 18 * Math.sin(a * D)}"/>`).join("") + `</g>`;
  s += tx(478, 253, 34, "REC", g) + `<line x1="530" x2="630" y1="240" y2="240" stroke="${g}" stroke-width="5"/>` + tx(704, 253, 34, "FRESH", g);
  s += `<line x1="830" x2="1010" y1="240" y2="240" stroke="${g}" stroke-width="5"/>` + tx(1046, 253, 36, "R", g);
  s += `<g stroke="#000" stroke-width="9">` + [[100, 610, 92], [680, 1060, 92], [60, 350, 284], [440, 760, 284], [820, 1060, 284]].map(([a, b, y]) => `<line x1="${a}" x2="${b}" y1="${y}" y2="${y}"/>`).join("") + `</g>`;
  return s;
}

function radio() {
  const g = "#c9c9c2";
  let s = `<rect width="1000" height="700" fill="#0d0e10"/><rect x="6" y="6" width="988" height="688" fill="none" stroke="#2c2e31" stroke-width="5"/>`;
  for (let i = 0; i < 7; i++) s += `<rect x="${26 + i * 86}" y="26" width="78" height="86" rx="4" fill="#8d8e8c"/><rect x="${30 + i * 86}" y="30" width="70" height="26" rx="3" fill="#b9bab6"/>` + tx(65 + i * 86, 101, 32, i < 6 ? i + 1 : "S", "#17181a");
  s += `<rect x="660" y="26" width="314" height="86" fill="#2e3430"/><rect x="668" y="34" width="298" height="70" fill="#59665b"/>` + tx(800, 93, 60, "FM 98.1", "#161b17", 'font-family="Consolas"');
  s += `<rect x="26" y="134" width="600" height="170" fill="#07080a" stroke="#34373a" stroke-width="4"/><rect x="48" y="170" width="556" height="92" fill="#030303" stroke="#1f2022" stroke-width="6"/>`;
  s += tx(325, 296, 22, "AM/FM MPX · STEREO CASSETTE · AUTO REVERSE", g);
  s += ["MEMO", "LIGHT", "PROGRAM", "DOLBY NR", "METAL"].map((t, i) => tx(70 + i * 126, 340, 21, t, g) + `<rect x="${36 + i * 126}" y="352" width="76" height="38" rx="4" fill="#26282b" stroke="#55585b" stroke-width="3"/>`).join("");
  s += `<rect x="42" y="358" width="24" height="24" fill="#d9731d"/>`;
  s += ["TUNE", "SEEK", "SCAN"].map((t, i) => `<rect x="${662 + i * 106}" y="142" width="96" height="60" rx="4" fill="#2a2c2f" stroke="#5a5d60" stroke-width="3"/>` + tx(710 + i * 106, 234, 22, t, g)).join("");
  s += `<rect x="662" y="262" width="308" height="58" rx="4" fill="#1c1e20" stroke="#4a4d50" stroke-width="3"/>` + tx(816, 302, 30, "TAPE   ◄ ►", g);
  // graphic equaliser
  s += `<rect x="400" y="418" width="572" height="256" fill="#090a0b" stroke="#34373a" stroke-width="4"/>`;
  [0.4, 0.55, 0.35, 0.5, 0.62, 0.4, 0.3].forEach((v, i) => {
    const x = 456 + i * 76;
    s += `<rect x="${x - 4}" y="446" width="8" height="170" fill="#000" stroke="#33363a" stroke-width="2"/>`;
    for (let k = 0; k < 7; k++) s += `<line x1="${x - 24}" x2="${x - 10}" y1="${452 + k * 26}" y2="${452 + k * 26}" stroke="#7d7f7c" stroke-width="2.5"/>`;
    const y = 446 + v * 160;
    s += `<rect x="${x - 18}" y="${y - 12}" width="36" height="24" rx="3" fill="#a8aaa8"/><rect x="${x - 18}" y="${y - 2}" width="36" height="4" fill="#222"/>`;
    s += tx(x, 656, 24, ["60", "150", "400", "1K", "2.5K", "6K", "15K"][i], g);
  });
  s += tx(116, 446, 24, "PWR · VOLUME", g) + tx(276, 446, 22, "LOUD", g) + `<rect x="246" y="458" width="60" height="30" rx="4" fill="#2a2c2f" stroke="#5a5d60" stroke-width="3"/>`;
  s += tx(246, 560, 20, "FADER", g) + tx(340, 560, 20, "BAL", g);
  return s;
}

function plate() {
  return `<rect width="680" height="340" fill="#e8e6dc"/><rect x="8" y="8" width="664" height="324" rx="26" fill="none" stroke="#1d3a6b" stroke-width="7"/>` +
    tx(340, 66, 40, "CELICA SUPRA", "#1d3a6b", 'letter-spacing="10"') + `<g transform="translate(340 242) scale(0.82 1.18)">${tx(0, 0, 150, "A60 MK2", "#1b2f5a", 'letter-spacing="6"')}</g>` + tx(340, 304, 30, "1982 – 1986", "#1d3a6b", 'letter-spacing="8"');
}
function wheelbadge() {
  let s = `<rect width="560" height="96" fill="#a07a2c"/>`;
  for (let y = 4; y < 96; y += 9) s += `<rect y="${y}" width="560" height="3.4" fill="#6d5017"/>`;
  s += `<rect x="4" y="4" width="552" height="88" fill="none" stroke="#e8cd84" stroke-width="7"/>`;
  s += `<text transform="translate(280 76) scale(1.75 1)" font-size="78" font-family="Arial" font-weight="700" text-anchor="middle" fill="#f2dfa2" stroke="#4e390f" stroke-width="5" paint-order="stroke">SUPRA</text>`;
  return s;
}
function shift() {
  const g = "#eceade";
  return `<rect width="240" height="240" fill="#0d0d0e"/><g fill="none" stroke="${g}" stroke-width="7"><path d="M60 70V170M120 70V170M180 70V170M60 120H180"/></g>` +
    [["1", 60, 56], ["3", 120, 56], ["5", 180, 56], ["2", 60, 216], ["4", 120, 216], ["R", 180, 216]].map(([t, x, y]) => tx(x, y, 46, t, g)).join("");
}
function emblem() {
  // the small red Supra crest used on the bonnet and B-pillars
  return `<rect width="240" height="240" fill="#c9cacb"/><rect x="10" y="10" width="220" height="220" fill="#7d0d14"/><path d="M34 40h172v54H34z" fill="#d6d7d8"/><path d="M52 58h46v18H52zM112 58h76v18h-76z" fill="#7d0d14"/>` +
    `<path d="M34 108h172v12H34z" fill="#d6d7d8"/><text x="120" y="176" font-size="50" font-family="Arial" font-weight="700" text-anchor="middle" fill="#e6e6e6">SUPRA</text><path d="M34 194h172v10H34z" fill="#d6d7d8"/>`;
}
function switches() {
  const g = "#d6d5cb";
  return `<rect width="400" height="200" fill="#101011"/><g fill="none" stroke="${g}" stroke-width="6"><path d="M40 70h70v44H40zM54 128q-8 -10 0 -20t0 -20M75 128q-8 -10 0 -20t0 -20M96 128q-8 -10 0 -20t0 -20"/><circle cx="200" cy="100" r="34"/><path d="M200 66v68M166 100h68"/><path d="M290 130l36 -62 36 62zM308 120l18 -30 18 30z"/></g>`;
}
function tirepressure() {
  let s = `<rect width="300" height="200" fill="#d9d6c8"/><rect x="8" y="8" width="284" height="34" fill="#a3241c"/>` + tx(150, 34, 24, "CAUTION", "#f4f1e6");
  for (let i = 0; i < 8; i++) s += `<rect x="18" y="${56 + i * 17}" width="${250 - ((i * 37) % 60)}" height="6" fill="#55534c"/>`;
  return s;
}
function seatbelt() {
  return `<rect width="200" height="120" fill="#b3170f"/>` + tx(100, 78, 44, "PRESS", "#f1ddd5");
}

function render(at, draw, out) {
  let svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${at.size}" height="${at.size}"><rect width="100%" height="100%" fill="#0c0c0d"/>`;
  for (const [k, f] of Object.entries(draw)) {
    const [x, y, w, h] = at[k];
    svg += `<svg x="${x}" y="${y}" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">${f()}</svg>`;
  }
  return sharp(Buffer.from(svg + "</svg>")).png().toFile(out).then((i) => console.log("atlas", i.width, i.height, i.size));
}
module.exports = { D, pt, ln, tx, arc, render, seatbelt, tirepressure, emblem };
if (require.main === module)
  render(require("./decals.json"), { cluster, climate, radio, plate, wheelbadge, shift, emblem, switches, tirepressure, seatbelt }, process.argv[2]);
