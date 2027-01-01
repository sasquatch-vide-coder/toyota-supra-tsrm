import type { Car } from "./cars";
import { torqueAt } from "./engine";
import { across, BEAM, BOX, END, EXITS, FINISH, ground, homeward, laneOf, MIDDLE, outOf, START, toLine, toWater, WALLS, type Side } from "./course";
import { bound } from "./physics/contact";
import { Helm } from "./physics/helm";
import { Pilot } from "./physics/pilot";
import { setupOf } from "./physics/setup";
import { RATED } from "./physics/tire";
import { STEP, Vehicle } from "./physics/vehicle";

export { FINISH } from "./course";
export const MPH = 3600 / 1609.344;
export const COUNTDOWN = 2.5;
export const IDLE = 850;
const HOLD = 2.2; // most the clutch lets through once it is out, times the engine's best torque
const HOT = 100; // °C, when a burnout has done its work
const LUG = 2200; // rpm below which the engine labors in the higher gears
const PATIENCE = 0.6; // s of holding the brake during a run before it is more than a lift

/** "ready" is everything before the lights: the drive up, the burnout and staging. */
export type Phase = "ready" | "countdown" | "green" | "running" | "foul" | "finished";
/** Why a run does not count, though it was finished. */
export type Fault = "" | "wall" | "line" | "crash";

const FAULTS: Fault[] = ["", "wall", "line", "crash"];
const TOLD = ["treeTime", "reaction", "elapsed", "trapSpeed", "throttle", "launch", "bite", "spun"] as const;
/** All that another browser has to know to go on with a run by itself, counted out from the middle of the strip. */
export type Told = Record<(typeof TOLD)[number], number> & {
  phase: Phase;
  gas: boolean;
  lift: boolean;
  out: number;
  z: number;
  yaw: number; // positive is outwards, as are the next three
  sideways: number;
  turning: number;
  steer: number;
  speed: number;
  brake: number;
  rpm: number;
  gear: number;
  boost: number;
  shifting: number;
  spin: number; // of the driven tires' tread, m/s
  heat: number;
  fault: number;
};
export const LIMITS: Record<Exclude<keyof Told, "phase" | "gas" | "lift">, [least: number, most: number]> = {
  treeTime: [0, 1e4], reaction: [0, 1e4], elapsed: [0, 1e4], trapSpeed: [0, 400], throttle: [0, 1], launch: [0, 1e4], bite: [0, 20], spun: [0, 1e4],
  out: [-60, 60], z: [-950, 120], yaw: [-4, 4], sideways: [-150, 150], turning: [-20, 20], steer: [-1, 1], speed: [-60, 150], brake: [0, 1],
  rpm: [0, 1e4], gear: [0, 6], boost: [-1, 2], shifting: [0, 1], spin: [-150, 200], heat: [-20, 1000], fault: [0, 3],
};

/** One pass down the strip, from the burnout to the drive back. The driver works the same pedals and wheel throughout. */
export class Run {
  phase: Phase = "ready";
  treeTime = 0;
  reaction = 0;
  elapsed = 0;
  sixtyFoot = 0;
  eighth = 0;
  trapSpeed = 0;
  shiftNote = "";
  perfect = 0; // shifts
  noteTime = 0;
  clock = 0; // s since the lights were set off
  gas = false; // held by the player
  lift = false; // the other pedal: off the gas during a run, the brake at any other time
  squeeze = 1; // how far down the gas goes when it is held; a trigger can go part of the way
  press = 1; // the same for the other pedal
  steer = 0; // -1 to the right, 1 to the left
  held = false; // the one button that does whatever comes next: a burnout in the water, the brake after a run
  throttle = 0; // follows the pedals a moment later
  launch = 0; // rpm when the clutch came up
  bite = 0; // share of the grip that launch asked for; above 1 the tires let go
  spun = 0; // seconds of visible wheelspin after the launch
  fault: Fault = "";
  knock = 0; // hardest hit since the sound of the last one, m/s
  remote = false; // driven in another browser, which says what the pedals and the wheel are doing
  pilot?: Pilot; // drives the car up to the line, or home, until the player takes over
  readonly vehicle: Vehicle;
  private readonly helm = new Helm();
  private trapEntry = 0;
  private locked = false; // the clutch is all the way out
  private lifted = 0; // s
  private stranded = 0; // s going nowhere after a mistake
  private stopped = 0; // s at a standstill with the brake held
  private armed = false; // the brake was let go at a standstill, so the next press backs up
  private burning = false;
  private warming = false; // a burnout by that button alone

