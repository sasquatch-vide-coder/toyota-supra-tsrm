import { torqueAt } from "./engine";
import type { Car, CarId } from "./cars";
import { keep, recall } from "./storage";
import type { Levels } from "./upgrades";

// What the player sets up on a car with a wrench rather than buys: gearing, tires, brakes, height and boost.

export type Tune = {
  final: number; // times the rear axle's ratio: more pulls harder and runs out of revs sooner
  close: number; // how close together the gears are; 1 is as the gearbox came, less is closer
  front: number; // psi in the tires
  rear: number;
  bias: number; // share of the braking that the front wheels do
  ride: number; // mm the body sits lower
  boost: number; // times the pressure of the turbo
};
export const STANDARD: Tune = { final: 1, close: 1, front: 32, rear: 32, bias: 0.72, ride: 0, boost: 1 };

export type Dial = {
  key: keyof Tune;
  name: string;
  least: number;
  most: number;
  step: number;
  low: string; // what each end of it does
  high: string;
  text: string;
  needs?: { slot: keyof Levels; level: number; name: string };
};
export const DIALS: Dial[] = [
  { key: "final", name: "Final drive", least: 0.8, most: 1.25, step: 0.01, low: "Top speed", high: "Acceleration", text: "Shorter gearing pulls harder out of every corner, but you shift more often and run out of revs sooner." },
  { key: "close", name: "Gear spacing", least: 0.88, most: 1.06, step: 0.01, low: "Close", high: "Wide", text: "Close gears keep the engine in its power band. First gear gets taller, so it launches slower." },
  { key: "front", name: "Front tire pressure", least: 12, most: 44, step: 1, low: "Soft", high: "Firm", text: "For corners, tires hold best at about 30 psi." },
  { key: "rear", name: "Rear tire pressure", least: 12, most: 44, step: 1, low: "Soft", high: "Firm", text: "Softer rear tires launch harder, drag slicks most of all. For corners, go back to about 30 psi." },
  { key: "bias", name: "Brake balance", least: 0.56, most: 0.84, step: 0.01, low: "Rear", high: "Front", text: "Toward the rear stops shorter until the back steps out. Toward the front is steadier.", needs: { slot: "brakes", level: 1, name: "big brakes" } },
  { key: "ride", name: "Ride height", least: 0, most: 45, step: 1, low: "Factory", high: "Low", text: "A lower car leans less and holds more in corners. Too low and it hits its bump stops over curbs.", needs: { slot: "suspension", level: 1, name: "coilovers" } },
  { key: "boost", name: "Boost", least: 0.8, most: 1.15, step: 0.01, low: "Less", high: "More", text: "More pressure makes more power, and takes longer to build.", needs: { slot: "ecu", level: 1, name: "a computer tune" } },
];

const turbocharged = (car: Car) => car.drive.lag > 0;
/** The dials that do anything on this car. */
export const dialsFor = (car: Car) => DIALS.filter(({ key }) => key !== "boost" || turbocharged(car));
export const unlocked = ({ needs }: Dial, levels: Levels) => !needs || (levels[needs.slot] ?? 0) >= needs.level;

/** Only what the dials can really be set to, whoever says so. */
export function sound(said: unknown, levels: Levels = {}): Tune {
  const told = (said && typeof said === "object" ? said : {}) as Record<string, unknown>;
  const tune = { ...STANDARD };
  for (const dial of DIALS) {
    const value = told[dial.key];
    if (typeof value === "number" && Number.isFinite(value) && unlocked(dial, levels)) tune[dial.key] = Math.min(dial.most, Math.max(dial.least, Math.round(value / dial.step) * dial.step));
  }
  return tune;
}
export const untouched = (tune: Tune) => DIALS.every(({ key }) => Math.abs(tune[key] - STANDARD[key]) < 1e-6);

const tuneKey = (id: CarId) => `tsrm-${id}-tune`;
export function savedTune(id: CarId, levels: Levels): Tune {
  try {
    return sound(JSON.parse(recall(tuneKey(id)) ?? "{}"), levels);
  } catch {
    return { ...STANDARD };
  }
}
export const saveTune = (id: CarId, tune: Tune) => keep(tuneKey(id), JSON.stringify(tune));

// Where each set of tires holds best, psi: off the line, and in corners.
const LAUNCH = [26, 19, 13, 24, 20];
const CORNER = 30;
const off = (psi: number, best: number, how: number) => 1 - how * (psi - best) ** 2;
/** What the pressure does to the hold of a tire in corners and under braking, 1 being at 32 psi. */
export const pressed = (psi: number) => off(psi, CORNER, 0.0006) / off(STANDARD.front, CORNER, 0.0006);
const launched = (psi: number, tires: number) => off(psi, LAUNCH[tires], 0.00022) / off(STANDARD.rear, LAUNCH[tires], 0.00022);

/** The car with everything set as the player has it. */
export function dialed(car: Car, tune: Tune): Car {
  if (untouched(tune)) return car;
  const { drive } = car;
  const top = drive.ratios.at(-1)!;
  const hold = launched(tune.rear, car.kit?.tires ?? 0);
  const more = turbocharged(car) ? tune.boost - 1 : 0;
  return {
    ...car,
    tune,
    drive: {
      ...drive,
      final: drive.final * tune.final,
      ratios: drive.ratios.map((ratio) => top * (ratio / top) ** tune.close),
      torque: more ? drive.torque.map(([rpm]) => [rpm, torqueAt(drive.torque, rpm) * (1 + 0.65 * more * Math.min(1, rpm / 3500))]) : drive.torque,
      lag: more ? Math.min(0.9, drive.lag * (1 + 0.8 * more)) : drive.lag,
      spool: (drive.spool ?? 1) * (1 - 0.9 * more),
      grip: drive.grip * hold,
      bite: Math.round(drive.bite * hold ** (1 / 1.2)),
      rolling: drive.rolling * (1 + 0.006 * (STANDARD.rear - (tune.front + tune.rear) / 2)),
    },
  };
}
