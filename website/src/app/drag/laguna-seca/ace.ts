import type { Car } from "../cars";
import { torqueAt } from "../engine";
import { circuitOf } from "../physics/setup";
import { WET, type Rubber } from "../physics/tire";
import type { Circuit } from "./circuit";
import type { Drive } from "./drive";

const G = 9.81;
const ROOM = 1.35; // m from the middle of a car to the edge line that it keeps to at least

const known = new WeakMap<Circuit, Record<"line" | "left" | "right", Float64Array>>();
/** The fast line, and the furthest a car can keep to either side of the road, m left of its middle. */
function waysOf(circuit: Circuit) {
  let ways = known.get(circuit);
  if (!ways) {
    const { n, line, left, right } = circuit;
    // The edges as they were surveyed waver more than anyone would drive.
    const even = (row: Float64Array) => row.map((_, i) => {
      let sum = 0;
      for (let k = -6; k <= 6; k++) sum += row[(i + k + n) % n];
      return sum / 13;
    });
    ways = { line, left: even(left).map((v) => v - ROOM), right: even(right).map((v) => ROOM - v) };
    known.set(circuit, ways);
  }
  return ways;
}
/** Where a lane runs, m left of the middle of the road: 0 is the fast line, 1 the left edge and -1 the right one. */
export function laneAt(circuit: Circuit, station: number, lane: number) {
  const { line, left, right } = waysOf(circuit);
  const i = ((Math.round(station) % circuit.n) + circuit.n) % circuit.n;
  return line[i] + ((lane > 0 ? left : right)[i] - line[i]) * Math.abs(lane);
}
/** Which lane a car is in that is so far left of the middle. */
export function laneOf(circuit: Circuit, station: number, off: number) {
  const { line, left, right } = waysOf(circuit);
  const i = ((Math.round(station) % circuit.n) + circuit.n) % circuit.n;
  const out = off - line[i];
  return Math.max(-1.3, Math.min(1.3, out > 0 ? out / Math.max(0.6, left[i] - line[i]) : -out / Math.min(-0.6, right[i] - line[i])));
}

/** Share of its grip a tire keeps on the circuit as it is today. Rain also keeps it cold. */
const inRain = ({ rain = WET, warmth }: Rubber, { wet }: Circuit) => (wet ? (1 - rain) * (1 - 0.6 * warmth) : 1);

/** How fast a car can take every part of the fast line, or of a lane beside it, and where that runs. */
export function paceOf(car: Car, circuit: Circuit, effort = 0.95, lane = 0) {
  const { n, step, x, z, tx, tz, height } = circuit;
  const line = Array.from({ length: n }, (_, i) => laneAt(circuit, i, lane));
  const { tires: [rubber], mass, drag } = circuitOf(car);
  const at = (i: number) => (i + n) % n;
  const points = Array.from({ length: n }, (_, i): [number, number] => [x[i] + tz[i] * line[i], z[i] - tx[i] * line[i]]);
  const high = points.map(([px, pz]) => height(px, pz));
  const REACH = 4;
  const round = points.map((p, i) => {
    const [a, b] = [points[at(i - REACH)], points[at(i + REACH)]];
    const [ux, uz, wx, wz] = [p[0] - a[0], p[1] - a[1], b[0] - p[0], b[1] - p[1]];
    const [u, w] = [Math.hypot(ux, uz), Math.hypot(wx, wz)];
    // To the left counts as positive.
    const bend = Math.atan2(uz * wx - ux * wz, ux * wx + uz * wz) / ((u + w) / 2);
    const [dx, dz] = [(b[0] - a[0]) / (u + w), (b[1] - a[1]) / (u + w)];
    const [lx, lz] = [dz, -dx];
    const bank = (height(p[0] - lx * 1.5, p[1] - lz * 1.5) - height(p[0] + lx * 1.5, p[1] + lz * 1.5)) / 3; // higher on the right helps to the left
    return { bend, bank, climb: (high[at(i + REACH)] - high[at(i - REACH)]) / (u + w), crest: (high[at(i + 6)] + high[at(i - 6)] - 2 * high[i]) / (6 * step) ** 2 };
  });
  const grip = rubber.grip * inRain(rubber, circuit);
  const across = grip * (rubber.side ?? 1) * effort * 0.93, // the tires inside a corner carry less than their share
    along = grip * effort * 0.86;
  const most = round.map(({ bend, bank, crest }) => {
    const k = Math.abs(bend);
    const room = k - across * crest;
    return room > 1e-5 ? Math.min(90, Math.sqrt((G * (across + bank * Math.sign(bend))) / room)) : 90;
  });
  const speed = [...most];
  for (let pass = 0; pass < 2; pass++)
    for (let i = n - 1; i >= 0; i--) {
      const v = speed[at(i + 1)], { bend, climb, crest } = round[i];
      const press = G + Math.min(4, v * v * crest);
      const used = Math.min(0.98, (v * v * Math.abs(bend)) / (across * press));
      const slow = along * press * Math.sqrt(1 - used * used) + (drag * v * v) / mass + G * climb;
      speed[i] = Math.min(speed[i], Math.sqrt(v * v + 2 * slow * step));
    }
  return { points, speed, most, round };
}
export type Pace = ReturnType<typeof paceOf>;

const LANES = [-1, -0.5, 0, 0.5, 1];
/** The same for five lanes from the right edge to the left one. */
export const lanesOf = (car: Car, circuit: Circuit, effort: number) => LANES.map((lane) => paceOf(car, circuit, effort, lane));

