import type { Car } from "../cars";
import { readable } from "../physics/damage";
import { understood, type State as Common } from "../online";
import { Puppet } from "../tape";
import type { Circuit } from "./circuit";
import { Drive } from "./drive";
import { CHOICES } from "./race";

// Racing another player at Laguna Seca. As on the strip, each browser drives its own car on its own clock
// and tells the other how it is getting on; whoever gets there first by their own clock has won.

const PHASES = ["ready", "countdown", "running"] as const;
type Three = [number, number, number];
export type Report = {
  race: number; // 0 before the start
  at: number; // s on their clock since the race was started
  phase: (typeof PHASES)[number];
  p: number[]; // place
  q: number[]; // attitude
  v: number[]; // speed
  w: number[]; // turning
  pedals: number[]; // gas, brake, throttle and the wheel
  engine: number[]; // rpm, gear, boost, the clutch's pause, and how fast the rear wheels turn
  placed: number; // how often the car has been set down
  aids: boolean;
  laps: number[]; // s each
  finished: number; // s, or 0 before they have
  hurt?: string; // what crashes did to the car
};
/** Everything a player says of themselves; each message replaces the one before. */
export type State = Omit<Common, "run"> & { wet: boolean; laps: number; chosen: number; run?: Report };
/** Whether the other player's choice of weather and laps counts: the later one does. */
export const yields = (mine: Pick<State, "wet" | "laps" | "chosen">, theirs: Pick<State, "wet" | "laps" | "chosen">) =>
  mine.chosen !== theirs.chosen ? theirs.chosen > mine.chosen : mine.wet !== theirs.wet ? mine.wet : theirs.laps > mine.laps;
/** What a win over another player pays, against one over the best computer driver. */
export const WORTH = 1.5;
/** How long the lights stay on, s: as good as random, but the same for both players. */
export const darkness = (race: number) => 3.5 + (1.2 * (race % 997)) / 997;

const round = (values: readonly number[], digits: number) => values.map((v) => +v.toFixed(digits));
export function report(drive: Drive, race: number, at: number, laps: readonly number[], finished = 0): Report {
  const { vehicle: { position, attitude, velocity, turning, controls, rpm, gear, boost, shifting, wheels, assist }, phase, gas, brake, throttle, placed } = drive;
  const { damage } = drive.vehicle;
  return {
    ...(damage && !damage.sound && { hurt: damage.write() }),
    race, at: +at.toFixed(3), phase: phase as Report["phase"], placed, aids: assist, laps: round(laps, 3), finished: +finished.toFixed(3),
    p: round(position, 3), q: round(attitude, 5), v: round(velocity, 3), w: round(turning, 3),
    pedals: round([gas, brake, throttle, controls.steer], 3), engine: round([rpm, gear, boost, shifting, (wheels[2].spin + wheels[3].spin) / 2], 2),
  };
}

/** Another browser may send anything at all, so nothing is used that a real one could not have sent. */
export function heard(said: unknown): State | undefined {
  const common = understood(said);
  if (!common) return;
  const { wet, laps, chosen, run } = said as Record<string, unknown>;
  const { run: _, ...rest } = common;
  const state: State = { ...rest, wet: wet === true, laps: CHOICES.laps.find((n) => n === laps) ?? 3, chosen: typeof chosen === "number" && Number.isFinite(chosen) ? chosen : 0 };
  if (!run || typeof run !== "object") return state;
  const told = run as Record<string, unknown>;
  const number = (key: string, most: number) => typeof told[key] === "number" && told[key] >= 0 && told[key] <= most;
  const row = (key: string, size: number, most: number) => Array.isArray(told[key]) && told[key].length === size && told[key].every((v: unknown) => typeof v === "number" && Math.abs(v) <= most);
  const fine =
    number("race", Number.MAX_VALUE) && number("at", 1e5) && number("placed", 1e6) && number("finished", 1e5) && PHASES.includes(told.phase as Report["phase"]) &&
    row("p", 3, 1500) && row("q", 4, 1.01) && row("v", 3, 130) && row("w", 3, 40) && row("pedals", 4, 1) && row("engine", 5, 1e4) &&
    Math.abs(Math.hypot(...(told.q as number[])) - 1) < 0.02 &&
    Array.isArray(told.laps) && told.laps.length <= 10 && told.laps.every((v) => typeof v === "number" && v > 40 && v < 1e5);
  const gear = (told.engine as number[] | undefined)?.[1];
  if (fine && Number.isInteger(gear) && gear! >= 0 && gear! <= 6) state.run = { ...(told as Report), aids: told.aids !== false, hurt: readable(told.hurt) ? told.hurt : undefined };
  return state;
}

const SILENCE = 10; // s before a player who says nothing has lost the race
const AHEAD = 0.7; // s that a car is run on from a late report, at most

/** The product of two turns, the second one first. */
const times = ([ax, ay, az, aw]: readonly number[], [bx, by, bz, bw]: readonly number[]) => [
  aw * bx + ax * bw + ay * bz - az * by,
  aw * by - ax * bz + ay * bw + az * bx,
  aw * bz + ax * by - ay * bx + az * bw,
  aw * bw - ax * bx - ay * by - az * bz,
];

