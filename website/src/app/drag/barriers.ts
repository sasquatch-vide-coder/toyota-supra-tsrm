import * as THREE from "three";
import { BARRIERS, END, FINISH } from "./course";
import { box, mesh, paint, PI, rod } from "./geometry";
import { STRIPES } from "./raceway";
import type { Site } from "./light";
import type { Stuff } from "./stuff";

/** Walls, fences and lights along the strip, and the gantry over its end. */

function banner(text: string, background: string, color = "#faffff", stripes = false) {
  return paint(1024, 128, (c) => {
    c.fillStyle = background;
    c.fillRect(0, 0, 1024, 128);
    c.fillStyle = color;
    c.textAlign = "center";
    c.font = "italic 1000 100px Arial";
    c.fillText(text, stripes ? 621 : 512, 100, stripes ? 708 : 882);
    if (stripes) {
      for (const [i, hue] of STRIPES.entries()) {
        c.fillStyle = hue;
        c.beginPath();
        const x = 66 + i * 57;
        c.moveTo(x, 107);
        c.lineTo(x + 35, 21);
        c.lineTo(x + 81, 21);
        c.lineTo(x + 46, 107);
        c.fill();
      }
    }
  });
}

/** The cross-section of a cast wall with a wide foot, drawn out along z. */
function casting(length: number) {
  const outline = new THREE.Shape([[-0.29, 0], [0.29, 0], [0.29, 0.08], [0.17, 0.27], [0.115, 0.87], [0.095, 0.89], [-0.095, 0.89], [-0.115, 0.87], [-0.17, 0.27], [-0.29, 0.08]].map(([x, y]) => new THREE.Vector2(x, y)));
  return new THREE.ExtrudeGeometry(outline, { depth: length, bevelEnabled: false }).translate(0, 0, -length / 2);
}