  private readonly foot: number;
  private readonly track: number;
  private readonly pull: [strength: number, phase: number]; // of the uneven surface, to one side and the other

  /**
   * The driver's foot and the track are a little different every run, which `chance` decides. A car starts
   * on the line with its tires as warm as they are rated for, or behind the water with cold ones.
   */
  constructor(
    readonly car: Car,
    chance: () => number = Math.random,
    readonly side: Side = -1,
    from: "line" | "water" = "line",
  ) {
    this.foot = 1 + 0.07 * (chance() + chance() - 1);
    this.track = 1 + 0.02 * (chance() + chance() - 1);
    this.pull = [0.07 * (chance() + chance() - 1), 6.28 * chance()];
    this.vehicle = new Vehicle(setupOf(car), ground, this.track);
    this.park(from);
  }

  /** Puts the car on the line or behind the water. */
  park(where: "line" | "water") {
    const { vehicle } = this;
    this.pilot = undefined;
    vehicle.damage?.repair();
    vehicle.place(laneOf(this.side), where === "line" ? START : BOX.start, 0);
    vehicle.gear = 1;
    vehicle.clutch = 0;
    vehicle.rpm = IDLE;
    if (where === "line") for (const wheel of vehicle.wheels) wheel.temperature = Math.max(RATED, wheel.temperature);
  }

  /** Goes on from where another run left the car, with whatever warmth its tires have. */
  carryOn({ vehicle: { x, z, yaw, speed, rpm, gear, wheels, velocity } }: Run) {
    const { vehicle } = this;
    vehicle.place(x, z, yaw, speed);
    vehicle.velocity[0] = velocity[0];
    vehicle.velocity[2] = velocity[2];
    vehicle.rpm = rpm;
    vehicle.gear = gear;
    vehicle.wheels.forEach((wheel, i) => (wheel.temperature = wheels[i].temperature));
  }

  tell(): Told {
    const { vehicle, side, phase, gas, lift, heat } = this;
    const { x, z, yaw, sideways, turning, speed, controls, rpm, gear, boost, shifting, wheels, setup } = vehicle;
    const both = this.phase === "ready" && this.burning;
    const told: Told = {
      ...(Object.fromEntries(TOLD.map((key) => [key, this[key]])) as Record<(typeof TOLD)[number], number>),
      phase, gas: (gas && this.squeeze > 0.5) || both, lift: (lift && this.press > 0.5) || both, z, speed, rpm, gear, boost, shifting, heat,
      out: outOf(side, x),
      yaw: -side * yaw,
      sideways: side * sideways,
      turning: -side * turning[1],
      steer: -side * controls.steer,
      brake: controls.brake,
      spin: ((wheels[2].spin + wheels[3].spin) / 2) * setup.radius,
      fault: FAULTS.indexOf(this.fault),
    };
    // Ten of these go out every second, so no more digits than matter.
    for (const [key, value] of Object.entries(told)) if (typeof value === "number") Object.assign(told, { [key]: +value.toFixed(5) });
    return told;
  }
  hear(told: Told) {
    const { vehicle, side } = this;
    for (const key of TOLD) this[key] = told[key];
    this.remote = true;
    Object.assign(this, { phase: told.phase, gas: told.gas, lift: told.lift, fault: FAULTS[told.fault] });
    vehicle.move(across(side, told.out), told.z, -side * told.yaw, told.speed, side * told.sideways, -side * told.turning);
    Object.assign(vehicle, { rpm: told.rpm, gear: told.gear, boost: told.boost, shifting: told.shifting });
    Object.assign(vehicle.controls, { steer: -side * told.steer, throttle: told.throttle, brake: told.brake });
    vehicle.wheels.forEach((wheel, i) => {
      wheel.spin = (i < 2 ? told.speed : told.spin) / vehicle.setup.radius;
      if (i > 1) wheel.temperature = told.heat;
    });
    if (told.spin - told.speed > 1) vehicle.spinning = true;
    this.locked = told.elapsed > 0.5 && vehicle.rpm - vehicle.coupled < 60;
  }

