import { torqueAt } from "../engine";
import { Damage } from "./damage";
import type { Ground, Spot } from "./ground";
import { ASPHALT, flat } from "./ground";
import { AMBIENT, hold, warmed, WET, type Rubber } from "./tire";

// A car as a rigid body on four sprung wheels, for any track. The tires push it, the engine turns the
// back ones through a clutch, a gearbox and a limited-slip differential, and weight moves between the
// wheels as the springs let it. Nothing in here knows about drag racing. Forward is -z and y is up;
// yaw, steering and the pull of a turn count to the left.

type Vector = [x: number, y: number, z: number];

export type Setup = {
  mass: number;
  inertia: Vector; // about the axes across, up and along the car, kg m²
  center: { height: number; z: number }; // of mass; z from the middle of the wheelbase
  axles: [front: number, rear: number];
  track: number; // between the middles of a pair of tires
  radius: number; // of the tires
  size: [width: number, front: number, rear: number]; // of the body, from the middle of the wheelbase
  tires: [front: Rubber, rear: Rubber];
  springs: [front: number, rear: number]; // N/m at each wheel
  damping: [front: number, rear: number]; // N s/m
  bars: [front: number, rear: number]; // anti-roll, N/m
  room: number; // m each spring gives before it meets its bump stop
  lowered: number; // m the body sits below where the factory had it
  locks: [always: number, share: number]; // N m the differential holds the rear wheels together with, and the share of the pull it adds
  brakes: [front: number, rear: number]; // most torque at each wheel, N m
  discs?: { heat: number; cool: number; fade: number }; // J/°C that one takes, times how fast it cools, °C where it starts to fade; without them brakes never get hot
  stopping: number; // times the grip the tires have with the brakes full on; 1 is a real car
  lock: number; // most the front wheels can turn, radians
  drag: number; // N per (m/s)²
  rolling: number; // N
  engine: { torque: [rpm: number, newtonMetres: number][]; redline: number; idle: number; lag: number; spool: number; inertia: number; braking: number };
  gears: { ratios: number[]; final: number; through: number; shift: number }; // through is the share that gets through
};

/** What the driver does. */
export type Controls = {
  throttle: number;
  brake: number;
  steer: number; // -1 is all the way to the right, 1 to the left
  front: boolean; // brake the front wheels only, to spin the rear ones
};

export class Wheel {
  spin = 0; // radians per second
  angle = 0; // how far it has rolled, radians
  load = 0; // N
  along = 0; // how far the tread is stretched, m
  across = 0;
  slide = 0; // how much faster than the road the tread turns, m/s
  slip = 0; // times the slip at which it holds best
  aside = 0; // the part of that which is sideways
  temperature = AMBIENT;
  wet = 0; // 1 is dripping
  melted = 0; // 1 slides on a film of its own rubber
  worn = 0; // share of the tread that is gone
  disc = AMBIENT; // °C of the brake
  travel = 0; // of the spring from where it rests, m
  x = 0; // of the patch that touches the road
  z = 0;
  push = 0; // forward force on the car, N
  // What a crash did to it.
  toe = 0; // rad it points to the left of where it should
  flat = 0; // 1 has burst
  gone = 0; // 1 has come off
  rubs = 0; // N m that bent metal holds it back with
  bent = 0; // rad it leans
  // Kept from one part of a step to the next.
  ground: Spot = { height: 0, normal: [0, 1, 0], surface: ASPHALT };
  px = 0; py = 0; pz = 0;
  fx = 0; fy = 0; fz = 0;
  sx = 0; sy = 0; sz = 0;
  v = 0; vSide = 0;
  most = 0; steady = 0; stiff = 0; ease = 0; side = 0; squash = 0; rate = 0; brake = 0;

  constructor(
    readonly rubber: Rubber,
    readonly rated: number,
  ) {}

  /** How the tread holds for its temperature and any water on it, 1 being what it is rated at. */
  get warmth() {
    return warmed(this.rubber.warmth, this.temperature) * (1 - (this.rubber.rain ?? WET) * this.wet) * (1 - 0.16 * this.worn);
  }
}

