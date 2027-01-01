import type { Car } from "../cars";
import { pressed, STANDARD } from "../tune";
import { TENDER, type Setup } from "./vehicle";

const G = 9.81;
const FRONT = 0.53; // share of the weight on the front wheels
const HEIGHT = 0.5; // of the center of mass, m

// What each car's own tires hold in a corner and under braking, times their load. Magazines of the day measured
// about 0.80, 0.86 and 0.95 g on the skidpad, and stops from 70 mph in 190, 172 and 151 ft.
const CORNERING = { mk2: [0.9, 0.92], mk3: [0.97, 0.99], mk4: [1.06, 1.12] };
// Times that, for each set of tires: in corners, under braking, and how far they slip sideways at their best.
// Drag tires squirm on their soft sides, and the ones that go on the front with the slicks are thin.
// The less tread there is to let water out, the more grip it takes: `rain` is the share that goes.
const RUBBER = [
  { front: [1, 1], rear: [1, 1], slip: 0.14, warmth: 0.05, wears: 1, rain: 0.25 },
  { front: [0.98, 1], rear: [0.96, 1.05], slip: 0.15, warmth: 0.07, wears: 1.7, rain: 0.34 },
  { front: [0.8, 0.84], rear: [0.9, 1.1], slip: 0.16, warmth: 0.1, wears: 2.6, rain: 0.52 },
  { front: [1.11, 1.11], rear: [1.11, 1.11], slip: 0.12, warmth: 0.08, wears: 1.25, rain: 0.34 },
  { front: [1.22, 1.22], rear: [1.22, 1.22], slip: 0.11, warmth: 0.11, wears: 1.6, rain: 0.52 },
];
// What the brakes do: times the factory's torque, heat the discs take (J/°C), how fast they cool, and where they start to fade.
const BRAKES = [
  { bite: 1, heat: 4300, cool: 1, fade: 430 },
  { bite: 1.2, heat: 6200, cool: 1.35, fade: 560 },
  { bite: 1.38, heat: 7000, cool: 1.9, fade: 720 },
];

/** The same car set up for a circuit: brakes as they are, and tires that go round corners too. */
export function circuitOf(car: Car): Setup {
  const setup = setupOf(car);
  const { mass, radius } = setup;
  const { tires = 0, suspension = 0, brakes = 0 } = car.kit ?? {};
  const tune = car.tune ?? STANDARD;
  const kind = RUBBER[tires], stop = BRAKES[brakes];
  const settled = [1, 1.03, 1.055][suspension] * (1 + 0.0006 * tune.ride);
  const [across, along] = CORNERING[car.id];
  const rubber = (end: "front" | "rear") => {
    const hold = settled * pressed(tune[end]);
    const grip = along * kind[end][1] * hold;
    return { grip, side: (across * kind[end][0] * hold) / grip, slip: [0.1, kind.slip] as [number, number], warmth: kind.warmth, wears: kind.wears, rain: kind.rain };
  };
  // The brakes were made for the tires it came with.
  const press = 1.3 * along * G * mass * radius * 0.5 * stop.bite;
  const [front, rear] = [rubber("front"), rubber("rear")];
  // The MK4 left the factory on wider tires at the back.
  Object.assign(rear, { grip: rear.grip * (car.id === "mk4" ? 1.05 : 1.035), slip: [0.1, kind.slip * 0.94] });
  return { ...setup, tires: [front, rear], brakes: [press * tune.bias, press * (1 - tune.bias)], discs: { heat: stop.heat, cool: stop.cool, fade: stop.fade }, stopping: 1 };
}

/** How a Supra with these parts on it rides, grips and pulls. */
export function setupOf(car: Car): Setup {
  const { drive, axles, hub, kit = {}, tune = STANDARD } = car;
  const { mass, grip, tire: radius } = drive;
  const { tires = 0, suspension = 0, diff = 0 } = kit;
  const base = axles[1] - axles[0];
  const center = { height: HEIGHT - [0, 0.02, 0.03][suspension] - tune.ride / 1000, z: (0.5 - FRONT) * base };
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
  const firm = [1, 1.35, 1.75][suspension];
  const springs = [1.55, 1.7].map((beat, i) => corner[i] * (2 * Math.PI * beat) ** 2 * firm) as [number, number];
  const bars = [[0.55, 0.35], [0.55, 0.35], [0.75, 0.5]][suspension];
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
      { grip: best, slip: [[0.1, 0.12, 0.15, 0.1, 0.11][tires], [0.13, 0.13, 0.11, 0.12, 0.11][tires]], warmth: [0.045, 0.075, 0.1, 0.05, 0.07][tires] },
    ],
    springs,
    damping: springs.map((k, i) => 2 * 0.42 * Math.sqrt(k * corner[i])) as [number, number],
    bars: [springs[0] * bars[0], springs[1] * bars[1]],
    room: 0.07 - tune.ride / 1500,
    lowered: tune.ride / 1000,
    locks: diff ? [110, 0.75] : [60, 0.45],
    brakes: [mass * 2.6, mass * 1.3],
    stopping: 1.6, // a run ends sooner than real brakes would have it
    lock: 0.6,
    drag: drive.drag,
    rolling: drive.rolling,
    engine: { torque: drive.torque, redline: drive.redline, idle: 850, lag: drive.lag, spool: drive.spool ?? 1, inertia: 0.1, braking: 38 },
    gears: { ratios: drive.ratios, final: drive.final, through: 0.91, shift: 0.24 },
  };
}
