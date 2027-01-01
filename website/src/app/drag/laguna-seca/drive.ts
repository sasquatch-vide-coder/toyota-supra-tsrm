import type { Car } from "../cars";
import { torqueAt } from "../engine";
import { bound } from "../physics/contact";
import { circuitOf } from "../physics/setup";

import { STEP, Vehicle } from "../physics/vehicle";
import type { Phase } from "../simulation";
import type { Circuit } from "./circuit";
import { Hands } from "./hands";

const HOLD = 2.2; // most the clutch lets through once it is out, times the engine's best torque
const IDLE = 850;
const BEHIND = 14; // m from the start line to where the first car waits
const ROW = 8; // m from one place on the grid to the next, which is on the other side of the road
const LIMIT = 1.2; // m past the white line where a tire still counts as on the track
const WARM = 42; // °C of the tires on the grid
const MARK = 10; // m between the places where a lap's time is kept

export const TRACED = 0.1; // s between the places a lap is remembered by

export type Lap = { time: number; sectors: number[]; clean: boolean; path?: readonly number[] };
/** Where the three parts of a lap end, m. */
export const SECTORS = [1200, 2540];

/** One car going round the circuit, against the clock. */
export class Drive {
  phase: Phase = "ready"; // until it first moves
  gas = 0;
  brake = 0;
  steer = 0; // -1 to the right, 1 to the left
  keys = true; // steered with keys rather than a stick
  manual = false; // the driver changes gear
  throttle = 0; // follows the pedal a moment later
  knock = 0; // hardest hit since the sound of the last one, m/s
  along = 0; // m round the lap from the start line
  off = 0; // m left of the middle of the road
  lap = 0; // how many times it has crossed the line
  time = 0; // s of this lap
  clean = true; // no time for a lap with all four wheels off the track
  sectors: number[] = [];
  last?: Lap;
  best?: Lap;
  stuck = 0; // s it has been going nowhere, off the road
  wrong = 0; // s it has been going the wrong way
  mending = 0; // s until the crew has the car fixed
  placed = 0; // how often it has been set down somewhere
  light = -1; // the last of the start lights to come on: three reds, and 3 once they are out
  held = false; // on the grid until the start: the engine can rev, but the car stays put
  readonly vehicle: Vehicle;
  readonly marks: number[] = []; // time at each mark of this lap
  bestMarks: readonly number[] = [];
  angle?: number; // of the front wheels, rad, for a driver that needs no hands
  private readonly hands = new Hands();
  private path: number[] = []; // where the car was on this lap: x, z, heading and wheel, every tenth of a second
  private stopped = 0;
  private armed = false;
  private since = 9; // s since the last change of gear

