import * as THREE from "three";
import type { Car } from "../cars";
import { LAYER, SUN, SUNLIGHT } from "../light";
import { makeMarks } from "../marks";
import { density, optics } from "../optics";
import { makePace } from "../pace";
import { makeSky } from "../sky";
import { makeSmoke } from "../smoke";
import { loadSupra, makeSupra } from "../supra";
import type { Circuit } from "./circuit";
import type { Drive } from "./drive";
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
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: "high-performance" });
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(45, 1, 0.3, 9500);
  const image = optics(renderer, camera, true);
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
  const air = new THREE.Scene();
  const smoke = makeSmoke(air, camera, image.eye, FOG),
    trail = makeMarks(scene, 0.012);
  let mark = trail();
  let supra = park(first, parts);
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
  function park(car: Car, model: Model) {
    let made = parked.get(car.id);
    if (!made) {
      made = makeSupra(car, model, SUNLIGHT, new THREE.Vector3(0, 1, 0), 1, true);
      made.car.traverse((item) => item.layers.enable(LAYER.cars));
      parked.set(car.id, made);
    }
    made.wear(car.kit);
    return made;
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
  let seated = false;
  const gaze = { yaw: 0, pitch: LEVEL };
  const push = { x: 0, y: 0 },
    glance = { x: 0, y: 0 };
  let grip: { id: number; x: number; y: number } | null = null;
  let touched = 0; // when the view was last turned by hand
  let drawn = 0;
  let current: Drive | undefined;
  let seen = 0; // of the current drive, how often it has been put somewhere
  let heading = 0, // the way the camera looks, which follows the car's
    slope = 0, // and how steeply
    ride = 0; // height it is held at, which smooths the bumps
  let still = "";
  let smoky = false;
  const movers = [0, 1].map(() => ({ now: new THREE.Matrix4(), before: new THREE.Matrix4() }));
  movers[1].now.makeTranslation(0, -5000, 0);
  movers[1].before.copy(movers[1].now);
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

  function draw(run: Drive, cockpit: boolean, time: number, resting = false) {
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
    world.lay.carAt.copy(supra.shared.carAt.value as THREE.Matrix4);
    world.lay.stopLight.value = run.braking ? 1 : 0.1;
    smoky = smoke(run, { x: 0, z: 0 }, time);
    mark(run, { x: 0, z: 0 });
    // Most of what throws a shadow into the picture stands ahead.
    const [lookX, lookZ] = [-Math.sin(yaw), -Math.cos(yaw)];
    shadeAround(x + lookX * 46, y, z + lookZ * 46);
    sun.target.position.copy(car.position);
    sun.position.copy(car.position).add(spot.set(4, 3, -14));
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
    if (cockpit) {
      const look = clamp(gaze.yaw - glance.x * TURN, -TURN, TURN);
      const lean = smoothstep(Math.abs(look), 0.7, 2.3);
      camera.position.set(look < 0 ? 0.27 : -0.1, 0, -0.1).multiplyScalar(lean).add(supra.eye);
      supra.body.localToWorld(camera.position);
      camera.fov = 61 + Math.max(0, 1 - camera.aspect) * 21 + Math.abs(speed) * 0.07;
      head.set(clamp(gaze.pitch - glance.y * 0.8, TIP[0], TIP[1]), look, 0);
      camera.quaternion.copy(car.quaternion).multiply(supra.body.quaternion).multiply(turned.setFromEuler(head));
      near = 0.045;
      supra.reflect(renderer, scene, false);
    }
    camera.near = image.eye.near.value = near;
    camera.updateProjectionMatrix();
    movers[0].now.copy(car.matrixWorld);
    if (jumped) movers[0].before.copy(movers[0].now);
    image.render(scene, { sky: evening.texture, movers, seconds, air: smoky ? air : undefined });
  }

  function dispose() {
    image.dispose();
    observer.disconnect();
    const materials = new Set<THREE.Material>();
    for (const { car } of parked.values()) scene.add(car);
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
  }
  signal.addEventListener("abort", dispose, { once: true });
  return { draw, load, place, held: () => grip !== null || !!(push.x || push.y || glance.x || glance.y), look: (x: number, y: number) => void Object.assign(push, { x, y }) };
}
