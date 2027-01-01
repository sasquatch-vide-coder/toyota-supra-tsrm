import type { Car, CarId } from "../cars";
import { matches } from "../match";
import { collide } from "../physics/contact";
import { STEP } from "../physics/vehicle";
import type { Prize } from "../purse";
import { classFor, type Levels } from "../upgrades";
import { Ace, laneAt, laneOf, lanesOf, lapOf, paceOf, type Pace } from "./ace";
import type { Circuit } from "./circuit";
import { Drive } from "./drive";
import type { Other } from "./online";

// Racing on the circuit against computer drivers. They drive by the same physics, wheel and pedals as the
// player, look for a way past whoever holds them up and leave room for who is beside them.

export type Level = "rookie" | "regular" | "pro";
type Skill = {
  name: string;
  effort: number; // share of the tires' grip they use
  waver: number; // how unevenly they do it
  reaction: [least: number, more: number]; // s after the lights go out
  purse: number; // for a win over one of them, for each lap, $
};
export const LEVELS: Record<Level, Skill> = {
  rookie: { name: "Rookie", effort: 0.66, waver: 0.02, reaction: [0.35, 0.4], purse: 200 },
  regular: { name: "Regular", effort: 0.79, waver: 0.013, reaction: [0.25, 0.25], purse: 400 },
  pro: { name: "Pro", effort: 0.91, waver: 0.007, reaction: [0.16, 0.14], purse: 800 },
};
type Paint = [number, number, number];
const PEOPLE: { name: string; paint: Paint; more: number }[] = [
  { name: "Viktor", paint: [0.012, 0.012, 0.014], more: 0.035 },
  { name: "Rosa", paint: [0.62, 0.34, 0.012], more: 0.015 },
  { name: "Dale", paint: [0.012, 0.06, 0.3], more: 0 },
  { name: "June", paint: [0.02, 0.17, 0.07], more: -0.015 },
  { name: "Hank", paint: [0.7, 0.16, 0.02], more: -0.035 },
];

export type Rules = { rivals: number; laps: number; level: Level };
export const CHOICES = { rivals: [0, 1, 3, 5], laps: [1, 3, 5, 10], level: Object.keys(LEVELS) as Level[] };

/** Someone in the race, with a car and how fast they take the road in it. */
export type Entrant = { name: string; paint?: Paint; car: Car; lanes: readonly Pace[]; other?: Other };
/** A race between players: where this one starts, and how long the lights stay on, which is the same for both. */
export type Meeting = { place: number; dark: number };

const laps = new Map<string, number>();
const lapIn = (car: Car, circuit: Circuit) => {
  const key = car.id + car.specs[1] + car.drive.grip + JSON.stringify([car.kit ?? {}, car.tune ?? 0, circuit.wet]);
  if (!laps.has(key)) laps.set(key, lapOf(car, circuit, paceOf(car, circuit, 0.8)));
  return laps.get(key)!;
};

/** Who comes to race a car, the quickest first: in each Supra that can have about its power, and in one just like it. */
export function entrants(mine: Car, circuit: Circuit, { rivals, level }: Rules): Entrant[] {
  const time = lapIn(mine, circuit);
  // They come with what the player has for the corners; nobody laps on drag tires, or on slicks in the rain.
  const { tires = 0, suspension = 0, brakes = 0, diff = 0 } = mine.kit ?? {};
  const cars = matches(mine).map((car): Car => (car.id === mine.id ? car : { ...car, kit: { ...car.kit, tires: tires > 2 && !(circuit.wet && tires === 4) ? tires : 0, suspension, brakes, diff } }));
  const { effort } = LEVELS[level];
  // A few of them stand for the whole range.
  const people = rivals === 1 ? [PEOPLE[2]] : rivals === 3 ? [PEOPLE[0], PEOPLE[2], PEOPLE[4]] : PEOPLE.slice(0, rivals);
  return people.map(({ name, paint, more }, i) => {
    const car = cars[i % cars.length];
    // Who has the quicker car takes it a little easier.
    const even = 2.2 * (lapIn(car, circuit) / time - 1);
    return { name, paint, car, lanes: lanesOf(car, circuit, Math.min(0.95, effort + more + even)) };
  });
}