export function barriers(track: THREE.Group, site: Site, stuff: Stuff) {
  const cast = stuff.concrete(0xc6c3ba, 1),
    black = stuff.painted(0x17191b, 0.5),
    joint = stuff.painted(0x2d2a2b, 0.9),
    steel = stuff.steel(0x7d8185, 0.42),
    frame = stuff.painted(0x2b3135, 0.42, 0.5),
    white = stuff.painted(0xdedbd0, 0.5, 0, 0.8),
    red = stuff.painted(0xa5201a, 0.45, 0, 0.8),
    rubber = stuff.painted(0x1b1b1d, 0.85);
  const boards = [
    banner("TSRM RACEWAY", "#13161e", "#ffffff", true),
    banner("TOYOTA", "#c8231b"),
    banner("SUPRA", "#e6e4da", "#1a2028", true),
    banner("TSRM RACEWAY", "#e9e7dd", "#1e262d", true),
    banner("2JZ", "#e9a51c", "#17191e"),
    banner("7M-GTE", "#1d3a5c", "#f2efe6"),
  ].map((map) => stuff.print(map, 0.42));

  // Woven wire, drawn once at the size of a few links.
  const links = paint(256, 256, (c) => {
    c.clearRect(0, 0, 256, 256);
    c.lineWidth = 5;
    for (const [shade, d] of [["#242526", 2], ["#7d7f81", 0]] as const) {
      c.strokeStyle = shade;
      if (!d) c.lineWidth = 3;
      for (let i = -256; i <= 256; i += 64) {
        c.beginPath();
        c.moveTo(i + d, 0);
        c.lineTo(i + 256 + d, 256);
        c.moveTo(i + d, 256);
        c.lineTo(i + 256 + d, 0);
        c.stroke();
      }
    }
  });
  links.wrapS = links.wrapT = THREE.RepeatWrapping;
  const wire = new THREE.MeshStandardMaterial({ map: links, roughness: 0.5, metalness: 0.5, side: THREE.DoubleSide, transparent: true, depthWrite: false });
  // Far off the wires are finer than a pixel and only dim what is behind them.
  site.sited(wire, { key: "wire", cars: false, color: "diffuseColor.a*=mix(.85,.5,smoothstep(.2,1.4,fwidth(vMapUv.x)+fwidth(vMapUv.y)));" });

  for (const s of [-1, 1]) {
    const x = 3.5 + s * 8.45;
    for (const [from, to] of BARRIERS) {
      // Cast in lengths, so that what is out of sight need not be drawn.
      const parts = Math.ceil((from - to) / 90),
        length = (from - to) / parts;
      for (let i = 0; i < parts; i++) {
        const z = from - (i + 0.5) * length;
        mesh(track, casting(length), cast, x, 0, z);
        // Red and white blocks painted along the top.
        for (let k = 0; k < Math.round(length / 3); k++) box(track, k % 2 ? red : white, x, 0.895, from - i * length - (k + 0.5) * (length / Math.round(length / 3)), 0.2, 0.022, length / Math.round(length / 3));
      }
    }
    for (let z = 36; z > END; z -= 4.5) {
      if (!BARRIERS.some(([from, to]) => z < from && z > to)) continue;
      box(track, joint, x - s * 0.142, 0.57, z, 0.012, 0.6, 0.02).rotation.z = s * 0.09;
      if (z < -140) continue;
      for (const y of [0.4, 0.74])
        for (const d of [-0.23, 0.23]) rod(track, steel, 0.02, [x - s * (0.17 - (y - 0.27) * 0.09), y, z + d], [x - s * (0.185 - (y - 0.27) * 0.09), y, z + d]);
    }
    for (let i = 0; i < 20; i++) {
      const z = 11 - 18 * i;
      const face = mesh(track, new THREE.PlaneGeometry(5.96, 0.56), boards[(i * 5 + (s === 1 ? 2 : 0)) % boards.length], x - s * 0.152, 0.57, z);
      face.rotation.set(-0.09, (-s * PI) / 2, 0, "YXZ");
    }
    // The fence in front of those who watch.
    for (const [from, to] of [[20, -174]]) {
      const length = from - to;
      const mid = (from + to) / 2;
      for (const [y, height, lean] of [[1.95, 2.1, 0], [3.4, 0.95, 1]] as const) {
        const net = new THREE.PlaneGeometry(length, height);
        const uv = net.attributes.uv;
        for (let i = 0; i < 4; i++) uv.setXY(i, uv.getX(i) * length * 2.6, uv.getY(i) * height * 2.6);
        mesh(track, net, wire, x - (lean ? s * 0.24 : 0), y, mid).rotation.set(lean ? s * -0 : 0, PI / 2, 0);
      }
      for (let z = from; z >= to; z -= 3.88) {
        box(track, steel, x, 0.95, z, 0.15, 0.16, 0.15);
        rod(track, steel, 0.036, [x, 0.88, z], [x, 3, z], 10);
        rod(track, steel, 0.032, [x, 3, z], [x - s * 0.48, 3.86, z], 10);
      }
      for (const [dx, h] of [[0, 0.98], [0, 2.98], [-0.48 * s, 3.86]]) rod(track, steel, 0.021, [x + dx, h, from], [x + dx, h, to], 6);
    }
    // Reflector posts down to the last wall.
    for (let z = -196; z > END; z -= 24) {
      if (!BARRIERS.some(([from, to]) => z < from && z > to)) continue;
      box(track, black, x, 1.12, z, 0.07, 0.46, 0.05);
      box(track, stuff.glow(1.6, 0.42, 0.05), x, 1.26, z + 0.03, 0.05, 0.1, 0.012);
    }
  }
  // Distance boards, and the little blocks between the lanes.
  for (const ft of [60, 330, 660, 1000, 1320]) {
    const board = stuff.print(
      paint(512, 256, (c) => {
        c.fillStyle = "#ece9de";
        c.fillRect(0, 0, 512, 256);
        c.fillStyle = "#af2314";
        c.fillRect(0, 0, 512, 21);
        c.fillStyle = "#17191e";
        c.font = "bold 179px Arial";
        c.textAlign = "center";
        c.fillText(String(ft), 256, 207, 453);
      }),
      0.45, 0.25,
    );
    const z = -ft * 0.3048;
    for (const x of [-5.02, 12.02]) {
      mesh(track, new THREE.PlaneGeometry(1.1, 0.55), board, x, 1.5, z);
      box(track, frame, x, 1.5, z - 0.05, 1.14, 0.59, 0.08);
      for (const dx of [-0.35, 0.35]) box(track, frame, x + dx, 1.05, z - 0.06, 0.05, 0.4, 0.05);
    }
    for (const s of [-1, 1]) {
      box(track, rubber, 3.5 + s * 0.25, 0.104, z, 0.167, 0.208, 0.285, 0.02);
      box(track, white, 3.5 + s * 0.25, 0.132, z + 0.146, 0.13, 0.05, 0.011);
    }
  }
}

/** Tall lamps on both sides, already lit in the last of the sun. */
export function floodlights(track: THREE.Group, site: Site, stuff: Stuff) {
  const steel = stuff.steel(0x777b80, 0.45),
    hood = stuff.painted(0x24282c, 0.45, 0.4),
    bulb = stuff.glow(16, 13.2, 9.4);
  for (const s of [-1, 1]) {
    const x = 3.5 + s * 9.55;
    for (let z = -7; z > END; z -= 42) {
      mesh(track, new THREE.CylinderGeometry(0.085, 0.17, 13.4, 14), steel, x, 6.7, z);
      mesh(track, new THREE.CylinderGeometry(0.3, 0.32, 0.5, 14), stuff.concrete(0xb9b5aa), x, 0.2, z);
      box(track, hood, x + s * 0.2, 1.35, z, 0.16, 0.62, 0.3);
      for (const dy of [-0.42, 0.42]) box(track, steel, x, 13.2 + dy, z, 3.1, 0.1, 0.1);
      for (const k of [-1, 1]) rod(track, steel, 0.04, [x, 11.7, z], [x + k * 1.3, 12.78, z]);
      for (let i = 0; i < 5; i++)
        for (const h of [12.86, 13.7]) {
          const dx = x + (i - 2) * 0.62;
          const tilt = 0.42;
          const lamp = mesh(track, new THREE.CylinderGeometry(0.25, 0.13, 0.32, 18), hood, dx, h, z + 0.18);
          lamp.rotation.x = PI / 2 + tilt;
          const face = mesh(track, new THREE.CircleGeometry(0.215, 18), bulb, dx, h - Math.sin(tilt) * 0.165, z + 0.18 + Math.cos(tilt) * 0.165);
          face.rotation.x = tilt;
        }
    }
  }
}