const G = 9.81;
const RAD = (2 * Math.PI) / 60; // from rpm
const TURNING = 1.5; // wheel, tire and hub, kg m²
const REACH = [0.22, 0.34]; // m a tread rolls until it has taken up a new slip, along and across
const DEEPEST = 14; // times the best slip a stretched tread remembers
const ANTI = 0.45; // share of the squat and dive that the suspension arms take up themselves
export const TENDER = 0.1; // grip lost as the load on a tire doubles
const REVS_UP = 3600; // how fast the driver lets the engine rev with the clutch in, rpm/s
const REVS_DOWN = 2000;
const WEAR = 1 / 12e6; // share of the tread that goes for every J rubbed into the road
const QUICK = 4; // m/s of a spring's travel beyond which its damper gives way
const FLAT = { grip: 0.55, drop: 0.045, drag: 9 }; // a tire without air: its grip, m the car sinks, times the rolling resistance
export const STEP = 1 / 480;

export class Vehicle {
  readonly controls: Controls = { throttle: 0, brake: 0, steer: 0, front: false };
  readonly position: Vector;
  readonly velocity: Vector = [0, 0, 0];
  readonly turning: Vector = [0, 0, 0];
  readonly attitude: [x: number, y: number, z: number, w: number] = [0, 0, 0, 1];
  readonly wheels: Wheel[];
  rpm: number;
  gear = 1; // 0 is reverse
  boost = 0; // 0 is idle vacuum, 1 the full pressure of the turbo
  shifting = 0; // s until the next gear is in
  clutch = 0; // most torque it lets through, N m; the driver's left foot
  steady = 0; // rpm the driver holds while slipping the clutch, if any
  assist = true; // the driver feels for the limit of the tires instead of flooring it
  cornering = false; // on a circuit the driver also feels a tire that is past its best sideways
  spinning = false; // the rear tires have let go
  holds = Infinity; // torque at the crank that the rear tires can take without letting go, N m
  impact = 0; // speed into a wall or another car in the last step, m/s
  damage?: Damage; // what crashes have done to it, if they do anything
  pace = STEP; // s, the last step
  shelter = 0; // share of the wind that a car in front keeps off
  time = 0;
  // Which way the body points: to its right, up and back.
  readonly right: Vector = [1, 0, 0];
  readonly up: Vector = [0, 1, 0];
  readonly back: Vector = [0, 0, 1];
  private spare = 0;
  private readonly under: Spot = { height: 0, normal: [0, 1, 0], surface: ASPHALT };
  private readonly rest: [front: number, rear: number]; // length of each spring when the car stands still
  private readonly free: [front: number, rear: number]; // and off the ground

  constructor(
    readonly setup: Setup,
    readonly ground: Ground = flat(ASPHALT),
    private readonly day = 1, // times the grip, for a good or a bad day
  ) {
    const { mass, axles, center, springs, tires, engine } = setup;
    const base = axles[1] - axles[0];
    const loads = [axles[1] - center.z, center.z - axles[0]].map((arm) => (mass * G * arm) / base / 2);
    this.wheels = [0, 0, 1, 1].map((end) => new Wheel(tires[end], loads[end]));
    this.rest = [center.height, center.height];
    this.free = [center.height + loads[0] / springs[0], center.height + loads[1] / springs[1]];
    this.position = [0, center.height, center.z];
    this.rpm = engine.idle;
    this.wheels.forEach((wheel, i) => (wheel.load = loads[i >> 1]));
    this.place(0, 0, 0);
  }

  /** Lets crashes damage the car, or not; then it is as good as new. */
  breakable(yes: boolean) {
    if (yes === !!this.damage) return;
    this.damage?.repair();
    this.damage = yes ? new Damage(this) : undefined;
  }

