import * as THREE from "three";

// The car that is driven comes in one piece. These cut out what an upgrade puts something else in place of.

/** Takes the triangles whose first corner is `picked` out of a mesh, into one of their own beside it. */
function cut(mesh: THREE.Mesh, picked: (corner: number) => boolean) {
  const { attributes, index } = mesh.geometry;
  const [rest, taken]: [number[], number[]] = [[], []];
  for (let i = 0; i < index!.count; i += 3) {
    const corners = [index!.getX(i), index!.getX(i + 1), index!.getX(i + 2)];
    (picked(corners[0]) ? taken : rest).push(...corners);
  }
  if (!taken.length) return;
  // Another car of the same kind may share the shape, so that stays as it is.
  const shape = (corners: number[]) => {
    const made = new THREE.BufferGeometry();
    for (const name in attributes) made.setAttribute(name, attributes[name]);
    return made.setIndex(corners);
  };
  const piece = mesh.clone();
  piece.geometry = shape(taken);
  mesh.geometry = shape(rest);
  mesh.parent?.add(piece);
  return piece;
}

/** Cuts out the panels whose bounds `fit`, of those that stand where `near` says. */
function cutPanels(mesh: THREE.Mesh, fit: (bounds: THREE.Box3) => boolean, near: (spot: THREE.Vector3) => boolean = () => true) {
  const at = mesh.geometry.getAttribute("position");
  const index = mesh.geometry.index!;
  const spot = new THREE.Vector3();
  // The models only shift and scale their parts.
  const place = (corner: number) => spot.fromBufferAttribute(at, corner).multiply(mesh.scale).add(mesh.position);
  // Corners belong to one panel when triangles link them. Along its creases they lie double.
  const link = new Int32Array(at.count).fill(-1);
  const first = new Map<string, number>();
  const root = (i: number) => {
    while (link[i] !== i) i = link[i] = link[link[i]];
    return i;
  };
  for (let i = 0; i < at.count; i++) {
    if (!near(place(i))) continue;
    const key = spot.toArray().map((v) => Math.round(v * 1e5)).join();
    const same = first.get(key);
    if (same === undefined) first.set(key, i);
    link[i] = same ?? i;
  }
  for (let i = 0; i < index.count; i += 3) {
    const [a, b, c] = [index.getX(i), index.getX(i + 1), index.getX(i + 2)];
    if (link[a] < 0 || link[b] < 0 || link[c] < 0) continue;
    link[root(b)] = root(a);
    link[root(c)] = root(a);
  }
  const panels = new Map<number, THREE.Box3>();
  for (let i = 0; i < at.count; i++) {
    if (link[i] < 0) continue;
    const panel = root(i);
    if (!panels.has(panel)) panels.set(panel, new THREE.Box3());
    panels.get(panel)!.expandByPoint(place(i));
  }
  const wanted = new Set([...panels].filter(([, bounds]) => fit(bounds)).map(([panel]) => panel));
  return cut(mesh, (corner) => link[corner] >= 0 && wanted.has(root(corner)));
}

/** The ends of the factory exhaust, below the left of the rear bumper. */
export const cutTips = (mesh: THREE.Mesh) => cutPanels(mesh, ({ min, max }) => min.z > 1.98 && max.y < 0.34 && max.x < -0.42);

/** The hood: the painted panel from the nose to the windshield that is as wide on both sides. */
export const cutHood = (paint: THREE.Mesh) =>
  cutPanels(
    paint,
    ({ min, max }) => min.z < -2 && max.z > -0.85 && max.x > 0.65 && Math.abs(min.x + max.x) < 0.02,
    ({ y, z }) => z < -0.55 && y > 0.6 && y < 0.95,
  );
