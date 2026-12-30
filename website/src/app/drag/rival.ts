import type { Car } from "./cars";
import { downTrack } from "./course";
import { Pilot } from "./physics/pilot";
import { COUNTDOWN, Run } from "./simulation";

export type RivalId = "dale" | "rosa" | "viktor";
export type Rival = {
  id: RivalId;
  name: string;
  level: string;
  purse: number; // for beating them, $
  paint: [number, number, number];
  // How they drive. Each pair is what they aim for and how far off they can be.
  reaction: [number, number]; // s after green
  launch: [number, number]; // rpm from the car's limit of grip
  shift: [number, number]; // rpm from the start of a perfect shift
  notice: number; // s before they lift for wheelspin, and before they get back on the gas
  jumps: number; // share of runs with a red light
  burnout: number; // s
};

export const RIVALS: Record<RivalId, Rival> = {
  dale: { id: "dale", name: "Dale", level: "Rookie", purse: 200, paint: [0.012, 0.06, 0.3], reaction: [0.52, 0.16], launch: [-700, 600], shift: [-150, 650], notice: 0.55, jumps: 0.05, burnout: 1.4 },
  rosa: { id: "rosa", name: "Rosa", level: "Regular", purse: 400, paint: [0.62, 0.34, 0.012], reaction: [0.34, 0.1], launch: [-420, 380], shift: [100, 350], notice: 0.3, jumps: 0.03, burnout: 2.6 },
  viktor: { id: "viktor", name: "Viktor", level: "Pro", purse: 800, paint: [0.012, 0.012, 0.014], reaction: [0.19, 0.07], launch: [-210, 160], shift: [150, 130], notice: 0.18, jumps: 0.02, burnout: 3.8 },
};

const STEP = 1 / 120;

/**
 * Drives a car by the same pedals, wheel and lever as the player, so it can spin, bog and red-light too.
 * It warms its tires, stages, races and drives itself back.
 * Another player takes the same seat: see Player in online.ts.
 */
export class Driver {
  readonly run: Run;
  readonly gone = false;
  private readonly reaction: number;
  private readonly launch: number;
  private shiftAt: number;
  private spinning = 0;
  private gripping = 0;
  private spare = 0;
  private stage: "water" | "burnout" | "line" = "line";
  private burned = 0;
  hurried = false; // the other car is already waiting on the line

  constructor(
    readonly rival: Rival,
    car: Car,
    private readonly chance: () => number = Math.random,
    from: "line" | "water" = "line",
  ) {
    this.run = new Run(car, chance, 1, from);
    if (from === "water") {
      this.stage = "water";
      this.run.send("water");
    }
    this.reaction = chance() < rival.jumps ? -0.04 : this.around(rival.reaction);
    this.launch = car.drive.bite + this.around(rival.launch);
    this.shiftAt = this.nextShift();
  }

  get name() {
    return this.rival.name;
  }
  get paint() {
    return this.rival.paint;
  }
  /** Standing in the beams. */
  get staged() {
    return this.run.staged;
  }
  /** How far the car is shown from where it is; another player's can be a little behind. */
  readonly offset = { x: 0, z: 0, yaw: 0 };
  start() {
    if (!this.run.staged) this.run.park("line");
    this.run.act();
  }
  result(mine: Run) {
    return { ...outcome(mine, this.run), known: true };
  }

  private around([aim, spread]: [number, number]) {
    return aim + spread * (this.chance() + this.chance() - 1);
  }
  private nextShift() {
    const { shift, redline } = this.run.car.drive;
    return Math.min(redline - 20, shift + this.around(this.rival.shift));
  }

  advance(seconds: number) {
    this.spare += seconds;
    while (this.spare >= STEP) {
      this.spare -= STEP;
      this.drive();
      this.run.advance(STEP);
    }
  }

  private drive() {
    const { run, rival } = this;
    if (run.phase === "ready") this.warmUp();
    else if (run.phase === "countdown" || run.phase === "green") {
      run.gas = run.rpm < this.launch;
      if (run.treeTime >= COUNTDOWN + this.reaction) run.act();
    } else if (run.phase === "running") {
      run.pilot ??= new Pilot(downTrack(run.side));
      this.spinning = run.spinning ? this.spinning + STEP : 0;
      this.gripping = run.slip ? 0 : this.gripping + STEP;
      if (this.spinning > rival.notice) run.lift = true;
      else if (this.gripping > rival.notice / 2) run.lift = false;
      if (run.shiftReady && !run.spinning && run.rpm >= this.shiftAt) {
        run.act();
        this.shiftAt = this.nextShift();
      }
    } else if (run.phase === "finished") {
      run.gas = run.lift = false;
      run.pilot ??= this.home ? undefined : run.send("home");
      this.home = true;
    }
  }
  private home = false;

  /** Into the water, a burnout just past it, and up to the line. */
  private warmUp() {
    const { run, rival } = this;
    if (run.pilot) return;
    if (this.stage === "water") this.stage = "burnout";
    if (this.stage === "burnout") {
      run.gas = run.lift = true;
      if (run.spinning) this.burned += STEP;
      // Plenty of power pushes the car along even against its front brakes.
      if (this.burned < (this.hurried ? Math.min(1, rival.burnout) : rival.burnout) && run.toBeam > 3.5) return;
      run.gas = run.lift = false;
      this.stage = "line";
      run.send("line");
    } else if (!run.staged && Math.abs(run.vehicle.speed) < 0.1) run.park("line");
  }
}

/** When a car reached the finish on the clock both lanes share, or never. */
export const arrival = (run: { phase: Run["phase"]; reaction: number; elapsed: number; fault: unknown }) => (run.phase === "finished" && !run.fault ? COUNTDOWN + run.reaction + run.elapsed : Infinity);

/** Who was first over the line, and by how much once both are there. */
export function outcome(run: Run, foe: Run) {
  const [mine, theirs] = [arrival(run), arrival(foe)];
  return { won: mine < theirs, margin: Number.isFinite(mine) && Number.isFinite(theirs) ? Math.abs(mine - theirs) : undefined };
}