  /** Puts the car somewhere, at a standstill unless told otherwise. */
  place(x: number, z: number, yaw: number, speed = 0, sideways = 0, turning = 0) {
    const { center, radius } = this.setup;
    const [sin, cos] = [Math.sin(yaw), Math.cos(yaw)];
    const spot = this.wheels[0].ground;
    this.ground(x, z, spot);
    this.position[0] = x + sin * center.z;
    this.position[1] = spot.height + center.height;
    this.position[2] = z + cos * center.z;
    this.velocity[0] = -sin * speed + cos * sideways;
    this.velocity[1] = 0;
    this.velocity[2] = -cos * speed - sin * sideways;
    this.turning.fill(0);
    this.turning[1] = turning;
    // Lean with the ground: from straight up to its normal, then round to the heading.
    const [nx, ny, nz] = spot.normal;
    const tilt = Math.hypot(nz, 1 + ny, nx);
    const [ax, aw, az] = [nz / tilt, (1 + ny) / tilt, -nx / tilt];
    const [hs, hc] = [Math.sin(yaw / 2), Math.cos(yaw / 2)];
    Object.assign(this.attitude, [ax * hc - az * hs, aw * hs, az * hc + ax * hs, aw * hc]);
    this.point();
    for (const wheel of this.wheels) {
      wheel.spin = speed / radius;
      wheel.along = wheel.across = wheel.slide = wheel.slip = wheel.travel = wheel.rate = wheel.push = 0;
    }
    this.spinning = false;
    this.impact = 0;
  }

  /** Moves the car as it is, still sitting on its springs the way it was. */
  move(x: number, z: number, yaw: number, speed: number, sideways: number, turning: number) {
    const half = (yaw - this.yaw) / 2;
    const [s, c] = [Math.sin(half), Math.cos(half)];
    const [ax, ay, az, aw] = this.attitude;
    Object.assign(this.attitude, [c * ax + s * az, c * ay + s * aw, c * az - s * ax, c * aw - s * ay]);
    this.point();
    this.position[0] += x - this.x;
    this.position[2] += z - this.z;
    this.velocity[0] = this.right[0] * sideways - this.back[0] * speed;
    this.velocity[2] = this.right[2] * sideways - this.back[2] * speed;
    this.turning[1] = turning;
  }

  /** Holds the body somewhere, as on film. */
  pose(position: readonly number[], attitude: readonly number[]) {
    const size = Math.hypot(...attitude);
    for (let i = 0; i < 3; i++) this.position[i] = position[i];
    for (let i = 0; i < 4; i++) this.attitude[i] = attitude[i] / size;
    this.point();
  }

  get x() {
    return this.position[0] - this.back[0] * this.setup.center.z;
  }
  get z() {
    return this.position[2] - this.back[2] * this.setup.center.z;
  }
  get yaw() {
    return Math.atan2(this.back[0], this.back[2]);
  }
  /** How far the body leans back and to the left, and how far it has risen on its springs. */
  get lean() {
    const w = this.wheels.map((wheel) => wheel.travel);
    const base = this.setup.axles[1] - this.setup.axles[0];
    return {
      pitch: (w[0] + w[1] - w[2] - w[3]) / 2 / base,
      roll: (w[1] + w[3] - w[0] - w[2]) / 2 / this.setup.track,
      rise: (w[0] + w[1] + w[2] + w[3]) / 4,
    };
  }
  /** Forward speed, m/s. */
  get speed() {
    const [v, b] = [this.velocity, this.back];
    return -(v[0] * b[0] + v[1] * b[1] + v[2] * b[2]);
  }
  /** To the right, m/s. */
  get sideways() {
    const [v, r] = [this.velocity, this.right];
    return v[0] * r[0] + v[1] * r[1] + v[2] * r[2];
  }
  get reduction() {
    const { ratios, final } = this.setup.gears;
    return (this.gear ? ratios[this.gear - 1] : -ratios[0]) * final;
  }
  /** What the engine would turn at with the clutch out, rpm. */
  get coupled() {
    return ((this.wheels[2].spin + this.wheels[3].spin) / 2) * this.reduction / RAD;
  }

  shift(gear: number) {
    if (gear === this.gear) return;
    this.gear = gear;
    this.shifting = this.setup.gears.shift;
  }

  /** Runs the car on, in steps too short for the display's own rate to matter. */
  advance(seconds: number) {
    this.spare += seconds;
    while (this.spare > 1e-9) {
      const dt = Math.min(this.spare, STEP);
      this.step(dt);
      this.spare -= dt;
    }
  }

  private point() {
    const [x, y, z, w] = this.attitude;
    const { right, up, back } = this;
    right[0] = 1 - 2 * (y * y + z * z);
    right[1] = 2 * (x * y + w * z);
    right[2] = 2 * (x * z - w * y);
    up[0] = 2 * (x * y - w * z);
    up[1] = 1 - 2 * (x * x + z * z);
    up[2] = 2 * (y * z + w * x);
    back[0] = 2 * (x * z + w * y);
    back[1] = 2 * (y * z - w * x);
    back[2] = 1 - 2 * (x * x + y * y);
  }