/** What each of the first places pays. In a small field only the first few count. */
export function purses(levels: Levels, id: CarId, { rivals, laps, level }: Rules) {
  const whole = LEVELS[level].purse * classFor(id, levels).pays * laps * (0.8 + 0.2 * rivals);
  return [1, ...(rivals >= 3 ? [0.5] : []), ...(rivals >= 5 ? [0.25] : [])].map((share) => Math.round((whole * share) / 10) * 10);
}

const LONG = 4.6; // m, a car
const BESIDE = 2.25; // m between the middles of two cars side by side
const MARK = 20; // m between the places where everybody's time is kept
const LOOKS = 21; // lanes to choose from

/** One of the cars in the race, and how it is getting on. */
export class Racer {
  readonly ace: Ace;
  progress: number; // m from the start line, over all the laps
  readonly times: number[] = []; // s into the race at each mark
  readonly laps: number[] = [];
  finished?: number; // s
  goal = 0; // the lane it is after
  reaction = 0;
  private idle = 0;
  private limping = 0;
  private mood = 1;
  private nextMood = 0;

  constructor(
    readonly entrant: Entrant,
    readonly drive: Drive,
    readonly place: number, // on the grid
    readonly self = false, // driven by the player
  ) {
    this.ace = new Ace(drive, entrant.lanes);
    drive.grid(place);
    drive.held = true;
    this.progress = drive.along - drive.circuit.total;
    this.ace.lane = this.goal = laneOf(drive.circuit, this.station, drive.off);
  }
  get name() {
    return this.entrant.name;
  }
  get station() {
    return this.drive.along / this.drive.circuit.step;
  }
  get lap() {
    return this.laps.length + 1;
  }

