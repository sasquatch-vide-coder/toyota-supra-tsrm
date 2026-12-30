import * as THREE from "three";
import { box, mesh, paint, PI, rod, surface, type Point } from "./geometry";
import type { Site } from "./light";
import type { Stuff } from "./stuff";

/** Someone watching: where their feet or their seat are, which way they look, and whether they sit. */
export type Seat = { at: Point; turn: number; sits: boolean };

const banner = (width: number, height: number, back: string, draw: (c: CanvasRenderingContext2D) => void) =>
  paint(width, height, (c) => {
    c.fillStyle = back;
    c.fillRect(0, 0, width, height);
    draw(c);
  });
export const STRIPES = ["#e9b21f", "#ee6a18", "#cf2415"];

/** TSRM RACEWAY on a dark board, with the three slanted bars. */
const sign = () =>
  banner(2048, 256, "#131a22", (c) => {
    c.transform(1, 0, -0.28, 1, 80, 0);
    STRIPES.forEach((color, i) => {
      c.fillStyle = color;
      c.fillRect(36 + i * 85, 44, 72, 165);
    });
    c.font = "900 219px Arial";
    c.fillStyle = "#fff8ee";
    c.fillText("TSRM", 332, 205, 696);
    c.font = "bold 145px Arial";
    c.fillText("RACEWAY", 1101, 184, 822);
  });
const words = (text: string, back: string, ink: string, width = 1024, height = 160) =>
  banner(width, height, back, (c) => {
    c.fillStyle = ink;
    c.font = `800 ${Math.round(height * 0.66)}px Arial`;
    c.textAlign = "center";
    c.fillText(text, width / 2, height * 0.74, width - 60);
  });

