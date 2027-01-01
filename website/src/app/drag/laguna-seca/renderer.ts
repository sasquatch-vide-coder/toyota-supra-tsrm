import * as THREE from "three";
import type { Car } from "../cars";
import { LAYER, SUN, SUNLIGHT, turnTo } from "../light";
import { makeMarks } from "../marks";
import { density, optics } from "../optics";
import { makePace } from "../pace";
import { makeRain } from "../rain";
import { makeSky } from "../sky";
import { slim } from "../slim";
import { makeDebris, makeJolt } from "../debris";
import { makeSmoke } from "../smoke";
import { loadSupra, makeSupra } from "../supra";
import type { Circuit } from "./circuit";
import type { Circling } from "../driven";
import type { View } from "../film";
import { CARS as MOST } from "./terrain";
import { makeGuide, type Guide } from "./guide";
import { phantom } from "./phantom";
import { loadWorld, makeWorld } from "./world";

const TURN = 2.6; // how far the driver's head turns, rad
const TIP = [-1.05, 0.75];
const LEVEL = -0.12;
const FOG = 0.00034;
// Half the width and the height of what the broad shadow map covers, across the sunlight.
const [WIDE, TALL] = [84, 52];
const LEVELS = [
  { scale: 1, plain: false },
  { scale: 0.82, plain: false },
  { scale: 0.68, plain: false },
  { scale: 0.62, plain: true },
  { scale: 0.48, plain: true },
];
const { clamp, lerp, smoothstep } = THREE.MathUtils;