  /** Looks round, and chooses a lane and a speed. */
  look(others: readonly Racer[], dt: number, waver: number, random: () => number, clock: number) {
    const { ace, drive } = this;
    const { circuit, vehicle } = drive;
    const { total, step, n } = circuit;
    const { station } = this;
    const v = Math.max(0, vehicle.speed);
    if (clock > this.nextMood) {
      this.nextMood = clock + 3 + 5 * random();
      this.mood = 1 + waver * (random() * 2 - 1);
    }
    // Once it is over they roll on slowly.
    ace.zest += ((this.finished === undefined ? this.mood : 0.82) - ace.zest) * Math.min(1, dt);
    const near = others.flatMap((other) => {
      if (other === this) return [];
      let gap = other.drive.along - drive.along;
      gap -= Math.round(gap / total) * total;
      if (gap < -16 || gap > 70) return [];
      const there = station + gap / step;
      return { gap, off: other.drive.off, v: Math.max(0, other.drive.vehicle.speed), there, lane: laneOf(circuit, there, other.drive.off) };
    });
    const ideal = Math.min(ace.speedAt(Math.floor(station) % n), v + 2);
    const held = ace.cap < ideal + 0.5;

    let best = this.goal, least = Infinity;
    const ahead = [0.4, 1.1, 1.8, 2.5].map((t) => Math.floor(station + (Math.max(8, v) * t) / step) % n);
    for (let k = 0; k < LOOKS; k++) {
      const lane = (2 * k) / (LOOKS - 1) - 1;
      // What it costs to go round there: a longer way through the bends, and the way over.
      let slow = 0;
      for (const i of ahead) slow += Math.max(0, 1 - ace.speedAt(i, lane) / ace.speedAt(i, 0)) / ahead.length;
      let cost = 5 * slow + 0.1 * Math.abs(lane) + 0.16 * Math.abs(lane - ace.lane) - (Math.abs(lane - this.goal) < 0.06 ? 0.06 : 0);
      for (const { gap, off, v: theirs, there, lane: in_ } of near) {
        const where = laneAt(circuit, there, lane);
        const later = there + 26 / step;
        const apart = Math.min(Math.abs(where - off), Math.abs(laneAt(circuit, later, lane) - laneAt(circuit, later, in_)));
        const clash = Math.max(0, Math.min(1, (BESIDE + 0.35 - apart) / 0.9));
        if (gap > LONG + 1.5) {
          const closing = ideal - theirs + (held ? 1.5 : 0);
          if (closing > -1) cost += clash * (0.12 + (7 * Math.max(0, closing)) / Math.max(12, v)) * (1 - gap / 75);
        } else if (gap > -LONG - 1.5) {
          // Beside it: stay on this side, and leave them room.
          const across = (drive.off - off) * (laneAt(circuit, station, lane) - off) < 0;
          cost += 6 * clash + (across ? 12 : 0);
        } else if (theirs > v - 1) cost += clash * Math.abs(lane - ace.lane) * 1.6; // no cutting in
      }
      if (cost < least) [best, least] = [lane, cost];
    }
    this.goal = best;

    // Not into the back of who is in front, whether they are in this lane or it is only on the way over.
    let cap = Infinity;
    for (const { gap, off, v: theirs, there, lane: in_ } of near) {
      if (gap < 1.5) continue;
      const later = there + 14 / step;
      const apart = Math.min(Math.abs(drive.off - off), Math.abs(laneAt(circuit, there, ace.lane) - off), gap > 9 ? Infinity : Math.abs(laneAt(circuit, later, ace.lane) - laneAt(circuit, later, in_)));
      if (apart > BESIDE - 0.3) continue;
      const room = gap - LONG - 0.9 - 0.04 * v;
      cap = Math.min(cap, room > 0 ? Math.sqrt(theirs * theirs + 9 * room) : Math.max(0, theirs - 1.5));
    }
    ace.cap = cap;
    // Over to the other lane, no faster than a car can go sideways.
    const width = Math.max(1.2, Math.abs(laneAt(circuit, station, 1) - laneAt(circuit, station, -1)) / 2);
    const most = ((0.4 + Math.min(2.3, v * 0.09)) / width) * dt;
    ace.lane += Math.max(-most, Math.min(most, this.goal - ace.lane));
  }

  /** Whether it has got nowhere for so long that it needs to be put back on the road. */
  lost(dt: number) {
    const { drive } = this;
    if (drive.mending) return false;
    // Nobody gets far in a wreck: they have it fixed once it has come to rest, or soon after.
    this.limping = drive.vehicle.damage?.crippled ? this.limping + dt * (drive.speed < 6 ? 2 : 1) : 0;
    if (this.limping > 5) {
      this.limping = 0;
      return true;
    }
    this.idle = drive.vehicle.speed < 3 || drive.wrong > 0 ? this.idle + dt : 0;
    if (this.idle < 3.5 && drive.stuck < 2) return false;
    this.idle = 0;
    return true;
  }
}

export type Phase = "grid" | "lights" | "racing" | "over";
export type Result = { place: number; time: number; pay: Prize };

/** A race of so many laps from a standing start. */
export class Race {
  phase: Phase = "grid";
  clock = 0; // s since the lights began, then since they went out
  ready = false; // everybody's car is there
  cut = 0; // s left to say that the player was put back for cutting across
  result?: Result;
  readonly me: Racer;
  readonly racers: Racer[]; // in the order of the grid
  private readonly dark: number; // s until the lights go out
  private tick = 0;
  private spare = 0;

