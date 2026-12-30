// Printed artwork of the MK4 cabin: three round dials, heater keys and knobs, clock, stereo and plate.
// node mk4_decals.cjs <out.png>
const { D, pt, ln, tx, arc, render, seatbelt, tirepressure, emblem } = require("./decals.cjs");
const W = "#ecebe6", RD = "#d2281c", G = "#cfd0cd", LIT = "#d9e04a", BLACK = "#0b0c0d", BODY = "#101113";
const [CX, CY, R] = [310, 310, 300];
const disc = `<rect width="620" height="620" fill="${BLACK}"/>`;
const mono = 'font-family="Consolas" font-style="italic"';
const fan = (x, y, s, c = G) =>
  `<g transform="translate(${x} ${y}) scale(${s})" fill="${c}">` + [0, 90, 180, 270].map((a) => `<path transform="rotate(${a})" d="M0 0C2 -12 14 -13 11 -4C9 0 4 1 0 0z"/>`).join("") + `</g>`;

/** Angle of a speed on the dial: the first 20 mph are squeezed, the rest are even. */
const speed = (v) => (v < 20 ? 201 - v * 1.075 : 179.5 - (v - 20) * 1.49);
function speedo() {
  let s = disc;
  for (let v = 0; v <= 180; v += 5) {
    const big = v % 20 === 0;
    s += ln(CX, CY, R - (big ? 44 : v % 10 ? 26 : 34), R - 6, speed(v), big ? 15 : 5, W);
  }
  for (let v = 0; v <= 180; v += 20) {
    const [x, y] = pt(CX, CY, R - (v >= 100 ? 92 : 80), speed(v));
    s += tx(x, y + 18, 50, v, W, 'letter-spacing="-1"');
  }
  for (let k = 40; k <= 280; k += 20) {
    s += ln(CX, CY, 146, 156, speed(k / 1.609), 4, "#8d908d");
    if (k % 80 === 40 || k % 80 === 0) {
      const [x, y] = pt(CX, CY, 122, speed(k / 1.609));
      s += tx(x, y + 9, 23, k, "#9a9d99");
    }
  }
  return s + tx(CX, CY + 150, 32, "MPH") + tx(CX, CY + 92, 21, "km/h", "#9a9d99");
}

const revs = (v) => 207.5 - v * 29.4;
function tach() {
  let s = disc + arc(CX, CY, R - 22, revs(6.8), revs(8), 32, RD);
  for (let i = 0; i <= 40; i++) s += ln(CX, CY, R - (i % 5 ? 32 : 44), R - 6, revs(i / 5), i % 5 ? 5 : 15, i >= 35 ? RD : W);
  for (let i = 0; i <= 8; i++) {
    const [x, y] = pt(CX, CY, R - 78, revs(i));
    s += tx(x, y + 21, 58, i);
  }
  return s + tx(CX, CY + 96, 28, "x1000r/min") + `<rect x="${CX - 34}" y="${CY - 128}" width="68" height="46" rx="4" fill="#160a08"/>`;
}