  get distance() {
    return this.phase === "countdown" || this.phase === "green" || this.phase === "foul" ? 0 : START - this.vehicle.z;
  }
  get speed() {
    return Math.max(0, this.phase === "running" ? this.vehicle.speed : Math.abs(this.vehicle.speed));
  }
  get rpm() {
    return this.vehicle.rpm;
  }
  set rpm(rpm) {
    this.vehicle.rpm = rpm;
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
  /** How much faster than the road the driven tires turn once they have let go, m/s. */
  get slip() {
    const [, , left, right] = this.vehicle.wheels;
    return this.vehicle.spinning ? Math.max(0, left.slide, right.slide) : 0;
  }
  get spinning() {
    return this.slip > 0.6;
  }
  /** How warm the driven tires are, °C. */
  get heat() {
    const [, , left, right] = this.vehicle.wheels;
    return (left.temperature + right.temperature) / 2;
  }
  /** The engine is pulling the car, or trying to. */
  get loaded() {
    return this.vehicle.clutch > 0 && this.vehicle.shifting === 0 && this.throttle > 0.06;
  }
  get braking() {
    return this.vehicle.controls.brake > 0.02;
  }

  /** Neither spun nor bogged off the line. */
  get clean() {
    return this.spun <= 0.15 && this.bite >= 0.86;
  }
  get verdict() {
    return this.clean ? "hooked up" : this.spun > 0.15 ? `${this.spun.toFixed(1)} s wheelspin` : "bogged";
  }

  /** How far the front wheels are from the beams, m; negative once they are past. */
  get toBeam() {
    return this.vehicle.z - START;
  }
  /** The car is in its lane and points down it. */
  private get straight() {
    const { vehicle } = this;
    return Math.abs(vehicle.x - laneOf(this.side)) < 1.6 && Math.abs(vehicle.yaw) < 0.12;
  }
  /** Close enough behind the line to drive itself up to it. */
  get canRoll() {
    return this.phase === "ready" && this.straight && this.toBeam > 0.05 && this.toBeam < 50;
  }
  /** Still behind the water. */
  get behindWater() {
    return this.phase === "ready" && this.toBeam > 9.5;
  }
  /** Standing in the beams, ready for the lights. */
  get staged() {
    return this.phase === "ready" && this.straight && Math.abs(this.toBeam) <= BEAM && Math.abs(this.vehicle.speed) < 0.25;
  }
  /** The driven tires are in the water or just past it. */
  get inBox() {
    const rear = this.vehicle.z + this.car.axles[1];
    return this.phase === "ready" && this.straight && rear > BOX.from - 3.5 && rear < BOX.to + 0.3;
  }
  /** Back in the lane behind the water after a run, so the next one can begin. */
  get returned() {
    const { x, z, yaw } = this.vehicle;
    return this.phase === "finished" && this.straight && z > BOX.to && z < BOX.start + 12 && Math.abs(yaw) < 0.12 && Math.abs(x - MIDDLE) > 1;
  }

  get shiftReady() {
    // A second tap at the launch must not skip first gear.
    if (this.gear === 1 && this.elapsed < 0.8) return false;
    return this.phase === "running" && this.gear > 0 && this.gear < this.car.drive.ratios.length && this.shiftTime === 0 && this.rpm >= 3500;
  }

  get light() {
    if (this.phase === "foul") return this.fault ? -1 : 4;
    if (this.phase === "ready") return -1;
    return Math.max(-1, Math.min(3, Math.floor((this.treeTime - COUNTDOWN + 1e-9) / 0.5) + 3));
  }

  act() {
    switch (this.phase) {
      case "ready":
        if (!this.staged) return;
        this.pilot = undefined;
        this.vehicle.gear = 1;
        this.phase = "countdown";
        break;
      case "countdown":
        this.phase = "foul";
        break;
      case "green":
        this.phase = "running";
        this.reaction = Math.max(0, this.treeTime - COUNTDOWN);
        this.launch = this.rpm;
        this.throttle = 1;
        this.bite = ((this.rpm / this.car.drive.bite) ** 1.2 * this.foot) / (this.track * this.warmth);
        break;
      case "running": {
        if (!this.shiftReady) return;
        const { shift, redline } = this.car.drive;
        this.shiftNote =
          this.rpm < shift || this.spinning ? "Early shift" : this.rpm >= redline - 40 ? "Late shift" : "Perfect shift";
        if (this.shiftNote === "Perfect shift") this.perfect++;
        this.noteTime = 0.8;
        this.vehicle.shift(this.gear + 1);
        break;
      }
    }
  }

  /** How the driven tires hold for the warmth in them, 1 being what they are rated at. */
  get warmth() {
    const [, , left, right] = this.vehicle.wheels;
    return (left.warmth + right.warmth) / 2;
  }

  /** On from here by itself: into the water, or after a burnout up to the line, which lasts while the button is held. */
  roll() {
    if (this.phase !== "ready" || this.staged || this.pilot) return;
    if (!this.canRoll) this.park("line");
    else if (this.behindWater) this.send("water");
    else if (this.inBox) this.warming = true;
    else this.send("line");
  }

  /** Lets the car drive itself: up to the line, or off the strip and back round to it. */
  send(where: "line" | "water" | "home") {
    const { side, vehicle } = this;
    if (where !== "home") return (this.pilot = new Pilot(where === "line" ? toLine(side) : toWater(side), { top: 5, corner: 3, brake: 2, stop: true }));
    const room = vehicle.z - EXITS[0];
    const exit = room > 25 && vehicle.speed ** 2 < 2 * 6 * room + 60 ? 0 : 1;
    return (this.pilot = new Pilot(homeward(side, exit), { top: 22, corner: 4.5, brake: 6, stop: true }));
  }

  advance(seconds: number) {
    // Keep launch, shift cut and timing beams independent of the display refresh rate.
    while (seconds > 1e-9) {
      const dt = Math.min(seconds, STEP);
      this.step(dt);
      seconds -= dt;
    }
  }

  private step(dt: number) {
    const { vehicle, phase } = this;
    const { controls } = vehicle;
    if (phase !== "ready") this.clock += dt;
    if (phase === "countdown" || phase === "green" || phase === "foul") {
      if (phase !== "foul") this.treeTime += dt;
      if (this.phase === "countdown" && this.light === 3) this.phase = "green";
      // On the line the brake holds the car and the clutch is in, so the gas only revs the engine.
      this.pedal(this.gas && phase !== "foul" ? this.squeeze : 0, dt);
      Object.assign(controls, { throttle: this.throttle, brake: 1, steer: 0, front: false });
      vehicle.clutch = vehicle.steady = 0;
      vehicle.step(dt);
      return;
    }
    if (phase !== "running") return this.roam(dt);

    this.noteTime = Math.max(0, this.noteTime - dt);
    this.lifted = this.lift && this.press > 0.85 ? this.lifted + dt : 0;
    this.pedal(this.lift ? 1 - this.press : 1, dt);
    controls.throttle = this.throttle;
    controls.brake = this.lifted > PATIENCE ? 0.8 : 0;
    controls.front = false;
    vehicle.assist = true;
    if (this.pilot) this.pilot.steer(vehicle);
    else if (!this.remote) this.helm.steer(vehicle, this.steer, dt);
    this.release();
    this.wander(dt);

    const start = this.distance;
    vehicle.step(dt);
    if (this.spinning) this.spun += dt;
    if (!vehicle.spinning && this.elapsed > 0.5) this.bite = Math.min(this.bite, 0.96); // the driver has felt the limit
    this.scrape();
    const { distance } = this;

    // Interpolate crossings within the integration step. Trap speed is the average
    // over the last 66 ft, and the ET clock starts when the car leaves the line.
    const crossing = (beam: number) => this.elapsed + (dt * (beam - start)) / (distance - start);
    if (!this.sixtyFoot && distance >= 60 * 0.3048) this.sixtyFoot = crossing(60 * 0.3048);
    if (!this.eighth && distance >= FINISH / 2) this.eighth = crossing(FINISH / 2);
    if (!this.trapEntry && distance >= FINISH * 0.95) this.trapEntry = crossing(FINISH * 0.95);
    if (distance >= FINISH) {
      this.elapsed = crossing(FINISH);
      this.trapSpeed = ((FINISH * 0.05) / (this.elapsed - this.trapEntry)) * MPH;
      this.phase = "finished";
      this.throttle = 0;
      this.pilot = undefined;
    } else {
      this.elapsed += dt;
      // Spun round or stuck against the wall: there is no finishing this one.
      this.stranded = (this.fault || vehicle.damage?.crippled) && vehicle.speed < 2 ? this.stranded + dt : 0;
      if (this.stranded > 1.5) {
        this.fault ||= "crash";
        this.phase = "foul";
      }
    }
  }

  private pedal(down: number, dt: number) {
    this.throttle += (down - this.throttle) * 12 * dt;
  }

  /** The launch: the driver lets the clutch out against the limit of the tires, then all the way. */
  private release() {
    const { vehicle } = this;
    const { grip, bite, tire, torque } = this.car.drive;
    const full = HOLD * Math.max(...torque.map(([, newtonMetres]) => newtonMetres));
    if (!this.locked && (this.elapsed > 0.05 && vehicle.rpm - vehicle.coupled < 40)) this.locked = true;
    if (this.locked || this.gear > 1) {
      // After a shift that came far too early the clutch slips to keep the engine alive.
      const lugging = this.gear > 1 && vehicle.coupled < LUG;
      vehicle.clutch = lugging ? 0.9 * torqueAt(torque, LUG) * (1 - this.car.drive.lag * (1 - vehicle.boost)) * Math.max(0.1, this.throttle) : full;
      vehicle.steady = lugging ? LUG : 0;
      return;
    }
    const wanted = 1.05 * grip * (this.launch / bite) ** 1.2 * this.foot * (0.4 + 0.6 * this.throttle);
    let press = ((wanted * tire) / (vehicle.reduction * vehicle.setup.gears.through)) * Math.min(1, 0.02 + this.elapsed / 0.15);
    // When more grip than the engine can use drags it down, the driver lets the clutch slip some more.
    const low = Math.min(1, Math.max(0, (0.66 * bite - vehicle.rpm) / (0.12 * bite)));
    const pull = 0.9 * torqueAt(torque, vehicle.rpm) * (1 - this.car.drive.lag * (1 - vehicle.boost)) * this.throttle;
    if (press > pull) press += (pull - press) * low;
    vehicle.clutch = press;
    vehicle.steady = 0.92 * (vehicle.spinning ? this.launch : Math.min(this.launch, bite));
  }

  /** No strip is perfectly even, so a car left to itself drifts out of its lane. */
  private wander(dt: number) {
    const { vehicle, pull } = this;
    const lean = pull[0] * (0.55 + 0.45 * Math.sin(this.distance / 55 + pull[1])) * 9.81;
    vehicle.velocity[0] += lean * dt * Math.min(1, vehicle.speed / 12);
  }

  private scrape() {
    const { vehicle, side } = this;
    vehicle.impact = 0;
    const hit = bound(vehicle, WALLS);
    this.knock = Math.max(this.knock, hit);
    if (this.phase !== "running") return;
    if (hit > 0) this.fault ||= "wall";
    else if (outOf(side, vehicle.x) < vehicle.setup.size[0] / 2) this.fault ||= "line";
  }

  /** Driving about before and after a run, with the gears looking after themselves. */
  private roam(dt: number) {
    const { vehicle } = this;
    const { controls } = vehicle;
    if (!this.remote && this.pilot && (this.gas || this.lift || this.steer)) this.pilot = undefined;
    const speed = vehicle.speed;
    if (!this.remote && this.phase === "ready" && !this.pilot) {
      if (this.gas || this.lift || this.steer) this.warming = false;
      else if (this.held && this.inBox) this.warming = true;
      if (this.warming && (!this.held || this.heat > HOT || this.toBeam < 3.5)) {
        this.warming = this.burning = false;
        this.send("line");
      }
    }
    let { gas, lift, squeeze, press } = this;
    if (this.warming) gas = lift = true;
    else if (this.held) lift = true;
    if (this.warming || this.held) squeeze = press = 1;
    controls.front = false;
    vehicle.assist = true;
    if (this.remote) {
      controls.front = this.burning = gas && lift && Math.abs(speed) < 6;
    } else if (this.pilot) {
      this.pilot.drive(vehicle);
      this.throttle = controls.throttle;
      this.burning = false;
      if (this.phase === "ready" && this.pilot.left(vehicle) < 0.12 && Math.abs(speed) < 0.15) this.pilot = undefined;
    } else {
      this.helm.steer(vehicle, this.steer, dt);
      // Both pedals at a standstill hold the front brakes while the rear wheels spin.
      this.burning = gas && lift && (this.burning ? speed < 6 : Math.abs(speed) < 1.5);
      const still = Math.abs(speed) < 0.3;
      if (!lift) this.armed = still;
      this.stopped = this.lift && !gas && this.armed ? this.stopped + dt : 0;
      const backing = vehicle.gear === 0 ? this.lift || (gas && speed < -0.5) : this.stopped > 0.25;
      if (backing !== (vehicle.gear === 0) && Math.abs(speed) < 1.5) vehicle.gear = backing ? 0 : 1;
      if (vehicle.gear === 0) [gas, lift, squeeze, press] = [this.lift && speed > -4, gas || this.held, press, squeeze];
      this.pedal(gas ? squeeze : 0, dt);
      // Pulling away gently is easier than not spinning the tires.
      controls.throttle = this.throttle * (vehicle.gear === 0 ? 0.6 : this.burning ? 1 : Math.min(1, 0.4 + Math.max(0, speed) / 16));
      controls.brake += ((lift ? press : 0) - controls.brake) * 16 * dt;
      controls.front = this.burning;
      // Let go of everything and a car that has nearly stopped stays put.
      if (!gas && !lift && Math.abs(speed) < 0.5) controls.brake = 0.5;
    }
    this.automatic();
    vehicle.step(dt);
    this.scrape();
    if (vehicle.z < END - 5) this.park("line");
  }

  /** Works the clutch and the gears the way a driver in no hurry would. */
  private automatic() {
    const { vehicle, burning } = this;
    const { torque, ratios, redline, shift } = this.car.drive;
    const peak = Math.max(...torque.map(([, newtonMetres]) => newtonMetres));
    const turning = Math.max(0, vehicle.coupled);
    vehicle.steady = 0;
    if (burning) {
      // Revs first, then the clutch all at once.
      vehicle.assist = false;
      if (vehicle.gear !== 1 && !vehicle.shifting) vehicle.gear = 1;
      vehicle.clutch = (vehicle.clutch > 0 ? vehicle.rpm > 1500 : vehicle.rpm > 3800) ? 3 * peak : 0;
      return;
    }
    if (vehicle.shifting === 0 && vehicle.gear > 0 && !vehicle.spinning) {
      const up = 2700 + 0.9 * (shift - 2700) * Math.max(0, this.throttle - 0.35) / 0.65;
      if (vehicle.gear < ratios.length && turning > Math.min(up, redline - 300)) vehicle.shift(vehicle.gear + 1);
      else if (vehicle.gear > 1 && (turning * ratios[vehicle.gear - 2]) / ratios[vehicle.gear - 1] < 1500 + 1700 * Math.max(0, this.throttle - 0.35)) vehicle.shift(vehicle.gear - 1);
    }
    // Pulling away, the clutch bites harder the more the engine turns.
    const out = Math.max((turning - 900) / 500, this.throttle > 0.03 ? (vehicle.rpm - 1000) / 1600 : 0);
    vehicle.clutch = out > 0 ? HOLD * peak * Math.min(1, out) ** 1.4 : 0;
  }
}

/** Quarter-mile time of a car launched and shifted just right, s. */
export function bestPass(car: Car, step = 1 / 240) {
  const run = new Run(car, () => 0.5);
  const { bite, shift, redline } = car.drive;
  run.phase = "green";
  run.treeTime = COUNTDOWN;
  run.rpm = Math.min(redline, bite - 100);
  run.act();
  while (run.trapSpeed === 0 && run.elapsed < 60) {
    run.advance(step);
    if (run.shiftReady && run.rpm >= shift + 100) run.act();
  }
  return run.elapsed;
}