/** About how long a flying lap takes at that pace, with the power the car has, s. */
export function lapOf(car: Car, circuit: Circuit, { speed, round }: Pace) {
  const { mass, drag, rolling, radius, tires: [, rear], engine, gears } = circuitOf(car);
  let v = 30, time = 0;
  // The first time round only finds the speed at the line.
  for (let i = 0; i < 2 * circuit.n; i++) {
    const { climb } = round[i % circuit.n];
    let pull = 0;
    for (const ratio of gears.ratios) {
      const rpm = (v / radius) * ratio * gears.final * (30 / Math.PI);
      if (rpm < engine.redline) pull = Math.max(pull, (torqueAt(engine.torque, rpm) * ratio * gears.final * gears.through) / radius);
    }
    const push = (Math.min(pull, 0.52 * mass * G * rear.grip * inRain(rear, circuit)) - drag * v * v - rolling) / mass - G * climb;
    v = Math.min(speed[i % circuit.n], Math.sqrt(Math.max(25, v * v + 2 * push * circuit.step)));
    if (i >= circuit.n) time += circuit.step / v;
  }
  return time;
}

/** Drives a car round the fast line, as well as it can be done, or round any lane beside it. */
export class Ace {
  lane = 0; // from -1, the right edge, to 1, the left one
  zest = 1; // times the speed it would go at
  cap = Infinity; // m/s, no faster than this because of who is in the way
  private readonly lanes: readonly Pace[];

  constructor(
    readonly drive: Drive,
    pace: Pace | readonly Pace[],
  ) {
    this.lanes = "points" in pace ? [pace] : pace;
  }

  /** The two paces on either side of a lane, and how far it is from the first to the second. */
  private between(lane: number): [Pace, Pace, number] {
    const { lanes } = this;
    const at = ((Math.max(-1, Math.min(1, lane)) + 1) / 2) * (lanes.length - 1), i = Math.min(Math.floor(at), Math.max(0, lanes.length - 2));
    return [lanes[i], lanes[Math.min(i + 1, lanes.length - 1)], at - i];
  }
  /** How fast it would take a piece of the road in some lane, m/s. */
  speedAt(station: number, lane = this.lane) {
    const [a, b, t] = this.between(lane);
    const i = station % this.drive.circuit.n;
    return (a.speed[i] + (b.speed[i] - a.speed[i]) * t) * this.zest;
  }

  act() {
    const { drive } = this;
    const { vehicle, circuit } = drive;
    const { n, step } = circuit;
    const [one, two, share] = this.between(this.lane);
    const v = Math.max(0, vehicle.speed);
    const here = drive.along / step;
    const mix = (a: number, b: number) => a + (b - a) * share;
    const spot = (s: number) => {
      const i = Math.floor(s), t = s - i;
      const [[ax, az], [bx, bz]] = [one, two].map(({ points }) => {
        const [a, b] = [points[i % n], points[(i + 1) % n]];
        return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
      });
      return [mix(ax, bx), mix(az, bz)];
    };
    const { setup } = vehicle;
    // How far off the line the car is, and how far it points away from where the line goes.
    const [px, pz] = spot(here), [qx, qz] = spot(here + 1.5), long = Math.hypot(qx - px, qz - pz);
    const [fx, fz] = [(qx - px) / long, (qz - pz) / long];
    const wide = (vehicle.x - px) * fz - (vehicle.z - pz) * fx; // to the left of it
    const head = Math.atan2(-fx, -fz) - vehicle.yaw, turn = Math.atan2(Math.sin(head), Math.cos(head));
    const travel = Math.atan2(-vehicle.sideways, v + 1); // which way it goes, from which way it points
    const bends = (ahead: number) => {
      const i = Math.floor(here + (v * ahead) / step + 0.5) % n;
      return mix(one.round[i].bend, two.round[i].bend);
    };
    const bend = (bends(0.08) + bends(0.16) + bends(0.24)) / 3;
    const base = setup.axles[1] - setup.axles[0];
    // The bend itself, some more as the front tires slip, and what brings it back to the line.
    const grip = setup.tires[0].grip * (setup.tires[0].side ?? 1) * inRain(setup.tires[0], circuit);
    const lean = Math.min(1, (v * v * Math.abs(bend)) / (G * grip));
    const steer = base * bend + Math.sign(bend) * 0.03 * lean ** 3 + 0.9 * (turn + travel * -1) - (0.55 * wide) / (3 + 0.45 * v) + 0.05 * (bend * v - vehicle.turning[1]) + travel;
    drive.angle = Math.max(-0.5, Math.min(0.5, steer));
    // What it should be doing a moment from now, when the pedals have moved.
    const soon = Math.floor(here + (v * 0.2) / step) % n;
    const free = this.speedAt(soon), off = Math.min(free, this.cap) - v;
    const next = this.cap < free ? 0 : this.speedAt(soon + 2) - free;
    drive.brake = off < 0 ? Math.min(1, -off * 0.6 + (next < -0.05 ? 0.4 : 0)) : 0;
    // Running wide, it waits with the gas.
    const out = -wide * Math.sign(bend);
    const patience = Math.max(0.15, 1 - Math.max(0, out - 0.5) * lean * 1.2);
    drive.gas = off > 0 ? Math.min(patience, 0.25 + off * (Math.abs(bend) > 0.012 ? 0.35 : 0.8)) : 0;
  }
}
