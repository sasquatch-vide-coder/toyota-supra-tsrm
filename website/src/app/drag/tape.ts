import type { Car } from "./cars";
import type { Circling, Driven, Passing } from "./driven";
import type { Phase } from "./simulation";
import { Vehicle } from "./physics/vehicle";

const RATE = 30; // pictures a second that are kept; what lies between them is worked out
const LONGEST = 12 * 60; // s, after which the beginning is forgotten
const PHASES: Phase[] = ["ready", "countdown", "green", "running", "finished", "foul"];

// What is kept of a car. Everything up to the last of the smooth ones may be anything in between two pictures.
const WHERE = 10; // place, attitude and speed
const SMOOTH = ["steer", "brake", "throttle", "rpm", "boost", "shifting", "clutch", "elapsed", "distance"] as const;
const STEPS = ["gear", "along", "placed", "phase", "light", "spinning", "knock", "reaction", "trapSpeed"] as const;
const WHEEL = ["travel", "squash", "spin", "slide", "slip", "vSide", "load", "temperature", "wet"] as const;
const WHEELS = WHERE + SMOOTH.length + STEPS.length;
export const WIDTH = WHEELS + 4 * WHEEL.length;

type Filmed = Driven & Partial<Circling & Passing>;
type Shown = { readonly x: number; readonly z: number };

/** A car on film. It looks and sounds like one that is driven, but goes where the tape says. */
export class Puppet implements Circling, Passing {
  phase: Phase = "ready";
  throttle = 0;
  light = -1;
  knock = 0;
  along = 0;
  placed = 0;
  distance = 0;
  elapsed = 0;
  trapSpeed = 0;
  reaction = 0;
  readonly vehicle: Vehicle;

  constructor(
    readonly car: Car,
    like: Vehicle,
  ) {
    this.vehicle = new Vehicle(like.setup, like.ground);
    this.vehicle.breakable(!!like.damage);
  }
  get rpm() {
    return this.vehicle.rpm;
  }
  get gear() {
    return this.vehicle.gear;
  }
  get boost() {
    return this.vehicle.boost;
  }
  get shiftTime() {
    return this.vehicle.shifting;
  }
  get speed() {
    return Math.abs(this.vehicle.speed);
  }
  get slip() {
    const [, , left, right] = this.vehicle.wheels;
    return this.vehicle.spinning ? Math.max(0, left.slide, right.slide) : 0;
  }
  get spinning() {
    return this.slip > 0.6;
  }
  get heat() {
    const [, , left, right] = this.vehicle.wheels;
    return (left.temperature + right.temperature) / 2;
  }
  get loaded() {
    return this.vehicle.clutch > 0 && this.vehicle.shifting === 0 && this.throttle > 0.06;
  }
  get braking() {
    return this.vehicle.controls.brake > 0.02;
  }
}

/** Everything that some cars did, to be watched again from anywhere. */
export class Tape {
  private frames: { at: number; cars: Float32Array }[] = [];
  private clock = 0;
  private knocks: number[];
  // The damage to each car whenever it changed, as it seldom does.
  private readonly hurts: { at: number; version: number; row: Float32Array }[][];
  private readonly told = new WeakMap<Puppet, { from: object; share: number }>();

  constructor(readonly cars: readonly Filmed[]) {
    this.knocks = cars.map(() => 0);
    this.hurts = cars.map(() => []);
  }

  /** When it begins and ends, s. */
  get from() {
    return this.frames[0]?.at ?? 0;
  }
  get to() {
    return this.frames.at(-1)?.at ?? 0;
  }
  get length() {
    return this.to - this.from;
  }

  /** Films the cars as they are so many seconds after the last time. `shown` is how far each is seen from where it is. */
  note(seconds: number, shown: readonly (Shown | undefined)[] = []) {
    const { frames, cars, knocks } = this;
    this.clock += seconds;
    cars.forEach((car, i) => (knocks[i] = Math.max(knocks[i], car.knock)));
    if (frames.length && this.clock - this.to < 1 / RATE - 0.002) return;
    const row = new Float32Array(cars.length * WIDTH);
    cars.forEach((car, n) => {
      const { vehicle } = car, { position, attitude, velocity, controls, wheels } = vehicle;
      let k = n * WIDTH;
      const put = (...values: number[]) => values.forEach((value) => (row[k++] = value));
      put(position[0] + (shown[n]?.x ?? 0), position[1], position[2] + (shown[n]?.z ?? 0), ...attitude, ...velocity);
      put(controls.steer, controls.brake, car.throttle, car.rpm, car.boost, vehicle.shifting, vehicle.clutch, car.elapsed ?? 0, car.distance ?? 0);
      put(car.gear, car.along ?? 0, car.placed ?? 0, PHASES.indexOf(car.phase), car.light, +vehicle.spinning, knocks[n], car.reaction ?? 0, car.trapSpeed ?? 0);
      for (const wheel of wheels) for (const key of WHEEL) put(wheel[key]);
    });
    knocks.fill(0);
    cars.forEach(({ vehicle: { damage } }, n) => {
      if (damage && damage.version !== this.hurts[n].at(-1)?.version) this.hurts[n].push({ at: this.clock, version: damage.version, row: damage.pack() });
    });
    frames.push({ at: this.clock, cars: row });
    // In handfuls, as it takes a while to move all the others up.
    if (this.length > LONGEST + 20) frames.splice(0, 20 * RATE);
  }

