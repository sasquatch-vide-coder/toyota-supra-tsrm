import * as THREE from "three";
import { across, BARRIERS, EDGE, RETURN, type Side } from "./course";
import { box, mesh, paint, PI, rod, surface, type Point } from "./geometry";
import type { Site } from "./light";
import { STRIPES, type Seat } from "./raceway";
import type { Stuff } from "./stuff";

/**
 * What race teams bring along, to be put down anywhere: vans, trailers, tents, tires, cones, and those who belong to
 * them. `level` is the height of the ground at a place, and `motto` what the trailers say.
 */
export function outfit(group: THREE.Group, site: Site, stuff: Stuff, level = (_x: number, _z: number) => 0, motto = "DRAG RACING") {
  const people: Seat[] = [];
  let state = 311;
  const random = () => (state = (state * 16807) % 2147483647) / 2147483647;
  const dark = stuff.painted(0x15181b, 0.5),
    frame = stuff.painted(0x2b3135, 0.42, 0.5),
    alloy = stuff.steel(0xb4b6b8, 0.36),
    rubber = stuff.painted(0x18181a, 0.88, 0, 0.7),
    chrome = stuff.steel(0xc9cbcd, 0.22, 0.9),
    white = stuff.painted(0xe2dfd6, 0.34, 0.1, 0.35),
    red = stuff.painted(0xa31f18, 0.4),
    orange = stuff.painted(0xd4560f, 0.55),
    slab = stuff.concrete(),
    glass = stuff.painted(0x0b0f13, 0.06, 0.35, 0.15),
    lampGlow = stuff.glow(6.5, 5.6, 4.2),
    tail = stuff.glow(1.1, 0.05, 0.03);

  const liveries = new Map<string, THREE.Material>();
  /** Builds something round its own middle and then sets it down, turned. */
  const put = (x: number, z: number, turn: number, build: (to: THREE.Group) => void) => {
    const kit = new THREE.Group();
    build(kit);
    const matrix = new THREE.Matrix4().makeRotationY(turn).setPosition(x, level(x, z), z);
    for (const part of [...kit.children]) {
      part.applyMatrix4(matrix);
      group.add(part);
    }
  };
  const wheel = (to: THREE.Group, x: number, z: number, r = 0.34, side = 1) => {
    rod(to, rubber, r, [x - 0.11, r, z], [x + 0.11, r, z], 24);
    rod(to, chrome, r * 0.6, [x + side * 0.112, r, z], [x + side * 0.118, r, z], 20);
    rod(to, dark, r * 0.17, [x + side * 0.118, r, z], [x + side * 0.13, r, z], 10);
  };
  /** A shape seen from the side, drawn out across. */
  const slice = (to: THREE.Group, material: THREE.Material, line: [number, number][], from: number, to_: number, bevel = 0.05) => {
    const shape = new THREE.ExtrudeGeometry(new THREE.Shape(line.map(([z, y]) => new THREE.Vector2(z, y))), { depth: to_ - from - bevel * 2, bevelEnabled: bevel > 0, bevelSize: bevel, bevelOffset: -bevel, bevelThickness: bevel, bevelSegments: 3 });
    // The drawing's z runs along the car, its depth across.
    shape.applyMatrix4(new THREE.Matrix4().set(0, 0, 1, from + bevel, 0, 1, 0, 0, 1, 0, 0, 0, 0, 0, 0, 1));
    // That mirrors it, so every face has to be wound the other way round.
    for (const { array, itemSize } of Object.values(shape.attributes))
      for (let i = 0; i < array.length; i += itemSize * 3)
        for (let k = 0; k < itemSize; k++) [array[i + itemSize + k], array[i + itemSize * 2 + k]] = [array[i + itemSize * 2 + k], array[i + itemSize + k]];
    return mesh(to, shape, material);
  };

  const van = (x: number, z: number, turn: number, color: number) =>
    put(x, z, turn, (to) => {
      const body = stuff.painted(color, 0.28, 0.25, 0.25);
      slice(to, body, [[2.72, 0.42], [2.76, 0.95], [2.55, 1.18], [1.75, 1.32], [1.05, 2.28], [0.8, 2.42], [-2.62, 2.42], [-2.72, 2.3], [-2.72, 0.42]], -0.99, 0.99, 0.07);
      slice(to, dark, [[2.7, 0.3], [2.74, 0.52], [-2.76, 0.52], [-2.74, 0.3]], -0.97, 0.97, 0.02);
      for (const s of [-1, 1]) {
        slice(to, glass, [[1.62, 1.38], [1.06, 2.16], [0.3, 2.2], [0.3, 1.38]], s > 0 ? 0.985 : -1.0, s > 0 ? 1.0 : -0.985, 0);
        if (random() < 0.5) slice(to, glass, [[0.1, 1.38], [0.1, 2.2], [-2.35, 2.2], [-2.35, 1.38]], s > 0 ? 0.985 : -1.0, s > 0 ? 1.0 : -0.985, 0);
        for (const at of [0.2, -1.1]) box(to, dark, s * 0.998, 1.35, at, 0.008, 1.7, 0.014);
        box(to, dark, s * 1.0, 1.28, 0.12, 0.03, 0.04, 0.16);
        box(to, dark, s * 1.13, 1.5, 1.35, 0.24, 0.3, 0.12, 0.03);
        for (const at of [1.82, -1.72]) {
          rod(to, dark, 0.44, [s * 0.93, 0.4, at], [s * 1.0, 0.4, at], 24);
          wheel(to, s * 0.9, at, 0.36, s);
        }
        box(to, chrome, s * 0.68, 0.98, 2.74, 0.36, 0.2, 0.1, 0.03);
        box(to, tail, s * 0.9, 1.15, -2.73, 0.13, 0.46, 0.04);
      }
      const screen = mesh(to, new THREE.PlaneGeometry(1.72, 1.12), glass, 0, 1.79, 1.42);
      screen.rotation.x = -0.63;
      box(to, dark, 0, 0.86, 2.76, 1.0, 0.2, 0.05);
      box(to, dark, 0, 1.4, -2.735, 0.014, 1.8, 0.02);
      for (const s of [-1, 1]) box(to, glass, s * 0.45, 1.82, -2.735, 0.68, 0.66, 0.02);
      mesh(to, new THREE.PlaneGeometry(0.44, 0.13), white, 0, 0.72, -2.75).rotation.y = PI;
    });

  const trailer = (x: number, z: number, turn: number, name: string, color: string, open: boolean) =>
    put(x, z, turn, (to) => {
      const livery = name + color;
      const side = liveries.get(livery) ?? stuff.print(
        paint(1024, 384, (c) => {
          c.fillStyle = color;
          c.fillRect(0, 0, 1024, 384);
          STRIPES.forEach((tone, i) => {
            c.fillStyle = tone;
            c.beginPath();
            for (const [px, py] of [[640 + i * 70, 0], [700 + i * 70, 0], [520 + i * 70, 384], [460 + i * 70, 384]]) c.lineTo(px, py);
            c.fill();
          });
          c.fillStyle = color === "#e6e3da" ? "#15191f" : "#f6f1e6";
          c.font = "italic 900 120px Arial";
          c.fillText(name, 46, 190, 440);
          c.font = "bold 44px Arial";
          c.fillText(motto, 52, 256, 380);
        }),
        0.35,
      );
      liveries.set(livery, side);
      const skin = stuff.painted(color, 0.36, 0.1, 0.4);
      const [w, h, l] = [2.45, 2.35, 7.6];
      for (const s of [-1, 1]) {
        box(to, skin, (s * w) / 2, 0.55 + h / 2, 0, 0.06, h, l);
        const face = mesh(to, new THREE.PlaneGeometry(l - 0.2, h - 0.15), side, s * (w / 2 + 0.034), 0.55 + h / 2, 0);
        face.rotation.y = (s * PI) / 2;
        for (const y of [0.55, 0.55 + h]) box(to, alloy, s * (w / 2 + 0.02), y, 0, 0.08, 0.09, l + 0.04);
        for (const at of [-l / 2, l / 2]) box(to, alloy, (s * w) / 2, 0.55 + h / 2, at, 0.1, h, 0.1);
        for (const at of [-1.05, -0.2]) wheel(to, s * (w / 2 + 0.06), at, 0.36, s);
        box(to, dark, s * (w / 2 + 0.1), 0.82, -0.62, 0.36, 0.05, 2.0, 0.02);
        for (const at of [-3.4, 0, 3.4]) box(to, stuff.glow(2.2, 0.9, 0.12), s * (w / 2 + 0.05), 0.68, at, 0.02, 0.05, 0.1);
        rod(to, frame, 0.05, [s * 0.9, 0, 3.1], [s * 0.9, 0.55, 3.1], 8);
      }
      box(to, stuff.sheeting(0xd2d0c8, 4), 0, 0.57 + h, 0, w + 0.1, 0.06, l);
      box(to, frame, 0, 0.5, 0, w, 0.12, l);
      box(to, skin, 0, 0.55 + h / 2, l / 2, w, h, 0.06);
      for (const s of [-1, 1]) rod(to, frame, 0.05, [s * 0.8, 0.45, l / 2], [0, 0.45, l / 2 + 1.35], 8);
      rod(to, alloy, 0.05, [0, 0, l / 2 + 1.1], [0, 0.75, l / 2 + 1.1], 10);
      if (open) {
        // The tail let down as a ramp, and what is inside.
        const ramp = box(to, stuff.plank(), 0, 0.28, -l / 2 - 1.1, w - 0.1, 0.07, 2.28);
        ramp.rotation.x = -0.235;
        for (const s of [-1, 1]) {
          box(to, lampGlow, s * 0.7, 0.5 + h - 0.05, 0.5, 0.1, 0.04, 5);
          box(to, red, s * 0.9, 1.05, 1.6, 0.55, 0.95, 1.7, 0.02);
          box(to, frame, s * 1.0, 1.95, 1.3, 0.35, 0.5, 2.8, 0.02);
        }
        for (let i = 0; i < 3; i++) rod(to, rubber, 0.32, [-0.9 + i * 0.3, 0.9, 3.2], [-0.66 + i * 0.3, 0.9, 3.2], 20);
        const spot = new THREE.Vector3(0, 0, -l / 2 - 0.6).applyAxisAngle(new THREE.Vector3(0, 1, 0), turn);
        site.lamp(x + spot.x, level(x, z) + 1.6, z + spot.z, 0xffe0b4, 1.5, 1.3);
      } else {
        box(to, skin, 0, 0.55 + h / 2, -l / 2, w, h, 0.06);
        box(to, alloy, 0, 0.55 + h / 2, -l / 2 - 0.04, 0.05, h * 0.94, 0.04);
      }
      for (const s of [-1, 1]) box(to, tail, s * 1.05, 0.62, -l / 2 - 0.05, 0.22, 0.1, 0.03);
    });

  const tires = (x: number, z: number, many: number, painted = false, r = 0.33) => {
    const foot = level(x, z);
    for (let i = 0; i < many; i++) {
      const ring = mesh(group, new THREE.TorusGeometry(r * 0.72, r * 0.3, 10, 26), painted ? (i % 2 ? white : red) : rubber, x + (random() - 0.5) * 0.04, foot + 0.105 + i * 0.2, z + (random() - 0.5) * 0.04);
      ring.rotation.x = PI / 2;
    }
  };
  const cone = (x: number, z: number) => {
    const foot = level(x, z);
    box(group, orange, x, foot + 0.02, z, 0.36, 0.04, 0.36);
    mesh(group, new THREE.CylinderGeometry(0.03, 0.13, 0.62, 18), orange, x, foot + 0.35, z);
    mesh(group, new THREE.CylinderGeometry(0.062, 0.088, 0.16, 18), white, x, foot + 0.41, z);
  };
  const tent = (x: number, z: number, turn: number, color: number, second: number, size = 3) =>
    put(x, z, turn, (to) => {
      const [half, eaves, top] = [size / 2, 2.25, 3.15];
      const roof = stuff.cloth(color),
        flap = stuff.cloth(second);
      for (let side = 0; side < 4; side++) {
        const a = (side * PI) / 2;
        const at = (u: number, v: number, y: number): Point => [u * Math.cos(a) - v * Math.sin(a), y, u * Math.sin(a) + v * Math.cos(a)];
        // The cloth sags a little between its ribs.
        const rows: Point[][] = [];
        for (let i = 0; i <= 6; i++) {
          const f = i / 6,
            wide = half * (1 - f) + 0.02;
          rows.push(Array.from({ length: 7 }, (_, j) => at(-wide + (2 * wide * j) / 6, half * (1 - f) + 0.02, eaves + (top - eaves) * f - 0.09 * Math.sin(f * PI) - 0.05 * Math.sin((j / 6) * PI) * (1 - f))));
        }
        surface(to, roof, rows);
        surface(to, side % 2 ? roof : flap, [0, 1].map((k) => Array.from({ length: 13 }, (_, j) => at(-half + (size * j) / 12, half + 0.02, eaves - k * (0.24 + 0.06 * (j % 2))))));
        rod(to, alloy, 0.022, at(-half, half, 0), at(-half, half, eaves), 8);
        for (const f of [0.25, 0.75]) rod(to, alloy, 0.012, at(-half, half, eaves - 0.35), at(-half + size * f, half, eaves), 6);
      }
      // A bench, a chest of tools, a cool box and somewhere to sit.
      box(to, alloy, -half + 0.45, 0.74, 0, 0.6, 0.04, 1.8);
      for (const dz of [-0.8, 0.8]) for (const dx of [0.2, 0.7]) rod(to, frame, 0.015, [-half + dx, 0, dz], [-half + dx, 0.74, dz], 6);
      box(to, red, half - 0.5, 0.52, -half + 0.6, 0.72, 0.9, 0.46, 0.02);
      for (let i = 0; i < 5; i++) box(to, chrome, half - 0.5, 0.2 + i * 0.17, -half + 0.84, 0.6, 0.02, 0.02);
      box(to, white, -half + 0.5, 0.92, 0.5, 0.36, 0.32, 0.5, 0.03);
      box(to, dark, -half + 0.42, 0.85, -0.3, 0.3, 0.2, 0.4);
      for (const dx of [0.1, 0.75]) {
        box(to, stuff.cloth(second), dx, 0.42, 0.6, 0.48, 0.03, 0.44);
        box(to, stuff.cloth(second), dx, 0.72, 0.84, 0.48, 0.5, 0.03).rotation.x = 0.2;
        for (const [a, b] of [[-0.22, 0.4], [0.22, 0.4], [-0.22, 0.82], [0.22, 0.82]]) rod(to, alloy, 0.012, [dx + a, 0, b], [dx + a, 0.62, b], 6);
      }
    });

  /** People stand about, mostly facing whatever is at (x, z). */
  const group_ = (x: number, z: number, many: number, wide: number) => {
    for (let i = 0; i < many; i++) {
      const a = random() * 2 * PI,
        r = wide * (0.55 + 0.45 * random());
      const [px, pz] = [x + Math.cos(a) * r, z + Math.sin(a) * r];
      people.push({ at: [px, level(px, pz), pz], turn: Math.atan2(x - px, z - pz) + (random() - 0.5) * 1.1, sits: false });
    }
  };

  return { people, random, put, van, trailer, tires, cone, tent, gather: group_, dark, frame, alloy, chrome, white, red, orange, slab, lampGlow, wheel, slice, glass, tail };
}

