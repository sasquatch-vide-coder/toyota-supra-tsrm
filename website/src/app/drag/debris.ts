import * as THREE from "three";
import type { Driven } from "./driven";
import { OUTLINE, POINTS } from "./physics/damage";
import type { makeSupra } from "./supra";

// What flies about in a crash: bits of plastic, paint and glass, sparks, and a wheel that has come off.

const [BITS, SPARKS] = [420, 260];
type Three = [number, number, number];
type Bit = { p: THREE.Vector3; v: THREE.Vector3; turn: THREE.Quaternion; axis: THREE.Vector3; spin: number; size: Three; rests: boolean; of?: object };
type Spark = { p: THREE.Vector3; v: THREE.Vector3; age: number; life: number };
type Wheel = { item: THREE.Object3D; p: THREE.Vector3; v: THREE.Vector3; lean: number; spin: number; heading: number; r: number; of: object };
type Seen = { energy: number; glass: number[]; gone: number[]; due: number };
const { random } = Math;
const either = () => random() * 2 - 1;

export function makeDebris(scene: THREE.Scene, height: (x: number, z: number) => number) {
  const shape = new THREE.TetrahedronGeometry(1);
  const mesh = new THREE.InstancedMesh(shape, new THREE.MeshStandardMaterial({ roughness: 0.38, metalness: 0.1, side: THREE.DoubleSide }), BITS);
  mesh.frustumCulled = false;
  mesh.count = 0;
  const color = new THREE.Color(), matrix = new THREE.Matrix4(), scale = new THREE.Vector3(), spot = new THREE.Vector3(), step = new THREE.Quaternion();
  for (let i = 0; i < BITS; i++) mesh.setColorAt(i, color);
  const bits: Bit[] = [];
  let next = 0, awake = false;

  const places = new Float32Array(SPARKS * 6), heats = new Float32Array(SPARKS * 2);
  const lines = new THREE.BufferGeometry();
  lines.setAttribute("position", new THREE.BufferAttribute(places, 3).setUsage(THREE.DynamicDrawUsage));
  lines.setAttribute("heat", new THREE.BufferAttribute(heats, 1).setUsage(THREE.DynamicDrawUsage));
  const glow = new THREE.LineSegments(
    lines,
    new THREE.ShaderMaterial({
      vertexShader: "attribute float heat; varying float hot; void main(){hot=heat; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}",
      fragmentShader: "varying float hot; void main(){gl_FragColor=vec4(vec3(5.,2.1+1.6*hot,.45+1.4*hot*hot)*hot,0.);}",
      blending: THREE.AdditiveBlending,
      premultipliedAlpha: true,
      transparent: true,
      depthWrite: false,
    }),
  );
  glow.frustumCulled = false;
  glow.renderOrder = 5;
  glow.visible = false;
  const sparks: Spark[] = [];
  const wheels: Wheel[] = [];
  scene.add(mesh, glow);

  const last = new WeakMap<object, Seen>();
  function bit(of: object, p: THREE.Vector3, v: Three, size: Three, tone: THREE.Color) {
    const made: Bit = { p: p.clone(), v: new THREE.Vector3(...v), turn: new THREE.Quaternion().random(), axis: new THREE.Vector3(either(), either(), either()).normalize(), spin: 8 + 22 * random(), size, rests: false, of };
    bits[next] = made;
    mesh.setColorAt(next, tone);
    mesh.instanceColor!.needsUpdate = true;
    next = (next + 1) % BITS;
    mesh.count = bits.length;
    awake = true;
  }
  const clean = (of: object) => {
    for (const one of bits) if (one.of === of) Object.assign(one, { size: [0, 0, 0], rests: false, of: undefined });
    for (let i = wheels.length; i--; ) if (wheels[i].of === of) scene.remove(wheels.splice(i, 1)[0].item);
    awake = true;
  };

  /** Looks at what has just broken on a car, and throws it about. */
  function shed(run: Driven, supra: ReturnType<typeof makeSupra>, seconds: number) {
    const { vehicle } = run, { damage, velocity } = vehicle;
    supra.wreck.loosen(damage, vehicle, performance.now(), seconds, height);
    if (!damage) return;
    const now = { energy: damage.energy, glass: [...damage.glass], gone: vehicle.wheels.map(({ gone }) => gone) };
    const before = last.get(supra);
    last.set(supra, { ...now, due: before?.due ?? 0 });
    if (!before) return;
    if (now.energy < before.energy - 1 || now.gone.some((v, i) => v < before.gone[i])) return clean(supra);
    const along = (share: number, wild: number, up: number): Three => [velocity[0] * share + either() * wild, 0.5 + up * random(), velocity[2] * share + either() * wild];
    const at = (x: number, y: number, z: number) => supra.body.localToWorld(spot.set(x, y, z));

    const more = now.energy - before.energy;
    if (more > 300) {
      // From where it is crushed the most.
      const hit = Array.from({ length: POINTS }, (_, i) => i).filter((i) => damage.depth(i) > 0.05);
      const paint = supra.coat();
      for (let n = Math.min(26, (more / 5200) * (0.5 + random())); hit.length && n > 0.5; n--) {
        const i = hit[Math.floor(random() * hit.length)];
        const big = 0.01 + 0.05 * random() ** 3;
        const kind = random();
        // Away from the car, not through it.
        const out = 0.8 + 3.2 * random(), v = along(0.35 + 0.5 * random(), 1.6, 3.2);
        for (const k of [0, 2]) v[k] += out * (vehicle.right[k] * OUTLINE.nx[i] + vehicle.back[k] * OUTLINE.nz[i]);
        bit(supra, at(OUTLINE.x[i] + damage.bend[i * 2], 0.25 + 0.5 * random(), OUTLINE.z[i] + damage.bend[i * 2 + 1]), v, [big, big * (0.3 + 0.7 * random()), big * 0.14],
          kind < 0.45 ? color.copy(paint) : kind < 0.85 ? color.setRGB(0.015, 0.015, 0.016) : color.setRGB(0.5, 0.52, 0.52));
      }
    }
    const panes: [number, number, number, number][] = [[0, 1, -0.45, 0.5], [-0.72, 1, 0.2, 0.6], [0.72, 1, 0.2, 0.6], [0, 1.05, 1.4, 0.5]];
    for (const pane of [1, 2, 3])
      if (now.glass[pane] > 0.5 && before.glass[pane] <= 0.5) {
        const [x, y, z, reach] = panes[pane];
        for (let n = 0; n < 46; n++) {
          const big = 0.004 + 0.007 * random();
          bit(supra, at(x + (pane === 3 ? either() * reach : 0), y + either() * 0.16, z + either() * reach * (pane === 3 ? 0.4 : 1)), along(0.55 + 0.4 * random(), 1.6, 1.4), [big, big, big * 0.7], color.setRGB(0.42, 0.52, 0.5));
        }
      }
    now.gone.forEach((gone, i) => {
      if (!gone || before.gone[i]) return;
      const item = supra.wheels[i].clone();
      item.visible = true;
      item.rotation.order = "YXZ";
      const p = supra.car.localToWorld(spot.copy(supra.wheels[i].position)).clone();
      wheels.push({ item, p, v: new THREE.Vector3(velocity[0] * 1.05 + (i % 2 ? 1 : -1) * vehicle.right[0] * 3, 1.6, velocity[2] * 1.05 + (i % 2 ? 1 : -1) * vehicle.right[2] * 3), lean: 0, spin: 0, heading: 0, r: vehicle.setup.radius, of: supra });
      scene.add(item);
    });

    const { touch } = damage, made = last.get(supra)!;
    made.due = touch.slide > 3 && touch.power > 2500 ? Math.min(30, made.due + seconds * Math.min(420, touch.power / 260)) : 0;
    for (; made.due >= 1; made.due--) {
      if (sparks.length >= SPARKS) break;
      const share = 0.35 + 0.65 * random();
      sparks.push({ p: at(touch.x + either() * 0.12, Math.max(0.06, touch.y + either() * 0.2), touch.z + either() * 0.25).clone(), v: new THREE.Vector3(velocity[0] * share + either() * 2, 0.4 + 3 * random(), velocity[2] * share + either() * 2), age: 0, life: 0.25 + 0.6 * random() });
    }
  }

  /** Lets it all fall for so many seconds. */
  function fall(seconds: number) {
    if (awake) {
      let moving = false;
      bits.forEach((one, i) => {
        if (one.rests) return;
        const { p, v, turn, axis, size } = one;
        v.y -= 9.81 * seconds;
        v.multiplyScalar(Math.exp(-0.35 * seconds));
        p.addScaledVector(v, seconds);
        turn.premultiply(step.setFromAxisAngle(axis, one.spin * seconds));
        const floor = height(p.x, p.z) + size[2] * 0.5 + 0.004;
        if (p.y < floor) {
          p.y = floor;
          v.set(v.x * 0.62, -v.y * 0.32, v.z * 0.62);
          one.spin *= 0.6;
          if (v.lengthSq() < 0.12 || !one.of) {
            one.rests = true;
            // Flat on the road.
            turn.setFromEuler(new THREE.Euler(-Math.PI / 2, 0, random() * 6.28));
          }
        }
        if (!one.rests) moving = true;
        mesh.setMatrixAt(i, matrix.compose(p, turn, scale.set(...size)));
      });
      mesh.instanceMatrix.needsUpdate = true;
      awake = moving;
    }
    for (const wheel of wheels) {
      const { p, v, item, r } = wheel;
      const fast = Math.hypot(v.x, v.z);
      if (wheel.lean > 1.5 && fast < 0.05) continue;
      v.y -= 9.81 * seconds;
      p.addScaledVector(v, seconds);
      const floor = height(p.x, p.z) + r * Math.cos(wheel.lean) + 0.11 * Math.sin(wheel.lean);
      if (p.y < floor) {
        p.y = floor;
        v.y = Math.abs(v.y) > 0.5 ? -v.y * 0.45 : 0;
        const slow = Math.exp(-(0.28 + (wheel.lean > 1 ? 5 : 0)) * seconds);
        v.x *= slow;
        v.z *= slow;
      }
      if (fast > 0.3) wheel.heading = Math.atan2(-v.z, v.x);
      // It falls over once it is slow.
      if (fast < 2.4) wheel.lean = Math.min(Math.PI / 2, wheel.lean + seconds * (0.15 + 3 * wheel.lean));
      wheel.spin -= (fast / r) * Math.cos(wheel.lean) * seconds;
      item.position.copy(p);
      item.rotation.set(wheel.lean, wheel.heading, wheel.spin);
    }
    for (let i = sparks.length; i--; ) {
      const one = sparks[i];
      one.age += seconds;
      if (one.age > one.life) {
        sparks.splice(i, 1);
        continue;
      }
      one.v.y -= 9.81 * seconds;
      one.p.addScaledVector(one.v, seconds);
      const floor = height(one.p.x, one.p.z) + 0.01;
      if (one.p.y < floor) {
        one.p.y = floor;
        one.v.y = Math.abs(one.v.y) * 0.45;
      }
    }
    glow.visible = sparks.length > 0;
    if (!sparks.length) return;
    sparks.forEach(({ p, v, age, life }, i) => {
      places.set([p.x, p.y, p.z, p.x - v.x * 0.016, p.y - v.y * 0.016, p.z - v.z * 0.016], i * 6);
      const hot = (1 - age / life) ** 0.7;
      heats.set([hot, hot * 0.15], i * 2);
    });
    lines.setDrawRange(0, sparks.length * 2);
    lines.attributes.position.needsUpdate = lines.attributes.heat.needsUpdate = true;
  }
  return {
    shed,
    fall,
    dispose() {
      for (const { item } of wheels) scene.remove(item);
      mesh.dispose();
    },
  };
}