function aux() {
  let s = disc;
  // fuel above, coolant below; each needle swings from its own pivot
  const [fx, fy] = [264, 268], [tx0, ty0] = [372, 470];
  for (let i = 0; i <= 12; i++) s += ln(fx, fy, i % 6 ? 152 : 146, i % 6 ? 170 : 176, 181 - (i / 12) * 88, i === 0 || i === 12 ? 11 : i % 3 ? 4 : 7, W);
  s += tx(fx - 172, fy + 56, 38, "E") + tx(fx + 24, fy - 146, 38, "F");
  s += `<g fill="none" stroke="${W}" stroke-width="4"><rect x="${fx + 10}" y="${fy - 126}" width="24" height="36" fill="${W}"/><path d="M${fx + 6} ${fy - 88}h32M${fx + 34} ${fy - 118}l12 10v18q-6 8 -6 -4v-10h-6"/></g><rect x="${fx + 14}" y="${fy - 121}" width="16" height="11" fill="${BLACK}"/>`;
  s += arc(tx0, ty0, 160, 178, 91, 5, W) + ln(tx0, ty0, 132, 160, 183, 11, W) + ln(tx0, ty0, 132, 160, 91, 11, W) + ln(tx0, ty0, 132, 158, 98, 13, RD);
  s += tx(tx0 - 152, ty0 + 54, 38, "C") + tx(tx0 + 42, ty0 - 134, 38, "H");
  s += `<g fill="none" stroke="${W}" stroke-width="4"><path d="M${tx0 + 40} ${ty0 - 118}v34M${tx0 + 40} ${ty0 - 112}h13M${tx0 + 40} ${ty0 - 102}h10M${tx0 + 16} ${ty0 - 80}q6 -7 12 0t12 0t12 0t12 0M${tx0 + 20} ${ty0 - 70}q6 -7 12 0t12 0t12 0"/></g>`;
  for (const [x, y, a, r] of [[fx, fy, 128, 156], [tx0, ty0, 142, 146]]) {
    const [u, v] = pt(x, y, r, a), [p, q] = pt(x, y, -50, a);
    s += `<circle cx="${x}" cy="${y}" r="33" fill="#141517"/><line x1="${p}" y1="${q}" x2="${u}" y2="${v}" stroke="#f0d9cf" stroke-width="10" stroke-linecap="round"/>`;
  }
  return s;
}

const knob = (inner) => `<rect width="260" height="260" fill="${BODY}"/><circle cx="130" cy="130" r="126" fill="#121315" stroke="#242629" stroke-width="3"/>${inner}`;
const temp = () => {
  let s = "";
  for (const i of [2, 3, 4, 6, 7, 8]) s += ln(130, 130, 88, i % 5 ? 98 : 104, 196 - i * 21.2, 6, G);
  return knob(s + tx(130, 44, 30, "75", G) + tx(38, 122, 30, "65", G) + tx(222, 122, 30, "85", G) + `<rect x="44" y="170" width="16" height="16" fill="${G}"/><rect x="200" y="170" width="16" height="16" fill="${G}"/>` + tx(130, 236, 28, "TEMP", G));
};
const fanKnob = () => {
  let s = "";
  for (let i = 0; i <= 4; i++) s += ln(130, 130, 86, 108, 180 - i * 45, 6, G);
  return knob(s + tx(48, 182, 30, "LO", G) + tx(212, 182, 30, "HI", G) + fan(130, 226, 1.5));
};
const clock = () =>
  knob(`<rect x="46" y="88" width="168" height="60" rx="8" fill="#050506" stroke="#2a2c2f" stroke-width="3"/>` + tx(130, 134, 50, "10:42", LIT, mono) + ["H", "M", ":00"].map((t, i) => tx(82 + i * 48, 192, 20, t, G) + `<rect x="${68 + i * 48}" y="200" width="28" height="7" rx="2" fill="#2b2d30"/>`).join(""));

