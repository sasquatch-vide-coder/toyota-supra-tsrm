import type { Car } from "../cars";
import { circuitOf } from "../physics/setup";
import type { Circuit } from "./circuit";
import type { Drive } from "./drive";

const G = 9.81;

/** How fast a car can take every part of the fast line, and where that line runs. */
export function paceOf(car: Car, circuit: Circuit, effort = 0.95) {
  const { n, step, x, z, tx, tz, line, height } = circuit;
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
  const across = rubber.grip * (rubber.side ?? 1) * effort * 0.93, // the tires inside a corner carry less than their share
    along = rubber.grip * effort * 0.86;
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

/** Drives a car round the fast line, as well as it can be done. */
export class Ace {
  constructor(
    readonly drive: Drive,
    readonly pace: Pace,
  ) {}

  act() {
    const { drive, pace } = this;
    const { vehicle, circuit } = drive;
    const { n, step } = circuit;
    const { points, speed, round } = pace;
    const v = Math.max(0, vehicle.speed);
    const here = drive.along / step;
    const spot = (s: number) => {
      const i = Math.floor(s), t = s - i, [a, b] = [points[i % n], points[(i + 1) % n]];
      return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
    };
    const { setup, controls } = vehicle;
    // How far off the line the car is, and how far it points away from where the line goes.
    const [px, pz] = spot(here), [qx, qz] = spot(here + 1.5), long = Math.hypot(qx - px, qz - pz);
    const [fx, fz] = [(qx - px) / long, (qz - pz) / long];
    const wide = (vehicle.x - px) * fz - (vehicle.z - pz) * fx; // to the left of it
    const head = Math.atan2(-fx, -fz) - vehicle.yaw, turn = Math.atan2(Math.sin(head), Math.cos(head));
    const travel = Math.atan2(-vehicle.sideways, v + 1); // which way it goes, from which way it points
    const bends = (ahead: number) => round[Math.floor(here + (v * ahead) / step + 0.5) % n].bend;
    const bend = (bends(0.08) + bends(0.16) + bends(0.24)) / 3;
    const base = setup.axles[1] - setup.axles[0];
    // The bend itself, some more as the front tires slip, and what brings it back to the line.
    const grip = setup.tires[0].grip * (setup.tires[0].side ?? 1);
    const lean = Math.min(1, (v * v * Math.abs(bend)) / (G * grip));
    const steer = base * bend + Math.sign(bend) * 0.03 * lean ** 3 + 0.9 * (turn + travel * -1) - (0.55 * wide) / (3 + 0.45 * v) + 0.05 * (bend * v - vehicle.turning[1]) + travel;
    drive.angle = Math.max(-0.5, Math.min(0.5, steer));
    void controls;
    // What it should be doing a moment from now, when the pedals have moved.
    const soon = Math.floor(here + (v * 0.2) / step) % n;
    const wanted = speed[soon], off = wanted - v;
    const next = speed[(soon + 2) % n] - speed[soon];
    drive.brake = off < 0 ? Math.min(1, -off * 0.6 + (next < -0.05 ? 0.4 : 0)) : 0;
    // Running wide, it waits with the gas.
    const out = -wide * Math.sign(bend);
    const patience = Math.max(0.15, 1 - Math.max(0, out - 0.5) * lean * 1.2);
    drive.gas = off > 0 ? Math.min(patience, 0.25 + off * (Math.abs(bend) > 0.012 ? 0.35 : 0.8)) : 0;
  }
}
