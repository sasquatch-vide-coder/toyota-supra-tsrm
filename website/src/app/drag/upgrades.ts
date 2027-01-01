import { CARS, type Car, type CarId } from "./cars";
import { torqueAt } from "./engine";
import { spend } from "./purse";
import { bestPass } from "./simulation";
import { keep, recall } from "./storage";

type Curve = Car["drive"]["torque"];

// Where an upgrade goes. Each place holds one part at a time, 0 being what left the factory; the
// numbers are also what the models in scripts/supra_model/tuning.py go by.
export type Slot =
  | "swap" // 1 is the MK3's engine and 2 the MK4's, in whichever car
  | "turbo" | "manifold" | "intake" | "air" | "ic" | "exhaust" | "fuel" | "ecu"
  | "engine" | "cams" | "cooling" | "tires" | "suspension" | "diff" | "brakes" | "weight";
export type Levels = Partial<Record<Slot, number>>;
export type PartId = `${Slot}${number}`;

export type Part = {
  id: PartId;
  slot: Slot;
  level: number;
  name: string;
  price: number;
  text: string;
  needs: Levels; // the least that must be on the car already
  torque: Curve; // what the engine's torque is multiplied by across the rev range
  lag: number; // added to the share of torque missing until the turbo spools
  spool: number; // times as quick to build boost
  grip: number; // times the tires' hold
  mass: number; // kg
};
type Entry = Pick<Part, "name" | "price" | "text"> & Partial<Part>;
type Catalogue = Partial<Record<Slot, Entry[]>>;

const flat = (times: number): Curve => [[0, times], [7000, times]];

const SHARED: Catalogue = {
  air: [
    { name: "Cone filter", price: 700, text: "An open filter in place of the factory air box.", torque: [[0, 1], [3000, 1.02], [6800, 1.05]] },
    { name: "Big filter, no airflow meter", price: 1600, text: "Nothing left in the way of the air. The computer works from boost pressure instead.", needs: { ecu: 1 }, torque: [[0, 1], [3000, 1.03], [6800, 1.09]] },
  ],
  exhaust: [
    { name: "3-inch exhaust", price: 1200, text: "Freer flowing from the downpipe to a wider tailpipe.", torque: [[0, 1], [2500, 1.04], [6800, 1.09]], lag: -0.03 },
    { name: "4-inch titanium exhaust", price: 3200, text: "A heat-wrapped downpipe and a huge titanium tip. Loud.", torque: [[0, 0.99], [2500, 1.05], [6800, 1.12]], lag: -0.05, mass: -9 },
  ],
  fuel: [
    { name: "550 cc injectors", price: 1400, text: "A billet fuel rail and injectors that keep up with more boost.", torque: flat(1.015) },
    { name: "1,000 cc injectors", price: 3200, text: "Twin feeds and enough fuel for the biggest turbo.", torque: flat(1.03) },
  ],
  ecu: [
    { name: "Computer tune", price: 2000, text: "Sharper fuel and spark, with a solenoid to hold more boost.", torque: [[0, 1], [2000, 1.04], [3200, 1.1], [6800, 1.11]] },
    { name: "Standalone computer and coils", price: 4800, text: "Mapped from scratch, with a strong coil on every plug.", torque: [[0, 1.02], [2000, 1.07], [3200, 1.15], [6800, 1.17]], lag: -0.02 },
  ],
  engine: [
    { name: "Forged pistons and rods", price: 4500, text: "A bottom end that survives big boost, and a can to catch its oil mist.", torque: flat(1.04) },
    { name: "Stroker with race intake", price: 11000, text: "More displacement breathing through a fabricated intake plenum.", torque: [[0, 1.08], [3000, 1.09], [5000, 1.12], [6800, 1.14]] },
  ],
  cooling: [{ name: "Aluminum radiator", price: 1100, text: "Twice as thick, with twin electric fans the engine no longer has to turn.", torque: flat(1.02) }],
  tires: [
    { name: "Drag radials", price: 900, text: "Soft street-legal rubber on the back wheels that holds a harder launch.", grip: 1.14 },
    { name: "Drag slicks", price: 2600, text: "Bare, sticky and hopeless in a corner, where the thin front ones give up early.", grip: 1.32 },
    { name: "Track-day tires", price: 1400, text: "Street-legal rubber for lapping. Wide shoulders hold on in the corners.", grip: 1.06 },
    { name: "Racing slicks", price: 3400, text: "As much grip in corners and under braking as there is. They need a lap to warm up.", grip: 1.13 },
  ],
  suspension: [
    { name: "Coilovers and strut bar", price: 1300, text: "Moves weight onto the rear tires off the line.", grip: 1.05 },
    { name: "Track coilovers and sway bars", price: 3400, text: "Stiffer all round, so the car stays flat and the tires stay on the road.", grip: 1.03 },
  ],
  diff: [{ name: "Clutch-type differential", price: 1700, text: "Turns both rear wheels together, so the inside one stops spinning out of corners.", grip: 1.01 }],
  brakes: [
    { name: "Big brake kit", price: 2200, text: "Slotted discs and four-piston calipers that take a lot more heat before they fade.", mass: 4 },
    { name: "Racing brakes", price: 5400, text: "Drilled two-piece discs, six-piston calipers and cooling ducts. They bite the same on the last lap as on the first.", mass: -6 },
  ],
  weight: [
    { name: "Battery in the trunk", price: 500, text: "Puts its weight over the rear tires. The spare stays home.", grip: 1.015, mass: -28 },
    { name: "Carbon hood and gutted cabin", price: 3800, text: "A carbon-fiber hood, thin panels and the battery in the trunk.", grip: 1.015, mass: -115 },
  ],
};