  step(dt: number) {
    const { setup, wheels, position, velocity, turning, right, up, back, controls } = this;
    const { axles, center, track, radius, springs, damping, bars, mass } = setup;
    const angle = controls.steer * setup.lock;
    const [steerSin, steerCos] = [Math.sin(angle), Math.cos(angle)];
    this.time += dt;
    this.pace = dt;
    this.damage?.advance(dt, controls.throttle, this.rpm);

    // How hard the ground pushes back on each spring.
    for (let i = 0; i < 4; i++) {
      const wheel = wheels[i];
      const end = i >> 1;
      const [x, z] = [(i % 2 ? track : -track) / 2, axles[end] - center.z];
      const rx = right[0] * x + back[0] * z,
        ry = right[1] * x + back[1] * z,
        rz = right[2] * x + back[2] * z;
      this.ground(position[0] + rx, position[2] + rz, wheel.ground);
      const { height, normal } = wheel.ground;
      const upright = up[0] * normal[0] + up[1] * normal[1] + up[2] * normal[2];
      const facing = Math.max(0.3, upright);
      const length = Math.max(0.1, ((position[1] + ry - height) * normal[1]) / facing);
      wheel.px = rx - up[0] * length;
      wheel.py = ry - up[1] * length;
      wheel.pz = rz - up[2] * length;
      wheel.x = position[0] + wheel.px;
      wheel.z = position[2] + wheel.pz;
      const vx = velocity[0] + turning[1] * wheel.pz - turning[2] * wheel.py,
        vy = velocity[1] + turning[2] * wheel.px - turning[0] * wheel.pz,
        vz = velocity[2] + turning[0] * wheel.py - turning[1] * wheel.px;
      wheel.squash = upright > 0.35 && !wheel.gone ? this.free[end] - length - FLAT.drop * wheel.flat : 0; // on its side it stands on no wheels
      // Against a steep bank a damper only passes on so much.
      wheel.rate = Math.max(-QUICK, Math.min(QUICK, -(vx * normal[0] + vy * normal[1] + vz * normal[2]) / facing));
      wheel.travel = length - this.rest[end];
      // Which way the wheel faces along the ground.
      const { toe } = wheel;
      let [cos, sin] = end ? [1, 0] : [steerCos, steerSin];
      if (toe) [cos, sin] = [cos - sin * toe, sin + cos * toe];
      let fx = -back[0] * cos - right[0] * sin,
        fy = -back[1] * cos - right[1] * sin,
        fz = -back[2] * cos - right[2] * sin;
      const into = fx * normal[0] + fy * normal[1] + fz * normal[2];
      fx -= into * normal[0];
      fy -= into * normal[1];
      fz -= into * normal[2];
      const scale = 1 / Math.hypot(fx, fy, fz);
      wheel.fx = fx *= scale;
      wheel.fy = fy *= scale;
      wheel.fz = fz *= scale;
      wheel.sx = fy * normal[2] - fz * normal[1];
      wheel.sy = fz * normal[0] - fx * normal[2];
      wheel.sz = fx * normal[1] - fy * normal[0];
      wheel.v = vx * fx + vy * fy + vz * fz;
      wheel.vSide = vx * wheel.sx + vy * wheel.sy + vz * wheel.sz;
    }
    const push = wheels[0].push + wheels[1].push + wheels[2].push + wheels[3].push;
    const carried = (ANTI * push * center.height) / (axles[1] - axles[0]) / 2;
    for (let i = 0; i < 4; i++) {
      const wheel = wheels[i];
      const end = i >> 1;
      const spring = springs[end] * wheel.squash + damping[end] * wheel.rate + (wheel.gone || wheels[i ^ 1].gone ? 0 : bars[end] * (wheel.squash - wheels[i ^ 1].squash));
      const stop = Math.max(0, -wheel.travel - setup.room) * springs[end] * 4;
      wheel.load = wheel.squash > 0 ? Math.max(0, spring + stop + (end ? carried : -carried)) : 0;
      this.grip(wheel, dt);
    }

    this.drive(dt);

    // Every force on the body, and how it turns it.
    let fx = 0, fy = -mass * G, fz = 0, tx = 0, ty = 0, tz = 0;
    for (const wheel of wheels) {
      const { normal, surface } = wheel.ground;
      const rolls = Math.max(-1, Math.min(1, wheel.v / 0.4)) * setup.rolling * surface.drag * (1 + FLAT.drag * wheel.flat) * (wheel.load / (mass * G));
      const along = wheel.push - rolls;
      const x = normal[0] * wheel.load + wheel.fx * along + wheel.sx * wheel.side,
        y = normal[1] * wheel.load + wheel.fy * along + wheel.sy * wheel.side,
        z = normal[2] * wheel.load + wheel.fz * along + wheel.sz * wheel.side;
      fx += x;
      fy += y;
      fz += z;
      tx += wheel.py * z - wheel.pz * y;
      ty += wheel.pz * x - wheel.px * z;
      tz += wheel.px * y - wheel.py * x;
    }
    if (up[1] < 0.86 || Math.min(wheels[0].travel, wheels[1].travel, wheels[2].travel, wheels[3].travel) < -0.12) {
      const [hx, hy, hz, sx, sy, sz] = this.scrape();
      fx += hx;
      fy += hy;
      fz += hz;
      tx += sx;
      ty += sy;
      tz += sz;
      // Tumbling soon wears off.
      const most = 7 / Math.max(7, Math.hypot(turning[0], turning[1], turning[2]));
      for (let i = 0; i < 3; i++) turning[i] *= most * (1 - 0.9 * dt);
    }
    const wind = setup.drag * (this.damage?.drag ?? 1) * (1 - this.shelter) * Math.hypot(velocity[0], velocity[1], velocity[2]);
    velocity[0] += ((fx - wind * velocity[0]) / mass) * dt;
    velocity[1] += ((fy - wind * velocity[1]) / mass) * dt;
    velocity[2] += ((fz - wind * velocity[2]) / mass) * dt;
    this.twist(tx * dt, ty * dt, tz * dt);
    for (let i = 0; i < 3; i++) position[i] += velocity[i] * dt;
    const { attitude } = this;
    const [x, y, z, w] = attitude;
    const [hx, hy, hz] = [(turning[0] * dt) / 2, (turning[1] * dt) / 2, (turning[2] * dt) / 2];
    attitude[0] = x + hx * w + hy * z - hz * y;
    attitude[1] = y + hy * w + hz * x - hx * z;
    attitude[2] = z + hz * w + hx * y - hy * x;
    attitude[3] = w - hx * x - hy * y - hz * z;
    const size = Math.hypot(...attitude);
    for (let i = 0; i < 4; i++) attitude[i] /= size;
    this.point();
  }

