import type { Car } from "../cars";
import type { Circuit } from "./circuit";
import { Drive, TRACED, type Lap } from "./drive";

/** A lap as it was driven: m north and east, the heading and the wheel, at every tenth of a second. */
export type Trace = Pick<Lap, "time"> & { path: readonly number[] };

const SCALE = [100, 100, 1000, 100]; // centimetres, milliradians and hundredths of the wheel
/** The places of a lap as whole numbers, which take few letters. */
export const packed = ({ path }: Trace) => path.map((v, i) => Math.round(v * SCALE[i % 4]));
/** The lap in few enough letters to be kept in the browser. */
export const written = (lap: Trace) => JSON.stringify({ time: lap.time, path: packed(lap) });
export function read(saved: string | null | undefined): Trace | undefined {
  try {
    const { time, path } = JSON.parse(saved ?? "");
    if (time > 30 && Array.isArray(path) && path.length % 4 === 0 && Math.abs(path.length / 4 - time / TRACED) < 3 && path.every(Number.isFinite)) return { time, path: path.map((v, i) => v / SCALE[i % 4]) };
  } catch {
    /* None yet. */
  }
}

/** A lap driven once more beside the player, their own best or somebody else's. Nothing can touch it. */
export class Ghost {
  readonly drive: Drive;
  private before = 0;

  constructor(
    car: Car,
    circuit: Circuit,
    readonly lap: Trace,
  ) {
    // A hood of another material would be all one sees of it, so that stays at home.
    this.drive = new Drive({ ...car, kit: { ...car.kit, weight: 0 } }, circuit);
    this.drive.phase = "running";
  }

  /** Puts it where it was so many seconds into the lap. Tells whether it was still on its way. */
  at(time: number) {
    const { lap: { path, time: whole }, drive } = this;
    const count = path.length / 4;
    if (time < 0 || time > whole) return false;
    const k = Math.min(count - 2, Math.floor(time / TRACED)), t = Math.min(1.5, time / TRACED - k);
    // Past either end it goes on as it was.
    const sample = (i: number, what: number): number =>
      i < 0 ? 2 * path[what] - path[4 + what] : i < count ? path[i * 4 + what] : 2 * path[(count - 1) * 4 + what] - path[(count - 2) * 4 + what];
    // A curve through the places on either side, and how fast it goes along that.
    const [x, z, yaw] = [0, 1, 2].map((what) => {
      const [a, b, c, d] = [-1, 0, 1, 2].map((i) => sample(k + i, what));
      const [p, q, r] = [(c - a) / 2, a - 2.5 * b + 2 * c - d / 2, (d - a) / 2 + 1.5 * (b - c)];
      return { at: b + t * (p + t * (q + t * r)), rate: (p + t * (2 * q + 3 * t * r)) / TRACED };
    });
    const { vehicle, circuit } = drive;
    const [sin, cos] = [Math.sin(yaw.at), Math.cos(yaw.at)];
    const speed = -(x.rate * sin + z.rate * cos);
    vehicle.place(x.at, z.at, yaw.at, speed);
    vehicle.controls.steer = sample(k, 3) + (sample(k + 1, 3) - sample(k, 3)) * Math.min(1, t);
    const { axles, track, radius } = vehicle.setup;
    const rolled = (speed * (time - this.before)) / radius;
    this.before = time;
    vehicle.wheels.forEach((wheel, i) => {
      const [side, back] = [((i % 2 ? 1 : -1) * track) / 2, axles[i < 2 ? 0 : 1]];
      circuit.ground(x.at + cos * side + sin * back, z.at - sin * side + cos * back, wheel.ground);
      wheel.squash = 0.01; // it stands on all four
      if (Math.abs(rolled) < 20) wheel.angle = (wheel.angle + rolled) % (2 * Math.PI);
    });
    return true;
  }
}
