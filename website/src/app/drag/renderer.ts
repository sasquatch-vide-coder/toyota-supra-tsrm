import * as THREE from "three";
import { density, optics } from "./optics";
import { makePace } from "./pace";
import type { Car } from "./cars";
import { loadSupra, makeSupra } from "./supra";
import { makeDebris, makeJolt } from "./debris";
import { makeSmoke } from "./smoke";
import { makeMarks } from "./marks";
import { LAYER, makeSite, noiseTile, SUN, SUNLIGHT, turnTo } from "./light";
import { makeSky } from "./sky";
import { loadMaps, makeTrack, TREE } from "./track";
import { EDGE, MIDDLE, outOf, START } from "./course";
import type { Passing } from "./driven";
import type { View } from "./film";

// How far the driver's head turns and tips from level, in radians.
const TURN = 2.6;
const TIP = [-1.05, 0.75];
const LEVEL = -0.2; // a driver at rest looks slightly down, over the wheel

// Half the width and the height of what the broad shadow map covers, across the sunlight. The sun is so low
// that this reaches some 300 m along the ground.
const [WIDE, TALL] = [76, 58];

type Paint = [number, number, number];
/** A car to draw, and how far it is shown from where it is. */
export type Shown = { run: Passing; offset: { x: number; z: number; yaw: number } };
const HERE = { x: 0, z: 0, yaw: 0 };

/** Steps down from the full picture for graphics cards that cannot keep up: its resolution, and with fewer effects. */
const LEVELS = [
  { scale: 1, plain: false },
  { scale: 0.82, plain: false },
  { scale: 0.68, plain: false },
  { scale: 0.62, plain: true },
  { scale: 0.48, plain: true },
];