const TURBOCHARGED: Catalogue = {
  ...SHARED,
  turbo: [
    { name: "58 mm turbo", price: 5000, text: "Barely bigger than stock. Quick to spool and strong in the middle.", torque: [[0, 0.98], [2500, 1.02], [3500, 1.12], [4500, 1.17], [6800, 1.2]], lag: 0.02 },
    { name: "67 mm turbo", price: 9000, text: "A big single. Takes its time, then pulls hard to the redline.", needs: { fuel: 1 }, torque: [[0, 0.94], [2500, 0.97], [3500, 1.14], [4500, 1.32], [6800, 1.46]], lag: 0.09, spool: 0.8 },
    { name: "76 mm turbo", price: 16000, text: "A drag race turbo. Nothing at all, then everything at once.", needs: { fuel: 2, engine: 1 }, torque: [[0, 0.88], [2500, 0.9], [3500, 1.08], [4500, 1.46], [5500, 1.72], [6800, 1.86]], lag: 0.17, spool: 0.62 },
  ],
  manifold: [{ name: "Tubular manifold", price: 2600, text: "Equal-length runners bring every exhaust pulse to the turbo.", needs: { turbo: 1 }, torque: [[0, 1], [3000, 1.03], [6800, 1.06]], lag: -0.04, spool: 1.08 }],
  ic: [
    { name: "Front-mount intercooler", price: 2200, text: "Cooler, denser air through polished pipes, and a valve that vents with a hiss.", torque: [[0, 1], [2500, 1.02], [4000, 1.06], [6800, 1.09]] },
    { name: "Race intercooler", price: 4600, text: "The biggest core that fits, fed by titanium pipes.", torque: [[0, 1], [2500, 1.02], [4000, 1.08], [6800, 1.12]] },
  ],
  cams: [
    { name: "264° cams", price: 2400, text: "Longer lift on adjustable gears, for more pull up top.", torque: [[0, 0.98], [2500, 0.99], [4000, 1.03], [6800, 1.09]] },
    { name: "280° cams", price: 4600, text: "A lumpy idle and a scream at the redline.", torque: [[0, 0.93], [2500, 0.95], [4000, 1.02], [5500, 1.1], [6800, 1.16]] },
  ],
};
// The 5M-GE leaves the factory without a turbo.
const ASPIRATED: Catalogue = {
  ...TURBOCHARGED,
  turbo: [
    { name: "54 mm turbo kit", price: 5500, text: "Everything a 5M needs to breathe under pressure. Quick to spool.", torque: [[0, 0.95], [2000, 1.02], [3000, 1.28], [4000, 1.42], [6500, 1.45]], lag: 0.3 },
    { name: "62 mm turbo kit", price: 10000, text: "Slower to wake, with far more behind it.", needs: { fuel: 1 }, torque: [[0, 0.92], [2000, 0.96], [3000, 1.16], [4000, 1.55], [5000, 1.76], [6500, 1.86]], lag: 0.4, spool: 0.8 },
    { name: "72 mm turbo kit", price: 17000, text: "Bigger than the engine has any right to. Hold on.", needs: { fuel: 2, engine: 1 }, torque: [[0, 0.88], [2000, 0.9], [3000, 1.02], [4000, 1.5], [5000, 2.05], [6500, 2.35]], lag: 0.48, spool: 0.62 },
  ],
  manifold: [{ name: "Tubular header", price: 1800, text: "Equal-length runners, with or without a turbo at the end of them.", torque: [[0, 1], [2500, 1.03], [6500, 1.07]], lag: -0.02, spool: 1.08 }],
  ic: TURBOCHARGED.ic!.map((part) => ({ ...part, needs: { turbo: 1 } })),
};