// Key caps are cut out of these rows, with their little lamps on the strip above.
const CAR = `<path d="M-26 8h52q2 -10 -10 -12l-12 -10h-16l-8 10q-8 2 -6 12z" fill="none" stroke="${G}" stroke-width="3.5"/>`;
const man = (x, extra) => `<g transform="translate(${x} 74)" fill="none" stroke="${G}" stroke-width="5"><path d="M14 -20l-6 24h-16l-6 22"/><circle cx="19" cy="-30" r="4" fill="${G}"/>${extra}</g>`;
function keysA() {
  let s = `<rect width="760" height="170" fill="#0d0e0f"/>`;
  const led = (x, on) => `<rect x="${x - 16}" y="22" width="32" height="10" rx="2" fill="${on ? LIT : "#26282a"}"/>`;
  s += led(84, 0) + led(220, 1) + led(330, 0) + led(440, 1) + led(550, 0);
  s += `<g fill="none" stroke="${G}" stroke-width="4"><path d="M58 76h52v26h-52zM70 110q-6 -8 0 -15t0 -15M84 110q-6 -8 0 -15t0 -15M98 110q-6 -8 0 -15t0 -15"/></g>` + tx(84, 150, 27, "REAR", G);
  s += `<g transform="translate(236 118)">${CAR}<path d="M-6 0a9 9 0 1 1 9 5" fill="none" stroke="${G}" stroke-width="3"/></g><g transform="translate(340 118)">${CAR}<path d="M-40 -14h24" stroke="${G}" stroke-width="4"/></g>`;
  s += fan(556, 92, 1.3) + tx(494, 146, 28, "AUTO", G) + `<path d="M430 96l12 -14 22 0" stroke="${G}" stroke-width="4" fill="none"/>` + fan(684, 88, 1.3) + tx(684, 146, 28, "OFF", G);
  return s;
}
function keysB() {
  const up = `<path d="M-34 -14h24m-8 -7l8 7l-8 7"/>`, down = `<path d="M-34 18h20m-8 -7l8 7l-8 7"/>`, glass = `<path d="M-32 -14q14 -10 28 0l-5 14h-18z"/>`;
  return `<rect width="520" height="110" fill="#0d0e0f"/>` + tx(43, 68, 32, "A/C", G) + `<g transform="translate(0 -18)">` + man(130, up) + man(217, up + down) + man(303, down) + man(390, glass + down) + `</g><g transform="translate(476 56)" fill="none" stroke="${G}" stroke-width="5"><path d="M-30 -14q30 -16 60 0l-9 32h-42zM-12 14q-6 -8 0 -14t0 -12M0 14q-6 -8 0 -14t0 -12M12 14q-6 -8 0 -14t0 -12"/></g>`;
}

