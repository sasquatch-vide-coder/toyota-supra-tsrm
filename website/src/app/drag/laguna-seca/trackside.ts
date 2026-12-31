import * as THREE from "three";
import { banner } from "../barriers";
import { box, mesh, paint, PI, rod } from "../geometry";
import type { Site } from "../light";
import { outfit } from "../paddock";
import type { Seat } from "../raceway";
import type { Stuff } from "../stuff";
import { words } from "./buildings";
import type { Circuit, Point } from "./circuit";
import type { Kit } from "./kit";
import { gather, watch } from "./watch";

// What stands along the road and in the paddock: walls, tires, fences, boards, flags, trucks, parked cars and people.

const HIGH = 1.06; // of the tire walls, five tires

/** `wild` is how thick grass and brush stand somewhere, from 0 to 1. */
export function trackside(group: THREE.Group, kit: Kit, site: Site, stuff: Stuff, circuit: Circuit, seats: Seat[], random: () => number) {
  const { level, trace, sweep, cover, sheet, put } = kit;
  const guard = watch(circuit);
  /** How far out the first wall stands beside the road, or 0. */
  const behind = (along: number, side: number) => guard.wallAt(along, side)?.far ?? 0;
  const cast = stuff.concrete(0xc6c3ba, 0.8),
    steel = stuff.steel(0x7d8185, 0.42),
    dark = stuff.painted(0x1b1f23, 0.5),

    wire = stuff.wire();
  const boards = [
    banner("LAGUNA SECA", "#13161e", "#ffffff", true),
    banner("TOYOTA", "#c8231b"),
    banner("SUPRA", "#e6e4da", "#1a2028", true),
    banner("TSRM RACEWAY", "#e9e7dd", "#1e262d", true),
    banner("2JZ-GTE", "#e9a51c", "#17191e"),
    banner("7M-GTE", "#1d3a5c", "#f2efe6"),
    banner("TSRM", "#a31712", "#ffffff", true),
  ].map((map) => stuff.print(map, 0.42));

  // ---------------------------------------------------------------- walls
  /** Woven wire on posts, along a way. */
  const fence = (way: ReturnType<typeof trace>, high: number, from = 0) => {
    const net = sweep(way, [[0, from], [0, high]], wire);
    const uv = net.geometry.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 2.6, uv.getY(i) * 2.6);
    let last = -9;
    for (const { x, z, along } of way) {
      if (along - last < 3.4) continue;
      last = along;
      const y = level(x, z);
      rod(group, steel, 0.036, [x, y - 0.2, z], [x, y + high + 0.05, z], 7);
    }
    sweep(way, [[-0.02, high], [0, high + 0.03], [0.02, high]], steel);
  };
  let turn = 0;
  circuit.walls.forEach(({ kind, line }, nr) => {
    const closed = kind === "tires";
    const by = circuit.locate(...line[0]);
    const along = by?.along ?? -1, side = by && by.off > 0 ? 1 : -1;
    const straight = by !== undefined && (along > 3240 || along < 420);
    let path = closed && line[0][0] === line[line.length - 1][0] && line[0][1] === line[line.length - 1][1] ? line.slice(0, -1) : line;
    if (closed) {
      // With its outside to the right of the way round.
      const area = path.reduce((sum, [ax, az], i) => sum + ax * path[(i + 1) % path.length][1] - path[(i + 1) % path.length][0] * az, 0);
      if (area > 0) path = [...path].reverse();
      const way = trace(path, 3, true);
      const colors: [number, [number, number]] = straight && side > 0 ? [0xd9a514, [4, 1]] : nr % 3 ? [0xd8d4c8, [7, 1]] : [0xb3201a, [6, 1]];
      const tires = stuff.stacks(...colors);
      sweep(way, [[0, -0.25], [0, HIGH]], tires);
      cover(way.slice(0, -1).map(({ x, z }) => [x, z] as Point), tires, (x, z) => level(x, z) + HIGH);
    } else {
      const way = trace(path, 3);
      const long = way[way.length - 1].along;
      sweep(way, [[-0.29, -0.3], [-0.29, 0.08], [-0.17, 0.27], [-0.115, 0.87], [-0.095, 0.89], [0.095, 0.89], [0.115, 0.87], [0.17, 0.27], [0.29, 0.08], [0.29, -0.3]], cast);
      if (long > 24) fence(way, straight ? 3.6 : 2.6, 0.86);
      // Boards on the side that the road is on.
      if (by && long > 30 && (straight || nr % 2 === 0))
        for (let i = 2; i + 3 < way.length; i += straight ? 4 : 9) {
          const [a, b] = [way[i], way[Math.min(way.length - 1, i + 2)]];
          const near = circuit.locate(a.x, a.z);
          if (!near) continue;
          const road = circuit.place(near.along);
          const left = (road.x - a.x) * a.dz - (road.z - a.z) * a.dx > 0 ? 1 : -1;
          const set = (p: typeof a): Point => [p.x + p.dz * left * 0.2, p.z - p.dx * left * 0.2];
          // Reads from left to right as seen from the road.
          const ends = left > 0 ? [set(b), set(a)] : [set(a), set(b)];
          sheet(boards[turn++ % boards.length], ends[0], ends[1], 0.2, 0.84);
        }
    }
  });

  // ---------------------------------------------------------------- boards beside the road
  const facing = (along: number) => circuit.place(along).yaw;
  /** A board on two posts, seen by those who come towards it. */
  const board = (along: number, off: number, wide: number, high: number, up: number, face: THREE.Material) => {
    const { x, z } = circuit.place(along, off);
    put(x, level(x, z), z, facing(along), (to) => {
      box(to, dark, 0, up + high / 2, -0.05, wide + 0.06, high + 0.06, 0.06);
      mesh(to, new THREE.PlaneGeometry(wide, high), face, 0, up + high / 2, 0.012);
      for (const s of [-1, 1]) box(to, steel, s * wide * 0.36, (up + high * 0.6) / 2 - 0.15, -0.1, 0.06, up + high * 0.6 + 0.3, 0.05);
    });
  };
  const count = [3, 2, 1].map((n) =>
    stuff.print(
      paint(256, 384, (c) => {
        c.fillStyle = "#efece1";
        c.fillRect(0, 0, 256, 384);
        c.fillStyle = "#b3201a";
        for (let i = 0; i < n; i++) c.fillRect(0, 300 + i * 28 - (n - 1) * 0, 256, 16);
        c.fillStyle = "#14181f";
        c.font = "900 300px Arial";
        c.textAlign = "center";
        c.fillText(String(n), 128, 254);
      }),
      0.5, 0.12,
    ),
  );
  const outside = (along: number, side: number, more: number) => {
    const wall = behind(along, side), edge = circuit.edge(side, Math.floor(along / circuit.step) % circuit.n, 0);
    return Math.max(edge + 2.3, wall ? Math.min(edge + more, wall - 0.9) : edge + more) * side;
  };
  for (const [corner, from] of circuit.braking) {
    const turnIn = circuit.corners.find(([no]) => parseInt(no) === corner)![2];
    // On the outside of the corner, where the car comes along.
    const bend = facing(turnIn + 60) - facing(turnIn);
    const side = Math.sin(bend) > 0 ? -1 : 1;
    count.forEach((face, i) => board(from + ((turnIn - from) * i) / 3, outside(from + ((turnIn - from) * i) / 3, side, 3.2), 0.86, 1.28, 0.35, face));
  }
  circuit.corners.forEach(([no, , from, apex]) => {
    const bend = facing(apex + 30) - facing(apex - 30);
    const side = Math.sin(bend) > 0 ? -1 : 1;
    const face = stuff.print(words(no, "#c8231b", "#fbf6ea", 256, 256, "900"), 0.5, 0.12);
    board(from + (apex - from) * 0.35, outside(from + (apex - from) * 0.35, side, 6.5), 1.1, 1.1, 1.25, face);
  });

  // ---------------------------------------------------------------- water
  for (const { line } of circuit.water) {
    const low = Math.min(...line.map(([x, z]) => circuit.land(x, z))) + 0.06;
    const lake = cover(line, stuff.water(), () => low);
    lake.castShadow = false;
  }

  // ---------------------------------------------------------------- the paddock
  const { van, trailer, tent, tires, cone, people, slice, wheel, glass, tail, chrome, frame, lampGlow } = outfit(group, site, stuff, level, "ROAD RACING");
  /** A place by the garages: so far along them, and so far out into the paddock. */
  const u = [0.8064, 0.5914], v = [-0.5914, 0.8064];
  const lot = (a: number, b: number) => [361.6 + u[0] * a + v[0] * b, -116.6 + u[1] * a + v[1] * b] as const;
  const along = Math.atan2(u[0], u[1]);
  const saloon = (x: number, z: number, turn: number, color: number, tall = 1) =>
    put(x, level(x, z), z, turn, (to) => {
      const body = stuff.painted(color, 0.24, 0.3, 0.12);
      const roof = 1.0 + 0.42 * tall;
      slice(to, body, [[2.16, 0.36], [2.2, 0.66], [1.95, 0.8], [0.95, 0.94], [-1.7, 0.98], [-2.14, 0.92], [-2.2, 0.62], [-2.14, 0.34]], -0.86, 0.86, 0.06);
      slice(to, glass, [[1.0, 0.92], [0.25, roof - 0.04], [-0.95, roof - 0.04], [-1.72, 0.96]], -0.75, 0.75, 0.05);
      slice(to, body, [[0.32, roof - 0.05], [0.2, roof + 0.02], [-0.9, roof + 0.02], [-1.05, roof - 0.05]], -0.7, 0.7, 0.02);
      for (const s of [-1, 1]) {
        for (const at of [1.32, -1.3]) wheel(to, s * 0.8, at, 0.31, s);
        box(to, chrome, s * 0.62, 0.68, 2.2, 0.32, 0.12, 0.05, 0.01);
        box(to, tail, s * 0.64, 0.74, -2.2, 0.36, 0.13, 0.04);
      }
    });
  const COLORS = [0x8b9095, 0xd9d6cc, 0x16181b, 0x7f1a16, 0x1f3350, 0x3c4246, 0xb9b6ab, 0x2f4a3c, 0xc0301f, 0x545a60];
  const TEAMS: [string, string, number, number][] = [["SUPRA", "#e6e3da", 0xa82119, 0xe8e4d8], ["2JZ POWER", "#16191e", 0x1d2a44, 0xe9a51c], ["CELICA", "#8f1d16", 0xe6e2d6, 0xa82119], ["7M TURBO", "#223650", 0xe0931a, 0x17191c]];
  const free = (x: number, z: number, room: number) => {
    const by = circuit.locate(x, z);
    if (by && Math.abs(by.off) < circuit.edge(by.off, by.station, by.share) + 14) return false;
    return !circuit.buildings.some(({ line }) => line.some(([bx, bz]) => Math.hypot(bx - x, bz - z) < room)) && circuit.kindAt(x, z) === circuit.kinds.paved;
  };
  for (const [row, b] of [[0, 27], [1, 50], [2, 74]]) for (let i = 0; i < 9 - row; i++) {
    const [x, z] = lot(48 - i * 13.4 - row * 3, b);
    if (!free(x, z, 9)) continue;
    const [name, color, roof, second] = TEAMS[(i + row) % 4];
    trailer(x, z, along + PI / 2 + (random() - 0.5) * 0.05, name, color, random() < 0.45);
    const [tx, tz] = lot(48 - i * 13.4 - row * 3 - 4.6, b - 1);
    tent(tx, tz, along + (random() - 0.5) * 0.08, roof, second);
    if (random() < 0.5) tires(...lot(48 - i * 13.4 - row * 3 - 2.3, b - 3.6), 4);
    const [sx, sz] = lot(48 - i * 13.4 - row * 3 - 5, b + 5.4);
    if (random() < 0.75) van(sx, sz, along + PI / 2 + 0.06, COLORS[Math.floor(random() * 10)]);
    else saloon(sx, sz, along - PI / 2, COLORS[Math.floor(random() * 10)]);
    for (let k = 0; k < 4; k++) people.push({ at: [tx + (random() - 0.5) * 4, level(tx, tz), tz + (random() - 0.5) * 4], turn: random() * 6.28, sits: false });
  }
  // Rows of cars between the garages and the offices, as they were on the day of the photograph.
  for (const [a, b, many] of [[-66, 22, 14], [-66, 28, 14], [-104, 26, 12], [-124, 40, 10]]) for (let i = 0; i < many; i++) {
    const [x, z] = lot(a - i * 0.0, b + 8 + i * 2.7);
    if (free(x, z, 6) && random() < 0.85) saloon(x, z, along + (i % 2 ? 0 : PI) + (random() - 0.5) * 0.04, COLORS[Math.floor(random() * 10)], random() < 0.25 ? 1.7 : 1);
  }
  // Up on the terrace behind the suites, and wherever else cars are left along the roads.
  let left = 150;
  for (let tries = 0; tries < 9000 && left; tries++) {
    const [x, z] = [(random() - 0.5) * 1500, (random() - 0.5) * 1300];
    if (!free(x, z, 7) || x > 60 && x < 440 && z > -260 && z < 20) continue;
    if (![[4, 0], [-4, 0], [0, 4], [0, -4]].every(([dx, dz]) => circuit.kindAt(x + dx, z + dz) === circuit.kinds.paved)) continue;
    // Side by side, a few at a time.
    const way = random() * PI, many = 1 + Math.floor(random() * 6);
    for (let k = 0; k < many && left; k++) {
      const [px, pz] = [x + Math.cos(way) * k * 2.7, z - Math.sin(way) * k * 2.7];
      if (!free(px, pz, 7) || !guard.sheltered(px, pz)) break;
      if (random() < 0.12) van(px, pz, way, COLORS[Math.floor(random() * 10)]);
      else saloon(px, pz, way, COLORS[Math.floor(random() * 10)], random() < 0.35 ? 1.75 : 1);
      left--;
    }
  }
  for (let i = 0; i < 7; i++) cone(...lot(66, -8 + i * 2.2));

  // Lamps on poles, along the garages and across the paddock.
  for (const [a, b] of [[-50, 14], [-15, 14], [20, 14], [55, 14], [-60, 62], [-20, 62], [20, 62], [-150, 30], [-190, 42]]) {
    const [x, z] = lot(a, b), y = level(x, z);
    mesh(group, new THREE.CylinderGeometry(0.06, 0.11, 9, 10), steel, x, y + 4.5, z);
    for (const s of [-1, 1]) {
      rod(group, steel, 0.035, [x, y + 8.7, z], [x + s * 1.05, y + 9, z], 6);
      box(group, frame, x + s * 1.25, y + 9, z, 0.62, 0.1, 0.26, 0.03);
      box(group, lampGlow, x + s * 1.25, y + 8.94, z, 0.52, 0.02, 0.2);
    }
  }

  // ---------------------------------------------------------------- flags
  const flags: THREE.BufferGeometry[] = [];
  const pole = (x: number, z: number, high: number, tone: number) => {
    const y = level(x, z);
    rod(group, steel, 0.05, [x, y - 0.3, z], [x, y + high, z], 8);
    const flag = new THREE.PlaneGeometry(2.6, 1.5, 18, 6).translate(1.32, 0, 0);
    const color = new THREE.Color(["#c22216", "#e8e4d8", "#e9a51c", "#1b2230", "#1f4f8a"][tone % 5]);
    const count = flag.attributes.position.count;
    flag.setAttribute("color", new THREE.Float32BufferAttribute(Array.from({ length: count }, () => color.toArray()).flat(), 3));
    flag.setAttribute("pole", new THREE.Float32BufferAttribute(Array.from({ length: count }, () => [x, y + high - 0.85, z]).flat(), 3));
    flags.push(flag);
  };
  const flagAt = (at: number, side: number, more: number, i: number) => {
    const wall = behind(at, side);
    if (!wall) return;
    const { x, z } = circuit.place(at, side * (wall + more));
    pole(x, z, 8.2, i);
  };
  for (let i = 0; i < 14; i++) flagAt(3392 + i * 13, -1, 2.4, i);
  for (let i = 0; i < 6; i++) flagAt(500 + i * 13, -1, 5, i);
  for (let i = 0; i < 6; i++) flagAt(2425 + i * 12, 1, 6, i);

  // ---------------------------------------------------------------- those who came to watch
  const ROOFS = [0xe6e2d6, 0xa82119, 0x1d2a44, 0xe9a51c, 0x2f5c94, 0x3f6b48];
  const crowd = gather(circuit, guard, random);
  for (const line of crowd.fences) fence(trace(line, 2.5), 1.5);
  crowd.tents.forEach(({ x, z, turn: way }, i) => tent(x, z, way, ROOFS[i % 6], ROOFS[(i + 1) % 6]));
  const seating = [0x23407a, 0x8c1f1a, 0x2b2e31].map((color) => stuff.cloth(color));
  for (const { at: [x, , z], turn: way, sits } of crowd.seats) if (sits) put(x, level(x, z), z, way, (to) => {
    const cloth = seating[Math.floor(random() * 3)];
    box(to, cloth, 0, 0.4, -0.02, 0.5, 0.025, 0.44);
    box(to, cloth, 0, 0.68, -0.29, 0.5, 0.42, 0.025).rotation.x = -0.2;
    for (const s of [-0.25, 0.25]) {
      rod(to, steel, 0.012, [s, -0.05, 0.2], [s, 0.42, -0.24], 5);
      rod(to, steel, 0.012, [s, -0.05, -0.24], [s, 0.42, 0.2], 5);
      rod(to, steel, 0.012, [s, 0.4, -0.23], [s, 0.9, -0.33], 5);
    }
  });
  const camps: Point[] = [];
  // Campers up on the hills, each on the nearest level place to where it would like to be.
  for (const [x, z, way] of [[-120, 250, 0.4], [-105, 262, 0.6], [-60, 270, 0.5], [60, 240, 1.2], [75, 250, 1.4], [330, 330, 2], [345, 345, 2.1], [-320, 60, 0.2], [-330, 75, 0.3]]) {
    for (let k = 0; k < 900; k++) {
      const r = 2.4 * Math.sqrt(k), [px, pz] = [x + Math.cos(k * 2.4) * r, z + Math.sin(k * 2.4) * r];
      const taken = [...camps.map(([cx, cz]) => [cx, cz, 11]), ...crowd.tents.map((it) => [it.x, it.z, 7]), ...crowd.seats.map(({ at }) => [at[0], at[2], 6])];
      if (!guard.fits(px, pz, 3, 0.12) || taken.some(([cx, cz, room]) => Math.hypot(cx - px, cz - pz) < room)) continue;
      camps.push([px, pz]);
      van(px, pz, way, COLORS[Math.floor(random() * 10)]);
      const [tx, tz] = [px + Math.cos(way) * 3.6, pz - Math.sin(way) * 3.6];
      if (guard.fits(tx, tz, 1.7, 0.12)) tent(tx, tz, way, ROOFS[Math.floor(random() * 6)], 0xe6e2d6);
      break;
    }
  }
  seats.push(...crowd.seats, ...people);
  return flags;
}