// The 2JZ's throttle already faces the radiator. On the older engines the air has to cross over the top.
const FRONT_INTAKE: Entry = { name: "Front-facing intake", price: 2600, text: "A new chamber with its throttle at the front. The pipe comes up beside the battery instead of crossing over the engine.", torque: [[0, 1], [3000, 1.01], [5000, 1.03], [6800, 1.05]], lag: -0.02 };
const INTAKES: Partial<Record<CarId, Entry[]>> = {
  mk2: [{ ...FRONT_INTAKE, needs: { turbo: 1 } }],
  mk3: [FRONT_INTAKE],
};

// Whole engines out of the newer cars, by level. Each comes as it left the factory and takes its own upgrades.
const DONORS: Partial<Record<number, CarId>> = { 1: "mk3", 2: "mk4" };
const SEVEN_M = { level: 1, name: "7M-GTE swap", text: "The MK3’s 3.0-liter turbo six with its gearbox and rear axle. Takes upgrades of its own; the old engine keeps its parts." };
const TWO_JZ = { level: 2, name: "2JZ-GTE swap", text: "The MK4’s twin-turbo six with its gearbox and rear axle. Takes upgrades of its own; the old engine keeps its parts." };
const SWAPS: Record<CarId, Entry[]> = {
  mk2: [{ ...SEVEN_M, price: 8000, grip: 1.05, mass: 40 }, { ...TWO_JZ, price: 15000, grip: 1.12, mass: 55 }],
  mk3: [{ ...TWO_JZ, price: 14000, grip: 1.06, mass: 10 }],
  mk4: [],
};
// What stays with the car when its engine comes out.
const CHASSIS = new Set<Slot>(["swap", "exhaust", "cooling", "tires", "suspension", "diff", "brakes", "weight"]);

const COST: Record<CarId, number> = { mk2: 0.8, mk3: 1, mk4: 1.2 };
const list = (id: CarId, engine: CarId): Part[] =>
  (Object.entries({ swap: SWAPS[id], ...(engine === "mk2" ? ASPIRATED : TURBOCHARGED), intake: INTAKES[engine] ?? [] }) as [Slot, Entry[]][]).flatMap(([slot, entries]) =>
    entries.map((entry, i): Part => {
      const level = entry.level ?? i + 1;
      const cost = slot === "swap" ? 1 : COST[CHASSIS.has(slot) ? id : engine];
      return {
        id: `${slot}${level}`,
        slot,
        level,
        needs: {},
        torque: flat(1),
        lag: 0,
        spool: 1,
        grip: 1,
        mass: 0,
        ...entry,
        // The 7M's race intake goes where the front-facing one did.
        ...(engine === "mk3" && slot === "engine" && level === 2 && { needs: { intake: 1 } }),
        price: Math.round((entry.price * cost) / 50) * 50,
      };
    }),
  );
const catalogues = new Map<string, Part[]>();
/** Whose engine is in the car. */
export const engineOf = (id: CarId, { swap }: Levels): CarId => (SWAPS[id].some(({ level }) => level === swap) && DONORS[swap!]) || id;
/** What the shop has for a car with this engine in it. */
export function partsFor(id: CarId, levels: Levels = {}) {
  const engine = engineOf(id, levels);
  const key = id + engine;
  if (!catalogues.has(key)) catalogues.set(key, list(id, engine));
  return catalogues.get(key)!;
}
export const fittedParts = (id: CarId, levels: Levels) => partsFor(id, levels).filter(({ slot, level }) => levels[slot] === level);