  constructor(
    readonly player: Drive,
    self: readonly Pace[],
    rivals: readonly Entrant[],
    readonly rules: Rules,
    private readonly purse: readonly number[],
    private readonly random: () => number = Math.random,
    private readonly meeting?: Meeting,
  ) {
    const { circuit } = player;
    const mine = meeting?.place ?? rivals.length;
    this.racers = rivals.map((entrant, i) => new Racer(entrant, entrant.other?.drive ?? new Drive(entrant.car, circuit), i < mine ? i : i + 1));
    this.me = new Racer({ name: "You", car: player.car, lanes: self }, player, mine, true);
    this.racers.splice(mine, 0, this.me);
    this.dark = meeting?.dark ?? 3 + 0.5 + 1.2 * random();
    const [least, more] = LEVELS[rules.level].reaction;
    for (const racer of this.racers) racer.reaction = least + more * random();
    player.light = -1;
  }
  get rivals() {
    return this.racers.filter((racer) => !racer.self);
  }

  /** Between players: s since both were told to start. */
  get since() {
    return this.phase === "grid" ? 0 : this.phase === "lights" ? this.clock : this.clock + this.dark;
  }
  /** Sets off the lights. */
  go() {
    if (this.phase !== "grid") return;
    this.phase = "lights";
    this.clock = 0;
    for (const { drive } of this.racers) drive.phase = "countdown";
  }

  /** The first in front. */
  get order() {
    return [...this.racers].sort((a, b) => (a.finished ?? Infinity) - (b.finished ?? Infinity) || b.progress - a.progress);
  }
  /** How far one is behind another where both have been, s. */
  behind(racer: Racer, first: Racer) {
    if (racer.finished !== undefined && first.finished !== undefined) return racer.finished - first.finished;
    const i = Math.min(racer.times.length, first.times.length) - 1;
    return i < 0 ? undefined : racer.times[i] - first.times[i];
  }

  /** Back on the road, where nobody stands or comes by. */
  rescue(racer: Racer) {
    const { drive } = racer;
    const { circuit } = drive;
    const free = (along: number, off: number) => {
      const { x, z } = circuit.place(along, off);
      return this.racers.every(({ drive: other }) => other === drive || Math.hypot(other.vehicle.x - x, other.vehicle.z - z) > 6.5);
    };
    for (let back = 0; back < 60; back += 5)
      for (const off of [0, 2.7, -2.7])
        if (free(drive.along - back, off)) {
          drive.rescue(drive.along - back, off, this.phase === "racing");
          racer.ace.lane = racer.goal = laneOf(circuit, racer.station, drive.off);
          return;
        }
  }

  advance(seconds: number) {
    const { player } = this;
    if (!this.meeting && this.ready && player.gas > 0.05) this.go();
    while (seconds > 1e-9) {
      const dt = Math.min(seconds, STEP);
      this.step(dt);
      seconds -= dt;
    }
  }

  private step(dt: number) {
    const { racers } = this;
    if (this.phase === "lights" && this.clock >= this.dark) {
      this.phase = "racing";
      this.clock -= this.dark;
      this.player.light = 3;
      for (const { drive } of racers) {
        drive.held = false;
        drive.phase = "running";
      }
    } else if (this.phase === "lights") this.player.light = Math.min(2, Math.floor(this.clock));
    if (this.phase !== "grid") this.clock += dt;
    this.cut = Math.max(0, this.cut - dt);
    this.spare += dt;
    if (this.spare >= 1 / 120 - 1e-9) {
      this.think(this.spare);
      this.spare = 0;
    }
    for (const { drive, entrant: { other } } of racers) if (!other || other.step(this.phase === "grid" ? 0 : dt)) drive.step(dt);
    if (this.phase === "grid" || this.phase === "lights") return;
    for (let i = 0; i < racers.length; i++)
      for (let j = i + 1; j < racers.length; j++) {
        const [a, b] = [racers[i].drive, racers[j].drive];
        if (Math.abs(a.vehicle.x - b.vehicle.x) > 6 || Math.abs(a.vehicle.z - b.vehicle.z) > 6) continue;
        const hit = collide(a.vehicle, b.vehicle);
        a.knock = Math.max(a.knock, hit);
        b.knock = Math.max(b.knock, hit);
      }
    for (const racer of racers) this.follow(racer);
    // Who was first is only certain once the other has told of that moment, too.
    const { finished } = this.me;
    if (finished !== undefined && !this.result && racers.every(({ entrant: { other }, finished: theirs }) => !other || theirs !== undefined || other.known(finished + this.dark))) this.finish();
  }