  /** What the ground does to the sills, the bumpers and the roof where they touch it: a force, and how it turns the car. */
  private scrape() {
    const { setup, position, velocity, turning, right, up, back } = this;
    const [width, front, rear] = setup.size;
    const { center, mass } = setup;
    const sum = [0, 0, 0, 0, 0, 0];
    for (let i = 0; i < 8; i++) {
      const roof = i > 3;
      const x = (i % 2 ? 0.5 : -0.5) * (roof ? 0.66 : 0.94) * width,
        y = (roof ? 1.24 - (this.damage?.roof[i - 4] ?? 0) : 0.17) - center.height - setup.lowered,
        z = (i & 2 ? (roof ? 0.42 : 0.96) * rear : (roof ? 0.2 : 0.96) * front) - center.z;
      const [px, py, pz] = [0, 1, 2].map((k) => right[k] * x + up[k] * y + back[k] * z);
      this.ground(position[0] + px, position[2] + pz, this.under);
      const { height, normal } = this.under;
      const deep = (height - position[1] - py) * normal[1];
      if (deep <= 0) continue;
      const vx = velocity[0] + turning[1] * pz - turning[2] * py,
        vy = velocity[1] + turning[2] * px - turning[0] * pz,
        vz = velocity[2] + turning[0] * py - turning[1] * px;
      const into = vx * normal[0] + vy * normal[1] + vz * normal[2];
      let press = Math.max(0, Math.min(70 * mass, 160 * mass * Math.min(deep, 0.3) - 9 * mass * into));
      const { damage } = this;
      if (damage) {
        // A roof holds up about twice the car, and then comes down on that corner.
        const bears = (roof ? 20 + 90 * damage.roof[i - 4] : 70) * mass;
        if (press > bears) {
          const far = Math.min(0.02, ((press - bears) / (160 * mass)) * 0.35);
          press = bears;
          if (far > 1e-4) damage.cave(i - 4, far, bears);
          damage.settle();
        }
        const slides = Math.hypot(vx, vz);
        if (slides > 1.5) {
          damage.since = 0;
          Object.assign(damage.touch, { x, y: y + center.height, z: z + center.z, power: 0.5 * press * slides, slide: slides });
          damage.version++;
        }
      }
      const [ax, ay, az] = [vx - into * normal[0], vy - into * normal[1], vz - into * normal[2]];
      const rub = Math.min(0.55 * press, 6 * mass * Math.hypot(ax, ay, az)) / Math.max(1e-6, Math.hypot(ax, ay, az));
      const [gx, gy, gz] = [normal[0] * press - ax * rub, normal[1] * press - ay * rub, normal[2] * press - az * rub];
      [gx, gy, gz, py * gz - pz * gy, pz * gx - px * gz, px * gy - py * gx].forEach((v, k) => (sum[k] += v));
    }
    return sum;
  }

