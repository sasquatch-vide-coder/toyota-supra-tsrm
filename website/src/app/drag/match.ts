import { CARS, type Car, type CarId } from "./cars";
import { dyno } from "./engine";
import { bestPass } from "./simulation";
import { engineOf, fittedParts, missing, tuned, type Levels, type Slot } from "./upgrades";

// Cars for the computer drivers: each model built to make about the power of the player's car, so that
// different ones can race each other.

/** The same models with the smaller engines they were sold with, which nobody but the computer drivers has. */
const milder = (id: CarId, engine: string, gearbox: string, drive: Partial<Car["drive"]>): Car => ({ ...CARS[id], specs: [CARS[id].specs[0], engine, gearbox], drive: { ...CARS[id].drive, lag: 0, ...drive } });
const W58 = [3.285, 1.894, 1.275, 1, 0.783];
const MILDER: Record<CarId, Car[]> = {
  mk2: [],
  mk3: [
    milder("mk3", "1G-GE", "5-speed", { redline: 7000, shift: 6500, ratios: W58, final: 4.3, mass: 1450, grip: 7300, bite: 3700, torque: [[0, 95], [1000, 125], [2000, 150], [3000, 166], [4400, 178], [5400, 182], [6200, 172], [7000, 140]] }), // 2.0 liters, 150 hp
    milder("mk3", "7M-GE", "5-speed", { redline: 6500, shift: 6000, ratios: W58, final: 4.3, mass: 1560, grip: 8300, bite: 3700, torque: [[0, 125], [1000, 175], [2000, 225], [3600, 265], [4800, 254], [6000, 237], [6500, 205]] }), // 200 hp
  ],
  mk4: [milder("mk4", "2JZ-GE", "5-speed", { redline: 6800, shift: 6000, ratios: W58, final: 4.272, mass: 1500, grip: 8900, bite: 3800, torque: [[0, 130], [1000, 185], [2000, 235], [3000, 262], [4800, 285], [5800, 270], [6800, 205]] })], // 220 hp
};

// Bolted on one after another, which leads from the factory's power to all there is.
const STEPS: [Slot, number][] = [
  ["exhaust", 1], ["air", 1], ["ecu", 1], ["cooling", 1], ["turbo", 1], ["ic", 1], ["manifold", 1], ["air", 2], ["exhaust", 2], ["cams", 1], ["fuel", 1], ["turbo", 2],
  ["ecu", 2], ["ic", 2], ["fuel", 2], ["engine", 1], ["cams", 2], ["turbo", 3], ["intake", 1], ["engine", 2],
];
// What else is done to a car, from the least to the most.
const CHASSIS: Levels[] = [
  {}, { suspension: 1 }, { tires: 1 }, { tires: 1, suspension: 1 }, { tires: 1, suspension: 1, weight: 1 }, { tires: 1, suspension: 1, weight: 2 }, { tires: 2 }, { tires: 2, suspension: 1 }, { tires: 2, suspension: 1, weight: 1 }, { tires: 2, suspension: 1, weight: 2 },
];
const NEAR = 0.06; // share of the player's power that an opponent's may be off

export const power = (car: Car) => Math.round(dyno(car.drive).power.hp);

type Build = { car: Car; hp: number; stock: Car };
/** Every sensible way to build a model's engine. */
function builds(id: CarId) {
  const all: Build[] = [];
  const add = (levels: Levels, stock = CARS[id]) => {
    const car = tuned(id, levels, stock);
    all.push({ car, stock, hp: dyno(car.drive).power.hp });
  };
  for (const stock of MILDER[id]) for (const levels of [{}, { exhaust: 1 }, { exhaust: 1, air: 1 }, { exhaust: 1, air: 1, cams: 1 }, { exhaust: 1, air: 1, ecu: 1, cams: 1 }]) add(levels, stock);
  for (const swap of [0, 1, 2]) {
    if (swap && engineOf(id, { swap }) === id) continue;
    let levels: Levels = swap ? { swap } : {};
    add(levels);
    for (const [slot, level] of STEPS) {
      levels = { ...levels, [slot]: level };
      // With everything so far, or all but one of them.
      for (const without of [undefined, ...(Object.keys(levels) as Slot[]).filter((one) => one !== "swap" && one !== slot)]) {
        const kit = without ? { ...levels, [without]: 0 } : levels;
        if (!fittedParts(id, kit).some((part) => missing(id, part, kit).length)) add(kit);
      }
    }
  }
  return all;
}
const shops = new Map<CarId, Build[]>();
const shop = (id: CarId) => {
  if (!shops.has(id)) shops.set(id, builds(id));
  return shops.get(id)!;
};

const quick = (car: Car) => bestPass(car, 1 / 120);
/** Of cars from the slowest to the quickest, the one nearest to a time over the quarter mile. */
function nearest(cars: Car[], time: number) {
  let [low, high] = [0, cars.length - 1];
  let best = { car: cars[0], late: Infinity };
  while (low <= high) {
    const middle = (low + high) >> 1;
    const late = quick(cars[middle]) - time;
    if (Math.abs(late) < Math.abs(best.late)) best = { car: cars[middle], late };
    if (late > 0) low = middle + 1;
    else high = middle - 1;
  }
  return best;
}
const SETUPS = [0.76, 0.82, 0.88, 0.94, 1, 1.05, 1.1, 1.15, 1.2, 1.3, 1.4, 1.5];
/** The car with its suspension set up to put more of its power on the road, or less. */
const settled = (car: Car, times: number): Car => ({ ...car, drive: { ...car.drive, grip: car.drive.grip * times, bite: Math.round(car.drive.bite * times ** (1 / 1.2)) } });

const found = new Map<string, Car[]>();
/**
 * What the computer drivers bring to race a car, dealt out in turn: each of the other models that can be built
 * to about its power, and then the same car.
 */
export function matches(mine: Car): Car[] {
  const key = mine.id + JSON.stringify([mine.kit ?? {}, mine.tune ?? 0]);
  const known = found.get(key);
  if (known) return known;
  const { hp } = dyno(mine.drive).power;
  const time = quick(mine);
  const others = (["mk4", "mk3", "mk2"] as CarId[]).filter((id) => id !== mine.id).flatMap((id) => {
    const off = (one: Build) => Math.abs(one.hp / hp - 1) + (one.car.kit?.swap ? 0.02 : 0); // rather with its own engine
    const best = shop(id).reduce((a, b) => (off(b) < off(a) ? b : a));
    if (Math.abs(best.hp / hp - 1) > NEAR) return [];
    // On tires that make it about as quick, too.
    const { car, late } = nearest(CHASSIS.map((chassis) => tuned(id, { ...best.car.kit, ...chassis }, best.stock)), time);
    return [Math.abs(late) < 0.1 ? car : nearest(SETUPS.map((times) => settled(car, times)), time).car];
  });
  const all = [...others, { ...mine, look: undefined }]; // in colors of its own
  found.set(key, all);
  return all;
}