/** Where the teams camp between the road back and the lanes. */
export function paddock(group: THREE.Group, site: Site, stuff: Stuff) {
  const { people, random, put, van, trailer, tires, cone, tent, gather, dark, frame, alloy, chrome, white, red, orange, slab, lampGlow, wheel } = outfit(group, site, stuff);
  const TEAMS: [name: string, color: string, tent: number, second: number, van: number][] = [
    ["SUPRA", "#e6e3da", 0xa82119, 0xe8e4d8, 0x8f9498],
    ["2JZ POWER", "#16191e", 0x1d2a44, 0xe9a51c, 0xe4e1d8],
    ["CELICA", "#8f1d16", 0xe6e2d6, 0xa82119, 0x23303f],
    ["7M TURBO", "#223650", 0xe0931a, 0x17191c, 0xb5b2a8],
  ];
  for (const side of [-1, 1] as Side[]) {
    const at = (out: number) => across(side, out);
    const pick = (i: number) => TEAMS[(i + (side > 0 ? 2 : 0)) % 4];
    // Two camps on the island between the road back and the lanes.
    [[24.2, 42, 0.12], [24, 27.5, -0.06]].forEach(([out, z, turn], i) => {
      const [name, color, roof, second, paintwork] = pick(i);
      const way = side * PI * 0.5 + turn;
      trailer(at(out - 1), z, way + (side > 0 ? 0 : 0), name, color, i === 0);
      tent(at(out - 7.6), z - 3.2, turn, roof, second);
      van(at(out - 6.5), z + 3.6, -way + 0.5, paintwork);
      tires(at(out - 5.2), z - 4.4, 4);
      tires(at(out - 4.5), z - 4.2, 3);
      tires(at(out - 4.8), z - 3.6, 2);
      gather(at(out - 7.6), z - 0.9, 4, 1.5);
      gather(at(out - 3), z - 3.4, 3, 1.2);
    });
    // Behind the apron, before the garages.
    for (let i = 0; i < 3; i++) {
      const [, , roof, second, paintwork] = pick(i + 1);
      const x = at(7 + i * 11.5);
      if (i % 2) van(x, 75.6, side * 1.35 + 0.1 * i, paintwork);
      else tent(x, 74.6, 0.06 * i, roof, second);
      gather(x + 3.2, 74.4, 3, 1.3);
      tires(x - 3, 77.6, 3 + (i % 3));
    }
    // Cones where the wide part begins, and tires at the ends of the walls.
    for (let i = 0; i < 5; i++) cone(at(10 + i * 1.6), 51.4 + i * 0.5 - (i === 4 ? 0.4 : 0));
    for (const [from] of BARRIERS.slice(1)) for (let i = 0; i < 3; i++) for (let k = 0; k < 2; k++) tires(at(EDGE + 0.35 + k * 0.62), from + 0.42 + i * 0.6, 4, true);
    // Lamps over all this.
    for (const [out, z] of [[RETURN - 7, 50.5], [RETURN - 6.4, 22], [22, 79]]) {
      const x = at(out);
      mesh(group, new THREE.CylinderGeometry(0.06, 0.11, 8.2, 12), alloy, x, 4.1, z);
      box(group, slab, x, 0.15, z, 0.6, 0.42, 0.6);
      for (const s of [-1, 1]) {
        rod(group, alloy, 0.035, [x, 7.9, z], [x + s * 1.05, 8.2, z], 8);
        box(group, frame, x + s * 1.25, 8.2, z, 0.62, 0.1, 0.26, 0.03);
        box(group, lampGlow, x + s * 1.25, 8.14, z, 0.52, 0.02, 0.2);
      }
      site.lamp(x, 6.2, z, 0xffc98a, 1.1, 2.6);
    }
  }

  // Something to eat, and those who wait for it.
  const [sx, sz] = [across(1, 21), 74.8];
  put(sx, sz, PI, (to) => {
    const sheet = stuff.sheeting(0xb4392a, 5, 0.42, 0.2);
    for (const [px, pz, w, d] of [[0, -1.15, 5, 0.08], [-2.46, 0, 0.08, 2.3], [2.46, 0, 0.08, 2.3]]) box(to, sheet, px, 1.65, pz, w, 2.3, d);
    box(to, sheet, 0, 0.95, 1.15, 5, 0.9, 0.08);
    box(to, sheet, 0, 2.62, 1.15, 5, 0.36, 0.08);
    box(to, white, 0, 2.84, 0, 5.2, 0.1, 2.6);
    box(to, frame, 0, 0.45, 0, 5, 0.14, 2.3);
    box(to, chrome, 0, 1.42, 1.32, 4.9, 0.05, 0.42);
    box(to, chrome, 0, 1.2, -0.8, 4.4, 0.9, 0.5);
    for (let i = 0; i < 6; i++) box(to, [red, white, orange, dark][i % 4], -1.9 + i * 0.72, 1.86, -0.95, 0.4, 0.3, 0.2);
    box(to, lampGlow, 0, 2.7, 0.2, 4, 0.04, 0.14);
    box(to, lampGlow, 0, 2.7, -0.5, 4, 0.04, 0.14);
    for (const s of [-1, 1]) wheel(to, s * 1.6, 1.0, 0.33, s);
    const awning: Point[][] = [0, 1].map((k) => Array.from({ length: 11 }, (_, i) => [-2.5 + i * 0.5, 2.78 - k * 0.42, 1.2 + k * 1.35] as Point));
    surface(to, stuff.cloth(0xe6e1d3), awning);
    for (let i = 0; i < 10; i += 2) surface(to, stuff.cloth(0xb7271c), awning.map((row, k) => row.slice(i, i + 2).map(([px, y, pz]) => [px, y + 0.012 + k * 0.001, pz] as Point)));
    const menu = stuff.print(
      paint(1024, 160, (c) => {
        c.fillStyle = "#1a1512";
        c.fillRect(0, 0, 1024, 160);
        c.fillStyle = "#ffcf6a";
        c.font = "900 104px Arial";
        c.textAlign = "center";
        c.fillText("BURGERS  ·  COLD DRINKS", 512, 116, 960);
      }),
      0.4, 1.6,
    );
    mesh(to, new THREE.PlaneGeometry(4.6, 0.72), menu, 0, 3.3, 0.9);
    box(to, frame, 0, 3.3, 0.85, 4.7, 0.8, 0.08);
  });
  site.lamp(sx, 1.9, sz - 1.9, 0xffc47a, 3.2, 1.6);
  for (let i = 0; i < 6; i++) people.push({ at: [sx - 1.4 + (i % 2) * 0.9 + random() * 0.3, 0, sz - 2.3 - i * 0.62], turn: 0.1 * (random() - 0.5), sits: false });
  for (let i = 0; i < 5; i++) people.push({ at: [sx - 1.9 + i * 0.95, 0.52, sz + 0.2], turn: PI, sits: false });

  // Marshals and mechanics behind the wall by the tower.
  for (const [out, z, turn] of [[9.9, 9.2, 1.5], [9.7, 10.4, 1.9], [10.6, 14.4, 2.2], [9.6, 21.2, 1.7], [10.2, 22.1, 1.2]]) people.push({ at: [across(-1, out), 0, z], turn, sits: false });
  for (const [out, z, turn] of [[9.7, 13.6, -1.5], [10.1, 14.8, -1.9], [9.6, 20.5, -1.3], [10.8, 17.2, -1.2]]) people.push({ at: [across(1, out), 0, z], turn, sits: false });
  for (let i = 0; i < 46; i++) people.push({ at: [across(random() < 0.5 ? -1 : 1, 27.2 + random() * 1.2), 0, 14 - random() * 118], turn: random() * 6.28, sits: false });
  return people;
}