export async function createRenderer(canvas: HTMLCanvasElement, signal: AbortSignal, first: Car, paint: Paint, night = false) {
  const [maps, parts] = await Promise.all([loadMaps(), loadSupra(first)]);
  if (signal.aborted) return;
  turnTo(night ? "night" : "evening");
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: "high-performance" });
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(35, 1, 0.045, 1600);
  const image = optics(renderer, camera, true);
  const type = renderer.extensions.has("EXT_color_buffer_float") ? THREE.HalfFloatType : THREE.UnsignedByteType;

  // First the sky by itself over bare ground, which everything beside the track reflects.
  const noise = noiseTile();
  const site = makeSite(noise);
  const sky = makeSky(maps.sky);
  scene.add(sky.dome);
  const evening = new THREE.WebGLCubeRenderTarget(256, { type, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter });
  const probe = new THREE.CubeCamera(0.1, 1500, evening);
  const bare = new THREE.Mesh(new THREE.CircleGeometry(1000, 24).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: new THREE.Color(0.17, 0.125, 0.09) }));
  if (night) bare.material.color.setRGB(0.05, 0.047, 0.042);
  bare.position.y = -1;
  scene.add(bare);
  sky.material.uniforms.disc.value = 0;
  probe.position.set(0, 1, START);
  probe.update(renderer, scene);
  scene.remove(bare);
  bare.geometry.dispose();
  bare.material.dispose();

  scene.fog = new THREE.FogExp2(0xffffff, 0.00115);
  const { wear, lightTree, lightBeams, live, extra } = makeTrack(scene, maps, site);
  site.reflect(evening.texture);
  // A broad shadow map travels along with the player, a small one wraps each car,
  // keeping its panel gaps and spokes sharp.
  const shadedAt = new THREE.Vector3(NaN);
  const trackSun = new THREE.DirectionalLight(SUNLIGHT, 1);
  trackSun.castShadow = true;
  trackSun.shadow.mapSize.set(4096, 4096);
  Object.assign(trackSun.shadow.camera, { left: -WIDE, right: WIDE, bottom: -TALL, top: TALL, near: 1, far: 900 });
  trackSun.shadow.camera.updateProjectionMatrix();
  trackSun.shadow.camera.layers.set(LAYER.still);
  trackSun.shadow.camera.layers.enable(LAYER.trees);
  trackSun.shadow.bias = -0.00006;
  trackSun.shadow.normalBias = 0.05;
  trackSun.shadow.radius = 2.2;
  trackSun.shadow.autoUpdate = false;
  scene.add(trackSun, trackSun.target);
  // These only supply the cars' own shadow maps; the road carries a traced shadow.
  const sun = new THREE.DirectionalLight(0xffffff, 0);
  const foeSun = new THREE.DirectionalLight(0xffffff, 0);
  scene.add(sun, sun.target, foeSun, foeSun.target);
  sun.position.set(4, 3, -14);
  for (const light of [sun, foeSun]) {
    light.castShadow = true;
    light.shadow.camera.layers.set(LAYER.cars);
    light.shadow.mapSize.setScalar(light === foeSun ? 1024 : 2048);
    Object.assign(light.shadow.camera, { left: -1.7, right: 1.7, top: 1.9, bottom: -0.6, near: 11.5, far: 27 });
    light.shadow.camera.updateProjectionMatrix();
    light.shadow.normalBias = 0.005;
    light.shadow.bias = -0.00015;
    light.shadow.radius = 2.8;
  }
  lightTree(-1);
  shadeAround(0, START);
  renderer.shadowMap.autoUpdate = false;
  await prepare();
  if (signal.aborted) return void renderer.dispose();
  site.survey(renderer, scene);
  renderer.shadowMap.needsUpdate = true;

  // Bake the actual track, grandstands and sunset into the paint and glass.
  const reflections = new THREE.WebGLCubeRenderTarget(512, { type });
  probe.renderTarget = reflections;
  probe.update(renderer, scene);
  sky.material.uniforms.disc.value = 1;
  scene.environment = reflections.texture;
  scene.environmentIntensity = 0.99;
  let dirty = true;
  type Model = Awaited<ReturnType<typeof loadSupra>>;
  type Supra = ReturnType<typeof makeSupra>;
  const models = new Map<string, Promise<Model>>([[first.id, Promise.resolve(parts)]]);
  const garage = { mine: new Map<string, Supra>(), theirs: new Map<string, Supra>() };
  // Smoke has a scene of its own, which is laid over the finished picture of this one.
  const air = new THREE.Scene();
  const foeSmoke = makeSmoke(air, camera, image.eye),
    smoke = makeSmoke(air, camera, image.eye),
    trail = makeMarks(scene);
  const debris = makeDebris(scene, () => 0), jolt = makeJolt();
  let mark = trail(),
    foeMark = trail();
  let supra = park(first, parts, "mine"),
    foeSupra = park(first, parts, "theirs");
  foeSupra.repaint(paint);
  await supra.wreck.prepare();
  await foeSupra.wreck.prepare();
  scene.add(supra.car, foeSupra.car);
  await prepare();
  await prepare(air);
  if (signal.aborted) return void renderer.dispose();
  let calls = 0;

  /** Has every material made ready at once, which the graphics card's driver works through in parallel. */
  function prepare(what: THREE.Object3D = scene, where?: THREE.Scene) {
    renderer.setRenderTarget(evening); // they come out differently for the screen
    const done = renderer.compileAsync(what, camera, where);
    renderer.setRenderTarget(null);
    return done;
  }
  function park(car: Car, model: Model, lane: keyof typeof garage) {
    let made = garage[lane].get(car.id);
    if (!made) {
      const probe = new THREE.Vector3(0, 1, 0);
      made = lane === "mine" ? makeSupra(car, model, SUNLIGHT, probe) : makeSupra(car, model, SUNLIGHT, probe, 2);
      made.car.traverse((item) => item.layers.enable(LAYER.cars));
      garage[lane].set(car.id, made);
    }
    made.wear(car);
    return made;
  }
  /** Moves the shadows of stands, poles and trees along, in whole steps so that their edges stay put. */
  function shadeAround(x: number, z: number) {
    const [right, up] = [new THREE.Vector3(0, 1, 0).cross(SUN).normalize(), new THREE.Vector3()];
    up.crossVectors(SUN, right);
    const spot = new THREE.Vector3(x, 0, z);
    const step = [(2 * WIDE) / 64, (2 * TALL) / 64];
    const [a, b] = [Math.round(spot.dot(right) / step[0]) * step[0], Math.round(spot.dot(up) / step[1]) * step[1]];
    const target = trackSun.target.position.copy(right).multiplyScalar(a).addScaledVector(up, b);
    // Any point along the way to the sun will do; take the one on the ground.
    target.addScaledVector(SUN, -target.y / SUN.y);
    if (shadedAt.distanceToSquared(target) < 0.01) return;
    shadedAt.copy(target);
    trackSun.position.copy(target).addScaledVector(SUN, 440);
    trackSun.shadow.needsUpdate = true;
  }
  /** Fetches a car, which stays loaded for the next time. */
  function load(car: Car) {
    let model = models.get(car.id);
    if (!model) {
      model = loadSupra(car);
      models.set(car.id, model);
      model.catch(() => models.delete(car.id)); // so that it can be tried again
    }
    return model;
  }
  /** Brings a car to each lane. A later call overtakes an earlier one. */
  async function place(mine: Car, theirs: Car, paint: Paint) {
    const call = ++calls;
    const [model, foeModel] = await Promise.all([load(mine), load(theirs)]);
    if (signal.aborted || call !== calls) return;
    // The others stay in the picture until these are ready to be drawn.
    const [next, rival] = [park(mine, model, "mine"), park(theirs, foeModel, "theirs")];
    for (const made of [next, rival]) {
      await made.wreck.prepare();
      await prepare(made.car, scene);
      if (signal.aborted || call !== calls) return;
    }
    scene.remove(supra.car, foeSupra.car);
    [supra, foeSupra] = [next, rival];
    foeSupra.repaint(paint);
    scene.add(supra.car, foeSupra.car);
    dirty = true;
  }

  // Where the player looks: round the car on the line, round it during a run, and from the seat.
  let angle = 0;
  let swing = 0;
  const movers = [supra, foeSupra].map(() => ({ now: new THREE.Matrix4(), before: new THREE.Matrix4() }));
  const calm = matchMedia("(prefers-reduced-motion: reduce)");
  const gaze = { yaw: 0, pitch: LEVEL };
  let homing = false;
  // The right stick of a controller looks around only for as long as it is pushed.
  const push = { x: 0, y: 0 },
    glance = { x: 0, y: 0 };
  let seated = false,
    filming = false; // a replay, which has cameras of its own
  let staged = false;
  let drawn = 0;
  let still = ""; // how everything stood in the last picture
  let current: Passing | undefined;
  let moved = false; // this run's car has been driven from where it was put
  let chase = 0; // from the view of a parked car, 0, to the one from behind, 1
  let heading = 0; // the way the camera looks, which follows the car's
  let smoky = false;
  let grip: { id: number; x: number; y: number } | null = null;
  const head = new THREE.Euler(0, 0, 0, "YXZ"),
    turned = new THREE.Quaternion();
  const pace = makePace(LEVELS.length - 1);
  function resize() {
    const w = Math.max(1, canvas.clientWidth),
      h = Math.max(1, canvas.clientHeight);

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

  // Dragging orbits the car, or turns the driver's head, at any time.
  canvas.addEventListener(
    "pointerdown",
    (e) => {
      if (grip || e.button) return;
      grip = { id: e.pointerId, x: e.clientX, y: e.clientY };
      canvas.setPointerCapture(e.pointerId);
    },
    { signal },
  );
  canvas.addEventListener(
    "pointermove",
    (e) => {
      if (grip?.id !== e.pointerId) return;
      const dx = e.clientX - grip.x,
        dy = e.clientY - grip.y;
      Object.assign(grip, { x: e.clientX, y: e.clientY });
      if (filming && !seated) return;
      if (seated) {
        gaze.yaw = THREE.MathUtils.clamp(gaze.yaw + dx * 0.005, -TURN, TURN);
        gaze.pitch = THREE.MathUtils.clamp(gaze.pitch + dy * 0.004, TIP[0], TIP[1]);
        homing = false;
      } else if (staged) angle -= dx * 0.009;
      else swing -= dx * 0.009;
      dirty = true;
    },
    { signal },
  );
  canvas.addEventListener(
    "lostpointercapture",
    (e) => {
      if (grip?.id === e.pointerId) grip = null;
    },
    { signal },
  );

  function draw(run: Passing, { run: foe, offset }: Shown, cockpit: boolean, time: number, resting = false, film?: View) {
    const { vehicle } = run;
    if (pace.note(time, resting)) resize();
    if (run !== current) {
      if (current && pace.retry()) resize();
      current = run;
      moved = Math.abs(vehicle.speed) > 0.5;
      heading = vehicle.yaw;
      mark = trail();
      foeMark = trail();
      image.cut();
    }
    moved ||= Math.abs(vehicle.speed) > 0.4 || run.phase !== "ready";
    const seconds = Math.min(0.05, Math.max(0, (time - drawn) / 1000));
    filming = !!film;
    if (film) dirty = true;
    chase = moved ? Math.min(1, chase + seconds * 1.1) : 0;
    for (const axis of ["x", "y"] as const) {
      if (glance[axis] === push[axis]) continue;
      glance[axis] += (push[axis] - glance[axis]) * (1 - Math.exp(-seconds * 9));
      if (Math.abs(push[axis] - glance[axis]) < 0.002) glance[axis] = push[axis];
      dirty = true;
    }
    // The scene is static until a car, a control, an orbit gesture or a resize changes it.
    const now = [run, foe].map(({ phase, rpm, throttle, vehicle: { x, z, yaw, controls } }) => [phase, rpm, throttle, x.toFixed(4), z.toFixed(4), yaw.toFixed(4), controls.steer.toFixed(3), controls.brake > 0.05].join()).join();
    if (calm.matches && now === still && !dirty && !smoky && seated === cockpit && (chase === 0 || chase === 1)) return;
    still = now;
    const ready = !moved;
    if (ready && !staged) {
      swing = 0;
      Object.assign(gaze, { yaw: 0, pitch: LEVEL });
    }
    // Starting a run turns the driver's eyes to the road. After that they stay where they are put.
    if (ready !== staged) homing = !ready;
    staged = ready;
    dirty = false;
    if (seated !== cockpit) image.cut();
    seated = cockpit;
    if (homing && !grip) {
      const rest = 1 - Math.exp(-0.005 * Math.min(50, time - drawn));
      gaze.yaw -= gaze.yaw * rest;
      gaze.pitch -= (gaze.pitch - LEVEL) * rest;
    }
    drawn = time;
    const { x, z, yaw } = vehicle;
    live(time / 1000, run, foe);
    // Most of what throws a shadow into the picture stands ahead.
    if (film) shadeAround(film.on.vehicle.x, film.on.vehicle.z);
    else shadeAround(x - Math.sin(yaw) * 40, z - Math.cos(yaw) * 40);
    lightTree(run.light);
    lightBeams([run, foe]);
    supra.update(run, HERE, time, cockpit);
    foeSupra.update(foe, offset, time + 700, false);
    const passing = seconds * (film?.pace ?? 1);
    debris.shed(run, supra, passing);
    debris.shed(foe, foeSupra, passing);
    debris.fall(passing);
    const shaken = jolt(run, seconds, !!film);
    smoky = smoke(run, HERE, time);
    smoky = foeSmoke(foe, offset, time) || smoky;
    mark(run, HERE);
    foeMark(foe, offset);
    for (const [light, { car }] of [[sun, supra], [foeSun, foeSupra]] as const) {
      light.target.position.set(car.position.x, 0, car.position.z);
      light.position.set(car.position.x + 4, 3, car.position.z - 14);
      // Side on to the sun a car needs a wider map.
      const wide = Math.abs(Math.cos(car.rotation.y)) > 0.98 ? 1.7 : 2.7;
      if (light.shadow.camera.right !== wide) {
        Object.assign(light.shadow.camera, { left: -wide, right: wide });
        light.shadow.camera.updateProjectionMatrix();
      }
    }
    // The sun travels with the car.
    renderer.shadowMap.needsUpdate = true;
    const t = THREE.MathUtils.smoothstep(chase, 0, 1);
    // The camera swings round after the car, and keeps looking where it goes when the tail steps out.
    const { speed, sideways } = vehicle;
    const way = yaw + (speed > 3 ? 0.5 * Math.atan2(-sideways, speed) : 0) - heading;
    heading += Math.atan2(Math.sin(way), Math.cos(way)) * (1 - Math.exp(-seconds * (2.2 + 0.12 * Math.abs(speed))));
    const portrait = 1 - THREE.MathUtils.smoothstep(camera.aspect, 0.6, 1.35);
    const pan =
      THREE.MathUtils.euclideanModulo(angle + 0.352 - 0.485 * portrait + Math.PI, 2 * Math.PI) - Math.PI;
    const a = pan * (1 - t) + swing - glance.x * 2.9;
    const side = Math.abs(Math.sin(a));
    const behind = THREE.MathUtils.smoothstep(Math.cos(a), 0.36, 0.91);
    // Chasing, the camera rides higher and wider than it does beside or ahead of the car.
    const riding = t * (0.35 + 0.65 * behind);
    // Pull in on the driver's side before the orbit intersects the safety fence.
    // On a wide screen it also falls back and leans over, to keep the other lane in view.
    const both = t * (1 - portrait) * behind;
    const radius = 7.43 + 0.35 * t + 1.7 * both + portrait * (1.38 - 0.33 * t);
    const round = a + heading;
    // Between the walls of the strip, stay between them.
    const out = Math.sin(round);
    const room = Math.abs(x - MIDDLE) > EDGE ? Infinity : (EDGE - 0.27 - outOf(out < 0 ? -1 : 1, x)) / Math.max(0.001, Math.abs(out));
    const distance = Math.max(2.6, Math.min(radius, room));
    const aside = 0.55 * both;
    camera.position.set(
      x + out * distance + Math.cos(heading) * aside,
      1.24 + riding * 0.95 + portrait * (0.88 + 0.25 * t),
      z + Math.cos(round) * distance - Math.sin(heading) * aside,
    );
    // Pass the starting lights on the car's side, neither through them nor behind them.
    const past = camera.position.x - TREE.x;
    if (past > -1.35 && past < 1.9) {
      const near = 1 - THREE.MathUtils.smoothstep(Math.abs(camera.position.z - TREE.z), 1, 8);
      camera.position.x = TREE.x + THREE.MathUtils.lerp(past, -1.35, near * t);
    }
    // Keep both bumpers in frame at broadside, including in a narrow window.
    const width = (2.89 + 3.76 * side) / camera.aspect;
    const orbitFov = (2 * Math.atan(width / (2 * (distance - 0.95))) * 180) / Math.PI;
    camera.fov = Math.max(32 + 13 * riding + run.speed * 0.16 + portrait * (12 + 8 * t), orbitFov);
    // Keep the body centered when orbiting into a side or front view.
    const aim = THREE.MathUtils.lerp(THREE.MathUtils.lerp(-0.88, 0.19, portrait), -2.09, t) * behind;
    camera.lookAt(x + 1.5 * both * Math.cos(heading) + aim * Math.sin(heading), 0.85 + t * 0.15, z - 1.5 * both * Math.sin(heading) + aim * Math.cos(heading));
    if (film && !cockpit) {
      if (film.aim(camera, seconds)) image.cut();
    } else if (cockpit) {
      // To see behind, the driver leans out past the headrest: far to the right, less at the door.
      const look = THREE.MathUtils.clamp(gaze.yaw - glance.x * TURN, -TURN, TURN);
      const lean = THREE.MathUtils.smoothstep(Math.abs(look), 0.7, 2.3);
      camera.position.set(look < 0 ? 0.27 : -0.1, 0, -0.1).multiplyScalar(lean).add(supra.eye).add(shaken);
      supra.body.localToWorld(camera.position);
      camera.fov = 61 + Math.max(0, 1 - camera.aspect) * 21 + run.speed * 0.07;
      head.set(THREE.MathUtils.clamp(gaze.pitch - glance.y * 0.8, TIP[0], TIP[1]), look - 0.06 * portrait * (1 - t), 0);
      camera.quaternion.copy(supra.car.quaternion).multiply(supra.body.quaternion).multiply(turned.setFromEuler(head));
      supra.reflect(renderer, scene, staged);
    }
    if (!film && !cockpit) camera.position.addScaledVector(shaken, 0.8);
    camera.updateProjectionMatrix();
    movers[0].now.copy(supra.car.matrixWorld);
    movers[1].now.copy(foeSupra.car.matrixWorld);
    image.render(scene, { sky: evening.texture, movers, seconds, air: smoky ? air : undefined });
  }
  function dispose() {
    debris.dispose();
    image.dispose();
    observer.disconnect();
    const materials = new Set<THREE.Material>();
    const parked = [...garage.mine.values(), ...garage.theirs.values()];
    for (const { car } of parked) scene.add(car);
    scene.add(...air.children);
    scene.traverse((item) => {
      if (item instanceof THREE.Mesh || item instanceof THREE.Sprite) {
        item.geometry.dispose();
        materials.add(item.material);
        if (item instanceof THREE.InstancedMesh) item.dispose();
      }
    });
    materials.forEach((material) => {
      for (const value of Object.values(material)) if (value instanceof THREE.Texture) value.dispose();
      material.dispose();
    });
    for (const it of [wear, noise, site, evening, ...extra, ...Object.values(maps)]) it.dispose();
    sun.shadow.dispose();
    foeSun.shadow.dispose();
    trackSun.shadow.dispose();
    for (const car of parked) car.dispose();
    reflections.dispose();
    renderer.dispose();
    renderer.forceContextLoss(); // the next one, at another time of day, gets a canvas of its own
  }
  signal.addEventListener("abort", dispose, { once: true });
  return { camera, draw, load, place, held: () => grip !== null || !!(push.x || push.y || glance.x || glance.y), look: (x: number, y: number) => void Object.assign(push, { x, y }) };
}