/** What must go on the car before this part can. */
export const missing = (id: CarId, part: Part, levels: Levels) =>
  partsFor(id, levels).filter(({ slot, level }) => level === part.needs[slot] && (levels[slot] ?? 0) < level);

/** The car with these parts on it, as it left the factory otherwise. */
export function tuned(id: CarId, levels: Levels, car = CARS[id]): Car {
  const parts = fittedParts(id, levels);
  if (!parts.length) return car;
  const engine = engineOf(id, levels);
  const donor = engine === id ? car : CARS[engine];
  const { redline, shift, ratios, final, torque: stock, lag } = donor.drive;
  const drive = { ...car.drive, redline, shift, ratios, final, torque: stock, lag }; // an engine brings its gearbox and rear axle
  const points = [...new Set([drive.torque, ...parts.map((part) => part.torque)].flat().map(([rpm]) => rpm))];
  const torque = points
    .filter((rpm) => rpm <= drive.redline)
    .sort((a, b) => a - b)
    .map((rpm): Curve[number] => [rpm, parts.reduce((sum, part) => sum * torqueAt(part.torque, rpm), torqueAt(drive.torque, rpm))]);
  const times = (key: "grip" | "spool") => parts.reduce((sum, part) => sum * part[key], 1);
  const plus = (key: "lag" | "mass") => parts.reduce((sum, part) => sum + part[key], 0);
  return {
    ...car,
    specs: [car.specs[0], ...donor.specs.slice(1)],
    kit: levels,
    engine,
    drive: {
      ...drive,
      torque,
      lag: drive.lag || levels.turbo ? Math.max(0, drive.lag + plus("lag")) : 0,
      spool: times("spool"),
      grip: drive.grip * times("grip"),
      // It takes a harder launch to break better tires loose.
      bite: Math.round(drive.bite * times("grip") ** (1 / 1.2)),
      mass: drive.mass + plus("mass"),
    },
  };
}

const passes = new Map<string, number>();
/** Quarter-mile time with a perfect driver, s. */
export function potential(id: CarId, levels: Levels) {
  const key = id + fittedParts(id, levels).map((part) => part.id);
  if (!passes.has(key)) passes.set(key, bestPass(tuned(id, levels)));
  return passes.get(key)!;
}

export type RaceClass = {
  name: string;
  pays: number; // times each rival's purse
  rivals: Levels; // parts on a car that belongs in it
};
export const CLASSES: RaceClass[] = [
  { name: "Stock", pays: 1, rivals: {} },
  { name: "Street", pays: 1.5, rivals: { air: 1, exhaust: 1, ecu: 1, tires: 1 } },
  { name: "Pro Street", pays: 2.5, rivals: { turbo: 1, air: 1, exhaust: 1, ecu: 1, ic: 1, tires: 1, suspension: 1 } },
  { name: "Outlaw", pays: 4, rivals: { turbo: 2, manifold: 1, air: 2, exhaust: 2, ecu: 1, ic: 1, fuel: 1, cams: 1, tires: 2, suspension: 1 } },
  { name: "Unlimited", pays: 6, rivals: { turbo: 3, manifold: 1, air: 2, exhaust: 2, ecu: 2, ic: 2, fuel: 2, cams: 2, engine: 1, tires: 2, suspension: 1, weight: 1 } },
  { name: "Swapped", pays: 8, rivals: { swap: 2, turbo: 3, manifold: 1, air: 2, exhaust: 2, ecu: 2, ic: 2, fuel: 2, cams: 2, engine: 1, tires: 2, suspension: 1, weight: 1 } },
];
const LEEWAY = 0.1; // s that such a car may be quicker than the player's

/** The last class is for cars that another engine fits. */
export const classesFor = (id: CarId) => CLASSES.filter(({ rivals: { swap } }) => !swap || engineOf(id, { swap }) !== id);
/** The quickest class the car can hold its own in. */
export const classFor = (id: CarId, levels: Levels) =>
  classesFor(id).findLast(({ rivals }) => potential(id, levels) <= potential(id, rivals) + LEEWAY) ?? CLASSES[0];

/** Parts the player owns for a car, and whether each is on it now. */
export type Shelf = Partial<Record<PartId, boolean>>;
// An engine from another car keeps its parts in a record of its own.
const shelfKey = (id: CarId, engine = id) => `tsrm-${id}${engine === id ? "" : "-with-" + engine}-parts`;
// What the first upgrades were saved as.
const RENAMED: Record<string, PartId> = { intake: "air1", exhaust: "exhaust1", tune: "ecu1", turbo: "turbo1", cams: "cams1" };