/** The gantry over the finish, with a board for each lane that shows the time and the speed. */
export function gantry(track: THREE.Group, site: Site, stuff: Stuff) {
  const pipe = stuff.steel(0xa2a4a4, 0.4),
    frame = stuff.painted(0x22272c, 0.42, 0.4),
    slab = stuff.concrete();
  const z = -FINISH;
  for (const s of [-1, 1]) {
    for (const out of [9.1, 10.3]) for (const dz of [-0.45, 0.45]) rod(track, pipe, 0.075, [3.5 + s * out, 0, z + dz], [3.5 + s * out, 8.9, z + dz], 12);
    for (let j = 0; j < 9; j++) {
      const [a, b] = j % 2 ? [9.1, 10.3] : [10.3, 9.1];
      for (const dz of [-0.45, 0.45]) {
        rod(track, pipe, 0.032, [3.5 + s * a, j * 0.98 + 0.1, z + dz], [3.5 + s * b, j * 0.98 + 1.08, z + dz]);
        rod(track, pipe, 0.032, [3.5 + s * 9.1, j * 0.98 + 0.1, z + dz], [3.5 + s * 10.3, j * 0.98 + 0.1, z + dz]);
      }
      for (const out of [9.1, 10.3]) rod(track, pipe, 0.032, [3.5 + s * out, j * 0.98 + 0.1, z + (j % 2 ? 0.45 : -0.45)], [3.5 + s * out, j * 0.98 + 1.08, z - (j % 2 ? 0.45 : -0.45)]);
    }
    box(track, slab, 3.5 + s * 9.7, 0.2, z, 1.9, 0.7, 1.7);
  }
  for (const y of [7.75, 8.9]) for (const dz of [-0.45, 0.45]) rod(track, pipe, 0.075, [-6.8, y, z + dz], [13.8, y, z + dz], 12);
  for (let i = 0; i < 18; i++) {
    const x = -6.8 + i * 1.144;
    for (const dz of [-0.45, 0.45]) rod(track, pipe, 0.032, [x, i % 2 ? 7.75 : 8.9, z + dz], [x + 1.144, i % 2 ? 8.9 : 7.75, z + dz]);
    for (const y of [7.75, 8.9]) rod(track, pipe, 0.032, [x, y, z + (i % 2 ? 0.45 : -0.45)], [x + 1.144, y, z - (i % 2 ? 0.45 : -0.45)]);
  }
  // FINISH in the middle, the boards on either side of it.
  const name = stuff.print(
    paint(1024, 320, (c) => {
      c.fillStyle = "#14181f";
      c.fillRect(0, 0, 1024, 320);
      for (let x = 0; x < 32; x++) for (const [row, y] of [[0, 0], [1, 32], [0, 256], [1, 288]]) {
        c.fillStyle = (x + row) % 2 ? "#efece1" : "#17191e";
        c.fillRect(x * 32, y, 32, 32);
      }
      c.fillStyle = "#fffaf0";
      c.font = "italic 1000 176px Arial";
      c.textAlign = "center";
      c.fillText("FINISH", 512, 222, 900);
    }),
    0.4, 0.6,
  );
  mesh(track, new THREE.PlaneGeometry(5.6, 1.75), name, 3.5, 6.72, z + 0.62);
  box(track, frame, 3.5, 6.72, z + 0.4, 5.7, 1.85, 0.4);
  for (const s of [-1, 1]) box(track, frame, 3.5 + s * 6.1, 6.62, z + 0.38, 6.3, 2.2, 0.42);
  for (const x of [0, 7]) {
    box(track, frame, x, 5.4, z, 0.3, 0.3, 0.3);
    rod(track, pipe, 0.075, [x, 5.36, z + 0.12], [x, 5.36, z + 0.24], 16);
  }
  for (let i = 0; i < 8; i++) {
    const x = -5 + i * 2.43;
    box(track, frame, x, 9.1, z + 0.5, 0.5, 0.24, 0.24);
    box(track, stuff.glow(9, 8, 6.4), x, 9.05, z + 0.63, 0.42, 0.16, 0.02);
  }
  site.lamp(3.5, 6, z + 2, 0xffe0b0, 1);
}