export function raceway(group: THREE.Group, site: Site, stuff: Stuff) {
  const seats: Seat[] = [];
  const frame = stuff.painted(0x2b3135, 0.42, 0.5),
    dark = stuff.painted(0x14181b, 0.5),
    galvanised = stuff.steel(),
    rail = stuff.steel(0xa9abad, 0.36),
    red = stuff.painted(0x9c1a14, 0.4),
    pale = stuff.painted(0xc9c5b8, 0.55),
    charcoal = stuff.painted(0x3a3f43, 0.6),
    yellow = stuff.painted(0xdc9a16, 0.45),
    slab = stuff.concrete(0xbdb9b0),
    plank = stuff.plank(),
    siding = stuff.sheeting(0xb9b6ab, 5),
    darkSiding = stuff.sheeting(0x3b4043, 6),
    roofing = stuff.sheeting(0x8f9294, 4, 0.42, 0.55),
    shutter = stuff.sheeting(0x9a9c9b, 9, 0.5, 0.35),
    tube = stuff.glow(5.2, 4.5, 3.5),
    ember = stuff.glow(4.4, 0.35, 0.12);
  const logo = stuff.print(sign(), 0.42, 0.42);
  const poster = (map: THREE.Texture, x: number, y: number, z: number, width: number, height: number, turn: number, glow = 0) =>
    (mesh(group, new THREE.PlaneGeometry(width, height), map === logo.map ? logo : stuff.print(map, 0.5, glow), x, y, z).rotation.y = turn);

  function railing(x: number, y: number, start: number, end: number, across = false) {
    const length = end - start;
    const place = (at: number): [number, number] => (across ? [at, x] : [x, at]);
    for (let i = 0, n = Math.round(length / 1.5); i <= n; i++) {
      const [px, pz] = place(start + (length * i) / n);
      box(group, rail, px, y + 0.54, pz, 0.045, 1.08, 0.045);
    }
    for (const h of [0.12, 0.36, 0.6, 0.84, 1.08]) {
      const [px, pz] = place((start + end) / 2);
      const thick = h > 1 ? 0.055 : 0.022;
      box(group, rail, px, y + h, pz, across ? length : thick, thick, across ? thick : length);
    }
  }
  /** A roller door, pulled up part of the way, with a lit workshop behind it. */
  function door(x: number, z: number, width: number, height: number, face: 1 | -1, raised: number, across = false) {
    const put = (material: THREE.Material, out: number, y: number, along: number, thick: number, h: number, wide: number) =>
      across ? box(group, material, x + along, y, z + out * face, wide, h, thick) : box(group, material, x + out * face, y, z + along, thick, h, wide);
    const down = height * (1 - raised);
    put(shutter, 0.02, height - down / 2, 0, 0.05, down, width - 0.12);
    put(dark, 0.05, height - down + 0.03, 0, 0.09, 0.09, width - 0.12);
    put(frame, 0.02, height + 0.13, 0, 0.34, 0.3, width + 0.16);
    for (const s of [-1, 1]) {
      put(frame, 0.05, height / 2, (s * width) / 2, 0.14, height, 0.13);
      put(yellow, 0.42, 0.5, s * (width / 2 + 0.14), 0.13, 1, 0.13);
    }
    if (raised > 0.05) {
      put(charcoal, -3.2, height / 2, 0, 0.1, height, width);
      put(slab, -1.6, 0.01, 0, 3.3, 0.03, width);
      for (const s of [-1, 1]) {
        put(tube, -1.6, height - 0.16, s * width * 0.24, 0.12, 0.05, width * 0.36);
        put(s > 0 ? red : charcoal, -2.8, 0.5, s * width * 0.3, 0.6, 1, width * 0.24);
      }
      for (let i = 0; i < 4; i++) put(dark, -2.9, 0.11 + i * 0.21, 0, 0.62, 0.19, 0.62);
      const [lx, lz] = across ? [x, z - 1.6 * face] : [x - 1.6 * face, z];
      site.lamp(lx, height - 0.6, lz, 0xffd9a8, 2.4, 1.5);
    }
  }
  const lampUnder = (x: number, y: number, z: number, length: number, across = false) => {
    box(group, frame, x, y + 0.045, z, across ? length + 0.1 : 0.17, 0.06, across ? 0.17 : length + 0.1);
    box(group, tube, x, y, z, across ? length : 0.09, 0.04, across ? 0.09 : length);
    site.lamp(x, y - 0.5, z, 0xffcf96, 0.85, 1.5);
  };

  // ------------------------------------------------ the starter's bridge, over the way to the line
  for (const x of [-6.65, 13.65]) {
    box(group, siding, x, 3.35, 28, 4.4, 6.7, 6);
    box(group, slab, x, 0.55, 28, 4.6, 1.1, 6.18);
    for (const s of [-1, 1]) for (const z of [24.97, 31.03]) box(group, frame, x + 2.16 * s, 3.6, z, 0.2, 7.2, 0.2);
    box(group, red, x, 4.61, 24.94, 4.3, 0.24, 0.16);
    mesh(group, new THREE.PlaneGeometry(2.6, 1.25), stuff.windows(2.6, 1.25, 2.55), x, 3.17, 24.9).rotation.y = PI;
    for (const dx of [-1.32, -0.44, 0.44, 1.32]) box(group, frame, x + dx, 3.17, 24.86, 0.06, 1.3, 0.09);
    for (const y of [2.52, 3.82]) box(group, frame, x, y, 24.86, 2.72, 0.07, 0.12);
    box(group, dark, x + (x < 0 ? -1.4 : 1.4), 1.1, 24.96, 0.95, 2.1, 0.08);
    lampUnder(x, 4.36, 24.7, 1.5, true);
  }
  box(group, dark, 3.5, 6.5, 28, 25, 0.9, 6.6);
  for (let i = 0; i < 9; i++) box(group, frame, 3.5, 5.98, 25 + i * 0.74, 24, 0.3, 0.12);
  for (let i = 0; i < 5; i++) lampUnder(-1.1 + i * 2.3, 5.78, 28, 1.6, true);
  mesh(group, new THREE.PlaneGeometry(23, 2.2), stuff.windows(2.3, 2.2, 7.06), 3.5, 8.16, 25.1).rotation.y = PI;
  mesh(group, new THREE.PlaneGeometry(23, 2.2), stuff.windows(2.3, 2.2, 7.06), 3.5, 8.16, 30.9);
  for (const s of [-1, 1]) mesh(group, new THREE.PlaneGeometry(5.8, 2.2), stuff.windows(2.9, 2.2, 7.06), 3.5 + 11.5 * s, 8.16, 28).rotation.y = (PI / 2) * s;
  for (let i = 0; i <= 20; i++) for (const z of [25.04, 30.96]) box(group, i % 5 ? frame : rail, -8 + i * 1.15, 8.16, z, i % 5 ? 0.06 : 0.12, 2.4, 0.1);
  for (const h of [7.0, 9.4]) box(group, pale, 3.5, h, 28, 24.7, 0.2, 6.7);
  box(group, roofing, 3.5, 9.66, 28, 25.6, 0.22, 7.9);
  box(group, red, 3.5, 9.66, 24.02, 25.7, 0.3, 0.12);
  box(group, frame, 3.5, 6.38, 24.63, 24, 1.73, 0.25);
  poster(logo.map!, 3.5, 6.38, 24.48, 13.5, 1.69, PI);
  poster(logo.map!, 3.5, 6.38, 31.36, 13.5, 1.69, 0);
  for (const x of [-4, 11]) {
    box(group, pale, x, 10.1, 28.6, 1.5, 0.7, 1.1);
    for (let i = 0; i < 5; i++) box(group, dark, x - 0.5 + i * 0.25, 10.1, 28.02, 0.16, 0.5, 0.04);
  }

  // ------------------------------------------------ garages at the back of the apron
  for (let i = 0; i < 6; i++) {
    const x = -21.5 + i * 10;
    box(group, siding, x, 2.6, 87.3, 9.96, 5.2, 5.6);
    box(group, siding, x, 4.35, 82.8, 9.96, 1.7, 3.4);
    for (const s of [-1, 1]) box(group, siding, x + s * 4.34, 1.75, 82.8, 1.28, 3.5, 3.4);
    door(x, 81.05, 7.4, 3.5, -1, [0.72, 0, 1, 0.35, 0, 0.85][i], true);
    box(group, red, x, 4.35, 81.02, 9.96, 0.3, 0.1);
    box(group, frame, x - 4.98, 2.6, 81, 0.16, 5.2, 0.2);
    poster(words(String(i + 1), "#16191c", "#f0ede4", 160, 160), x - 4.2, 4.72, 80.96, 0.62, 0.62, PI);
    lampUnder(x, 4.02, 80.7, 2.2, true);
  }
  box(group, roofing, 3.5, 5.36, 85, 61, 0.2, 11.6);
  box(group, frame, 3.5, 5.2, 79.3, 61, 0.36, 0.16);

  // ------------------------------------------------ race control: garages, a balcony and two storeys of windows
  box(group, siding, -15.55, 1.62, -6, 4.9, 3.24, 21);
  box(group, siding, -14.6, 6.1, -6, 6.8, 5.68, 21);
  for (const z of [-16.4, 4.4]) box(group, slab, -13.5, 1.62, z, 7.9, 3.24, 0.4);
  for (let i = 0; i < 4; i++) {
    const z = 1.86 - 5.25 * i;
    box(group, slab, -10.1, 1.62, z + 2.62, 0.66, 3.24, 0.5);
    door(-9.86, z, 4.5, 2.72, 1, [0.45, 1, 0, 0.7][i]);
    lampUnder(-8.6, 3.06, z, 2.2);
    box(group, frame, -8.22, 1.64, z + 2.38, 0.14, 3.28, 0.14);
    poster(words(["TIMING", "TECH", "MEDICAL", "FIRE"][i], "#101417", "#efece2", 512, 96), -9.55, 2.98, z, 1.7, 0.3, PI / 2, 0.3);
  }
  box(group, dark, -13, 3.29, -6, 10.16, 0.28, 21.67);
  box(group, slab, -13, 3.45, -6, 10.24, 0.1, 21.72);
  railing(-8.02, 3.5, -16.7, 4.7);
  railing(-16.72, 3.5, -10, -8, true);
  for (const [y, x, height] of [[4.82, -9.95, 2.2], [7.92, -9.12, 2]] as const) {
    mesh(group, new THREE.PlaneGeometry(21, height), stuff.windows(2.625, height, y - height / 2), x + 0.1, y, -6).rotation.y = PI / 2;
    box(group, dark, x - 0.3, y, -6, 0.7, height + 0.16, 21.02);
    for (let j = 0; j <= 16; j++) box(group, j % 4 ? frame : rail, x + 0.15, y, 4.5 - j * 1.3125, j % 4 ? 0.09 : 0.14, height + 0.1, j % 4 ? 0.055 : 0.13);
    for (const dy of [-height / 2, height * 0.28, height / 2]) box(group, frame, x + 0.15, y + dy, -6, 0.1, 0.06, 21.02);
    for (const [z, turn] of [[-16.58, PI], [4.58, 0]] as const) {
      mesh(group, new THREE.PlaneGeometry(7.4, height), stuff.windows(2.47, height, y - height / 2), -13.4, y, z).rotation.y = turn;
      for (let j = 0; j <= 6; j++) box(group, frame, -9.7 - j * 1.233, y, z, 0.07, height + 0.1, 0.12);
    }
  }
  box(group, darkSiding, -13.5, 6.35, -6, 9.5, 1.28, 21.91);
  box(group, frame, -13.5, 6.35, -6, 9.6, 1.31, 12.68);
  poster(logo.map!, -8.66, 6.35, -6, 10.4, 1.29, PI / 2);
  for (const y of [5.67, 7.01, 8.96]) box(group, dark, -13.5, y, -6, 9.84, 0.11, 22.04);
  box(group, siding, -13.5, 9.247, -6, 9.54, 0.5, 21.71);
  box(group, roofing, -13.5, 9.62, -6, 11.9, 0.16, 23.4);
  box(group, frame, -7.58, 9.55, -6, 0.14, 0.34, 23.4);
  box(group, red, -7.5, 9.55, -6, 0.05, 0.2, 23.4);
  for (let i = 0; i < 10; i++) {
    box(group, frame, -8.6, 9.33, 4.69 - i * 2.42, 1.9, 0.14, 0.09);
    if (i % 2) lampUnder(-8.33, 9.2, 4.69 - i * 2.42, 1.1);
  }
  // Plant, dishes and aerials on the roof.
  for (const z of [-14.2, -10.6, 1]) {
    box(group, pale, -13, 10.25, z, 2.4, 1, 1.5);
    for (let i = 0; i < 6; i++) box(group, dark, -11.78, 9.95 + i * 0.13, z, 0.03, 0.06, 1.2);
    rod(group, frame, 0.42, [-13, 10.76, z], [-13, 10.86, z], 20);
  }
  for (const z of [-15.6, 3.6]) {
    rod(group, rail, 0.04, [-9.4, 9.7, z], [-9.4, 14.6, z]);
    for (let j = 0; j < 5; j++) rod(group, rail, 0.014, [-9.4, 12 + j * 0.5, z - 0.55 + j * 0.06], [-9.4, 12 + j * 0.5, z + 0.55 - j * 0.06], 5);
    box(group, ember, -9.4, 14.66, z, 0.1, 0.12, 0.1);
  }
  const dish = mesh(group, new THREE.SphereGeometry(0.85, 24, 10, 0, PI * 2, 0, 0.95), pale, -11.4, 11.1, -7);
  dish.rotation.set(-0.7, 0.5, PI);
  rod(group, rail, 0.05, [-11.4, 9.7, -7], [-11.4, 10.5, -7]);
  for (const s of [-1, 1]) rod(group, galvanised, 0.055, [-10.0, 3.6, -6 + s * 10.62], [-10.0, 9.3, -6 + s * 10.62]);
  // The stair to the balcony.
  for (let i = 0; i < 24; i++) {
    const z = 4.76 + i * 0.308;
    box(group, galvanised, -9.15, 3.38 - i * 0.142, z, 1.94, 0.05, 0.3);
    if (i % 4 === 0) for (const x of [-8.16, -10.14]) rod(group, rail, 0.026, [x, 3.42 - i * 0.142, z], [x, 4.45 - i * 0.142, z]);
  }
  for (const x of [-8.16, -10.14]) {
    for (const h of [0.35, 0.7, 1.06]) rod(group, rail, h > 1 ? 0.034 : 0.016, [x, 3.48 + h, 4.6], [x, 0.07 + h, 12]);
    rod(group, frame, 0.1, [x, 3.24, 4.5], [x, -0.12, 12]);
  }
  for (let i = 0; i < 14; i++) if (i % 5 !== 3) seats.push({ at: [-8.5 - (i % 3) * 0.32, 3.5, 3.6 - i * 1.42], turn: PI / 2, sits: false });

  // ------------------------------------------------ grandstands under cantilevered roofs
  const stand = (s: 1 | -1, start: number, rows: number, bays: number, roofed: boolean, full: number) => {
    const x = 3.5 + 16 * s,
      length = bays * 13.6,
      middle = start - length / 2,
      deep = rows * 0.79;
    for (let row = 0; row < rows; row++) {
      const y = 0.92 + row * 0.388,
        pos = x + s * row * 0.79;
      box(group, plank, pos, y, middle, 0.6, 0.05, length);
      box(group, galvanised, pos - s * 0.36, y - 0.17, middle, 0.03, 0.3, length);
      for (let k = 0; k < bays; k++) {
        const z = start - 6.8 - k * 13.6;
        // Benches, and backs of coloured plastic that spell out a stripe.
        box(group, plank, pos + s * 0.1, y + 0.42, z, 0.3, 0.045, 12.1);
        box(group, row % 5 === 2 ? pale : row % 5 < 2 ? red : charcoal, pos + s * 0.3, y + 0.62, z, 0.035, 0.24, 12.1);
        for (let leg = 0; leg <= 4; leg++) box(group, frame, pos + s * 0.12, y + 0.21, z - 5.9 + leg * 2.95, 0.05, 0.4, 0.04);
        // The aisle beside it, with half steps edged in yellow.
        const aisle = z + 6.8;
        if (k) {
          box(group, plank, pos - s * 0.2, y + 0.19, aisle, 0.4, 0.05, 1.2);
          box(group, yellow, pos - s * 0.4, y + 0.19, aisle, 0.03, 0.055, 1.2);
        }
      }
      for (let k = 0; k < bays; k++)
        for (let i = 0; i < 20; i++) {
          const luck = Math.abs(Math.sin(row * 127.1 + k * 311.7 + i * 74.7 + s * 19.3) * 43758.5) % 1;
          const cluster = 0.5 + 0.5 * Math.sin(i * 0.7 + k * 2.3 + row * 0.6 + s);
          if (luck > full * (0.62 + 0.55 * cluster)) continue;
          const up = luck < 0.05;
          seats.push({ at: [pos + s * 0.1, y + (up ? 0.025 : 0.44), start - 0.95 - k * 13.6 - i * 0.61], turn: (-s * PI) / 2 + (luck * 7 % 1 - 0.5) * 0.7 - s * 0.22, sits: !up });
        }
    }
    // Raking steel below, bolted to feet of concrete.
    for (let i = 0; i <= bays * 2; i++) {
      const z = start - (i * length) / (bays * 2);
      rod(group, frame, 0.07, [x - s * 0.3, 0.6, z], [x + s * deep, 0.55 + rows * 0.388, z]);
      for (let j = 0; j <= 3; j++) {
        const f = j / 3;
        rod(group, frame, 0.05, [x + s * deep * f, 0, z], [x + s * deep * f, 0.6 + rows * 0.388 * f, z]);
        if (j) rod(group, frame, 0.03, [x + s * deep * (f - 1 / 3), 0.1, z], [x + s * deep * f, 0.5 + rows * 0.388 * f, z]);
        box(group, slab, x + s * deep * f, 0.05, z, 0.5, 0.24, 0.5);
      }
    }
    railing(x - s * 0.52, 0.92, start - length + 0.2, start - 0.2);
    const top = 0.92 + rows * 0.388;
    railing(x + s * (deep + 0.02), top, start - length, start);
    for (const z of [start, start - length])
      for (const h of [0.5, 1.02]) rod(group, rail, 0.026, [x - s * 0.4, 0.92 + h, z], [x + s * deep, top + h, z]);
    if (!roofed) return;
    for (let i = 0; i <= bays * 1.25; i++) {
      const z = start - (i * length) / (bays * 1.25);
      box(group, frame, x + s * (deep + 0.6), 4.7, z, 0.3, 9.4, 0.24);
      box(group, slab, x + s * (deep + 0.6), 0.2, z, 0.9, 0.7, 0.9);
      const [near, far] = [x - s * 0.9, x + s * (deep + 0.6)];
      rod(group, frame, 0.09, [far, 7.1, z], [near, 9.5, z]);
      rod(group, frame, 0.075, [far, 9.05, z], [near, 9.6, z]);
      for (let j = 0; j < 8; j++) {
        const [a, b] = [j / 8, (j + 1) / 8];
        const low = (f: number) => THREE.MathUtils.lerp(9.5, 7.1, f),
          high = (f: number) => THREE.MathUtils.lerp(9.6, 9.05, f),
          at = (f: number) => THREE.MathUtils.lerp(near, far, f);
        rod(group, frame, 0.034, [at(a), j % 2 ? low(a) : high(a), z], [at(b), j % 2 ? high(b) : low(b), z], 6);
      }
    }
    const span = deep + 2.6;
    const tilt = -s * 0.055;
    for (let j = 0; j < 8; j++) box(group, frame, x - s * 0.9 + s * (j + 0.4) * (span / 8), 9.72 - (j + 0.4) * (span / 8) * 0.055, middle, 0.08, 0.14, length + 1.2);
    box(group, roofing, x - s * 1 + (s * span) / 2, 9.8 - span * 0.0275, middle, span, 0.07, length + 1.6).rotation.z = tilt;
    box(group, frame, x - s * 1.04, 9.72, middle, 0.12, 0.5, length + 1.7);
    box(group, red, x - s * 1.11, 9.6, middle, 0.03, 0.16, length + 1.7);
    // Lights and loudspeakers under the edge.
    for (let i = 0; i < bays * 2; i++) {
      const z = start - ((i + 0.5) * length) / (bays * 2);
      lampUnder(x + s * 2.4, 9.05, z, 2.4);
      if (i % 3 === 1) {
        box(group, dark, x - s * 0.75, 9.12, z + 2, 0.4, 0.62, 0.5).rotation.z = s * 0.35;
        box(group, charcoal, x - s * 0.95, 9.05, z + 2, 0.03, 0.5, 0.4).rotation.z = s * 0.35;
      }
    }
  };
  stand(1, 12, 13, 5, true, 0.8);
  stand(-1, -34, 11, 5, true, 0.82);
  stand(1, -74, 7, 4, false, 0.62);
  stand(-1, -118, 7, 4, false, 0.5);

  // Names along the front of the roofs.
  for (const [s, from] of [[1, 12], [-1, -34]] as const)
    ["TSRM RACEWAY", "QUARTER MILE", "SUPRA NATIONALS"].forEach((text, i) => poster(words(text, "#12171c", "#f4efe4", 1400, 128), 3.5 + s * 14.85, 10.18, from - 13 - i * 21, 11, 1, (-s * PI) / 2, 0.55));

  // ------------------------------------------------ flags
  const flags: THREE.BufferGeometry[] = [];
  const pole = (x: number, z: number, height: number, tone: number) => {
    rod(group, rail, 0.05, [x, 0, z], [x, height, z], 10);
    mesh(group, new THREE.SphereGeometry(0.09, 12, 8), yellow, x, height + 0.05, z);
    const flag = new THREE.PlaneGeometry(2.6, 1.5, 18, 6).translate(1.32, 0, 0);
    const color = new THREE.Color(["#c22216", "#e8e4d8", "#e9a51c", "#1b2230"][tone % 4]);
    const count = flag.attributes.position.count;
    flag.setAttribute("color", new THREE.Float32BufferAttribute(Array.from({ length: count }, () => color.toArray()).flat(), 3));
    flag.setAttribute("pole", new THREE.Float32BufferAttribute(Array.from({ length: count }, () => [x, height - 0.85, z]).flat(), 3));
    flags.push(flag);
  };
  for (let i = 0; i < 9; i++) pole(3.5 + 13.4, -136 - i * 11, 8.4, i);
  for (let i = 0; i < 5; i++) pole(3.5 - 13.4, -180 - i * 11, 8.4, i + 1);
  for (let i = 0; i < 6; i++) pole(-26 + i * 11.8, 78.4, 7.6, i);
  for (const x of [-9.4, 16.4]) pole(x, 24.2, 13.4, x > 0 ? 0 : 2);

  // Bunting between the poles of the bridge.
  const bunting: Point[][] = [];
  for (let i = 0; i <= 40; i++) {
    const f = i / 40,
      drop = 7.2 - 1.1 * Math.sin(f * PI);
    bunting.push([[-4.4 + f * 15.8, drop, 24.9], [-4.4 + f * 15.8, drop - (i % 2 ? 0.02 : 0.24), 24.9]]);
  }
  surface(group, stuff.cloth(0xb9281b), bunting);
  return { seats, flags };
}