/**
 * The other player's car. Their last report is run on from there by the same physics, and any difference
 * with the next one is made up smoothly in what is shown.
 */
export class Other {
  readonly drive: Drive;
  /** The car as it is shown. */
  readonly seen: Puppet;
  gone = false; // left during the race, or lost the connection
  last?: Report;
  race = 0; // that they are in
  clock = 0; // s since it was started, here
  private quiet = 0;
  private bent = 0;
  private readonly off: Three = [0, 0, 0];
  private turn = [0, 0, 0, 1];

  constructor(car: Car, circuit: Circuit) {
    this.drive = new Drive(car, circuit);
    this.drive.manual = true;
    this.seen = new Puppet(car, this.drive.vehicle);
  }

  start(race: number) {
    Object.assign(this, { race, clock: 0, quiet: 0, last: undefined, turn: [0, 0, 0, 1] });
    this.off.fill(0);
  }
  /** Whether they have said where they were at that time of the race. */
  known = (at: number) => this.gone || (this.last?.at ?? 0) >= at;

  hear(told: Report) {
    if (this.gone || told.race !== this.race || (this.last && told.at < this.last.at)) return;
    const { drive, off, seen } = this;
    const { vehicle } = drive;
    const fresh = !this.last || told.placed !== this.last.placed;
    this.last = told;
    this.quiet = 0;
    const [gas, brake, throttle, steer] = told.pedals, [rpm, gear, boost, shifting, spin] = told.engine;
    const before = [...vehicle.position].map((v, i) => v + off[i]), leaning = times(this.turn, vehicle.attitude);
    vehicle.pose(told.p, told.q);
    vehicle.damage?.hear(told.hurt);
    for (let i = 0; i < 3; i++) [vehicle.velocity[i], vehicle.turning[i]] = [told.v[i], told.w[i]];
    Object.assign(vehicle, { rpm, gear: Math.min(gear, drive.car.drive.ratios.length), boost, shifting, assist: told.aids });
    Object.assign(vehicle.controls, { steer, brake, throttle });
    Object.assign(drive, { gas, brake, throttle, angle: steer * vehicle.setup.lock, phase: told.phase });
    vehicle.wheels.forEach((wheel, i) => (wheel.spin = i < 2 ? vehicle.speed / vehicle.setup.radius : spin));
    if (!drive.held) drive.advance(Math.max(0, Math.min(AHEAD, this.clock - told.at)));
    const gap = before.map((v, i) => v - vehicle.position[i]);
    // A car that was put back somewhere else does not glide there.
    const jump = fresh || Math.hypot(...gap) > 20;
    for (let i = 0; i < 3; i++) off[i] = jump ? 0 : gap[i];
    const [x, y, z, w] = vehicle.attitude;
    this.turn = jump ? [0, 0, 0, 1] : times(leaning, [-x, -y, -z, w]);
    if (jump) seen.placed++;
  }

  /** Runs on with the race. Tells whether the car is still driven: one that nothing is heard of stands still. */
  step(dt: number) {
    this.clock += dt;
    this.quiet += dt;
    if (this.quiet > SILENCE && this.last?.finished === 0) this.gone = true;
    if (!this.last && this.clock > SILENCE) this.gone = true;
    return this.quiet < 1.5;
  }

  /** Brings what is shown up to date. */
  show(seconds: number) {
    const { drive, seen, off } = this;
    const { vehicle } = drive, puppet = seen.vehicle;
    const fade = Math.exp(-5 * seconds);
    for (let i = 0; i < 3; i++) off[i] *= fade;
    if (this.turn[3] < 0) this.turn = this.turn.map((v) => -v);
    const [x, y, z, w] = this.turn;
    this.turn = [x * fade, y * fade, z * fade, 1 - (1 - w) * fade];
    puppet.pose(vehicle.position.map((v, i) => v + off[i]), times(this.turn, vehicle.attitude));
    for (let i = 0; i < 3; i++) puppet.velocity[i] = vehicle.velocity[i];
    const { rpm, gear, boost, shifting, clutch, spinning, controls } = vehicle;
    puppet.breakable(!!vehicle.damage);
    if (vehicle.damage && vehicle.damage.version !== this.bent) {
      this.bent = vehicle.damage.version;
      puppet.damage!.unpack(vehicle.damage.pack());
    }
    Object.assign(puppet, { rpm, gear, boost, shifting, clutch, spinning });
    Object.assign(puppet.controls, controls);
    puppet.wheels.forEach((wheel, i) => {
      const { travel, squash, angle, spin, slide, slip, vSide, load, temperature, wet, x, z, ground } = vehicle.wheels[i];
      Object.assign(wheel, { travel, squash, angle, spin, slide, slip, vSide, load, temperature, wet, x: x + off[0], z: z + off[2] });
      Object.assign(wheel.ground, ground);
    });
    Object.assign(seen, { phase: drive.phase, throttle: drive.throttle, along: drive.along, knock: 0 });
  }
}