  /** The cars that play it. */
  cast() {
    return this.cars.map(({ car, vehicle }) => new Puppet(car, vehicle));
  }

  /** Puts the cars where they were at a time. `passed` is how long ago, in the same time, they were last shown. */
  show(at: number, cast: readonly Puppet[], passed = 0) {
    const { frames } = this;
    if (!frames.length) return;
    let [low, high] = [0, frames.length - 1];
    while (low < high) {
      const middle = (low + high + 1) >> 1;
      if (frames[middle].at <= at) low = middle;
      else high = middle - 1;
    }
    const a = frames[low], b = frames[Math.min(frames.length - 1, low + 1)], gap = b.at - a.at;
    const share = gap ? Math.max(0, Math.min(1, (at - a.at) / gap)) : 0;
    cast.forEach((puppet, n) => {
      this.pose(puppet, a.cars, b.cars, n * WIDTH, share, gap, passed);
      this.break(puppet, this.hurts[n], at);
    });
  }

  private break(puppet: Puppet, hurts: (typeof this.hurts)[number], at: number) {
    const { damage } = puppet.vehicle;
    if (!damage || !hurts.length) return;
    const i = Math.max(0, hurts.findLastIndex((one) => one.at <= at));
    const [from, to] = [hurts[i], hurts[i + 1]];
    // While it is being crushed there is one for every picture.
    const share = to && to.at - from.at < 2.5 / RATE ? Math.max(0, Math.min(1, (at - from.at) / (to.at - from.at))) : 0;
    const told = this.told.get(puppet);
    if (told?.from === from && told.share === share) return;
    this.told.set(puppet, { from, share });
    damage.unpack(from.row, share ? to.row : from.row, share);
  }

  private pose(puppet: Puppet, a: Float32Array, b: Float32Array, from: number, share: number, gap: number, passed: number) {
    const { vehicle } = puppet, { velocity, controls, wheels, setup } = vehicle;
    const placed = WHERE + SMOOTH.length + STEPS.indexOf("placed");
    // Nothing lies between two places when it was set down at the second.
    const t = a[from + placed] === b[from + placed] ? share : 0;
    const mix = (k: number) => a[from + k] + (b[from + k] - a[from + k]) * t;
    const place = [0, 1, 2].map((k) => {
      const [p, q, v, w] = [a[from + k], b[from + k], a[from + 7 + k] * gap, b[from + 7 + k] * gap];
      return t ? p + t * (v + t * (3 * (q - p) - 2 * v - w + t * (2 * (p - q) + v + w))) : p;
    });
    const same = [3, 4, 5, 6].reduce((sum, k) => sum + a[from + k] * b[from + k], 0) < 0 ? -1 : 1;
    const turned = [3, 4, 5, 6].map((k) => a[from + k] * (1 - t) + same * b[from + k] * t);
    vehicle.pose(place, turned);
    for (const k of [0, 1, 2]) velocity[k] = mix(7 + k);

    const smooth = Object.fromEntries(SMOOTH.map((key, i) => [key, mix(WHERE + i)])) as Record<(typeof SMOOTH)[number], number>;
    const steps = Object.fromEntries(STEPS.map((key, i) => [key, a[from + WHERE + SMOOTH.length + i]])) as Record<(typeof STEPS)[number], number>;
    Object.assign(controls, { steer: smooth.steer, brake: smooth.brake, throttle: smooth.throttle });
    Object.assign(vehicle, { rpm: smooth.rpm, boost: smooth.boost, shifting: smooth.shifting > 0.002 ? smooth.shifting : 0, clutch: smooth.clutch, gear: steps.gear, spinning: !!steps.spinning });
    const { throttle, elapsed, distance } = smooth, { along, light, reaction, trapSpeed } = steps;
    Object.assign(puppet, { throttle, elapsed, distance, along, light, reaction, trapSpeed, placed: steps.placed, phase: PHASES[steps.phase] });
    puppet.knock = passed > 0 ? steps.knock : 0;

    const { right, back } = vehicle, { axles, track } = setup;
    wheels.forEach((wheel, i) => {
      WHEEL.forEach((key, j) => (wheel[key] = mix(WHEELS + i * WHEEL.length + j)));
      wheel.angle = (wheel.angle + wheel.spin * passed) % (2 * Math.PI);
      const [side, behind] = [((i % 2 ? 1 : -1) * track) / 2, axles[i >> 1]];
      wheel.x = vehicle.x + right[0] * side + back[0] * behind;
      wheel.z = vehicle.z + right[2] * side + back[2] * behind;
      vehicle.ground(wheel.x, wheel.z, wheel.ground);
    });
  }
}
