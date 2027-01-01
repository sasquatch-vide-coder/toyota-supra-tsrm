import type { Vehicle } from "./vehicle";

// What a crash does to a car. Its outline, seen from above, is a ring of points that are pushed in where
// something hits harder than the metal can bear. Everything else follows from how far they went: the shape
// of the body, bent wheels, flat tires, a holed radiator, broken glass. Places are in the car's own
// metres: x to its right, z to its tail, from the middle of the wheelbase.

export const POINTS = 56;
const [SIDE, END, ROUND] = [0.87, 2.28, 0.22];

/** The outline of a sound car: points, and the way each faces. */
export const OUTLINE = (() => {
  const x = new Float64Array(POINTS), z = new Float64Array(POINTS), nx = new Float64Array(POINTS), nz = new Float64Array(POINTS);
  const [flat, long, bend] = [2 * (SIDE - ROUND), 2 * (END - ROUND), (Math.PI / 2) * ROUND];
  const quarters = [flat, long, flat, long]; // the nose from left to right, the right side, the tail, the left side
  const whole = 2 * (flat + long) + 4 * bend;
  for (let i = 0; i < POINTS; i++) {
    let s = (i / POINTS) * whole, side = 0;
    while (s > quarters[side] + bend) s -= quarters[side++] + bend;
    const past = Math.max(0, s - quarters[side]) / ROUND;
    // Along the nose, and turned a quarter for each side further.
    const [hx, hz] = side % 2 ? [END, SIDE] : [SIDE, END];
    const along = -hx + ROUND + Math.min(s, quarters[side]) + ROUND * Math.sin(past), out = hz - ROUND + ROUND * Math.cos(past);
    const [a, b, c, d] = [along, -out, Math.sin(past), -Math.cos(past)];
    const [cos, sin] = [[1, 0], [0, 1], [-1, 0], [0, -1]][side];
    [x[i], z[i], nx[i], nz[i]] = [a * cos - b * sin, a * sin + b * cos, c * cos - d * sin, c * sin + d * cos];
  }
  return { x, z, nx, nz };
})();

// How hard each end is to crush: N for each metre of its width once it gives way, how that grows with
// each metre it has gone in, how far that is until the engine stands against the cabin, and until that is
// packed too. From crash tests of cars of the day, which stop from 30 mph in about half a metre.
const NOSE = { first: 45e3, more: 420e3, most: 0.95, past: 1.3 };
const TAIL = { first: 42e3, more: 300e3, most: 0.85, past: 1.15 };
const DOOR = { first: 28e3, more: 340e3, most: 0.42, past: 0.58 };
const SOLID = 2.4e6; // and how it grows from there on,
const GIVES = 260e3; // until the cabin gives way too,
const PACKED = 1.2e7; // which packs tighter the further it goes
const FURTHEST = 1.7; // m
const DENT = 1.05; // m in for each metre along, the steepest a dent can be
const CRACKS = 0.24; // m of nose gone before the windshield feels it
const [HARMED, STOPPED] = [0.2, 0.34]; // m the radiator went back: into the fan and the belts, and as far as the engine bears

/** Where a car touches something, for sparks and the sound of it. */
export type Contact = { x: number; y: number; z: number; power: number; slide: number };
const WHEEL = ["toe", "flat", "gone", "rubs", "bent"] as const;
const STATE = ["energy", "coolant", "heat", "power", "dead", "steam", "fumes", "tires"] as const;
const SCUFF = POINTS * 2, ROOF = SCUFF + POINTS, GLASS = ROOF + 4, WHEELS = GLASS + 4, STATES = WHEELS + 4 * WHEEL.length, TOUCH = STATES + STATE.length;
const SIZE = TOUCH + 5;

const held = (v: number, least: number, most: number) => Math.max(least, Math.min(most, v));
const smooth = (v: number, from: number, to: number) => {
  const t = held((v - from) / (to - from), 0, 1);
  return t * t * (3 - 2 * t);
};

export class Damage {
  /** How far each point of the outline has moved, x and z. */
  readonly bend = new Float32Array(POINTS * 2);
  readonly scuff = new Float32Array(POINTS); // share of the paint that is gone there
  readonly roof = new Float32Array(4); // m it came down: front left, front right, rear left, rear right
  readonly glass = new Float32Array(4); // the windshield's cracks; the left, the right and the rear glass, 1 is gone
  energy = 0; // J that went into bending it
  coolant = 1;
  heat = 90; // °C of the engine
  power = 1; // share of its torque that is left
  leak = 0; // share of a turbo's pressure that its split pipes lose
  dead = 0; // the engine has stopped for good
  steam = 0;
  fumes = 0;
  tires = 0; // burst so far
  version = 0; // goes up with every change that can be seen
  touch: Contact = { x: 0, y: 0, z: 0, power: 0, slide: 0 };
  since = 9; // s since it last touched anything
  private changed = false;
  private told = 0;