/** How a blow throws the driver's head and the camera about, in the car's own directions. */
export function makeJolt() {
  const [off, going, before] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  let known: Driven | undefined;
  return (run: Driven, seconds: number, fresh: boolean) => {
    const { vehicle: { velocity, right, back, damage } } = run;
    if (fresh || known !== run || !damage || !seconds) {
      if (fresh || known !== run || !damage) off.set(0, 0, 0), going.set(0, 0, 0);
      known = run;
      before.fromArray(velocity);
      return off;
    }
    const [x, y, z] = velocity.map((v, i) => v - before.getComponent(i));
    before.fromArray(velocity);
    // Braking and cornering are no blow.
    const hard = Math.hypot(x, z) / seconds > 28 ? 1 : 0;
    const pull = 0.3 * hard;
    going.x -= pull * (x * right[0] + z * right[2]);
    going.y -= pull * 0.5 * y + hard * 0.05 * Math.hypot(x, z) * (random() - 0.3);
    going.z -= pull * (x * back[0] + z * back[2]);
    going.clampLength(0, 2.2);
    for (let left = seconds; left > 1e-6; left -= 1 / 240) {
      const dt = Math.min(left, 1 / 240);
      going.addScaledVector(off, -210 * dt).multiplyScalar(Math.exp(-11 * dt));
      off.addScaledVector(going, dt);
    }
    return off.clampLength(0, 0.17);
  };
}