  /** Changes how the body turns by an angular impulse, N m s. */
  private twist(x: number, y: number, z: number) {
    const { turning, right, up, back } = this;
    const { inertia } = this.setup;
    [right, up, back].forEach((axis, i) => {
      const share = (x * axis[0] + y * axis[1] + z * axis[2]) / inertia[i];
      turning[0] += axis[0] * share;
      turning[1] += axis[1] * share;
      turning[2] += axis[2] * share;
    });
  }

  /** All that pushed on it in a step: an impulse along the ground, N s, and how it turns the car. */
  shove(ix: number, iz: number, tx: number, ty: number, tz: number) {
    this.velocity[0] += ix / this.setup.mass;
    this.velocity[2] += iz / this.setup.mass;
    this.twist(tx, ty, tz);
  }

  /** A knock at a point on the ground plan, N s. */
  strike(x: number, z: number, ix: number, iz: number) {
    const { velocity, position } = this;
    velocity[0] += ix / this.setup.mass;
    velocity[2] += iz / this.setup.mass;
    this.twist(0, (z - position[2]) * ix - (x - position[0]) * iz, 0);
  }

  /** What a tire could do in this step: its force with the wheel turning on as it does, and how that answers to its spin. */
  private grip(wheel: Wheel, dt: number) {
    const { rubber, ground, load, rated } = wheel;
    const { radius } = this.setup;
    const { surface } = ground;
    // A tire racing in a puddle flings the water out from under itself.
    const soaked = Math.max(0.05, 1 - Math.abs(wheel.slide) / 7);
    if (surface.wet) wheel.wet += (soaked - wheel.wet) * Math.min(1, dt * (soaked > wheel.wet ? 12 : 1.5));
    wheel.most =
      load * rubber.grip * Math.max(0.5, 1 - TENDER * (load / rated - 1)) * surface.grip * this.day * wheel.warmth * (1 - (1 - FLAT.grip) * wheel.flat) *
      (this.controls.front ? 1 : 1 + (this.setup.stopping - 1) * this.controls.brake);
    const speed = Math.abs(wheel.v);
    const slide = wheel.spin * radius - wheel.v;
    const [alongEase, acrossEase] = [1 + (dt * speed) / REACH[0], 1 + (dt * speed) / REACH[1]];
    let along = (wheel.along + dt * slide) / alongEase,
      across = (wheel.across - dt * wheel.vSide) / acrossEase;
    // The tread damps its own spring, which matters at a standstill.
    const damp = 0.014 / (1 + speed);
    const [bestAlong, bestAcross] = [rubber.slip[0] * REACH[0], rubber.slip[1] * REACH[1]];
    const stretched = Math.hypot(along / bestAlong, across / bestAcross);
    // Past its best the tread only stays stretched for as long as it keeps sliding.
    const deepest = Math.min(DEEPEST, 1.1 + Math.hypot(slide / rubber.slip[0], wheel.vSide / rubber.slip[1]) / (speed + 0.5));
    if (stretched > deepest) {
      along *= deepest / stretched;
      across *= deepest / stretched;
    }
    wheel.along = along;
    wheel.across = across;
    const a = (along + damp * slide) / bestAlong,
      b = (across - damp * wheel.vSide) / bestAcross;
    const slip = Math.hypot(a, b);
    // Rubber that keeps racing over the road melts, and slides on its own film.
    const melting = Math.max(0, Math.min(1, (Math.abs(slide) - 5) / 8));
    wheel.melted += (melting - wheel.melted) * dt * (melting > wheel.melted ? 0.8 : 4);
    const share = slip > 1e-6 ? (wheel.most * hold(slip) * (1 - 0.26 * wheel.melted)) / slip : wheel.most * 2.9;
    wheel.slip = slip;
    wheel.aside = Math.abs(b);
    wheel.slide = slide;
    wheel.steady = share * a;
    wheel.side = share * b * (rubber.side ?? 1);
    wheel.stiff = share / bestAlong;
    wheel.ease = dt / alongEase + damp;
    wheel.brake = 0;
  }