  constructor(readonly car: Vehicle) {}

  /** As good as new. */
  repair() {
    for (const list of [this.bend, this.scuff, this.roof, this.glass]) list.fill(0);
    Object.assign(this, { energy: 0, coolant: 1, heat: 90, power: 1, leak: 0, dead: 0, steam: 0, fumes: 0, tires: 0, since: 9, changed: false });
    Object.assign(this.touch, { power: 0, slide: 0 });
    for (const wheel of this.car.wheels) Object.assign(wheel, { toe: 0, flat: 0, gone: 0, rubs: 0, bent: 0 });
    this.version++;
  }

  get sound() {
    return !this.energy && !this.scuff.some((v) => v > 0.02);
  }
  /** Too bad to race on with. */
  get crippled() {
    return !!this.dead || this.power < 0.6 || this.car.wheels.some(({ gone, flat, toe }) => gone || flat || Math.abs(toe) > 0.07);
  }
  /** s it takes to put right. */
  get work() {
    const { wheels } = this.car;
    return Math.round(held(this.energy / 60e3, 0, 4) + 1.5 * this.dead + wheels.reduce((sum, { gone, flat }) => sum + gone + 0.5 * flat, 0) + (this.energy > 2000 ? 1 : 0));
  }
  /** More drag from a body that is no longer smooth. */
  get drag() {
    return 1 + Math.min(0.6, this.energy / 500e3);
  }

  depth = (i: number) => Math.hypot(this.bend[i * 2], this.bend[i * 2 + 1]);

  /** N for each metre of width that a point bears before it goes further in, pushed along a direction in the car. */
  strength(i: number, dx: number, dz: number) {
    const depth = this.depth(i);
    const end = dz > 0 ? NOSE : TAIL;
    const [along, across] = [dz * dz, dx * dx];
    const bears = (part: typeof NOSE) => part.first + part.more * depth + Math.min(GIVES, SOLID * Math.max(0, depth - part.most)) + PACKED * Math.max(0, depth - part.past) + 6e7 * Math.max(0, depth - part.past - 0.1);
    return along * bears(end) + across * bears(DOOR);
  }
  /** Pushes a point in, which takes so many J. */
  crush(i: number, dx: number, dz: number, far: number, work: number) {
    const { bend } = this;
    bend[i * 2] += dx * far;
    bend[i * 2 + 1] += dz * far;
    const depth = this.depth(i);
    if (depth > FURTHEST) for (const k of [0, 1]) bend[i * 2 + k] *= FURTHEST / depth;
    this.energy += work;
    this.changed = true;
  }
  /** Pushes in a place between a point and the next. */
  crushAt(i: number, share: number, dx: number, dz: number, far: number, work: number) {
    const all = (1 - share) ** 2 + share ** 2; // both go a part of the way, and the place between them still less
    this.crush(i, dx, dz, (far * (1 - share)) / all, work);
    this.crush((i + 1) % POINTS, dx, dz, (far * share) / all, 0);
  }
  /** Wears the paint off a point that slides along something. */
  scrape(i: number, work: number) {
    const before = this.scuff[i];
    this.scuff[i] = Math.min(1, before + work);
    if (Math.floor(before * 12) !== Math.floor(this.scuff[i] * 12)) this.version++;
  }
  /** The roof comes down on a corner. */
  cave(corner: number, far: number, force: number) {
    this.roof[corner] = Math.min(0.34, this.roof[corner] + far);
    this.energy += force * far;
    this.changed = true;
  }

  /** How far the metal at a place in the car has moved, x and z. */
  at(x: number, z: number, to: number[] = [0, 0]) {
    const { bend } = this;
    let [sum, ox, oz] = [0, 0, 0];
    for (let i = 0; i < POINTS; i++) {
      const [bx, bz] = [bend[i * 2], bend[i * 2 + 1]];
      if (bx * bx + bz * bz < 1e-5) continue;
      const deep = Math.hypot(bx, bz);
      const fall = 1 - Math.hypot(x - OUTLINE.x[i], z - OUTLINE.z[i]) / (0.28 + 1.15 * deep + 1.2 * Math.max(0, deep - 0.9));
      if (fall <= 0) continue;
      const weight = (deep * fall) ** 2;
      sum += weight;
      ox += weight * fall * bx;
      oz += weight * fall * bz;
    }
    to[0] = sum ? ox / sum : 0;
    to[1] = sum ? oz / sum : 0;
    return to;
  }