  /** What the drivers do with their hands and feet. */
  private think(dt: number) {
    const { racers, phase, clock, random } = this;
    const { waver } = LEVELS[this.rules.level];
    const looking = this.tick++ % 6 === 0;
    for (const [i, racer] of racers.entries()) {
      const { drive, ace } = racer;
      if (racer.entrant.other || (racer.self && racer.finished === undefined)) continue;
      if (phase === "grid" || phase === "lights") drive.gas = phase === "lights" && drive.rpm < 3000 + 220 * i ? 1 : 0;
      else if (clock < racer.reaction && !racer.self) drive.gas = 0.3;
      else {
        if (looking) racer.look(racers, 6 * dt, waver, random, clock);
        ace.act();
        if (looking && racer.lost(6 * dt)) this.rescue(racer);
      }
    }
    if (looking && phase !== "grid") this.shelter();
  }

  /** In the hole that a car makes in the air, the next one has less of it to push. */
  private shelter() {
    for (const { drive: { vehicle } } of this.racers) {
      vehicle.shelter = 0;
      for (const { drive: { vehicle: other } } of this.racers) {
        if (other === vehicle || other.speed < 15) continue;
        const [dx, dz] = [other.x - vehicle.x, other.z - vehicle.z];
        const ahead = -(dx * vehicle.back[0] + dz * vehicle.back[2]), aside = Math.abs(dx * vehicle.right[0] + dz * vehicle.right[2]);
        if (ahead < 3 || ahead > 32) continue;
        vehicle.shelter = Math.max(vehicle.shelter, 0.34 * (1 - Math.max(0, ahead - 6) / 26) * Math.max(0, 1 - aside / 2));
      }
    }
  }

  /** How far a car has come, and what time it was at each mark and line. */
  private follow(racer: Racer) {
    const { drive, times } = racer;
    const { total } = drive.circuit;
    let moved = drive.along - (((racer.progress % total) + total) % total);
    moved -= Math.round(moved / total) * total;
    const { other } = racer.entrant;
    if (other?.last) {
      // They keep their own time.
      racer.laps.splice(0, racer.laps.length, ...other.last.laps);
      racer.finished = other.last.finished || undefined;
    }
    if (Math.abs(moved) > 60 && !other) {
      // Across the country to another part of the lap: back to where it left the road.
      drive.along = ((racer.progress % total) + total) % total;
      this.rescue(racer);
      if (racer.self) this.cut = 3.5;
      return;
    }
    racer.progress += moved;
    if (racer.finished !== undefined) return;
    while (racer.progress >= times.length * MARK) times.push(this.clock);
    if (!other && racer.progress >= racer.lap * total) {
      racer.laps.push(this.clock - racer.laps.reduce((sum, time) => sum + time, 0));
      if (racer.laps.length === this.rules.laps) {
        racer.finished = this.clock;
      }
    }
  }

  private finish() {
    const { me, purse, racers } = this;
    const place = this.order.indexOf(me) + 1;
    const quickest = Math.min(...me.laps) <= Math.min(...racers.flatMap((racer) => racer.laps));
    const won = purse[place - 1] ?? 0;
    const lines = ([[place === 1 ? "Win" : place === 2 ? "Second place" : "Third place", won], ["Fastest lap", quickest && won ? Math.round(purse[0] / 100) * 10 : 0]] as Prize["lines"]).filter(([, amount]) => amount > 0);
    this.result = { place, time: me.finished!, pay: { lines, total: lines.reduce((sum, [, amount]) => sum + amount, 0) } };
    this.phase = "over";
    // The car goes on by itself, at an easy pace.
    me.ace.lane = me.goal = laneOf(this.player.circuit, me.station, this.player.off);
    this.player.manual = false;
  }
}