function radio() {
  const key = (x, y, w, h, t, z = 26) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="6" fill="#1a1c1e" stroke="#36393c" stroke-width="3"/>` + tx(x + w / 2, y + h / 2 + z * 0.35, z, t, G);
  let s = `<rect width="1080" height="590" fill="#0c0d0e"/><rect x="5" y="5" width="1070" height="580" rx="8" fill="none" stroke="#26282b" stroke-width="5"/>`;
  s += `<rect x="60" y="30" width="790" height="34" rx="8" fill="#020202" stroke="#2f3235" stroke-width="4"/>` + tx(958, 56, 22, "COMPACT DISC", G) + key(888, 82, 150, 50, "▲ EJECT", 22);
  s += `<rect x="250" y="88" width="600" height="112" rx="6" fill="#0a100e" stroke="#2f3235" stroke-width="4"/>` + tx(500, 172, 82, "FM1  98.1", "#79d6c0", mono) + tx(786, 122, 24, "ST", "#79d6c0") + tx(786, 180, 28, "CH 2", "#4d8b7d");
  for (let i = 0; i < 6; i++) s += key(250 + i * 101, 218, 94, 54, i + 1, 32);
  s += key(888, 150, 72, 122, "∧", 40) + key(966, 150, 72, 122, "∨", 40);
  s += tx(140, 262, 24, "PWR · VOL", G);
  s += `<rect x="40" y="300" width="1000" height="6" fill="#000"/><rect x="250" y="330" width="600" height="118" rx="6" fill="#050506" stroke="#2f3235" stroke-width="4"/><rect x="276" y="360" width="548" height="60" rx="4" fill="#010101" stroke="#1c1e20" stroke-width="5"/>`;
  s += key(888, 330, 150, 54, "▲", 28) + key(888, 394, 150, 54, "PROG", 24) + tx(140, 480, 24, "BASS · TREB", G);
  s += ["AM", "FM", "SEEK", "SCAN", "TAPE", "CD"].map((t, i) => key(250 + i * 101, 474, 94, 58, t, 25)).join("") + key(888, 474, 150, 58, "AUDIO", 25);
  return s;
}
const odometer = () => `<rect width="420" height="120" fill="#060707"/>` + tx(62, 86, 28, "ODO", LIT) + tx(226, 88, 66, "061993", LIT, mono) + tx(380, 86, 24, "MILE", LIT);
const telltales = () => {
  const c = "#5c1d16";
  let s = `<rect width="640" height="110" fill="#0a0a0b"/>`;
  s += `<g fill="none" stroke="#d63a22" stroke-width="6"><circle cx="176" cy="30" r="10" fill="#d63a22"/><path d="M160 86v-26q16 -16 32 0v26zM160 54l34 36"/></g>`;
  return s + `<g fill="none" stroke="${c}" stroke-width="5"><circle cx="264" cy="55" r="22"/><path d="M264 42v16M264 64v4M236 34q-14 21 0 42M292 34q14 21 0 42M334 40h48v32h-48zM344 40v-8h9v8M363 40v-8h9v8"/><path d="M420 62l14 -12h30l22 10v14h-44zM508 78v-36h14l8 -10h22l8 10h12v36z"/></g>` + tx(606, 66, 22, "ABS", "#6a4a1c");
};
const arrows = () => {
  const a = (x, d) => `<path d="M${x} 50l${44 * d} -36v20h${34 * d}v32h${-34 * d}v20z" fill="#1c6b4c"/>`;
  return `<rect width="200" height="100" fill="#0f1011"/>` + a(10, 1) + a(190, -1);
};
const airbag = () => `<rect width="400" height="140" fill="#0e0f10"/>` + tx(200, 58, 44, "SRS", "#3b3d40", 'letter-spacing="8"') + tx(200, 114, 44, "AIRBAG", "#3b3d40", 'letter-spacing="8"');
const mirrors = () =>
  `<rect width="240" height="240" fill="${BODY}"/><circle cx="120" cy="120" r="112" fill="#141517" stroke="#26282b" stroke-width="4"/>` + tx(48, 128, 30, "L", G) + tx(192, 128, 30, "R", G) + `<g fill="none" stroke="${G}" stroke-width="4"><path d="M106 60l14 -14l14 14M88 106l-14 14l14 14M152 106l14 14l-14 14"/></g>` + tx(120, 190, 25, "MIRROR", G);
const plate = () =>
  `<rect width="680" height="340" fill="#e8e6dc"/><rect x="8" y="8" width="664" height="324" rx="26" fill="none" stroke="#23262b" stroke-width="7"/>` +
  tx(340, 66, 40, "SUPRA TURBO", "#23262b", 'letter-spacing="8"') + `<g transform="translate(340 242) scale(0.82 1.18)">${tx(0, 0, 150, "A80 MK4", "#1d2025", 'letter-spacing="6"')}</g>` + tx(340, 304, 30, "1993 – 2002", "#23262b", 'letter-spacing="8"');
const shift = () =>
  `<rect width="240" height="240" fill="#0d0d0e"/><g fill="none" stroke="${W}" stroke-width="7"><path d="M84 72V168M128 72V168M172 72V168M40 72V120M40 120H172"/></g>` +
  [["R", 40, 58], ["1", 84, 58], ["3", 128, 58], ["5", 172, 58], ["2", 84, 214], ["4", 128, 214], ["6", 172, 214]].map(([t, x, y]) => tx(x, y, 44, t, W)).join("");
// hazard flasher, lamp dimmer, window, door lock
const switches = () =>
  `<rect width="640" height="160" fill="#101011"/><g fill="none" stroke="${G}" stroke-width="7"><path d="M80 34l44 78h-88zM80 62l20 36h-40z" stroke="#b9402c"/><path d="M226 80a18 18 0 1 1 28 0v16h-28zM240 24v-12M202 40l-9 -9M278 40l9 -9M190 74h-12M290 74h12"/><path d="M356 104v-40l24 -26h64v66zM356 74h88"/><path d="M536 74h48v40h-48zM546 74v-14a14 14 0 0 1 28 0v14"/></g>`;
const ribs = () => `<rect width="200" height="200" fill="#1c1d1f"/>` + Array.from({ length: 10 }, (_, i) => `<rect y="${i * 20}" width="200" height="9" fill="#0a0a0b"/>`).join("");

render(require("./mk4_decals.json"), { speedo, tach, aux, temp, fan: fanKnob, clock, shift, emblem, switches, seatbelt, tirepressure, keysA, keysB, radio, odometer, arrows, telltales, plate, airbag, mirrors, ribs }, process.argv[2]);
