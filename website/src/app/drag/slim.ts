import * as THREE from "three";
import { MeshoptSimplifier } from "three/examples/jsm/libs/meshopt_simplifier.module.js";

// How far off its shape a car may be drawn, m, and from how far away nobody sees that.
const LEVELS = [
  { from: 0, error: 0 },
  { from: 13, error: 0.003 },
  { from: 34, error: 0.009 },
  { from: 90, error: 0.03 },
];
const WEIGHTS = [0.06, 0.06, 0.06, 0.25, 0.25, 0.25, 0.25];
/** Draws a mesh with another shape until it gets its own back. */
export function swap(mesh: THREE.Mesh, shape?: THREE.BufferGeometry) {
  mesh.userData.sound ??= mesh.geometry;
  mesh.geometry = shape ?? mesh.userData.sound;
  if (!shape) delete mesh.userData.sound;
}

const made = new WeakMap<THREE.BufferGeometry, THREE.BufferGeometry[]>();

/** `scale` is what the model is drawn at times the numbers in it. */
function lighter(whole: THREE.BufferGeometry, scale: number) {
  const at = whole.getAttribute("position"), index = whole.index;
  if (!index || index.count < 600) return [whole];
  const places = new Float32Array(at.count * 3), looks = new Float32Array(at.count * 7);
  // Which way a corner faces and the light baked into it must stay about the same too.
  const { normal, color } = whole.attributes;
  for (let i = 0; i < at.count; i++) {
    places.set([at.getX(i), at.getY(i), at.getZ(i)], i * 3);
    if (normal) looks.set([normal.getX(i), normal.getY(i), normal.getZ(i)], i * 7);
    if (color) looks.set([color.getX(i), color.getY(i), color.getZ(i), color.getW(i)], i * 7 + 3);
  }
  let corners: Uint32Array = Uint32Array.from(index.array);
  return LEVELS.map(({ error }) => {
    if (!error) return whole;
    [corners] = MeshoptSimplifier.simplifyWithAttributes(corners, places, 3, looks, 7, WEIGHTS, null, 0, error / scale, ["ErrorAbsolute", "Prune"]);
    // The corners themselves are shared by all of them.
    const shape = new THREE.BufferGeometry();
    for (const [name, attribute] of Object.entries(whole.attributes)) shape.setAttribute(name, attribute);
    shape.setIndex(new THREE.BufferAttribute(at.count < 65536 ? Uint16Array.from(corners) : Uint32Array.from(corners), 1));
    whole.computeBoundingSphere();
    shape.boundingSphere = whole.boundingSphere;
    return shape;
  });
}

/** Gives a car lighter shapes to be drawn with from further away. Returns what chooses one for a distance in metres. */
export async function slim(car: THREE.Object3D) {
  await MeshoptSimplifier.ready;
  car.updateMatrixWorld();
  const size = new THREE.Vector3();
  const meshes: { mesh: THREE.Mesh; shapes: THREE.BufferGeometry[] }[] = [];
  const all: THREE.Mesh[] = [];
  car.traverse((item) => item instanceof THREE.Mesh && all.push(item));
  let since = performance.now();
  for (const mesh of all) {
    const whole = (mesh.userData.whole ??= mesh.geometry) as THREE.BufferGeometry;
    if (!made.has(whole)) made.set(whole, lighter(whole, mesh.getWorldScale(size).x));
    meshes.push({ mesh, shapes: made.get(whole)! });
    // The picture goes on in the meantime.
    if (performance.now() - since > 12) {
      await new Promise((resolve) => setTimeout(resolve));
      since = performance.now();
    }
  }
  let shown = 0;
  return (distance: number) => {
    // A little further back out than in, so that it does not flicker between two.
    const level = LEVELS.findLastIndex(({ from }, i) => distance >= from * (i > shown ? 1.08 : 1));
    if (level === shown) return;
    shown = level;
    for (const { mesh, shapes } of meshes) {
      const shape = shapes[Math.min(level, shapes.length - 1)];
      // A wrecked car keeps the shape that is bent.
      if (mesh.userData.sound) mesh.userData.sound = shape;
      else mesh.geometry = shape;
    }
  };
}