  constructor(
    readonly car: Car,
    readonly circuit: Circuit,
  ) {
    this.vehicle = new Vehicle(circuitOf(car), circuit.ground);
    this.vehicle.cornering = true;
    this.grid();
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
  /** How much later than on the best lap the car is here, s. */
  get behind() {
    const i = this.marks.length - 1;
    const best = this.bestMarks[i];
    return this.lap && i >= 0 && best !== undefined ? this.marks[i] - best : undefined;
  }

  /** Waits on the grid, behind the line and whoever starts further up. */
  grid(place = 0) {
    this.put(this.circuit.total - BEHIND - ROW * place, place % 2 ? -2.4 : 2.4);
    this.vehicle.damage?.repair();
    this.mending = 0;
    this.lap = 0;
    this.phase = "ready";
    this.begin();
    // Warm from the drive round to the grid, but not ready for the first corner.
    for (const wheel of this.vehicle.wheels) Object.assign(wheel, { temperature: WARM, worn: 0, disc: 90 });
  }
  /** Back in the middle of the road where it left it, in one piece. The lap no longer counts. In a race the work takes time. */
  rescue(along = this.along, off = 0, racing = false) {
    const { damage } = this.vehicle;
    this.mending = racing ? Math.max(this.mending, damage?.work ?? 0) : 0; // asking again makes them no quicker
    damage?.repair();
    this.put(along, off);
    this.clean = false;
  }
  private put(along: number, off: number) {
    const { x, z, yaw } = this.circuit.place(along, off);
    const { vehicle } = this;
    this.placed++;
    vehicle.place(x, z, yaw);
    vehicle.gear = 1;
    vehicle.clutch = 0;
    vehicle.rpm = IDLE;
    vehicle.controls.brake = 1;
    this.throttle = this.stuck = this.wrong = this.stopped = 0;
    this.find();
  }
  private begin() {
    this.time = 0;
    this.sectors = [];
    this.marks.length = 0;
    this.path = [];
    this.clean = true;
  }

  shift(by: 1 | -1) {
    const { vehicle, car } = this;
    const { ratios, redline } = car.drive;
    const to = vehicle.gear + by;
    if (to < 1 || to > ratios.length || vehicle.shifting > 0.1) return;
    // Nobody can force a gear that would burst the engine.
    if (by < 0 && (Math.abs(vehicle.coupled) * ratios[to - 1]) / ratios[vehicle.gear - 1] > redline + 150) return;
    vehicle.shift(to);
    this.since = 0;
  }

  advance(seconds: number) {
    while (seconds > 1e-9) {
      const dt = Math.min(seconds, STEP);
      this.step(dt);
      seconds -= dt;
    }
  }

  step(dt: number) {
    const { vehicle } = this;
    const { controls } = vehicle;
    const { speed } = vehicle;
    if (this.held || this.mending > 0) {
      this.mending = Math.max(0, this.mending - dt);
      if (!this.held) this.time += dt;
      this.throttle += (this.gas - this.throttle) * 11 * dt;
      Object.assign(controls, { throttle: this.throttle, brake: 1 });
      vehicle.clutch = 0;
      vehicle.step(dt);
      return;
    }
    if (this.phase === "ready" && this.gas > 0.05) this.phase = "running";
    let { gas, brake } = this;
    // Holding the brake at a standstill, after letting it go once, backs up.
    const still = Math.abs(speed) < 0.3;
    if (!brake) this.armed = still;
    this.stopped = brake && !gas && this.armed ? this.stopped + dt : 0;
    const backing = vehicle.gear === 0 ? brake > 0 || (gas > 0 && speed < -0.5) : this.stopped > 0.25;
    if (backing !== (vehicle.gear === 0) && Math.abs(speed) < 1.5) vehicle.gear = backing ? 0 : 1;
    if (vehicle.gear === 0) [gas, brake] = [speed > -7 ? 0.6 * brake : 0, gas];
    this.throttle += (gas - this.throttle) * 11 * dt;
    controls.throttle = this.throttle;
    controls.brake += (brake - controls.brake) * 14 * dt;
    if (!gas && !brake && Math.abs(speed) < 0.5) controls.brake = 0.5;
    if (this.angle === undefined) this.hands.turn(vehicle, this.steer, this.keys, dt);
    else controls.steer += (Math.max(-1, Math.min(1, this.angle / vehicle.setup.lock)) - controls.steer) * Math.min(1, 14 * dt);
    this.gears(dt);
    vehicle.step(dt);
    vehicle.impact = 0;
    // A crash that no arithmetic can follow ends back on the road.
    if (!Number.isFinite(vehicle.x + vehicle.z + vehicle.position[1] + vehicle.yaw + vehicle.speed)) return this.rescue();
    this.knock = Math.max(this.knock, bound(vehicle, this.circuit.wallsNear(vehicle.x, vehicle.z)));
    if (this.phase === "running") this.watch(dt);
  }

  /** The clutch, and the gears unless the driver works them. */
  private gears(dt: number) {
    const { vehicle, car } = this;
    const { torque, ratios, redline, shift } = car.drive;
    const turning = Math.max(0, vehicle.coupled);
    this.since += dt;
    if (!this.manual && vehicle.shifting === 0 && vehicle.gear > 0 && !vehicle.spinning && this.since > 0.35) {
      const { gear } = vehicle;
      const lower = gear > 1 ? (turning * ratios[gear - 2]) / ratios[gear - 1] : Infinity;
      const best = Math.min(redline - 120, shift + 250);
      const braking = vehicle.controls.brake > 0.15;
      // Leaning on its tires in a corner is no time to change up.
      const leaning = Math.abs(vehicle.sideways) > 1.2 || Math.abs(vehicle.speed * vehicle.turning[1]) > 5.5;
      const up = this.throttle > 0.4 ? best : leaning || braking ? redline - 60 : 0.62 * shift;
      const down = this.throttle > 0.4 ? 0.9 * best : braking ? 0.9 * redline : 0.5 * shift;
      if (gear < ratios.length && turning > up && (this.throttle > 0.4 || this.since > 1.2)) this.shift(1);
      else if (lower < down) this.shift(-1);
    }
    const peak = Math.max(...torque.map(([, newtonMetres]) => newtonMetres));
    // Pulling away, the clutch bites harder the more the engine turns.
    const out = Math.max((turning - 900) / 500, this.throttle > 0.03 ? (vehicle.rpm - 1300) / 2400 : 0);
    vehicle.clutch = out > 0 ? HOLD * peak * Math.min(1, out) ** 1.4 : 0;
    // Changing down, the driver blips the gas and lets the clutch in gently, so the rear tires never lock.
    if (vehicle.rpm < turning - 60 && vehicle.gear) vehicle.clutch = Math.min(vehicle.clutch, 0.35 * torqueAt(torque, vehicle.rpm));
    // While it still slips, no more than the tires can take.
    if (vehicle.assist && vehicle.rpm > turning + 80) vehicle.clutch = Math.min(vehicle.clutch, Math.max(20, vehicle.holds));
    vehicle.steady = 0;
  }

  private trace() {
    const { path, vehicle: { x, z, yaw, velocity, turning, controls } } = this;
    const late = this.time - (path.length / 4) * TRACED;
    if (late < 0) return;
    // Headings go on past a whole turn, so that none lies between two that are far apart.
    const last = path.at(-2) ?? yaw, turned = yaw - turning[1] * late - last;
    path.push(x - velocity[0] * late, z - velocity[2] * late, last + Math.atan2(Math.sin(turned), Math.cos(turned)), controls.steer);
  }

  private find() {
    const spot = this.circuit.locate(this.vehicle.x, this.vehicle.z);
    if (!spot) return false;
    // It cannot get to another part of the road in one step, only across the start line.
    this.along = spot.along;
    this.off = spot.off;
    return true;
  }

  /** The clock, and whether the lap still counts. */
  private watch(dt: number) {
    const { vehicle, circuit, along: before } = this;
    const { total } = circuit;
    this.time += dt;
    const near = this.find();
    let moved = this.along - before;
    if (moved > total / 2) moved -= total;
    if (moved < -total / 2) moved += total;
    if (Math.abs(moved) > 12) this.clean = false; // cut across to another part of the lap

    const crossed = before > total - 30 && this.along < 30 && moved > 0;
    if (crossed) {
      const after = (this.along / Math.max(moved, 1e-6)) * dt;
      if (this.lap && this.sectors.length === SECTORS.length) {
        const time = this.time - after;
        const lap = { time, sectors: [...this.sectors, time], clean: this.clean, path: this.path };
        this.last = lap;
        if (lap.clean && (!this.best || time < this.best.time)) {
          this.best = lap;
          this.bestMarks = [...this.marks];
        }
      }
      this.lap++;
      this.begin();
      this.time = after;
    } else if (before < 30 && this.along > total - 30 && this.lap) this.clean = false; // back over the line
    if (this.sectors.length < SECTORS.length && before < SECTORS[this.sectors.length] && this.along >= SECTORS[this.sectors.length] && moved > 0 && moved < 12) this.sectors.push(this.time);
    while (this.marks.length <= this.along / MARK && this.marks.length < this.along / MARK + 1 && moved > 0) this.marks.push(this.time);

    if (this.lap) this.trace();

    // All four wheels past the white line.
    let out = 0;
    for (const { x, z } of vehicle.wheels) {
      const spot = circuit.locate(x, z);
      if (!spot || Math.abs(spot.off) > circuit.edge(spot.off, spot.station, spot.share) + LIMIT) out++;
    }
    if (out === 4) this.clean = false;
    // Nowhere to go: off the road, or up against something with the gas down.
    const over = vehicle.up[1] < 0.4;
    this.stuck = over || (Math.abs(vehicle.speed) < 2 && (out > 1 || !near || this.throttle > 0.5)) ? this.stuck + dt : 0;
    const { yaw } = circuit.place(this.along);
    this.wrong = near && this.speed > 4 && Math.cos(vehicle.yaw - yaw) < -0.3 && vehicle.speed > 0 ? this.wrong + dt : 0;
  }
}