  /** What a tire has left to push or brake with while it also corners, N, for a driver who uses such a share of all it has. */
  private left({ aside, most, side }: Wheel, share: number) {
    if (!this.cornering) return share * Math.sqrt(Math.max(0.05, most * most - side * side));
    return most * Math.sqrt(Math.max(1e-6, share * share - (aside < 1 ? hold(aside) ** 2 : 1)));
  }

  /** Turns the wheels: the engine through the clutch, the brakes and the road all at once, as each depends on the others. */
  private drive(dt: number) {
    const { setup, wheels, controls } = this;
    const { radius, engine, gears, brakes } = setup;
    const [left, right] = [wheels[2], wheels[3]];
    const reduction = this.reduction;

    // The tires have let go once they turn well past their best slip, and hold again when they are back at road speed.
    const slide = Math.max(left.slide, right.slide) * Math.sign(reduction);
    if (slide > 0.9 && Math.max(left.slip, right.slip) > 1.6) this.spinning = true;
    else if (slide < 0.25 || Math.min(left.slip, right.slip) < 0.8) this.spinning = false;

    // Torque at the crank.
    const throttle = this.shifting > 0 ? 0 : Math.max(0, Math.min(1, controls.throttle));
    this.shifting = Math.max(0, this.shifting - dt);
    const target = (this.shifting > 0 ? 0.35 : throttle) * (1 - (this.damage?.leak ?? 0));
    this.boost += (Math.min(target, this.clutch ? 1 : Math.min(0.5, (this.rpm - engine.idle) / 8000)) - this.boost) * (this.shifting > 0 || target < this.boost ? 7 : this.clutch ? 3.6 * engine.spool : 3) * dt;
    const dead = !!this.damage?.dead;
    const pull = dead ? 0 : torqueAt(engine.torque, Math.min(engine.redline, Math.max(0, this.rpm))) * (1 - engine.lag * (1 - this.boost)) * (this.damage?.power ?? 1);
    let torque = this.rpm >= engine.redline ? 0 : pull * throttle;
    const geared = Math.abs(reduction) * gears.through;
    const slipping = this.rpm > Math.abs(this.coupled) + 30;
    // A tire that also corners has less left to push with.
    const push = this.cornering ? 1 : 0.97;
    this.holds = ((this.left(left, push) + this.left(right, push)) * radius) / geared;
    if (this.assist && (this.cornering || !this.spinning) && !(this.steady && slipping)) torque = Math.min(torque, this.holds);
    torque -= engine.braking * (1 - throttle) * Math.min(1, Math.max(0, (this.rpm - engine.idle) / 1500));

    const open = this.shifting > 0 || this.clutch <= 0 || dead;
    let through = 0;
    // How freely each rear wheel turns, as the tire gives way.
    const [loose1, loose2] = [left, right].map((w) => TURNING + dt * radius * radius * w.stiff * w.ease);
    if (open) {
      if (dead) this.rpm *= 1 - 2.5 * dt;
      else if (this.shifting > 0) this.rpm += (Math.min(engine.redline, Math.max(this.steady || engine.idle, this.coupled)) - this.rpm) * Math.min(1, 12 * dt);
      else this.rpm += (throttle * REVS_UP - (1 - throttle) * REVS_DOWN) * dt;
    } else {
      const spin = this.rpm * RAD;
      const wheel = (left.spin + right.spin) / 2;
      // While it slips the driver eases the gas to hold the revs.
      if (this.steady && slipping) torque = Math.min(torque, this.clutch + (this.steady - this.rpm) * RAD * engine.inertia * 25);
      const gives = (1 / loose1 + 1 / loose2) / 4;
      const drags = (left.steady / loose1 + right.steady / loose2) * (radius / 2);
      const held =
        (spin - reduction * wheel + (dt * torque) / engine.inertia + dt * reduction * drags) /
        (dt / engine.inertia + dt * reduction * reduction * gears.through * gives);
      through = Math.max(-this.clutch, Math.min(this.clutch, held));
      this.rpm = (spin + (dt * (torque - through)) / engine.inertia) / RAD;
    }
    this.rpm = Math.min(engine.redline, Math.max(dead ? 0 : engine.idle, this.rpm));

    const axle = through * reduction * gears.through;
    // The differential pulls the faster wheel back towards the slower one.
    const most = setup.locks[0] + setup.locks[1] * Math.abs(axle);
    const bind = Math.max(-most, Math.min(most, ((left.spin - right.spin) * Math.min(loose1, loose2)) / (4 * dt)));
    for (let i = 0; i < 4; i++) {
      const wheel = wheels[i];
      const end = i >> 1;
      const driven = end ? axle / 2 + (i === 2 ? -bind : bind) : 0;
      const freely = TURNING + dt * radius * radius * wheel.stiff * wheel.ease;
      let change = (dt * (driven - radius * wheel.steady)) / freely;
      let press = controls.front && end ? 0 : controls.brake * brakes[end];
      // Hot pads let go of the disc, up to half of it.
      if (setup.discs) press *= 1 - 0.5 * Math.min(1, Math.max(0, (wheel.disc - setup.discs.fade) / 260));
      // Anti-lock: the driver eases off just before the wheel stops turning.
      if (this.assist && !controls.front && Math.abs(wheel.v) > 2.5) press = Math.min(press, (this.cornering ? Math.max((end ? 0.12 : 0.5) * wheel.most, this.left(wheel, end ? 0.92 : 0.96)) : this.left(wheel, 0.96)) * radius);
      if (wheel.gone) press = 0;
      if (press + wheel.rubs > 0) {
        const most = (dt * (press + wheel.rubs)) / freely;
        const spin = wheel.spin + change;
        change += Math.max(-most, Math.min(most, -spin));
      }
      if (setup.discs) {
        const { heat, cool } = setup.discs;
        // The rear discs are lighter.
        wheel.disc += ((press * Math.abs(wheel.spin)) / (heat * (end ? 0.6 : 1)) - (wheel.disc - AMBIENT) * (0.004 + 0.00042 * Math.abs(wheel.v)) * cool - 1.7e-12 * ((wheel.disc + 273) ** 4 - 8e9)) * dt; // and what glows gives off light
      }
      wheel.spin += change;
      wheel.angle += wheel.spin * dt;
      wheel.push = Math.max(-wheel.most, Math.min(wheel.most, wheel.steady + wheel.stiff * wheel.ease * radius * change));
      // Rubbing heats the tread, and the air and the road cool it.
      const heat = Math.hypot(wheel.push * wheel.slide, wheel.side * wheel.vSide);
      const wet = wheel.wet;
      wheel.temperature += ((heat * (1 - 0.5 * wet)) / 2100 - (wheel.temperature - AMBIENT) * (0.012 + 0.0004 * Math.abs(wheel.v) + 0.1 * wet)) * dt;
      if (wheel.rubber.wears) wheel.worn = Math.min(1, wheel.worn + heat * wheel.rubber.wears * WEAR * (wheel.temperature > 115 ? 2 : 1) * dt);
      if (!wheel.ground.surface.wet) wheel.wet *= Math.exp(-dt * (0.05 + Math.abs(wheel.v) / 3 + Math.abs(wheel.slide) / 5));
    }

  }
}