/** Draws the circuit and a car on it. */
export async function createRenderer(canvas: HTMLCanvasElement, signal: AbortSignal, circuit: Circuit, first: Car) {
  const [maps, parts] = await Promise.all([loadWorld(), loadSupra(first)]);
  if (signal.aborted) return;
  const { wet } = circuit;
  turnTo(wet ? "rain" : "evening");
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: "high-performance" });
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(45, 1, 0.3, 9500);
  const image = optics(renderer, camera, true, MOST);
  const type = renderer.extensions.has("EXT_color_buffer_float") ? THREE.HalfFloatType : THREE.UnsignedByteType;
  const start = circuit.place(-14, 2.4);

  // First the sky by itself over bare ground, which everything beside the road reflects.
  const sky = makeSky(maps.sky, 1);
  scene.add(sky.dome);
  const evening = new THREE.WebGLCubeRenderTarget(256, { type, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter });
  const probe = new THREE.CubeCamera(0.1, 9500, evening);
  const bare = new THREE.Mesh(new THREE.CircleGeometry(1000, 24).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: new THREE.Color(0.2, 0.15, 0.09) }));
  bare.position.y = -1;
  scene.add(bare);
  if (wet) bare.material.color.setRGB(0.1, 0.1, 0.085);
  sky.material.uniforms.disc.value = 0;
  probe.position.set(0, 1, 0);
  probe.update(renderer, scene);
  scene.remove(bare);
  bare.geometry.dispose();
  bare.material.dispose();

  scene.fog = new THREE.FogExp2(0xffffff, FOG);
  const world = makeWorld(scene, maps, circuit);
  world.site.reflect(evening.texture);
  // A broad shadow map travels along with the player; a small one wraps the car, keeping its panel gaps sharp.
  const shadedAt = new THREE.Vector3(NaN);
  const daylight = new THREE.DirectionalLight(SUNLIGHT, 1);
  daylight.castShadow = true;
  daylight.shadow.mapSize.set(4096, 4096);
  Object.assign(daylight.shadow.camera, { left: -WIDE, right: WIDE, bottom: -TALL, top: TALL, near: 1, far: 1600 });
  daylight.shadow.camera.updateProjectionMatrix();
  daylight.shadow.camera.layers.set(LAYER.still);
  daylight.shadow.camera.layers.enable(LAYER.trees);
  daylight.shadow.bias = -0.00006;
  daylight.shadow.normalBias = 0.06;
  daylight.shadow.radius = 2.2;
  daylight.shadow.autoUpdate = false;
  scene.add(daylight, daylight.target);
  const sun = new THREE.DirectionalLight(0xffffff, 0);
  scene.add(sun, sun.target);
  sun.castShadow = true;
  sun.shadow.camera.layers.set(LAYER.cars);
  sun.shadow.mapSize.setScalar(2048);
  Object.assign(sun.shadow.camera, { left: -2.7, right: 2.7, top: 1.95, bottom: -0.95, near: 9, far: 60 });
  sun.shadow.camera.updateProjectionMatrix();
  sun.shadow.normalBias = 0.005;
  sun.shadow.bias = -0.0002;
  sun.shadow.radius = 2.6;
  const right = new THREE.Vector3(0, 1, 0).cross(SUN).normalize(),
    up = new THREE.Vector3().crossVectors(SUN, right);
  const spot = new THREE.Vector3();
  /** Moves the shadows of trees, walls and hills along, in whole steps so that their edges stay put. */
  function shadeAround(x: number, y: number, z: number) {
    spot.set(x, y, z);
    const step = [(2 * WIDE) / 64, (2 * TALL) / 64];
    const [a, b] = [Math.round(spot.dot(right) / step[0]) * step[0], Math.round(spot.dot(up) / step[1]) * step[1]];
    // Along the light only the reach matters, so that moves in longer steps.
    const target = daylight.target.position.copy(right).multiplyScalar(a).addScaledVector(up, b).addScaledVector(SUN, Math.round(spot.dot(SUN) / 60) * 60);
    if (shadedAt.distanceToSquared(target) < 0.01) return;
    shadedAt.copy(target);
    daylight.position.copy(target).addScaledVector(SUN, 1100);
    daylight.shadow.needsUpdate = true;
  }
  const high = (x: number, z: number) => circuit.height(x, z);
  shadeAround(start.x, high(start.x, start.z), start.z);
  renderer.shadowMap.autoUpdate = false;
  await prepare();
  if (signal.aborted) return void renderer.dispose();
  renderer.shadowMap.needsUpdate = true;

  // What the paint and the glass mirror: the country as it is seen from the middle of the circuit's hills.
  const reflections = new THREE.WebGLCubeRenderTarget(512, { type });
  probe.renderTarget = reflections;
  probe.position.set(start.x, high(start.x, start.z) + 3.2, start.z);
  probe.update(renderer, scene);
  sky.material.uniforms.disc.value = 1;
  scene.environment = reflections.texture;
  scene.environmentIntensity = 0.99;

  type Model = Awaited<ReturnType<typeof loadSupra>>;
  const models = new Map<string, Promise<Model>>([[first.id, Promise.resolve(parts)]]);
  const parked = new Map<string, ReturnType<typeof makeSupra>>();
  const air = new THREE.Scene(),
    pale = new THREE.Scene();
  const pour = wet ? makeRain(air, image.eye) : undefined;
  const smoke = makeSmoke(air, camera, image.eye, FOG),
    trail = makeMarks(scene, 0.012);
  const debris = makeDebris(scene, high), jolt = makeJolt();
  let mark = trail();
  const paintLine = makeGuide(scene, circuit);
  let guide: Guide = "off";
  let supra = park(first, parts);
  await supra.wreck.prepare();
  scene.add(supra.car);
  await prepare();
  await prepare(air);
  if (signal.aborted) return void renderer.dispose();
  let calls = 0;
  let dirty = true;

  /** Has every material made ready at once, which the graphics card's driver works through in parallel. */
  function prepare(what = scene) {
    renderer.setRenderTarget(evening);
    const done = renderer.compileAsync(what, camera);
    renderer.setRenderTarget(null);
    return done;
  }
  function park(car: Car, model: Model, place = 0) {
    const key = place + car.id;
    let made = parked.get(key);
    if (!made) {
      made = makeSupra(car, model, SUNLIGHT, new THREE.Vector3(0, 1, 0), 1, true);
      made.car.traverse((item) => item.layers.enable(LAYER.cars));
      parked.set(key, made);
    }
    made.wear(car);
    return made;
  }
  type Rival = { car: Car; paint?: [number, number, number] };
  type Shown = { detail: Awaited<ReturnType<typeof slim>>; supra: ReturnType<typeof makeSupra>; mark: ReturnType<typeof trail>; open: number; run?: Circling; seen: number };
  let rivals: Shown[] = [];
  let fields = 0;
  /** Brings the other cars, or takes them away. A later call overtakes an earlier one; tells whether this one held. */
  async function field(cars: readonly Rival[]) {
    const call = ++fields;
    const found = await Promise.all(cars.map(({ car }) => load(car)));
    if (signal.aborted || call !== fields) return false;
    for (const { supra, detail } of rivals) {
      scene.remove(supra.car);
      detail(0);
    }
    rivals = [];
    world.land.cars.carCount.value = 1;
    const come: Shown[] = [];
    for (const [i, { car, paint }] of cars.entries()) {
      const made = park(car, found[i], i + 1);
      if (paint) made.repaint(paint);
      await made.wreck.prepare();
      come.push({ supra: made, detail: await slim(made.car), mark: trail(), open: 1, seen: 0 });
      if (signal.aborted || call !== fields) return false;
    }
    rivals = come;
    for (const { supra } of rivals) scene.add(supra.car);
    world.land.cars.carCount.value = 1 + rivals.length;
    // Out of the way until it is known where they are.
    movers.forEach(({ now, before }, i) => i && before.copy(now.makeTranslation(0, -5000, 0)));
    for (const { car } of rivals.map(({ supra }) => supra)) car.position.y = -5000;
    await prepare();
    dirty = true;
    return !signal.aborted && call === fields;
  }
  /** Fetches a car, which stays loaded for the next time. */
  function load(car: Car) {
    let model = models.get(car.id);
    if (!model) {
      model = loadSupra(car);
      models.set(car.id, model);
      model.catch(() => models.delete(car.id));
    }
    return model;
  }
  /** Puts another car on the road. A later call overtakes an earlier one. */
  async function place(car: Car) {
    const call = ++calls;
    const model = await load(car);
    if (signal.aborted || call !== calls) return;
    scene.remove(supra.car);
    supra = park(car, model);
    scene.add(supra.car);
    await prepare();
    dirty = true;
  }

  let swing = 0; // round the car, away from the view from behind
  let seated = false,
    filming = false; // a replay, which has cameras of its own
  const gaze = { yaw: 0, pitch: LEVEL };
  const push = { x: 0, y: 0 },
    glance = { x: 0, y: 0 };
  let grip: { id: number; x: number; y: number } | null = null;
  let touched = 0; // when the view was last turned by hand
  let drawn = 0;
  let current: Circling | undefined;
  let seen = 0; // of the current drive, how often it has been put somewhere
  let heading = 0, // the way the camera looks, which follows the car's
    slope = 0, // and how steeply
    ride = 0; // height it is held at, which smooths the bumps
  let still = "";
  let smoky = false;
  const movers = Array.from({ length: MOST }, () => ({ now: new THREE.Matrix4().makeTranslation(0, -5000, 0), before: new THREE.Matrix4().makeTranslation(0, -5000, 0) }));
  const calm = matchMedia("(prefers-reduced-motion: reduce)");
  const head = new THREE.Euler(0, 0, 0, "YXZ"),
    turned = new THREE.Quaternion();
  const back = new THREE.Vector3();
  const pace = makePace(LEVELS.length - 1);
  let openness = 1;
  function resize() {
    const [w, h] = [Math.max(1, canvas.clientWidth), Math.max(1, canvas.clientHeight)];
    renderer.setPixelRatio(density(w, h) * LEVELS[pace.level].scale);
    renderer.setSize(w, h, false);
    image.resize();
    image.simplify(LEVELS[pace.level].plain);
    camera.aspect = w / h;
    dirty = true;
  }
  resize();
  const observer = new ResizeObserver(resize);
  observer.observe(canvas);

  // Dragging orbits the car, or turns the driver's head.
  canvas.addEventListener("pointerdown", (e) => {
    if (grip || e.button) return;
    grip = { id: e.pointerId, x: e.clientX, y: e.clientY };
    canvas.setPointerCapture(e.pointerId);
  }, { signal });
  canvas.addEventListener("pointermove", (e) => {
    if (grip?.id !== e.pointerId) return;
    const [dx, dy] = [e.clientX - grip.x, e.clientY - grip.y];
    Object.assign(grip, { x: e.clientX, y: e.clientY });
    if (filming && !seated) return;
    if (seated) {
      gaze.yaw = clamp(gaze.yaw + dx * 0.005, -TURN, TURN);
      gaze.pitch = clamp(gaze.pitch + dy * 0.004, TIP[0], TIP[1]);
    } else swing -= dx * 0.009;
    touched = drawn;
    dirty = true;
  }, { signal });
  canvas.addEventListener("lostpointercapture", (e) => {
    if (grip?.id === e.pointerId) grip = null;
  }, { signal });

  const skyMap = circuit.sky,
    skySide = Math.sqrt(skyMap.length);
  const skyAt = (x: number, z: number) => {
    const [i, j] = [x, z].map((v) => clamp(Math.floor((v / 2048 + 0.5) * skySide), 0, skySide - 1));
    return skyMap[j * skySide + i] / 255;
  };

  let spirit: { supra: ReturnType<typeof makeSupra>; show: (share: number) => void; detail: Shown["detail"] } | undefined;
  const spirits = new Map<string, NonNullable<typeof spirit>>();
  /** Has the pale copy of a car ready for the player's best lap. */
  async function haunt(car: Car) {
    if (!spirits.has(car.id)) {
      const model = await load(car);
      if (signal.aborted) return;
      const made = makeSupra(car, model, SUNLIGHT, new THREE.Vector3(0, 1, 0), 1, true);
      const show = phantom(made.car, image.eye);
      const detail = await slim(made.car);
      if (signal.aborted || spirits.has(car.id)) return;
      spirits.set(car.id, { supra: made, show, detail });
      pale.add(made.car);
      await prepare(pale);
      show(0);
    }
    if (signal.aborted) return;
    spirit = spirits.get(car.id);
  }
  /** Shows where the best lap was by now. It thins out where it would hide the player's own car or the road. */
  function appear(ghost: Circling | undefined, x: number, z: number, time: number) {
    for (const one of spirits.values()) if (one !== spirit || ghost?.car.id !== one.supra.id) one.show(0);
    if (!spirit || ghost?.car.id !== spirit.supra.id) {
      pale.visible = false;
      return;
    }
    const { supra: { car, update }, show, detail } = spirit;
    update(ghost, { x: 0, z: 0, yaw: 0 }, time, false);
    show(Math.min(smoothstep(Math.hypot(car.position.x - x, car.position.z - z), 2, 6.5), smoothstep(camera.position.distanceTo(car.position), 3.5, 8)));
    detail(camera.position.distanceTo(car.position));
    pale.visible = car.visible;
    dirty = true;
  }

  /** Shows another car, and what it does to the road. */
  function follow(shown: Shown, run: Circling, i: number, time: number, seconds: number) {
    const { vehicle } = run;
    const fresh = shown.run !== run || shown.seen !== run.placed;
    if (fresh) {
      Object.assign(shown, { run, seen: run.placed, mark: trail(), open: skyAt(vehicle.x, vehicle.z) });
    }
    const { shared, car } = shown.supra;
    shown.supra.update(run, { x: 0, z: 0, yaw: 0 }, time, false);
    shown.open += (skyAt(vehicle.x, vehicle.z) - shown.open) * (1 - Math.exp(-seconds * 8));
    shared.skyShare.value = 0.35 + 0.65 * shown.open;
    shown.mark(run, { x: 0, z: 0 });
    world.land.cars.carAt.value[i].copy(shared.carAt.value as THREE.Matrix4);
    world.land.cars.stopLight.value[i] = run.braking ? 1 : 0.1;
    movers[i].now.copy(car.matrixWorld);
    if (fresh) movers[i].before.copy(movers[i].now);
    // By where the camera was a picture ago, and as if from closer by where it zooms in.
    debris.shed(run, shown.supra, seconds);
    shown.detail(camera.position.distanceTo(car.position) * Math.min(1, camera.fov / 50));
  }

  function draw(run: Circling, cockpit: boolean, time: number, resting = false, others: readonly Circling[] = [], ghost?: Circling, film?: View) {
    const { vehicle } = run;
    if (pace.note(time, resting)) resize();
    const jumped = run !== current || seen !== run.placed;
    if (jumped) {
      if (current && pace.retry()) resize();
      current = run;
      seen = run.placed;
      heading = vehicle.yaw;
      mark = trail();
      image.cut();
    }
    const seconds = Math.min(0.05, Math.max(0, (time - drawn) / 1000));
    for (const axis of ["x", "y"] as const) {
      if (glance[axis] === push[axis]) continue;
      glance[axis] += (push[axis] - glance[axis]) * (1 - Math.exp(-seconds * 9));
      if (Math.abs(push[axis] - glance[axis]) < 0.002) glance[axis] = push[axis];
      dirty = true;
    }
    const { x, z, yaw, controls, speed, sideways } = vehicle;
    // What the picture is of, which is where the shadows and the smoke have to be.
    const seen_ = film?.on.vehicle ?? vehicle;
    filming = !!film;
    if (film) dirty = true;
    const now = [run.phase, run.rpm, run.throttle, x.toFixed(4), z.toFixed(4), yaw.toFixed(4), controls.steer.toFixed(3), controls.brake > 0.05].join();
    if (calm.matches && now === still && !dirty && !smoky && seated === cockpit) return;
    still = now;
    dirty = false;
    if (seated !== cockpit) image.cut();
    seated = cockpit;
    drawn = time;
    // Once the car drives on, the view goes back to where it is going.
    if (!grip && Math.abs(speed) > 3 && time - touched > 900) {
      const rest = 1 - Math.exp(-seconds * 2.6);
      gaze.yaw -= gaze.yaw * rest;
      gaze.pitch -= (gaze.pitch - LEVEL) * rest;
      swing = Math.atan2(Math.sin(swing), Math.cos(swing)) * (1 - rest);
    }
    world.live(time / 1000);
    supra.update(run, { x: 0, z: 0, yaw: 0 }, time, cockpit);
    const { car } = supra;
    // A car on its side or its roof is no higher up than its middle.
    const y = Math.min(car.position.y, vehicle.position[1] - vehicle.setup.center.height + 0.1);
    openness += (skyAt(x, z) - openness) * (1 - Math.exp(-seconds * 8));
    supra.shared.skyShare.value = 0.35 + 0.65 * openness;
    world.land.cars.carAt.value[0].copy(supra.shared.carAt.value as THREE.Matrix4);
    world.land.cars.stopLight.value[0] = run.braking ? 1 : 0.1;
    rivals.forEach((shown, i) => others[i]?.car.id === shown.supra.id && follow(shown, others[i], i + 1, time, seconds * (film?.pace ?? 1)));
    debris.shed(run, supra, seconds * (film?.pace ?? 1));
    debris.fall(seconds * (film?.pace ?? 1));
    const shaken = jolt(run, seconds, jumped || !!film);
    smoky = smoke(run, { x: 0, z: 0 }, time, others.filter(({ vehicle: other }) => Math.hypot(other.x - seen_.x, other.z - seen_.z) < 140));
    mark(run, { x: 0, z: 0 });
    paintLine(run, film ? "off" : guide);
    appear(ghost, x, z, time);
    // Most of what throws a shadow into the picture stands ahead.
    const [lookX, lookZ] = [-Math.sin(yaw), -Math.cos(yaw)];
    if (film) shadeAround(seen_.x, high(seen_.x, seen_.z), seen_.z);
    else shadeAround(x + lookX * 46, y, z + lookZ * 46);
    const shaded = rivals[film ? others.indexOf(film.on) : -1]?.supra.car ?? car;
    sun.target.position.copy(shaded.position);
    sun.position.copy(shaded.position).add(spot.set(4, 3, -14));
    renderer.shadowMap.needsUpdate = true;

    // The camera swings round after the car, and keeps looking where it goes when the tail steps out.
    const way = yaw + (speed > 3 ? 0.5 * Math.atan2(-sideways, speed) : 0) - heading;
    heading += Math.atan2(Math.sin(way), Math.cos(way)) * (1 - Math.exp(-seconds * (2.6 + 0.12 * Math.abs(speed))));
    back.setFromMatrixColumn(car.matrix, 2);
    slope = jumped ? back.y : slope + (back.y - slope) * (1 - Math.exp(-seconds * 5));
    ride = jumped ? y : lerp(ride, y, 1 - Math.exp(-seconds * 14));
    // Over a crest or down the hill the smoothed height must not fall behind for good.
    ride = clamp(ride, y - 0.35, y + 0.35);
    const a = swing - glance.x * 2.9;
    const behind = smoothstep(Math.cos(a), 0.36, 0.91);
    const side = Math.abs(Math.sin(a));
    const portrait = 1 - smoothstep(camera.aspect, 0.6, 1.35);
    const distance = 6.9 + 0.7 * smoothstep(Math.abs(speed), 5, 55) + portrait * 1.2;
    const round = a + heading;
    const [cx, cz] = [x + Math.sin(round) * distance, z + Math.cos(round) * distance];
    const rise = 1.3 + 0.95 * behind;
    // Along the slope the car is on, and always above the ground.
    const cy = Math.max(ride + rise + slope * Math.cos(a) * distance, high(cx, cz) + 0.75, high((cx + x) / 2, (cz + z) / 2) + 1);
    camera.position.set(cx, cy, cz);
    const width = (2.89 + 3.76 * side) / camera.aspect;
    const orbitFov = (2 * Math.atan(width / (2 * (distance - 0.95))) * 180) / Math.PI;
    camera.fov = Math.max(46 + 0.2 * Math.abs(speed) + portrait * 14, orbitFov);
    const ahead = 2.4 * behind;
    camera.lookAt(x - ahead * Math.sin(heading), ride + 0.98 - slope * ahead, z - ahead * Math.cos(heading));
    let near = 0.3;
    if (film && !cockpit) {
      if (film.aim(camera, seconds)) image.cut();
      // Close by the free camera must not cut into the car.
      near = 0.12;
    } else if (cockpit) {
      const look = clamp(gaze.yaw - glance.x * TURN, -TURN, TURN);
      const lean = smoothstep(Math.abs(look), 0.7, 2.3);
      camera.position.set(look < 0 ? 0.27 : -0.1, 0, -0.1).multiplyScalar(lean).add(supra.eye).add(shaken);
      supra.body.localToWorld(camera.position);
      camera.fov = 61 + Math.max(0, 1 - camera.aspect) * 21 + Math.abs(speed) * 0.07;
      head.set(clamp(gaze.pitch - glance.y * 0.8, TIP[0], TIP[1]), look, 0);
      camera.quaternion.copy(car.quaternion).multiply(supra.body.quaternion).multiply(turned.setFromEuler(head));
      near = 0.045;
      supra.reflect(renderer, scene, false);
    }
    if (!film && !cockpit) camera.position.addScaledVector(shaken, 0.8);
    camera.near = image.eye.near.value = near;
    camera.updateProjectionMatrix();
    pour?.(camera, supra.shared.carAt.value as THREE.Matrix4, time, seconds);
    movers[0].now.copy(car.matrixWorld);
    if (jumped) movers[0].before.copy(movers[0].now);
    image.render(scene, { sky: evening.texture, movers, seconds, air: smoky || wet ? air : undefined, up: wet ? spot.setFromMatrixColumn(car.matrixWorld, 1) : undefined, pale: pale.visible ? pale : undefined });
  }

  function dispose() {
    debris.dispose();
    image.dispose();
    observer.disconnect();
    const materials = new Set<THREE.Material>();
    for (const { car } of parked.values()) scene.add(car);
    for (const { supra: made } of spirits.values()) {
      scene.add(made.car);
      made.dispose();
    }
    scene.add(...air.children);
    scene.traverse((item) => {
      if (item instanceof THREE.Mesh || item instanceof THREE.Sprite) {
        item.geometry.dispose();
        materials.add(item.material);
      }
    });
    materials.forEach((material) => {
      for (const value of Object.values(material)) if (value instanceof THREE.Texture) value.dispose();
      material.dispose();
    });
    world.dispose();
    evening.dispose();
    sun.shadow.dispose();
    daylight.shadow.dispose();
    for (const car of parked.values()) car.dispose();
    reflections.dispose();
    renderer.dispose();
    renderer.forceContextLoss(); // the next one, in other weather, gets a canvas of its own
  }
  signal.addEventListener("abort", dispose, { once: true });
  /** Chooses how much of the racing line is shown. */
  function show(next: Guide) {
    guide = next;
    dirty = true;
  }
  return { camera, draw, load, place, field, haunt, guide: show, held: () => grip !== null || !!(push.x || push.y || glance.x || glance.y), look: (x: number, y: number) => void Object.assign(push, { x, y }) };
}