  /** Once for every step: what was hit pulls on what lies beside it, and what that breaks. */
  settle() {
    if (!this.changed) return;
    this.changed = false;
    this.version++;
    const { bend } = this, { x, z } = OUTLINE;
    for (const way of [1, -1])
      for (let n = 0; n < POINTS * 1.5; n++) {
        const i = (((way * n) % POINTS) + POINTS) % POINTS, j = (i + way + POINTS) % POINTS;
        const mine = this.depth(i), least = mine - DENT * Math.hypot(x[i] - x[j], z[i] - z[j]);
        if (least <= 0.004 || this.depth(j) >= least) continue;
        for (const k of [0, 1]) bend[j * 2 + k] = (bend[i * 2 + k] * least) / mine;
      }
    this.assess();
  }

  private assess() {
    const { car, glass, roof } = this;
    const { axles, track } = car.setup;
    const far = (x: number, z: number) => Math.hypot(...(this.at(x, z) as [number, number]));
    car.wheels.forEach((wheel, i) => {
      const push = far(((i % 2 ? 1 : -1) * track) / 2, axles[i >> 1]);
      // A bent arm points its wheel in, so the car pulls towards the side that was hit.
      wheel.toe = (i % 2 ? -1 : 1) * held((push - 0.02) * (i < 2 ? 1.5 : 0.8), 0, 0.4);
      wheel.bent = held(push * 1.3, 0, 0.5);
      if (push > 0.13 && !wheel.flat) {
        wheel.flat = 1;
        this.tires++;
      }
      if (push > 0.31) wheel.gone = 1;
      wheel.rubs = wheel.gone ? 0 : held((push - 0.1) * 5000, 0, 2400);
    });
    if (far(0, -2.05) > STOPPED) {
      this.dead = 1;
      this.steam = 1;
    }
    this.leak = held((far(0, -2.05) - 0.08) * 2, 0, 0.7);
    const low = Math.max(...roof);
    const along = (from: number, to: number, side: number) => {
      let most = 0;
      for (let i = 0; i < POINTS; i++) if (OUTLINE.z[i] >= from && OUTLINE.z[i] <= to && OUTLINE.x[i] * side >= 0) most = Math.max(most, this.depth(i));
      return most;
    };
    const nose = along(-3, -2, 0), tail = along(2, 3, 0);
    glass[0] = Math.max(glass[0], held((nose - CRACKS) * 1.6, 0, 1), held(low * 9, 0, 1));
    // Toughened glass holds or falls out.
    for (const [pane, side] of [[1, -1], [2, 1]]) if (along(-0.75, 1.1, side) > 0.1 || low > 0.05 || nose > 0.85) glass[pane] = 1;
    if (tail > 0.36 || low > 0.07) glass[3] = 1;
  }

  /** What goes on by itself after a crash. */
  advance(dt: number, throttle: number, rpm: number) {
    this.since += dt;
    if (this.since > 0.03 && this.touch.power) {
      this.touch.power = this.touch.slide = 0;
      this.version++;
    }
    if (!this.energy) return;
    const hole = Math.hypot(...(this.at(0, -2.02) as [number, number])) - 0.1;
    if (hole > 0 && this.coolant > 0) this.coolant = Math.max(0, this.coolant - held(hole * 0.07, 0.002, 0.03) * dt);
    const turning = this.dead ? 0 : rpm / 6000;
    const cooled = smooth(this.coolant, 0.1, 0.6);
    this.heat += ((1 - cooled) * (1.2 + 5 * throttle) * turning - (this.heat - 90) * (0.01 + 0.06 * cooled)) * dt;
    if (!this.dead) {
      this.power = (1 - 0.85 * smooth(this.heat, 118, 150)) * (1 - 0.6 * smooth(hole + 0.1, HARMED, STOPPED));
      if (this.heat > 155) this.dead = 1;
    }
    this.steam = hole > 0 && this.coolant > 0 ? held(0.25 + hole * 3, 0, 1) : Math.max(0, this.steam - dt / 25);
    this.fumes = this.heat > 125 ? held((this.heat - 125) / 30, 0, 1) : Math.max(0, this.fumes - dt / 20);
    // Slow things need not be told of every step.
    const now = Math.round(this.coolant * 40) + 1000 * Math.round(this.heat / 3) + 1e6 * Math.round(this.steam * 10) + 1e8 * Math.round(this.fumes * 10);
    if (now !== this.told) {
      this.told = now;
      this.version++;
    }
  }

