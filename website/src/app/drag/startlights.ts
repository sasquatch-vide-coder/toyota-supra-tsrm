import * as THREE from "three";
import { BEAM, MIDDLE, START } from "./course";
import { batch, box, decal, finish, mesh, paint, PI, rod, surface, type Point } from "./geometry";
import { LAYER, type Site } from "./light";
import type { Passing } from "./driven";
import type { Stuff } from "./stuff";

/** The starting lights, between the lanes. */
export const TREE = new THREE.Vector3(3.5, 0, -9.3);

const words = (text: string, back: string, ink = "#faffff", width = 512) =>
  paint(width, 80, (c) => {
    c.fillStyle = back;
    c.fillRect(0, 0, width, 80);
    c.fillStyle = ink;
    c.textAlign = "center";
    c.font = "italic 1000 62px Arial";
    c.fillText(text, width / 2, 62, width - 40);
  });

export function startLights(scene: THREE.Scene, site: Site, stuff: Stuff, glow: THREE.Texture) {
  const tree = new THREE.Group();
  tree.position.copy(TREE);
  scene.add(tree);
  const dark = stuff.painted(0x15181c, 0.42, 0.2, 0.6),
    metal = stuff.steel(0x8b8f94, 0.34),
    ring = stuff.painted(0x3b3e43, 0.34, 0.4),
    orange = stuff.painted(0xd9660f, 0.45, 0, 0.7),
    rubber = stuff.painted(0x16161a, 0.92, 0, 0.8),
    bronze = finish(0x796654, 0.45, 0.64);
  // Two rows of lamps for each lane: nearly there, and in the beams.
  const lamps = [0, 1, 2, 3].map(() => ({
    face: new THREE.MeshBasicMaterial(),
    halo: new THREE.SpriteMaterial({ map: glow, color: 0xffd284, blending: THREE.AdditiveBlending, opacity: 0.5, depthWrite: false }),
  }));
  // A foot of steel in a ring of tires cut in half, painted for all to see.
  box(tree, rubber, 0, 0.085, 0, 1.14, 0.17, 0.884, 0.038);
  box(tree, dark, 0, 0.19, 0, 0.946, 0.077, 0.72, 0.009);
  box(tree, metal, 0, 0.238, 0, 0.47, 0.038, 0.459);
  box(tree, dark, 0, 0.514, -0.111, 0.339, 0.55, 0.213, 0.018);
  box(tree, orange, 0, 0.62, 0.001, 0.26, 0.2, 0.02);
  for (const s of [-1, 1]) {
    for (const k of [-1, 1]) {
      rod(tree, metal, 0.025, [s * 0.188, 0.252, k * 0.179], [s * 0.188, 0.29, k * 0.179], 6);
      rod(tree, ring, 0.021, [s * 0.431, 0.214, k * 0.287], [0, 0.833, 0]);
      const cushion = mesh(tree, new THREE.TorusGeometry(0.17, 0.07, 10, 28), s * k > 0 ? orange : rubber, s * 0.42, 0.24, k * 0.27);
      cushion.rotation.x = PI / 2;
    }
    rod(tree, rubber, 0.013, [s * 0.081, 0.275, 0.057], [s * 0.081, 3.15, 0.057]);
  }
  // The cable that runs along the middle to the tower.
  rod(tree, rubber, 0.02, [0, 0.02, 0.4], [0, 0.02, 34], 8);
  box(tree, metal, 0, 1.67, 0, 0.114, 3.27, 0.12);
  for (let i = 0; i < 7; i++) box(tree, dark, 0, 0.92 + i * 0.36, 0.062, 0.05, 0.12, 0.006);
  for (const h of [3.36, 3]) {
    box(tree, ring, 0, h, 0, 1.538, 0.283, 0.164, 0.019);
    box(tree, dark, 0, h, 0.08, 1.496, 0.25, 0.01);
    box(tree, metal, 0, h + 0.134, 0.117, 1.535, 0.012, 0.133);
    mesh(tree, new THREE.PlaneGeometry(0.62, 0.12), stuff.print(words(h > 3.1 ? "PRE-STAGE" : "STAGE", "#101116"), 0.4, 0.5), 0, h, 0.087);
    for (const s of [-1, 1])
      for (const x of [0.525, 0.663]) {
        rod(tree, bronze, 0.071, [s * x, h, 0.083], [s * x, h, 0.135], 18);
        const lamp = lamps[(h > 3.1 ? 0 : 1) + (s > 0 ? 2 : 0)];
        const halo = new THREE.Sprite(lamp.halo);
        halo.scale.setScalar(0.5);
        halo.position.set(s * x, h, 0.162);
        tree.add(halo);
        rod(tree, lamp.face, 0.064, [s * x, h, 0.09], [s * x, h, 0.137], 16);
      }
  }
  mesh(tree, new THREE.PlaneGeometry(1.42, 0.2), stuff.print(words("TSRM RACEWAY", "#15191f", "#fff6e8", 760), 0.4, 0.35), 0, 3.64, 0.03);
  box(tree, dark, 0, 3.64, 0, 1.46, 0.23, 0.05, 0.01);
  // Rings like a stone in a lens: small prisms that break the light up.
  const ribs = paint(128, 128, (c) => {
    c.fillStyle = "#808080";
    c.fillRect(0, 0, 128, 128);
    for (let y = 0; y < 8; y++)
      for (let x = 0; x < 8; x++) {
        const cx = x * 16 + (y % 2) * 8,
          cy = y * 16 + 8;
        for (const shift of [0, 128]) {
          const g = c.createRadialGradient(cx + shift - 2, cy - 2, 0, cx + shift, cy, 9);
          g.addColorStop(0, "#fff");
          g.addColorStop(1, "#303030");
          c.fillStyle = g;
          c.fillRect(cx + shift - 8, cy - 8, 16, 16);
        }
      }
  });
  ribs.colorSpace = THREE.NoColorSpace;
  ribs.wrapS = ribs.wrapT = THREE.RepeatWrapping;
  ribs.repeat.set(5, 3);
  const bulbs = [0xff9e0b, 0xff9e0b, 0xff9e0b, 0x34ff60, 0xff1a07].map((color, i) => {
    const lens = finish(color, 0.16, 0.1);
    lens.color.multiplyScalar(0.3);
    lens.emissive.setHex(color);
    lens.emissiveMap = ribs;
    lens.bumpMap = ribs;
    lens.bumpScale = 0.6;
    const flare = new THREE.SpriteMaterial({ map: glow, color, blending: THREE.AdditiveBlending, depthWrite: false });
    const h = 2.53 - i * 0.428;
    box(tree, metal, 0, h, -0.104, 0.899, 0.05, 0.081);
    box(tree, ring, 0, h, 0, 0.193, 0.127, 0.156, 0.008);
    rod(tree, metal, 0.021, [0, h, 0.074], [0, h, 0.102], 6);
    for (const s of [-1, 1]) {
      const x = s * 0.385;
      box(tree, dark, x, h, -0.063, 0.386, 0.417, 0.089, 0.045);
      rod(tree, ring, 0.197, [x, h, -0.127], [x, h, 0.128], 36);
      rod(tree, dark, 0.184, [x, h, 0.128], [x, h, 0.156], 36);
      mesh(tree, new THREE.TorusGeometry(0.159, 0.012, 8, 40), bronze, x, h, 0.157);
      const shade: Point[][] = [];
      for (let j = 0; j <= 28; j++) {
        const a = (j / 28 - 0.5) * PI * 1.35;
        const p = (z: number, r: number): Point => [x + Math.sin(a) * r, h + Math.cos(a) * r, z];
        const end = 0.217 + Math.cos(a) * 0.142;
        shade.push([p(0.068, 0.194), p(end, 0.19), p(end, 0.181), p(0.068, 0.177)]);
      }
      surface(tree, ring, shade);
      const lensFace = mesh(tree, new THREE.SphereGeometry(0.15, 32, 20), lens, x, h, 0.157);
      lensFace.scale.z = 0.46;
      const light = new THREE.Sprite(flare);
      light.scale.setScalar(1.3);
      light.position.set(x, h, 0.29);
      tree.add(light);
    }
    return { lens, flare };
  });
  const shadow = decal(tree, glow, -0.1, 0.017, 0.37, 2.6, 3.2);
  shadow.material.color.setHex(0x0b0910);
  shadow.rotation.x = -PI / 2;
  shadow.material.opacity = 0.7;
  batch(tree);
  tree.children.forEach((m) => {
    if (!(m instanceof THREE.Mesh) || m.material.transparent) return;
    m.castShadow = m.receiveShadow = true;
    m.layers.enable(LAYER.still);
  });
  return {
    lightTree: (active: number) =>
      bulbs.forEach(({ lens, flare }, i) => {
        lens.emissiveIntensity = i === active ? 11 : 0.02;
        flare.opacity = i === active ? 0.6 : 0;
      }),
    /** The cars in the left and the right lane. */
    lightBeams: (cars: Passing[]) =>
      cars.forEach((run, lane) => {
        const beam = Math.abs(run.vehicle.x - MIDDLE) < 7 ? run.vehicle.z - START : Infinity;
        const held = run.phase === "countdown" || run.phase === "green" || run.phase === "foul";
        [held || Math.abs(beam) < BEAM + 0.45, held || Math.abs(beam) < BEAM].forEach((on, row) => {
          const { face, halo } = lamps[lane * 2 + row];
          if (on) face.color.setRGB(6.6, 5.2, 2.6);
          else face.color.setRGB(0.07, 0.055, 0.03);
          halo.opacity = on ? 0.5 : 0;
        });
      }),
  };
}