function record(id: CarId, engine: CarId): Shelf {
  let saved: unknown;
  try {
    saved = JSON.parse(recall(shelfKey(id, engine)) ?? "{}");
  } catch {
    /* Unreadable, so nothing is owned. */
  }
  const own: Record<string, unknown> = {};
  for (const [part, on] of Object.entries(saved && typeof saved === "object" ? saved : {})) own[RENAMED[part] ?? part] = on;
  // The 7M's stroker used to bring this along.
  if (engine === "mk3" && "engine2" in own) own.intake1 ??= own.engine2;
  return Object.fromEntries(list(id, engine).filter((part) => typeof own[part.id] === "boolean").map((part) => [part.id, own[part.id]])) as Shelf;
}
const only = (own: Shelf, chassis: boolean) =>
  Object.fromEntries(Object.entries(own).filter(([part]) => CHASSIS.has(part.replace(/\d+$/, "") as Slot) === chassis)) as Shelf;
const engineIn = (id: CarId, own: Shelf) => engineOf(id, { swap: partsFor(id).find((part) => part.slot === "swap" && own[part.id])?.level });
/** The parts for the car itself and for the engine that is in it. */
export function shelf(id: CarId): Shelf {
  const own = record(id, id);
  const engine = engineIn(id, own);
  return engine === id ? own : { ...only(own, true), ...only(record(id, engine), false) };
}
export const fittedTo = (id: CarId, own: Shelf): Levels =>
  Object.fromEntries(partsFor(id).filter((part) => own[part.id]).map((part) => [part.slot, part.level]));

/** The levels once a part goes on or comes off, along with whatever cannot stay without it. Another engine brings the parts it has. */
export function change(id: CarId, levels: Levels, part: Part, on: boolean): Levels {
  if (part.slot === "swap") {
    const swap = on ? part.level : 0;
    const body = Object.fromEntries(Object.entries(levels).filter(([slot]) => CHASSIS.has(slot as Slot)));
    return { ...body, swap, ...fittedTo(id, only(record(id, engineOf(id, { swap })), false)) };
  }
  const next = { ...levels, [part.slot]: on ? part.level : 0 };
  for (;;) {
    const stranded = fittedParts(id, next).find((other) => missing(id, other, next).length);
    if (!stranded) return next;
    next[stranded.slot] = 0;
  }
}

/** Buys a part and fits it, if the bank covers it and the car is ready for it. */
export function buy(id: CarId, part: Part) {
  const own = shelf(id);
  if (part.id in own || missing(id, part, fittedTo(id, own)).length || !spend(part.price)) return false;
  save(id, { ...own, [part.id]: false }, part, true);
  return true;
}
export function fit(id: CarId, part: Part, on: boolean) {
  const own = shelf(id);
  if (!(part.id in own) || (on && missing(id, part, fittedTo(id, own)).length)) return;
  save(id, own, part, on);
}
function save(id: CarId, own: Shelf, part: Part, on: boolean) {
  const engine = engineIn(id, own);
  const levels = change(id, fittedTo(id, own), part, on);
  const parts = partsFor(id).filter((other) => other.id in own);
  const next = Object.fromEntries(parts.map((other) => [other.id, levels[other.slot] === other.level])) as Shelf;
  const write = (whose: CarId, what: Shelf) => keep(shelfKey(id, whose), JSON.stringify(what));
  // An engine on its way out keeps the parts that were on it.
  const bolted = only(part.slot === "swap" ? own : next, false);
  if (engine === id) return write(id, { ...only(next, true), ...bolted });
  write(engine, bolted);
  write(id, { ...only(record(id, id), false), ...only(next, true) });
}

/**
 * Whether a piece of the model is there with these parts fitted. Swappable pieces are named by when
 * they show, such as "turbo=1,2,3;ic=0".
 */
export function shows(name: string, levels: Levels) {
  if (name === "fan") return !levels.cooling; // the belt-driven one
  return name.split(";").every((rule) => {
    const [slot, wanted] = rule.split("=");
    return !wanted || wanted.split(",").includes(String(levels[slot as Slot] ?? 0));
  });
}
