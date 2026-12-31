import * as THREE from "three";
import { box, mesh, paint, PI, rod, surface, type Point as Point3 } from "../geometry";
import type { Seat } from "../raceway";
import type { Stuff } from "../stuff";
import type { Building, Circuit, Point } from "./circuit";
import { boxOf, type Kit } from "./kit";

// The buildings and bridges of the circuit, on the outlines that the map gives them.

export const words = (text: string, back: string, ink: string, width = 1024, height = 160, font = "italic 900") =>
  paint(width, height, (c) => {
    c.fillStyle = back;
    c.fillRect(0, 0, width, height);
    c.fillStyle = ink;
    c.font = `${font} ${Math.round(height * 0.72)}px Arial`;
    c.textAlign = "center";
    c.fillText(text, width / 2, height * 0.76, width * 0.94);
  });

export function buildings(kit: Kit, stuff: Stuff, circuit: Circuit, seats: Seat[], random: () => number) {
  const white = stuff.painted(0xdcd8cd, 0.5, 0, 0.5),
    sand = stuff.painted(0xb9a98a, 0.7, 0, 0.6),
    grey = stuff.painted(0x6e7173, 0.6, 0, 0.5),
    dark = stuff.painted(0x1b1f23, 0.5),
    frame = stuff.painted(0x2b3135, 0.42, 0.5),
    rail = stuff.steel(0xa9abad, 0.36),
    galvanised = stuff.steel(),
    glass = stuff.painted(0x0c1116, 0.06, 0.35, 0.15),
    slab = stuff.concrete(0xbdb9b0),
    plank = stuff.plank(),
    roofing = stuff.sheeting(0x8f9294, 4, 0.42, 0.55),
    siding = stuff.sheeting(0xc4c0b2, 5),
    shutter = stuff.sheeting(0xb4b5b2, 9, 0.5, 0.3),
    timber = stuff.painted(0x6d4a2e, 0.75, 0, 0.7),
    green = stuff.sheeting(0x4c5a45, 3),
    tube = stuff.glow(4.6, 4, 3.1),
    canopy = stuff.cloth(0xe4e0d4);
  const { level, put } = kit;
  const title = stuff.print(words("LAGUNA SECA", "#14181f", "#f6f1e6", 2048, 224), 0.45, 0.35);

  /** Puts someone where a building's own axes say. */
  const person = (at: { x: number; z: number; turn: number }, y: number, a: number, h: number, b: number, looks: number, sits = false) => {
    const [c, s] = [Math.cos(at.turn), Math.sin(at.turn)];
    seats.push({ at: [at.x + c * a + s * b, y + h, at.z + c * b - s * a], turn: at.turn + looks, sits });
  };
  const railing = (to: THREE.Group, a: Point3, b: Point3, high = 1.05) => {
    for (const f of [0.45, 1]) rod(to, rail, f === 1 ? 0.028 : 0.016, [a[0], a[1] + high * f, a[2]], [b[0], b[1] + high * f, b[2]], 6);
    const many = Math.max(1, Math.round(Math.hypot(b[0] - a[0], b[2] - a[2]) / 2));
    for (let i = 0; i <= many; i++) {
      const p = [0, 1, 2].map((k) => a[k] + ((b[k] - a[k]) * i) / many) as Point3;
      rod(to, rail, 0.022, p, [p[0], p[1] + high, p[2]], 6);
    }
  };
  /** The lowest of the land under a building, so that its walls reach the ground all round. */
  const footOf = (line: Point[]) => line.map(([x, z]) => circuit.land(x, z)).reduce((sum, h) => [Math.min(sum[0], h), Math.max(sum[1], h)], [1e9, -1e9]);

  const nearest = (line: Point[]) => {
    const [x, z] = [0, 1].map((k) => line.reduce((sum, p) => sum + p[k], 0) / line.length);
    let best = 0, gap = Infinity;
    for (let i = 0; i < circuit.n; i += 2) {
      const d = Math.hypot(circuit.x[i] - x, circuit.z[i] - z);
      if (d < gap) [gap, best] = [d, i];
    }
    return { x: circuit.x[best], z: circuit.z[best] };
  };

  /** Two floors of rooms behind glass with a terrace on top, looking out over the straight. */
  function suite(line: Point[]) {
    const at = boxOf(line, nearest(line)), [low, y] = footOf(line);
    put(at.x, y, at.z, at.turn, (to) => {
      const [d, l] = [at.deep, at.long];
      box(to, slab, 0, (low - y) / 2 - 0.1, 0, d + 1, y - low + 0.5, l + 1);
      box(to, white, 0, 3.05, 0, d, 0.5, l);
      box(to, white, 0, 6.25, 0, d, 0.55, l);
      for (const floor of [0.1, 3.3]) {
        box(to, sand, -0.4, floor + 1.4, 0, d - 1.2, 2.8, l - 0.4);
        const panes = mesh(to, new THREE.PlaneGeometry(l - 0.8, 2.3), stuff.windows(3.2, 2.3, floor + 0.35, 0.7), d / 2 - 0.96, floor + 1.5, 0);
        panes.rotation.y = PI / 2;
        for (let z = -l / 2 + 0.3; z <= l / 2; z += Math.max(2, (l - 0.6) / Math.round((l - 0.6) / 3.2))) box(to, white, d / 2 - 0.9, floor + 1.4, z, 0.2, 2.8, 0.24);
      }
      railing(to, [d / 2 - 0.08, 3.3, -l / 2 + 0.1], [d / 2 - 0.08, 3.3, l / 2 - 0.1]);
      for (const x of [-1, 1]) railing(to, [(x * d) / 2 - x * 0.08, 6.5, -l / 2 + 0.1], [(x * d) / 2 - x * 0.08, 6.5, l / 2 - 0.1]);
      for (const z of [-1, 1]) railing(to, [-d / 2 + 0.1, 6.5, (z * l) / 2 - z * 0.08], [d / 2 - 0.1, 6.5, (z * l) / 2 - z * 0.08]);
      // Awnings over part of the terrace.
      for (let z = -l / 2 + 4; z < l / 2 - 3; z += 8.4) {
        const rows: Point3[][] = Array.from({ length: 5 }, (_, i) => Array.from({ length: 5 }, (_, j) => {
          const [u, v] = [i / 2 - 1, j / 2 - 1];
          return [u * 2.6 - 1, 9.2 + 0.75 * (1 - Math.max(Math.abs(u), Math.abs(v))) - 0.1 * (1 - u * u) * (v * v), z + v * 3] as Point3;
        }));
        surface(to, canopy, rows);
        for (const u of [-1, 1]) for (const v of [-1, 1]) rod(to, rail, 0.03, [u * 2.6 - 1, 6.5, z + v * 3], [u * 2.6 - 1, 9.2, z + v * 3], 6);
      }
      for (let z = -l / 2 + 6; z < l / 2 - 5; z += 24) {
        const sign = mesh(to, new THREE.PlaneGeometry(8, 0.42), title, d / 2 + 0.02, 6.25, z);
        sign.rotation.y = PI / 2;
      }
    });
    for (let i = 0; i < at.long * 1.1; i++) person(at, y, at.deep / 2 - 0.5 - 1.6 * random() ** 2, random() < 0.7 ? 6.53 : 3.3, (random() - 0.5) * (at.long - 1.4), PI / 2 + (random() - 0.5) * 0.9);
  }

  /** Where the race is run from. */
  function tower(line: Point[]) {
    const at = boxOf(line, nearest(line)), [low, y] = footOf(line);
    put(at.x, y, at.z, at.turn, (to) => {
      const drum = (material: THREE.Material, r: number, h: number, up: number) => mesh(to, new THREE.CylinderGeometry(r, r, h, 6), material, 0, up + h / 2, 0);
      drum(sand, 3.6, 14.4 + y - low, low - y - 0.3);
      for (let floor = 0; floor < 5; floor++) {
        const up = floor * 3.05;
        drum(floor ? glass : siding, floor ? 4.55 : 4.4, 2.3, up + 0.5);
        drum(white, 5.1, 0.42, up + 2.72);
        if (floor) {
          drum(tube, 4.3, 0.05, up + 2.6);
          for (let i = 0; i < 6; i++) {
            const a = ((i + 0.5) * PI) / 3;
            box(to, white, Math.sin(a) * 4.45, up + 1.65, Math.cos(a) * 4.45, 0.16, 2.3, 0.16).rotation.y = a;
          }
        }
      }
      for (let i = 0; i < 6; i++) {
        const [a, b] = [i, i + 1].map((k) => (k * PI) / 3);
        railing(to, [Math.sin(a) * 4.9, 15.34, Math.cos(a) * 4.9], [Math.sin(b) * 4.9, 15.34, Math.cos(b) * 4.9]);
        if (i % 2) continue;
        const m = (a + b) / 2;
        const sign = mesh(to, new THREE.PlaneGeometry(4.6, 0.52), title, Math.sin(m) * 4.45, 14.55, Math.cos(m) * 4.45);
        sign.rotation.y = m;
      }
      rod(to, galvanised, 0.06, [0.6, 15.3, 0.4], [0.6, 21.4, 0.4], 8);
      for (const up of [18.2, 19.5, 20.6]) rod(to, galvanised, 0.02, [-0.1, up, 0.4], [1.3, up, 0.4], 6);
      box(to, grey, -1.4, 16.1, -0.9, 1.7, 1.4, 1.5);
    });
    for (let i = 0; i < 7; i++) person(at, y, 3.3 + random(), 15.36, (random() - 0.5) * 4, PI / 2);
  }

  /** Two dozen garages with rooms above, between the pit lane and the paddock. */
  function garages(line: Point[]) {
    const at = boxOf(line, nearest(line)), [low, y] = footOf(line);
    const numbers = stuff.print(
      paint(4096, 64, (c) => {
        c.fillStyle = "#b3201a";
        c.fillRect(0, 0, 4096, 64);
        c.fillStyle = "#f4efe4";
        c.font = "900 50px Arial";
        c.textAlign = "center";
        for (let i = 0; i < 24; i++) c.fillText(String(24 - i), ((i + 0.5) * 4096) / 24, 50);
      }),
      0.45,
    );
    put(at.x, y, at.z, at.turn, (to) => {
      const [d, l] = [at.deep, at.long], bay = (l - 0.8) / 24;
      box(to, slab, 0, (low - y) / 2 - 0.1, 0, d + 3, y - low + 0.35, l + 2);
      box(to, white, 0, 3.75, 0, d + 0.1, 0.7, l);
      box(to, white, 0.5, 7.0, 0, d + 2.6, 0.34, l + 0.8);
      box(to, dark, 0, 1.7, 0, 0.3, 3.4, l - 0.4);
      for (const side of [-1, 1]) {
        const strip = mesh(to, new THREE.PlaneGeometry(l - 0.8, 0.46), numbers, side * (d / 2 + 0.07), 3.76, 0);
        strip.rotation.y = (side * PI) / 2;
        const panes = mesh(to, new THREE.PlaneGeometry(l - 1, 2.1), stuff.windows(bay, 2.1, 4.45, 0.62), side * (d / 2 - (side > 0 ? 1.4 : 0.1)), 5.5, 0);
        panes.rotation.y = (side * PI) / 2;
      }
      box(to, sand, -0.7, 5.45, 0, d - 1.5, 2.8, l - 0.6);
      railing(to, [d / 2 - 0.06, 4.1, -l / 2 + 0.1], [d / 2 - 0.06, 4.1, l / 2 - 0.1]);
      for (let i = 0; i <= 24; i++) {
        const z = -l / 2 + 0.4 + i * bay;
        box(to, white, 0, 1.75, z, d, 3.5, 0.28);
        for (const side of [-1, 1]) box(to, white, side * (d / 2 - (side > 0 ? 1.34 : 0.05)), 5.45, z, 0.14, 2.8, 0.2);
        rod(to, rail, 0.05, [d / 2 + 0.9, 4, z], [d / 2 + 0.9, 6.9, z], 8);
        if (i === 24) break;
        for (const side of [-1, 1]) {
          const open = random() < (side > 0 ? 0.4 : 0.25);
          const up = open ? 3.05 : 1.7;
          box(to, shutter, side * (d / 2 - 0.25), up, z + bay / 2, 0.08, open ? 0.7 : 3.4, bay - 0.3);
          if (open) box(to, tube, side * 2.6, 3.28, z + bay / 2, 2.6, 0.05, 0.14);
        }
      }
    });
    for (let i = 0; i < 46; i++) person(at, y, at.deep / 2 + 0.45 + random() * 0.8, 0.08, (random() - 0.5) * (at.long - 4), PI / 2 + (random() - 0.5) * 3);
    for (let i = 0; i < 40; i++) person(at, y, at.deep / 2 - 0.55, 4.12, (random() - 0.5) * (at.long - 4), PI / 2 + (random() - 0.5) * 0.8);
  }

  /** Rows of planks on a steel frame. */
  function bleachers(line: Point[]) {
    const at = boxOf(line, nearest(line)), [low, y] = footOf(line);
    const [d, l] = [at.deep, at.long], rows = Math.floor(d / 0.95);
    put(at.x, low, at.z, at.turn, (to) => {
      for (let i = 0; i < rows; i++) {
        const [x, up] = [d / 2 - 0.5 - i * 0.95, y - low + 0.8 + i * 0.44];
        box(to, plank, x, up, 0, 0.62, 0.05, l);
        box(to, plank, x - 0.42, up + 0.42, 0, 0.3, 0.05, l);
        box(to, galvanised, x - 0.3, up + 0.2, 0, 0.03, 0.36, l);
      }
      const top = y - low + 0.8 + (rows - 1) * 0.44;
      for (let z = -l / 2 + 0.2; z <= l / 2; z += (l - 0.4) / Math.round(l / 5)) {
        rod(to, galvanised, 0.045, [d / 2 - 0.5, y - low + 0.72, z], [-d / 2 + 0.4, top - 0.06, z], 6);
        for (let i = 2; i < rows; i += 3) rod(to, galvanised, 0.04, [d / 2 - 0.5 - i * 0.95, 0, z], [d / 2 - 0.5 - i * 0.95, y - low + 0.75 + i * 0.44, z], 6);
        rod(to, galvanised, 0.03, [d / 2 - 2.4, 0.1, z], [-d / 2 + 0.6, top - 0.2, z], 6);
      }
      railing(to, [-d / 2 + 0.2, top + 0.05, -l / 2], [-d / 2 + 0.2, top + 0.05, l / 2], 1.3);
      for (const z of [-1, 1]) railing(to, [-d / 2 + 0.2, top + 0.05, (z * l) / 2], [d / 2 - 0.5, y - low + 0.85, (z * l) / 2], 1.1);
    });
    for (let i = 0; i < rows; i++)
      for (let z = -l / 2 + 0.5; z < l / 2 - 0.4; z += 0.58) if (random() < 0.34 + 0.2 * Math.sin(z * 0.31 + i)) person(at, y, d / 2 - 0.5 - i * 0.95 - 0.42, 0.8 + i * 0.44 + 0.45, z + random() * 0.1, PI / 2 + (random() - 0.5) * 0.7, true);
  }

  /** Sheds, offices and huts: walls, a roof, doors and windows. */
  function house({ line, kind, id }: Building) {
    const at = boxOf(line, nearest(line)), [low, y] = footOf(line);
    const high = kind === "hall" ? 5.4 : kind === "hut" ? 2.8 : 3.2;
    const wall = kind === "hall" ? stuff.sheeting([0xc4c0b2, 0x8d9aa0, 0xa8a493][id % 3], 5) : [white, sand, stuff.painted(0x7f8a86, 0.7, 0, 0.6)][id % 3];
    put(at.x, y, at.z, at.turn, (to) => {
      const [d, l] = [at.deep, at.long];
      box(to, wall, 0, (high + low - y - 0.2) / 2, 0, d, high + y - low + 0.2, l);
      const rise = Math.min(1.6, d * 0.14);
      for (const s of [-1, 1]) {
        const lid = box(to, kind === "hut" ? dark : roofing, (s * d) / 4 + s * 0.12, high + rise / 2 + 0.05, 0, Math.hypot(d / 2, rise) + 0.42, 0.08, l + 0.7);
        lid.rotation.z = -s * Math.atan2(rise, d / 2);
        const gable = new THREE.BufferGeometry();
        gable.setAttribute("position", new THREE.Float32BufferAttribute([-d / 2, high, 0, d / 2, high, 0, 0, high + rise, 0], 3));
        gable.setAttribute("uv", new THREE.Float32BufferAttribute([0, 0, 1, 0, 0.5, 1], 2));
        gable.setIndex(s > 0 ? [0, 1, 2] : [0, 2, 1]);
        gable.computeVertexNormals();
        mesh(to, gable, wall, 0, 0, (s * l) / 2);
      }
      if (kind === "hall") for (let z = -l / 2 + 3; z < l / 2 - 2; z += 6) box(to, shutter, d / 2 + 0.03, 2, z, 0.06, 4, 4);
      else {
        for (let z = -l / 2 + 1.4; z < l / 2 - 0.8; z += 2.6) box(to, glass, d / 2 + 0.01, 1.65, z, 0.05, 1.05, 1.5);
        box(to, dark, d / 2 + 0.02, 1.02, l / 2 - 0.75, 0.05, 2.04, 0.9);
      }
    });
  }

  /** Where the marshals stand, with their flags. */
  function post(line: Point[]) {
    const at = boxOf(line, nearest(line)), [low, y] = footOf(line);
    put(at.x, y, at.z, at.turn, (to) => {
      const [d, l] = [Math.min(at.deep, 3), Math.min(at.long, 3.4)];
      box(to, timber, 0, 0.3 + (low - y) / 2, 0, d + 1, 0.7 + y - low, l + 1);
      box(to, white, -d * 0.1, 1.2, 0, d * 0.8, 1.1, l);
      for (const s of [-1, 1]) for (const e of [-1, 1]) rod(to, white, 0.05, [(s * d) / 2 - 0.08 * s - (s > 0 ? d * 0.12 : 0), 1.6, (e * l) / 2 - 0.08 * e], [(s * d) / 2 - 0.08 * s - (s > 0 ? d * 0.12 : 0), 2.95, (e * l) / 2 - 0.08 * e], 6);
      box(to, stuff.painted(0xb3201a, 0.5), 0, 3.0, 0, d + 0.5, 0.12, l + 0.5);
      box(to, stuff.painted(0xd9a514, 0.6), d / 2 + 0.42, 1.0, l / 2 - 0.2, 0.05, 0.55, 0.7);
    });
    for (const b of [-0.7, 0.6]) person(at, y, 1.55, 0.66, b, PI / 2 + b * 0.4);
  }

  function tank(line: Point[], high: number) {
    const at = boxOf(line, nearest(line)), [low] = footOf(line);
    put(at.x, low, at.z, 0, (to) => {
      const r = at.deep / 2;
      mesh(to, new THREE.CylinderGeometry(r, r, high, 40, 1, true), green, 0, high / 2, 0);
      mesh(to, new THREE.ConeGeometry(r + 0.1, 0.9, 40), stuff.painted(0x59664f, 0.6), 0, high + 0.42, 0);
      railing(to, [r * 0.7, high + 0.1, r * 0.7], [r * 0.95, high + 0.1, 0]);
    });
  }

  for (const it of circuit.buildings) {
    if (it.kind === "stand") (it.id < 639859965 ? suite : bleachers)(it.line);
    else if (it.kind === "tower") tower(it.line);
    else if (it.kind === "garages") garages(it.line);
    else if (it.kind === "post") post(it.line);
    else if (it.kind === "tank") tank(it.line, it.high);
    else house(it);
  }

  // ---------------------------------------------------------------- bridges
  const roadAt = (along: number) => circuit.roadHeight(Math.floor(along / circuit.step) % circuit.n, 0, 0);
  const span = ([ax, az]: Point, [bx, bz]: Point, y: number, build: (to: THREE.Group, long: number) => void) => {
    put((ax + bx) / 2, y, (az + bz) / 2, Math.atan2(bx - ax, bz - az), (to) => build(to, Math.hypot(bx - ax, bz - az)));
  };
  /** A path on legs from one height to another. */
  const ramp = (a: Point, b: Point, from: number, to_: number, wide: number, material: THREE.Material) => {
    const long = Math.hypot(b[0] - a[0], b[1] - a[1]);
    put(a[0], 0, a[1], Math.atan2(b[0] - a[0], b[1] - a[1]), (to) => {
      const deck = box(to, material, 0, (from + to_) / 2 - 0.1, long / 2, wide, 0.2, Math.hypot(long, to_ - from) + 0.2);
      deck.rotation.x = -Math.atan2(to_ - from, long);
      for (const s of [-1, 1]) railing(to, [(s * wide) / 2, from, 0], [(s * wide) / 2, to_, long], 1.15);
      for (let z = 0; z <= long; z += Math.max(3, long / Math.max(1, Math.round(long / 5)))) {
        const [x, zz] = [a[0] + ((b[0] - a[0]) * z) / long, a[1] + ((b[1] - a[1]) * z) / long];
        const [g, up] = [circuit.land(x, zz), from + ((to_ - from) * z) / long];
        if (up - g > 0.5) for (const s of [-1, 1]) rod(to, galvanised, 0.09, [s * wide * 0.4, g - 0.3, z], [s * wide * 0.4, up - 0.1, z], 8);
      }
    });
  };
  const big = stuff.print(words("LAGUNA SECA", "#a31712", "#fbf6ea", 2048, 256), 0.42, 0.3);
  const bigDark = stuff.print(words("TSRM RACEWAY", "#14181f", "#fbf6ea", 2048, 256), 0.42, 0.3);
  const [arch, start, road, first, , wooden] = circuit.bridges;

  // Over the start: a covered bridge of steel, with the name of the place on both sides.
  {
    const [p0, p1, p2, p3, p4] = start.line, y = roadAt(28) + 5.5;
    ramp(p0, p1, circuit.land(...p0) + 0.1, y - 1.6, 2.4, slab);
    ramp(p1, p2, y - 1.6, y, 2.4, slab);
    span(p2, p3, y, (to, long) => {
      box(to, slab, 0, -0.12, 0, 2.9, 0.24, long);
      for (const s of [-1, 1]) {
        const x = s * 1.42;
        for (const up of [-0.35, 2.75]) box(to, white, x, up, 0, 0.2, 0.3, long + 0.4);
        const many = Math.round(long / 2.6);
        for (let i = 0; i <= many; i++) {
          const z = -long / 2 + (i * long) / many;
          box(to, white, x, 1.2, z, 0.14, 2.9, 0.14);
          if (i < many) rod(to, white, 0.05, [x, i % 2 ? 2.65 : -0.25, z], [x, i % 2 ? -0.25 : 2.65, z + long / many], 6);
        }
        const net = mesh(to, new THREE.PlaneGeometry(long, 2.9), stuff.wire(), s * 1.3, 1.2, 0);
        net.rotation.y = PI / 2;
        const uv = net.geometry.attributes.uv;
        for (let i = 0; i < 4; i++) uv.setXY(i, uv.getX(i) * long * 2.6, uv.getY(i) * 2.9 * 2.6);
        const sign = mesh(to, new THREE.PlaneGeometry(17, 2.05), big, s * 1.6, 1.2, 0);
        sign.rotation.y = (s * PI) / 2;
        box(to, dark, s * 1.54, 1.2, 0, 0.08, 2.15, 17.1);
        for (const e of [-1, 1]) for (const dx of [-1.1, 1.1]) mesh(to, new THREE.CylinderGeometry(0.17, 0.17, 7.5, 12), white, dx, -3.7, e * (long / 2 - 0.7));
      }
      box(to, roofing, 0, 2.95, 0, 3.3, 0.08, long + 0.6);
    });
    ramp(p3, p4, y, circuit.land(...p4) + 0.4, 2.4, slab);
  }

  // The arch over the way into turn 4.
  {
    const [p0, p1, p2, p3] = arch.line, y = roadAt(931) + 5.3;
    ramp(p0, p1, circuit.land(...p0) + 0.1, y, 2, timber);
    span(p1, p2, y, (to, long) => {
      box(to, slab, 0, -0.15, 0, 2.6, 0.3, long);
      const ring = (inner: number, outer: number, base: number) => {
        const shape = new THREE.Shape();
        const half = long / 2 + 0.6;
        const point = (a: number, r: number): [number, number] => [Math.cos(a) * half * r, base + Math.sin(a) * (4.2 + (r - 1) * 9)];
        for (let i = 0; i <= 40; i++) shape[i ? "lineTo" : "moveTo"](...point((i / 40) * PI, outer));
        for (let i = 40; i >= 0; i--) shape.lineTo(...point((i / 40) * PI, inner));
        return new THREE.ExtrudeGeometry(shape, { depth: 0.24, bevelEnabled: false });
      };
      for (const s of [-1, 1]) {
        const band = mesh(to, ring(0.95, 1.07, -1.1), stuff.painted(0xb3201a, 0.42), s > 0 ? 1.35 : -1.59, 0, 0);
        band.rotation.y = PI / 2;
        railing(to, [s * 1.25, 0, -long / 2], [s * 1.25, 0, long / 2], 1.15);
        const sign = mesh(to, new THREE.PlaneGeometry(15, 1.9), bigDark, s * 1.62, 0.9, 0);
        sign.rotation.y = (s * PI) / 2;
        box(to, dark, s * 1.55, 0.9, 0, 0.08, 2, 15.1);
        for (let i = -4; i <= 4; i++) {
          const z = (i / 5) * (long / 2), up = -1.1 + 4.05 * Math.sqrt(1 - (z / (long / 2 + 0.6)) ** 2);
          rod(to, rail, 0.03, [s * 1.45, 0, z], [s * 1.45, up, z], 6);
        }
        for (const e of [-1, 1]) mesh(to, new THREE.CylinderGeometry(0.22, 0.26, 6.2, 12), slab, s * 1.2, -3.1, (e * long) / 2);
      }
    });
    ramp(p2, p3, y, circuit.land(...p3) + 1.5, 2, timber);
  }

  // A footbridge of beams and planks before turn 5.
  {
    const [p0, p1, p2] = wooden.line, y = roadAt(1412) + 5.2;
    ramp(p0, p1, circuit.land(...p0) + 0.4, y, 2.2, timber);
    span(p1, p2, y, (to, long) => {
      box(to, timber, 0, -0.1, 0, 2.4, 0.16, long);
      for (const s of [-1, 1]) {
        box(to, timber, s * 1.05, -0.45, 0, 0.24, 0.6, long);
        for (const up of [0.5, 0.85, 1.2]) box(to, timber, s * 1.16, up, 0, 0.06, 0.12, long);
        for (let z = -long / 2; z <= long / 2; z += long / 16) box(to, timber, s * 1.12, 0.55, z, 0.12, 1.3, 0.12);
        const sign = mesh(to, new THREE.PlaneGeometry(9, 1.1), title, s * 1.24, 0.75, 0);
        sign.rotation.y = (s * PI) / 2;
        for (const e of [-1, 1]) for (const lean of [-0.4, 0.4]) rod(to, timber, 0.16, [s * (1.05 + 0.35), -5.3, e * (long / 2 - 1.2) + lean], [s * 1.05, -0.2, e * (long / 2 - 1.2)], 8);
      }
    });
    ramp(p2, [p2[0] - 3, p2[1] + 9], y, circuit.land(p2[0] - 3, p2[1] + 9) + 0.2, 2.2, timber);
  }

  // The public road that crosses on the climb, and the service road before turn 9.
  for (const [line, wide, at, over] of [[road.line, 9.4, 1834, 5.9], [first.line, 6, 2600, 5.3]] as const) {
    const [a, b] = line, y = Math.max(circuit.land(...a), circuit.land(...b), roadAt(at) + over) + 0.05;
    const [dx, dz] = [b[0] - a[0], b[1] - a[1]], size = Math.hypot(dx, dz);
    // On to the solid ground at both ends.
    const [p, q] = [[a[0] - (dx / size) * 9, a[1] - (dz / size) * 9], [b[0] + (dx / size) * 9, b[1] + (dz / size) * 9]] as Point[];
    span(p, q, y, (to, long) => {
      box(to, slab, 0, -0.45, 0, wide, 0.9, long);
      box(to, stuff.painted(0x3a3b3d, 0.9), 0, 0.012, 0, wide - 1, 0.02, long);
      for (const s of [-1, 1]) {
        box(to, slab, s * (wide / 2 - 0.16), 0.42, 0, 0.32, 0.9, long);
        railing(to, [s * (wide / 2 - 0.16), 0.87, -long / 2], [s * (wide / 2 - 0.16), 0.87, long / 2], 0.7);
        const sign = mesh(to, new THREE.PlaneGeometry(12, 0.86), wide > 7 ? big : title, s * (wide / 2 + 0.02), 0.0, 0);
        sign.rotation.y = (s * PI) / 2;
      }
      // The walls it rests on, and those that hold back the banks.
      const half = size / 2 - 3.2;
      for (const e of [-1, 1]) {
        box(to, slab, 0, -3.8, e * half, wide, 6, 1.1);
        for (const s of [-1, 1]) box(to, slab, s * (wide / 2 + 2.4), -4.4, e * (half + 1.6), 5.6, 5.4, 0.7).rotation.y = s * e * 0.55;
      }
    });
  }
}
