import * as THREE from "three";
import type { Car } from "../cars";
import { density, optics } from "../optics";
import { loadCar, loadModel, makeCar } from "./car";
import { loadRoom, makeRoom } from "./room";
import { engineOf, type Levels } from "../upgrades";
import { advance, GARAGE, panelIds, underHood, VIEWS, type PanelId, type Spot, type View } from "./parts";

const KEY = new THREE.Color().setRGB(0.95, 0.91, 0.84);
const TURN = 2.3; // how far the driver can look round, in radians
const { clamp, damp, smoothstep } = THREE.MathUtils;

export type Mark = { id: string; x: number; y: number; shown: boolean };
export type Engine = { rpm: number; running: boolean };

export async function createGarage(canvas: HTMLCanvasElement, signal: AbortSignal, spec: Car, onTap: (panel: PanelId) => void) {
  let fitted = spec;
  // The aftermarket parts of a car are a file of their own, for when they are first needed, and so are its tires and each engine from another car.
  const PLAIN = new Set(["swap", "tires", "brakes", "diff"]);
  const extras = ({ id }: Car, levels: Levels = {}) => {
    const engine = engineOf(id, levels);
    return [
      ...(Object.entries(levels).some(([slot, level]) => !PLAIN.has(slot) && level) ? [id + "-tuned"] : []),
      ...(levels.tires ? [id + "-tires"] : []),
      ...(engine === id ? [] : [id + (engine === "mk3" ? "-7m" : "-2jz")]),
    ];
  };
  const load = (names: string[]) => Promise.all(names.map((name) => loadModel(name)));
  const [parts, workshop, first] = await Promise.all([loadCar(spec), loadRoom(), load(extras(spec, spec.kit))]);
  if (signal.aborted) return;

  const still = matchMedia("(prefers-reduced-motion: reduce)");
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: "high-performance" });
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.shadowMap.autoUpdate = false;
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x050506);
  const camera = new THREE.PerspectiveCamera(36, 1, 0.045, 40);
  const image = optics(renderer, camera);
  const room = makeRoom(workshop);
  scene.add(room.group);

  // The finishes read the second shadow light; the first only holds its place.
  const spare = new THREE.DirectionalLight(0xffffff, 0),
    key = new THREE.DirectionalLight(0xffffff, 0);
  for (const light of [spare, key]) {
    light.castShadow = true;
    scene.add(light, light.target);
  }
  spare.shadow.mapSize.setScalar(16);
  key.position.set(-2.6, 7.2, -3.4);
  key.target.position.set(0, 0.7, 0);
  key.shadow.mapSize.setScalar(2048);
  Object.assign(key.shadow.camera, { left: -2.7, right: 2.7, top: 2.9, bottom: -2.9, near: 3.5, far: 11.5 });
  key.shadow.camera.updateProjectionMatrix();
  key.shadow.normalBias = 0.007;
  key.shadow.bias = -0.0004;
  key.shadow.radius = 3;

  // The empty room, as the paint will reflect it.
  const probe = new THREE.Vector3(0, 1, 0);
  const reflections = new THREE.WebGLCubeRenderTarget(512, {
    type: renderer.extensions.has("EXT_color_buffer_float") ? THREE.HalfFloatType : THREE.UnsignedByteType,
    generateMipmaps: true,
    minFilter: THREE.LinearMipmapLinearFilter,
  });
  const eyes = new THREE.CubeCamera(0.1, 40, reflections);
  eyes.position.copy(probe);
  room.mirror.visible = false;
  eyes.update(renderer, scene);
  room.mirror.visible = true;
  room.reflect(reflections.texture);
  scene.environment = reflections.texture;
  scene.environmentIntensity = 1;

  let exhibit = GARAGE[spec.id]!;
  let car = makeCar(spec, exhibit, parts, KEY, probe);
  let here = new Map(extras(spec, spec.kit).map((name) => [name, Promise.resolve()]));
  first.forEach(({ scene }) => car.add(scene));
  car.fit(fitted);
  scene.add(car.group);
  room.lamp.value.set(...exhibit.beam);

  let worn = fitted; // what the car shows, a moment behind while a file comes in
  const shares: Record<PanelId, number> = { hood: 0, doorL: 0, doorR: 0, hatch: 0, lamps: 0, fuel: 0 };
  const open = new Set<PanelId>();
  const engine: Engine = { rpm: 0, running: false };
  let throttle = false,
    fan = 0,
    lit = false,
    glow = 0,
    dirty = true,
    moving = true;
  car.pose(shares);
  car.engine(0, 0);
  car.lights(0);

  // ---------------------------------------------------------------- camera
  let view: View = "outside";
  const start = VIEWS.outside;
  const goal = { target: new THREE.Vector3(...start.target), yaw: start.yaw, pitch: start.pitch, distance: start.distance };
  const now = { target: goal.target.clone(), yaw: start.yaw - 0.5, pitch: start.pitch + 0.1, distance: start.distance + 0.7 };
  const gaze = { yaw: 0, pitch: -0.2 },
    looking = { ...gaze };
  const head = new THREE.Euler(0, 0, 0, "YXZ");
  let portrait = 0;

  function resize() {
    const w = Math.max(1, canvas.clientWidth),
      h = Math.max(1, canvas.clientHeight);
    renderer.setPixelRatio(density(w, h));
    renderer.setSize(w, h, false);
    image.resize();
    camera.aspect = w / h;
    portrait = 1 - smoothstep(camera.aspect, 0.55, 1.5);
    dirty = true;
  }
  resize();
  const observer = new ResizeObserver(resize);
  observer.observe(canvas);

  function look(next: View, spot?: Spot) {
    view = next;
    dirty = true;
    car.seated(next === "cabin");
    if (next === "cabin") {
      Object.assign(gaze, { yaw: 0, pitch: -0.2 });
      Object.assign(looking, gaze);
      return;
    }
    const to = spot ?? VIEWS[next];
    goal.target.set(...to.target);
    // Go the short way round.
    goal.yaw = now.yaw + THREE.MathUtils.euclideanModulo(to.yaw - now.yaw + Math.PI, 2 * Math.PI) - Math.PI;
    goal.pitch = to.pitch;
    goal.distance = to.distance;
  }

  function place(dt: number) {
    const quick = still.matches ? 1e3 : 1;
    if (view === "cabin") {
      looking.yaw = damp(looking.yaw, gaze.yaw, 14 * quick, dt);
      looking.pitch = damp(looking.pitch, gaze.pitch, 14 * quick, dt);
      // Looking back, the driver leans out past the headrest.
      const lean = smoothstep(Math.abs(looking.yaw), 0.7, 2.2);
      camera.position.set(looking.yaw < 0 ? 0.27 : -0.06, 0, -0.1).multiplyScalar(lean).add(car.eye);
      camera.quaternion.setFromEuler(head.set(looking.pitch, looking.yaw, 0));
      camera.fov = 62 + 20 * portrait;
      return Math.abs(looking.yaw - gaze.yaw) + Math.abs(looking.pitch - gaze.pitch) > 0.0005;
    }
    const pace = 5.5 * quick;
    now.target.lerp(goal.target, 1 - Math.exp(-pace * dt));
    now.yaw = damp(now.yaw, goal.yaw, pace * 1.6, dt);
    now.pitch = damp(now.pitch, goal.pitch, pace * 1.6, dt);
    now.distance = damp(now.distance, goal.distance, pace, dt);
    // A narrow screen widens the lens rather than backing into the wall.
    camera.fov = 36 + (view === "outside" ? 37 : 27) * portrait;
    const flat = Math.cos(now.pitch) * now.distance;
    camera.position.set(
      clamp(now.target.x + Math.sin(now.yaw) * flat, -6.35, 6.35),
      clamp(now.target.y + Math.sin(now.pitch) * now.distance, 0.22, 3.55),
      clamp(now.target.z + Math.cos(now.yaw) * flat, -7.6, 7.6),
    );
    camera.lookAt(now.target);
    return (
      now.target.distanceTo(goal.target) + Math.abs(now.yaw - goal.yaw) + Math.abs(now.pitch - goal.pitch) + Math.abs(now.distance - goal.distance) > 0.0015
    );
  }

  function zoom(by: number) {
    if (view === "cabin") return;
    goal.distance = clamp(goal.distance * by, VIEWS[view].near, VIEWS[view].far);
    dirty = true;
  }

  /** Walks round the car, or turns the driver's head, by as much as a mouse dragged that many pixels would. */
  function turn(dx: number, dy: number) {
    if (view === "cabin") {
      gaze.yaw = clamp(gaze.yaw + dx * 0.005, -TURN, TURN);
      gaze.pitch = clamp(gaze.pitch + dy * 0.004, -1.05, 0.75);
    } else {
      goal.yaw -= dx * 0.0075;
      goal.pitch = clamp(goal.pitch + dy * 0.005, view === "outside" ? -0.04 : 0.1, 1.25);
    }
    dirty = true;
  }

  // ---------------------------------------------------------------- mouse
  let grip: { id: number; x: number; y: number } | undefined;
  let travelled = 0;
  const ray = new THREE.Raycaster(),
    spot = new THREE.Vector2();
  function panelAt(x: number, y: number): PanelId | undefined {
    const box = canvas.getBoundingClientRect();
    spot.set(((x - box.left) / box.width) * 2 - 1, 1 - ((y - box.top) / box.height) * 2);
    ray.setFromCamera(spot, camera);
    const [hit] = ray.intersectObject(car.group, true).filter(({ object }) => object !== car.ground);
    for (let at: THREE.Object3D | null = hit?.object ?? null; at; at = at.parent) {
      const name = at.name.replace(/_in$/, "");
      const id = panelIds(exhibit).find((p) => exhibit.panels[p]!.nodes.includes(name));
      if (id) return id;
    }
  }

  canvas.addEventListener(
    "pointerdown",
    (e) => {
      if (e.button || grip) return;
      travelled = 0;
      grip = { id: e.pointerId, x: e.clientX, y: e.clientY };
      canvas.setPointerCapture(e.pointerId);
    },
    { signal },
  );
  let hovered = 0;
  canvas.addEventListener(
    "pointermove",
    (e) => {
      if (!grip) {
        // Tracing the whole model for every mouse event would be wasteful.
        if (e.timeStamp - hovered < 90 || moving) return;
        hovered = e.timeStamp;
        canvas.style.cursor = panelAt(e.clientX, e.clientY) ? "pointer" : "";
        return;
      }
      if (grip.id !== e.pointerId) return;
      const dx = e.clientX - grip.x,
        dy = e.clientY - grip.y;
      Object.assign(grip, { x: e.clientX, y: e.clientY });
      travelled += Math.hypot(dx, dy);
      if (travelled >= 5) turn(dx, dy);
    },
    { signal },
  );
  for (const type of ["pointerup", "pointercancel"] as const)
    canvas.addEventListener(
      type,
      (e) => {
        if (grip?.id !== e.pointerId) return;
        grip = undefined;
        if (type !== "pointerup" || travelled >= 5) return;
        const id = panelAt(e.clientX, e.clientY);
        if (id) onTap(id);
      },
      { signal },
    );
  canvas.addEventListener(
    "wheel",
    (e) => {
      e.preventDefault();
      zoom(Math.exp(clamp(e.deltaY, -120, 120) * 0.0011));
    },
    { signal, passive: false },
  );

  // ---------------------------------------------------------------- frame
  let last = performance.now();
  /** Draws a frame if anything changed. Returns whether it did. */
  function draw(time: number) {
    const dt = clamp((time - last) / 1000, 0, 0.05);
    last = time;
    let swinging = false;
    for (const id of panelIds(exhibit)) {
      const next = advance(shares[id], open.has(id), still.matches ? 9 : dt, exhibit.panels[id]!.time);
      if (next !== shares[id]) swinging = true;
      shares[id] = next;
    }
    if (swinging) {
      car.pose(shares);
      renderer.shadowMap.needsUpdate = true;
    }
    const level = lit && (shares.lamps > 0.92 || !exhibit.panels.lamps) ? 1 : 0;
    const warming = Math.abs(glow - level) > 0.004;
    glow = warming ? damp(glow, level, 14, dt) : level;
    car.lights(glow);
    room.beam.value = glow * 0.85;
    const idle = engine.running ? 820 : 0;
    const aim = engine.running && throttle ? spec.drive.redline * 0.86 : idle;
    engine.rpm = damp(engine.rpm, aim, throttle && engine.running ? 3.6 : engine.running ? 2.4 : 4, dt);
    if (!engine.running && engine.rpm < 15) engine.rpm = 0;
    const spinning = engine.rpm > 0;
    if (spinning) {
      fan = (fan + engine.rpm * dt * 0.055) % (2 * Math.PI);
      car.group.position.y = Math.sin(time * 0.071) * 0.00035 - car.group.userData.low;
    }
    car.engine(engine.rpm, fan);
    const travelling = place(dt);
    moving = swinging || travelling;
    if (!(dirty || moving || warming || spinning)) return false;
    dirty = false;
    camera.updateProjectionMatrix();
    image.render(scene);
    return true;
  }

  // Markers for the page to lay over the picture.
  const at = new THREE.Vector3(),
    way = new THREE.Vector3();
  function marks(): Mark[] {
    camera.updateMatrixWorld();
    const list = view === "engine" && open.has("hood") ? underHood(spec.id, worn.kit ?? {}).map(({ id, at }) => ({ id, at, on: "body", facing: undefined })) : panelIds(exhibit).map((id) => ({ id, ...exhibit.panels[id]! }));
    return list.map(({ id, at: point, on, facing }) => {
      const node = car.nodes[on];
      at.set(...point);
      if (on !== "body") at.applyMatrix4(node.matrix);
      let shown = view !== "cabin";
      // Seen from the far side of the car a marker would shine through it.
      if (facing) shown &&= way.set(...facing).normalize().dot(at) < way.dot(camera.position) && way.dot(camera.position) > 0.5;
      at.project(camera);
      shown &&= at.z < 1 && Math.abs(at.x) < 0.97 && Math.abs(at.y) < 0.94;
      return { id, x: (at.x + 1) * 50, y: (1 - at.y) * 50, shown };
    });
  }

  function dispose() {
    observer.disconnect();
    image.dispose();
    room.dispose();
    const materials = new Set<THREE.Material>();
    scene.traverse((item) => {
      if (!(item instanceof THREE.Mesh)) return;
      item.geometry.dispose();
      materials.add(item.material);
    });
    materials.forEach((m) => m.dispose());
    spare.shadow.dispose();
    key.shadow.dispose();
    car.dispose();
    reflections.dispose();
    renderer.dispose();
  }
  /** Rolls another car in once it has loaded, its panels as open as the last one's and its engine off. Returns whether it did. */
  let wanted = 0;
  async function swap(next: Car) {
    const turn = ++wanted;
    const [loaded, extra] = await Promise.all([loadCar(next), load(extras(next, next.kit))]);
    if (signal.aborted || turn !== wanted) return false;
    if (next.id !== spec.id) {
      engine.running = throttle = false;
      engine.rpm = 0;
    }
    scene.remove(car.group);
    car.dispose();
    spec = next;
    exhibit = GARAGE[next.id]!;
    car = makeCar(spec, exhibit, loaded, KEY, probe);
    here = new Map(extras(next, next.kit).map((name) => [name, Promise.resolve()]));
    extra.forEach(({ scene }) => car.add(scene));
    worn = fitted = next;
    car.fit(next);
    scene.add(car.group);
    room.lamp.value.set(...exhibit.beam);
    car.seated(view === "cabin");
    car.pose(shares);
    renderer.shadowMap.needsUpdate = true;
    dirty = true;
    return true;
  }
  /** Brings in the files that these parts are in, if they are not here yet. */
  function stock(levels: Levels = { ...fitted.kit, tires: 1, weight: 1 }) {
    const mine = car;
    const files = here;
    return Promise.all(
      extras(spec, levels).map((name) => {
        if (!files.has(name))
          files.set(
            name,
            loadModel(name).then(
              ({ scene }) => {
                if (signal.aborted || mine !== car) return;
                mine.add(scene);
                mine.fit(worn);
                dirty = true;
                renderer.shadowMap.needsUpdate = true;
              },
              (error) => {
                files.delete(name); // to try again
                throw error;
              },
            ),
          );
        return files.get(name);
      }),
    );
  }
  /** Changes the parts on the car once they are here. */
  async function fit(whole: Car) {
    fitted = whole;
    const mine = car;
    await stock(whole.kit);
    if (signal.aborted || mine !== car || fitted !== whole) return;
    worn = whole;
    car.fit(whole);
    renderer.shadowMap.needsUpdate = true;
    dirty = true;
  }
  signal.addEventListener("abort", dispose, { once: true });
  renderer.shadowMap.needsUpdate = true;
  return {
    draw,
    marks,
    look,
    zoom,
    /** Shows paint, wheels or ride height that are only being tried on. */
    preview(whole: Car) {
      if (whole.id !== spec.id) return;
      fitted = worn = whole;
      car.fit(whole);
      renderer.shadowMap.needsUpdate = true;
      dirty = true;
    },
    turn,
    swap,
    stock,
    fit,
    engine,
    get car() {
      return spec;
    },
    set(id: PanelId, wide: boolean) {
      if (wide) open.add(id);
      else open.delete(id);
      dirty = true;
    },
    headlights(on: boolean) {
      lit = on;
      dirty = true;
    },
    rev: (on: boolean) => void (throttle = on),
    /** Draws once more, to place markers that have just appeared. */
    refresh: () => void (dirty = true),
  };
}
