import type { Car } from "../cars";
import { TENDER, type Setup } from "./vehicle";

const G = 9.81;
const FRONT = 0.53; // share of the weight on the front wheels
const HEIGHT = 0.5; // of the center of mass, m

/** How a Supra with these parts on it rides, grips and pulls. */
export function setupOf(car: Car): Setup {
  const { drive, axles, hub, kit = {} } = car;
  const { mass, grip, tire: radius } = drive;
  const { tires = 0, suspension = 0 } = kit;
  const base = axles[1] - axles[0];
  const center = { height: suspension ? HEIGHT - 0.02 : HEIGHT, z: (0.5 - FRONT) * base };
  // The most the rear tires push, once the push itself has moved weight onto them.
  const hold = (push: number) => {
    const still = mass * G * (1 - FRONT);
    const load = still + ((push - drive.rolling) * center.height) / base;
    return (1.03 * push) / load / (1 - TENDER * (load / still - 1));
  };
  const best = hold(grip);
  // The front ones stay what they were, but for the narrow runners that go with slicks.
  const street = Math.min(1.02, Math.max(0.92, best));
  const corner = [(mass * FRONT) / 2, (mass * (1 - FRONT)) / 2];
  const firm = suspension ? 1.35 : 1;
  const springs = [1.55, 1.7].map((beat, i) => corner[i] * (2 * Math.PI * beat) ** 2 * firm) as [number, number];
  return {
    mass,
    inertia: [mass * 1.35, mass * 1.55, mass * 0.3],
    center,
    axles,
    track: hub[0] * 2,
    radius,
    size: [1.74, -2.28, 2.28],
    tires: [
      { grip: tires === 2 ? 0.86 : street, slip: [0.1, 0.13], warmth: 0.05 },
      { grip: best, slip: [[0.1, 0.12, 0.15][tires], [0.13, 0.13, 0.11][tires]], warmth: [0.045, 0.075, 0.1][tires] },
    ],
    springs,
    damping: springs.map((k, i) => 2 * 0.42 * Math.sqrt(k * corner[i])) as [number, number],
    bars: [springs[0] * 0.55, springs[1] * 0.35],
    brakes: [mass * 2.6, mass * 1.3],
    stopping: 1.6, // a run ends sooner than real brakes would have it
    lock: 0.6,
    drag: drive.drag,
    rolling: drive.rolling,
    engine: { torque: drive.torque, redline: drive.redline, idle: 850, lag: drive.lag, spool: drive.spool ?? 1, inertia: 0.1, braking: 38 },
    gears: { ratios: drive.ratios, final: drive.final, through: 0.91, shift: 0.24 },
  };
}
