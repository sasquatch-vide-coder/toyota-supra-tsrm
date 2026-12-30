import * as THREE from "three";
import { across, APRON, BARRIERS, EDGE, END, EXITS, LANE, MIDDLE, RAILS, RETURN, ROAD, ROADS, SAND, type Side } from "./course";
import { box, mesh, paint, PI, rod } from "./geometry";
import type { Site } from "./light";
import { tarmac } from "./pavement";
import type { Stuff } from "./stuff";

// Everything a car passes on its way back from the finish: the roads, the rails and the signs.

const SIDES: Side[] = [-1, 1];
type Spot = [out: number, z: number];

/** A strip of ground along a line, `from` and `to` metres to the outside of it, with the texture laid in metres. */
function ribbon(side: Side, line: Spot[], from: number, to: number, y: number) {
  const places: number[] = [],
    index: number[] = [],
    uv: number[] = [];
  line.forEach(([out, z], i) => {
    const [a, b] = [line[Math.max(0, i - 1)], line[Math.min(line.length - 1, i + 1)]];
    const size = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    const [dx, dz] = [(b[0] - a[0]) / size, (b[1] - a[1]) / size];
    for (const w of [from, to]) {
      const [px, pz] = [across(side, out - dz * w), z + dx * w];
      places.push(px, y, pz);
      uv.push(px / 5, pz / 5);
    }
    if (i) {
      const n = i * 2;
      const faces = [n - 2, n, n - 1, n - 1, n, n + 1];
      index.push(...(side > 0 ? faces.reverse() : faces));
    }
  });
  const shape = new THREE.BufferGeometry();
  shape.setAttribute("position", new THREE.Float32BufferAttribute(places, 3));
  shape.setAttribute("normal", new THREE.Float32BufferAttribute(places.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
  shape.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  shape.setIndex(index);
  return shape;
}

const under = (material: THREE.Material, steps: number) => Object.assign(material, { polygonOffset: true, polygonOffsetFactor: steps, polygonOffsetUnits: steps * 2, side: THREE.DoubleSide });

/** A board with an arrow, for the way out. */
const board = (text: string, arrow: -1 | 0 | 1, background = "#0d5a33") =>
  paint(512, 256, (c) => {
    c.fillStyle = background;
    c.fillRect(0, 0, 512, 256);
    c.strokeStyle = c.fillStyle = "#f3f2ea";
    c.lineWidth = 9;
    c.strokeRect(12, 12, 488, 232);
    c.font = "bold 104px Arial";
    c.textAlign = "center";
    c.fillText(text, arrow ? 256 - arrow * 60 : 256, 164, arrow ? 330 : 440);
    if (arrow) {
      c.beginPath();
      const x = 256 + arrow * 170;
      for (const [dx, dy] of [[-40, -16], [4, -16], [4, -50], [56, 0], [4, 50], [4, 16], [-40, 16]]) c.lineTo(x + arrow * dx, 128 + dy);
      c.fill();
    }
  });
const chevrons = [1, -1].map((way) => paint(512, 128, (c) => {
  if (way < 0) c.setTransform(-1, 0, 0, 1, 512, 0);
  c.fillStyle = "#f0c21a";
  c.fillRect(0, 0, 512, 128);
  c.fillStyle = "#17171a";
  for (let x = -20; x < 512; x += 128) {
    c.beginPath();
    for (const [dx, y] of [[20, 0], [70, 0], [120, 64], [70, 128], [20, 128], [70, 64]]) c.lineTo(x + dx, y);
    c.fill();
  }
}));

/** The profile of a W beam, out from the posts and up. */
const BEAM: [number, number][] = [[0.02, 0.42], [0.09, 0.455], [0.09, 0.515], [0.015, 0.565], [0.015, 0.615], [0.09, 0.665], [0.09, 0.725], [0.02, 0.76]];
function beam(a: Spot, b: Spot, side: Side, face: number) {
  const [ax, az, bx, bz] = [across(side, a[0]), a[1], across(side, b[0]), b[1]];
  const size = Math.hypot(bx - ax, bz - az);
  const [nx, nz] = [(-(bz - az) / size) * face, ((bx - ax) / size) * face];
  const places: number[] = [],
    uv: number[] = [],
    index: number[] = [];
  BEAM.forEach(([out, up], i) => {
    places.push(ax + nx * out, up, az + nz * out, bx + nx * out, up, bz + nz * out);
    uv.push(0, i / 7, size, i / 7);
    if (i) index.push(i * 2 - 2, i * 2 - 1, i * 2, i * 2, i * 2 - 1, i * 2 + 1);
  });
  const shape = new THREE.BufferGeometry();
  shape.setAttribute("position", new THREE.Float32BufferAttribute(places, 3));
  shape.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  shape.setIndex(index);
  const flat = shape.toNonIndexed();
  flat.computeVertexNormals();
  return flat;
}

/** Road paint, worn thin where wheels cross it. */
const roadPaint = (site: Site, color: number) =>
  under(
    site.sited(new THREE.MeshStandardMaterial({ color, roughness: 0.75, transparent: true, depthWrite: false }), {
      key: "roadpaint",
      cars: false,
      color: "vec2 at=vSite.xz; float chip=texture2D(noiseMap,at*1.7).r*.6+texture2D(noiseMap,at*.31).g*.55+texture2D(noiseMap,at*6.).b*.1; diffuseColor.rgb*=.75+.4*texture2D(noiseMap,at*.6).r; diffuseColor.a*=smoothstep(.30,.50,chip)*.9;",
    }),
    -2,
  );

/** The parts that never move, to be merged with the rest of the scenery. */
export function grounds(group: THREE.Group, site: Site, stuff: Stuff) {
  const steel = stuff.steel(0xb0b2b4, 0.42),
    armco = stuff.steel(0xaeb0b2, 0.36, 0.8),
    post = stuff.steel(0x77797a, 0.6, 0.5),
    dark = stuff.painted(0x1a1e23, 0.5),
    wall = stuff.sheeting(0xb9b3a4, 6),
    slab = stuff.concrete(),
    red = stuff.painted(0x9c1a14, 0.45);
  const lens = [stuff.glow(1.7, 0.45, 0.06), stuff.glow(1.5, 1.35, 1.1)];
  armco.side = THREE.DoubleSide;
  const line = roadPaint(site, 0xd8d5c9);
  const yellow = roadPaint(site, 0xc98a1e);
  const signs = new Map<THREE.Texture, THREE.Material>();
  const printed = (map: THREE.Texture) => {
    if (!signs.has(map)) signs.set(map, stuff.print(map, 0.38, 0.22));
    return signs.get(map)!;
  };
  for (const side of SIDES) {
    for (const road of ROADS) {
      for (const edge of [-1, 1]) {
        const w = edge * (ROAD / 2 - 0.35);
        // The lines stop where the road crosses the strip's own edge.
        mesh(group, ribbon(side, road.filter(([out, z]) => out > EDGE + 1 && z < APRON.from), w - 0.06, w + 0.06, 0.001), line);
      }
      const dashes = road.filter(([, z]) => z < 30 && z > EXITS[0]);
      for (let i = 2; i < dashes.length - 1; i += 1) {
        const [out, z] = dashes[i];
        if (out === RETURN) mesh(group, ribbon(side, [[out, z], [out, z + 3]], -0.06, 0.06, 0.001), yellow);
      }
    }
    // Armco along the way.
    for (const rail of RAILS)
      for (let i = 1; i < rail.length; i++) {
        const [a, b] = [rail[i - 1], rail[i]];
        const [ax, az, bx, bz] = [across(side, a[0]), a[1], across(side, b[0]), b[1]];
        const size = Math.hypot(bx - ax, bz - az);
        const turn = Math.atan2(-(bz - az), bx - ax);
        for (const face of [1, -1]) {
          mesh(group, beam(a, b, side, face), armco);
          if (size > 40) mesh(group, beam(a, b, side, face), armco, 0, 0.36, 0);
        }
        const posts = Math.max(1, Math.round(size / 2.6));
        for (let n = 0; n < posts; n++) {
          const s = (n + 0.5) / posts;
          const [px, pz] = [ax + (bx - ax) * s, az + (bz - az) * s];
          box(group, post, px, size > 40 ? 0.58 : 0.42, pz, 0.1, size > 40 ? 1.2 : 0.86, 0.03).rotation.y = turn + PI / 2;
          if (n % 4 === 0) for (const face of [1, -1]) box(group, lens[face > 0 ? 0 : 1], px - (Math.sin(turn) * -face) * 0.02, 0.59, pz + Math.cos(turn) * face * 0.03, 0.07, 0.05, 0.012).rotation.y = turn;
        }
      }

    // Signs: which way to go, and how soon.
    const way = side;
    const sign = (map: THREE.Texture, out: number, y: number, z: number, width: number, height: number, turn = 0) => {
      const x = across(side, out);
      mesh(group, new THREE.PlaneGeometry(width, height), printed(map), x + Math.sin(turn) * 0.05, y, z + Math.cos(turn) * 0.05).rotation.y = turn;
      box(group, dark, x, y, z, width + 0.06, height + 0.06, 0.08, 0.02).rotation.y = turn;
      for (const dy of [-0.3, 0.3]) box(group, steel, x - Math.sin(turn) * 0.07, y + dy * height, z - Math.cos(turn) * 0.07, width * 0.96, 0.06, 0.05).rotation.y = turn;
      const reach = Math.max(0, width / 2 - 0.3);
      for (const dx of reach > 0.5 ? [-reach, reach] : [0]) rod(group, steel, 0.045, [x + dx * Math.cos(turn), 0, z - dx * Math.sin(turn)], [x + dx * Math.cos(turn), y, z - dx * Math.sin(turn)]);
    };
    EXITS.forEach((z, i) => {
      sign(board(`EXIT ${i + 1}`, way), EDGE + 1.6, 2.5, z + 70, 3, 1.5);
      sign(board(`EXIT ${i + 1}`, way), EDGE + 1.6, 2.5, z + 6, 3, 1.5);
      const end = BARRIERS[i + 1][0];
      sign(chevrons[side > 0 ? 0 : 1], EDGE + 1.4, 1.35, end - 0.6, 2.4, 0.6);
      sign(chevrons[side > 0 ? 0 : 1], LANE + 16, 1.35, z - 21.6, 4.8, 1.2);
    });
    sign(board("BRAKE", 0, "#a01f16"), EDGE + 1.6, 2.5, -430, 3, 1.5);
    sign(board("STAGING", way), RETURN - 1, 2.4, 68.4, 3, 1.5, PI);

    // The time slip booth beside the road back.
    const booth = RETURN - 6.4;
    const bx = across(side, booth);
    box(group, slab, bx, 0.1, -300, 2.5, 0.24, 3.2);
    box(group, wall, bx, 1.42, -300, 2, 2.5, 2.6);
    box(group, dark, bx, 2.74, -300, 3.1, 0.12, 3.5);
    box(group, red, bx + side * 1.56, 2.74, -300, 0.04, 0.16, 3.52);
    box(group, dark, across(side, booth + 0.98), 1.62, -300, 0.1, 1.1, 1.56);
    mesh(group, new THREE.PlaneGeometry(1.4, 0.94), stuff.windows(1.4, 0.94, 1.15, 1), across(side, booth + 1.04), 1.62, -300).rotation.y = (side * PI) / 2;
    box(group, steel, across(side, booth + 1.2), 1.1, -300, 0.4, 0.04, 1.5);
    mesh(group, new THREE.PlaneGeometry(2.2, 0.42), stuff.print(board("TIME SLIPS", 0, "#13161e"), 0.4, 0.9), across(side, booth + 1.03), 2.42, -300).rotation.y = (side * PI) / 2;
    for (const dz of [-0.8, 0, 0.8]) box(group, stuff.glow(4.6, 4, 3), bx + side * 1.25, 2.66, -300 + dz, 0.1, 0.04, 0.5);
  }
  // Sand to stop whoever misses both ways off, raked into waves, and a net at the very end.
  const sand = under(
    site.sited(new THREE.MeshStandardMaterial({ color: 0xb2946a, roughness: 1 }), {
      key: "sand",
      color: "vec2 at=vSite.xz; float soft=texture2D(noiseMap,at*.21).r, rake=sin(at.x*7.4+soft*3.); diffuseColor.rgb*=.72+.22*texture2D(noiseMap,at*2.9).b+.3*soft+.1*rake;",
      normal: "normal=bumped(normal,rake*.018+soft*.09+texture2D(noiseMap,at*1.3).r*.03);",
    }),
    -3,
  );
  mesh(group, new THREE.PlaneGeometry(EDGE * 2, SAND - END), sand, MIDDLE, 0.004, (SAND + END) / 2).rotation.x = -PI / 2;
  for (let i = -8; i <= 8; i += 2) rod(group, steel, 0.07, [MIDDLE + i, 0, END - 0.3], [MIDDLE + i, 3.4, END - 0.3], 10);
  for (let y = 0.3; y <= 3.3; y += 0.2) rod(group, red, 0.012, [MIDDLE - 8, y, END - 0.3], [MIDDLE + 8, y, END - 0.3], 5);
  for (let x = -8; x <= 8; x += 0.2) rod(group, red, 0.01, [MIDDLE + x, 0.3, END - 0.3], [MIDDLE + x, 3.3, END - 0.3], 4);
  for (let row = 0; row < 3; row++)
    for (let i = 0; i < 15 - row; i++) mesh(group, new THREE.CylinderGeometry(0.44, 0.44, 0.7, 20), i % 4 ? stuff.painted(0xd2a21e, 0.5) : red, MIDDLE - 7 + i + row * 0.5, 0.35 + row * 0.7, END + 1.1 - row * 0.25);
}

/** The asphalt of the roads and the apron. */
export function roads(track: THREE.Group, site: Site, road: THREE.Texture, normal: THREE.Texture) {
  const asphalt = under(tarmac(site, road, normal, new THREE.MeshStandardMaterial({ roughness: 0.86 })), 2);
  const lay = (shape: THREE.BufferGeometry) => (mesh(track, shape, asphalt).receiveShadow = true);
  for (const side of SIDES) for (const line of ROADS) lay(ribbon(side, line, -ROAD / 2, ROAD / 2, -0.004));
  const apron = new THREE.PlaneGeometry(APRON.out * 2, APRON.to - APRON.from).rotateX(-PI / 2);
  const uv = apron.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * ((APRON.out * 2) / 5), uv.getY(i) * ((APRON.to - APRON.from) / 5));
  apron.translate(MIDDLE, -0.006, (APRON.from + APRON.to) / 2);
  lay(apron);
}