  /** All of it as a row of numbers, for a replay. */
  pack() {
    const row = new Float32Array(SIZE);
    row.set(this.bend);
    row.set(this.scuff, SCUFF);
    row.set(this.roof, ROOF);
    row.set(this.glass, GLASS);
    this.car.wheels.forEach((wheel, i) => WHEEL.forEach((key, k) => (row[WHEELS + i * WHEEL.length + k] = wheel[key])));
    STATE.forEach((key, k) => (row[STATES + k] = this[key]));
    const { x, y, z, power, slide } = this.touch;
    row.set([x, y, z, power, slide], TOUCH);
    return row;
  }
  /** Puts it as it was, or part of the way from one time to the next. */
  unpack(a: Float32Array, b = a, t = 0) {
    const mix = (k: number) => a[k] + (b[k] - a[k]) * t;
    for (let i = 0; i < SCUFF; i++) this.bend[i] = mix(i);
    for (let i = 0; i < POINTS; i++) this.scuff[i] = mix(SCUFF + i);
    for (let i = 0; i < 4; i++) {
      this.roof[i] = mix(ROOF + i);
      this.glass[i] = a[GLASS + i];
    }
    this.car.wheels.forEach((wheel, i) => WHEEL.forEach((key, k) => (wheel[key] = a[WHEELS + i * WHEEL.length + k])));
    STATE.forEach((key, k) => (this[key] = a[STATES + k]));
    const [x, y, z, power, slide] = a.subarray(TOUCH);
    Object.assign(this.touch, { x, y, z, power, slide });
    this.version++;
  }

  /** The same in few letters, for another player's browser. */
  write() {
    let said = "";
    const put = (share: number) => (said += LETTERS[Math.round(held(share, 0, 1) * 63)]);
    for (let i = 0; i < POINTS; i++) {
      put(Math.sqrt(this.depth(i) / FURTHEST));
      put((Math.atan2(this.bend[i * 2 + 1], this.bend[i * 2]) / (2 * Math.PI) + 1) % 1);
    }
    for (let i = 0; i < POINTS; i += 2) put(Math.max(this.scuff[i], this.scuff[i + 1]));
    for (const v of this.roof) put(v / 0.34);
    for (const v of this.glass) put(v);
    for (const { toe, flat, gone, bent } of this.car.wheels) {
      put(toe / 0.8 + 0.5);
      put((flat + 2 * gone) / 3);
      put(bent / 0.5);
    }
    for (const v of [this.dead, this.steam, this.fumes, this.power, Math.sqrt(this.energy / 4e6)]) put(v);
    return said;
  }
  /** What another browser says of its car this time: nothing at all when there is nothing wrong with it. */
  hear(said?: string) {
    if (said === this.heard && (said || this.sound)) return;
    this.heard = said;
    if (said) this.read(said);
    else this.repair();
  }
  private heard?: string;
  /** Takes over what another browser says. Anything but whole words of that kind changes nothing. */
  read(said: string) {
    if (!readable(said)) return;
    let k = 0;
    const take = () => LETTERS.indexOf(said[k++]) / 63;
    for (let i = 0; i < POINTS; i++) {
      const deep = take() ** 2 * FURTHEST, way = take() * 2 * Math.PI;
      this.bend[i * 2] = deep * Math.cos(way);
      this.bend[i * 2 + 1] = deep * Math.sin(way);
    }
    for (let i = 0; i < POINTS; i += 2) this.scuff[i] = this.scuff[i + 1] = take();
    for (let i = 0; i < 4; i++) this.roof[i] = take() * 0.34;
    for (let i = 0; i < 4; i++) this.glass[i] = take();
    let burst = 0;
    for (const wheel of this.car.wheels) {
      wheel.toe = (take() - 0.5) * 0.8;
      if (Math.abs(wheel.toe) < 0.007) wheel.toe = 0;
      const state = Math.round(take() * 3);
      wheel.flat = state & 1;
      wheel.gone = state >> 1;
      wheel.bent = take() * 0.5;
      burst += wheel.flat;
    }
    this.tires = burst;
    this.dead = Math.round(take());
    [this.steam, this.fumes, this.power] = [take(), take(), take()];
    this.energy = take() ** 2 * 4e6;
    this.version++;
  }
}
const LETTERS = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
const WORD = new RegExp(`^[A-Za-z0-9_-]{${POINTS * 2.5 + 4 + 4 + 12 + 5}}$`);
export const readable = (said: unknown): said is string => typeof said === "string" && WORD.test(said);
