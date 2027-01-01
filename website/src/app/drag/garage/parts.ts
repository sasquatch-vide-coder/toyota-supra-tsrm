import type { CarId } from "../cars";
import { engineOf, fittedParts, shows, type Levels, type PartId, type Slot } from "../upgrades";

// What can be opened and looked at on the cars in the garage. Positions are on the closed car, in
// metres: x to the right, y up, z towards the tail. The hinges themselves come with the models.

type Point = [x: number, y: number, z: number];
export type View = "outside" | "engine" | "cabin" | "trunk";
export type PanelId = "hood" | "doorL" | "doorR" | "hatch" | "lamps" | "fuel";

export type Panel = {
  name: string;
  nodes: string[]; // in the model; each brings along its "_in" half
  at: Point; // where its marker sits
  on: string; // node the marker moves with
  facing: Point; // the marker hides when this side is turned away
  time: number; // seconds to swing
};
/** Holds a panel up: a fixed end on the body, the other on the panel, both on the closed car. A prop is a plain rod, not a gas strut. */
export type Strut = { node: string; body: Point; panel: Point; prop?: boolean };
/** A factory part under the hood. */
export type Component = { id: string; name: string; at: Point; text: string; when?: string }; // see upgrades.shows

export type Exhibit = {
  about: string;
  panels: Partial<Record<PanelId, Panel>>; // lamps are missing where they are fixed
  struts: Strut[];
  engine: Component[]; // in the order they are met walking round the bay
  mounts: Partial<Record<Slot | PartId, Point>>; // where the upgrades go under the hood
  beam: Point; // the right headlamp, lit
};

const both = (make: (side: number) => Strut[]) => [-1, 1].flatMap(make);

export const GARAGE: Record<CarId, Exhibit> = {
  mk2: {
    about: "1985 Toyota Supra MK2 in a workshop",
    panels: {
      hood: { name: "Hood", nodes: ["hood"], at: [0, 0.83, -1.66], on: "hood", facing: [0, 0.8, -0.6], time: 1.1 },
      doorL: { name: "Driver’s door", nodes: ["doorL"], at: [-0.835, 0.765, 0.51], on: "doorL", facing: [-1, 0, 0], time: 0.9 },
      doorR: { name: "Passenger door", nodes: ["doorR"], at: [0.835, 0.765, 0.51], on: "doorR", facing: [1, 0, 0], time: 0.9 },
      hatch: { name: "Hatch", nodes: ["hatch"], at: [0, 0.862, 2.212], on: "hatch", facing: [0, 0.3, 1], time: 1.2 },
      lamps: { name: "Headlights", nodes: ["lampL", "lampR"], at: [-0.565, 0.715, -2.0], on: "lampL", facing: [0, 0.5, -0.8], time: 0.8 },
      fuel: { name: "Fuel door", nodes: ["fuel"], at: [0.812, 0.715, 1.74], on: "fuel", facing: [1, 0.1, 0.2], time: 0.5 },
    },
    struts: both((s) => [
      { node: "hood", body: [0.672 * s, 0.8, -1.05], panel: [0.655 * s, 0.795, -1.5] },
      { node: "hatch", body: [0.655 * s, 0.925, 1.86], panel: [0.6 * s, 1.085, 1.5] },
    ]),
    engine: [
      { id: "engine", name: "5M-GE engine", at: [0.1, 0.752, -1.385], text: "2.8-liter inline six with twin belt-driven cams, two valves per cylinder and hydraulic lash adjusters." },
      { id: "intake", name: "Intake chamber", when: "intake=0;engine=0,1", at: [-0.335, 0.808, -1.25], text: "Evens out the pulses of incoming air and feeds one runner to each cylinder." },
      { id: "throttle", name: "Throttle body", when: "intake=0", at: [-0.215, 0.8, -1.255], text: "The gas pedal opens this valve to let more air into the intake chamber." },
      { id: "airflow", name: "Air cleaner and airflow meter", when: "air=0", at: [0.462, 0.742, -1.565], text: "Filters the air, then measures it so the EFI computer knows how much fuel to inject. The ribbed pipe carries it over the engine." },
      { id: "exhaust", name: "Exhaust manifold", when: "turbo=0;manifold=0", at: [0.24, 0.68, -1.49], text: "Collects the exhaust of all six cylinders behind a pressed-steel heat shield." },
      { id: "ignition", name: "Distributor", when: "ecu=0,1", at: [-0.285, 0.735, -1.625], text: "Sends the coil’s spark to each plug in turn through the six leads that run between the cam covers." },
      { id: "cooling", name: "Radiator and fan", when: "cooling=0", at: [0.05, 0.71, -1.88], text: "The fan’s fluid coupling lets it ease off when the engine runs cool." },
      { id: "battery", name: "Battery", when: "weight=0", at: [-0.57, 0.73, -1.77], text: "Turns the starter and runs the lights. The alternator, low beside the engine, keeps it charged." },
    ],
    mounts: { turbo: [0.31, 0.7, -1.2], manifold: [0.22, 0.65, -1.5], air: [0.52, 0.75, -1.63], intake: [-0.338, 0.8, -1.42], ic: [0.3, 0.8, -1.55], fuel: [-0.24, 0.76, -1.5], ecu1: [-0.61, 0.78, -1.165], ecu2: [-0.05, 0.75, -1.3], engine1: [-0.43, 0.77, -1.735], engine2: [-0.28, 0.82, -1.35], cams: [0.08, 0.72, -1.75], cooling: [0.05, 0.7, -1.94], suspension: [0, 0.85, -1.35] },
    beam: [0.565, 0.77, -2.08],
  },
  mk3: {
    about: "1989 Toyota Supra MK3 Turbo in a workshop",
    panels: {
      hood: { name: "Hood", nodes: ["hood"], at: [0, 0.655, -1.95], on: "hood", facing: [0, 0.8, -0.6], time: 1.1 },
      doorL: { name: "Driver’s door", nodes: ["doorL"], at: [-0.85, 0.74, 0.61], on: "doorL", facing: [-1, 0, 0], time: 0.9 },
      doorR: { name: "Passenger door", nodes: ["doorR"], at: [0.85, 0.74, 0.61], on: "doorR", facing: [1, 0, 0], time: 0.9 },
      hatch: { name: "Hatch", nodes: ["hatch"], at: [0, 0.885, 2.17], on: "hatch", facing: [0, 0.3, 1], time: 1.2 },
      lamps: { name: "Headlights", nodes: ["lampL", "lampR"], at: [-0.547, 0.655, -1.98], on: "lampL", facing: [0, 0.5, -0.8], time: 0.8 },
      fuel: { name: "Fuel door", nodes: ["fuel"], at: [0.838, 0.735, 1.655], on: "fuel", facing: [1, 0.1, 0.2], time: 0.5 },
    },
    struts: both((s) => [
      { node: "hood", body: [0.655 * s, 0.745, -1.05], panel: [0.64 * s, 0.735, -1.5] },
      { node: "hatch", body: [0.538 * s, 1.072, 1.3], panel: [0.57 * s, 0.945, 1.81] },
    ]),
    engine: [
      { id: "engine", name: "7M-GTE engine", at: [0, 0.795, -1.3], text: "3.0-liter inline six with twin belt-driven cams and four valves per cylinder, 232 horsepower in the 1989 Turbo." },
      { id: "intake", name: "Intake chamber", when: "intake=0", at: [-0.278, 0.803, -1.24], text: "Stores boosted air and feeds one runner to each cylinder." },
      { id: "throttle", name: "Throttle body", when: "intake=0", at: [-0.2, 0.838, -1.13], text: "The gas pedal opens this valve to let more air into the intake chamber." },
      { id: "intercooler", name: "Intercooler pipe", when: "ic=0;intake=0", at: [0.028, 0.838, -1.134], text: "Compressed air is hot. It is cooled behind the front bumper, then crosses the engine through this pipe to the throttle." },
      { id: "turbo", name: "Turbocharger", when: "turbo=0", at: [0.306, 0.65, -1.25], text: "The CT26 turns exhaust gas into boost. Its turbine sits under a heat shield, low beside the manifold." },
      { id: "bypass", name: "Bypass valve", when: "turbo=0;ic=0;intake=0", at: [0.318, 0.742, -1.41], text: "Lets boost loop back to the inlet when the throttle snaps shut, so the turbo is not hit by a wall of air." },
      { id: "airflow", name: "Air cleaner and airflow meter", when: "air=0", at: [0.455, 0.655, -1.665], text: "Filters the air, then measures it so the engine computer knows how much fuel to inject." },
      { id: "alternator", name: "Alternator", at: [-0.232, 0.71, -1.6], text: "Driven by the belt at the front of the engine, it keeps the battery charged." },
      { id: "cooling", name: "Radiator and fan", when: "cooling=0", at: [0.05, 0.685, -1.9], text: "The fan’s fluid coupling lets it ease off when the engine runs cool." },
      { id: "battery", name: "Battery", when: "weight=0", at: [-0.57, 0.675, -1.76], text: "Turns the starter and runs the lights." },
      { id: "abs", name: "Anti-lock brake unit", at: [0.61, 0.782, -1.04], text: "Eases the brake pressure many times a second when a wheel is about to lock." },
    ],
    mounts: { turbo: [0.34, 0.68, -1.33], manifold: [0.22, 0.64, -1.13], air: [0.48, 0.67, -1.72], intake: [-0.285, 0.775, -1.42], ic: [0.45, 0.76, -1.42], fuel: [-0.23, 0.76, -1.45], ecu1: [0.59, 0.75, -1.445], ecu2: [-0.04, 0.77, -1.2], engine1: [0.43, 0.8, -1.14], engine2: [-0.28, 0.81, -1.15], cams: [0.08, 0.74, -1.67], cooling: [0.05, 0.69, -1.94], suspension: [0, 0.83, -1.28] },
    beam: [0.547, 0.74, -2.0],
  },
  mk4: {
    about: "1994 Toyota Supra MK4 Turbo in a workshop",
    panels: {
      hood: { name: "Hood", nodes: ["hood"], at: [0, 0.715, -1.96], on: "hood", facing: [0, 0.8, -0.6], time: 1.1 },
      doorL: { name: "Driver’s door", nodes: ["doorL"], at: [-0.88, 0.765, 0.53], on: "doorL", facing: [-1, 0, 0], time: 0.9 },
      doorR: { name: "Passenger door", nodes: ["doorR"], at: [0.88, 0.765, 0.53], on: "doorR", facing: [1, 0, 0], time: 0.9 },
      hatch: { name: "Hatch", nodes: ["hatch"], at: [0, 0.875, 2.19], on: "hatch", facing: [0, 0.3, 1], time: 1.2 },
      fuel: { name: "Fuel door", nodes: ["fuel"], at: [0.875, 0.735, 1.72], on: "fuel", facing: [1, 0.1, 0.2], time: 0.5 },
    },
    struts: [
      { node: "hood", body: [-0.64, 0.687, -1.83], panel: [-0.6, 0.755, -1.62], prop: true },
      ...both((s) => [{ node: "hatch", body: [0.625 * s, 0.945, 1.36], panel: [0.6 * s, 0.9, 1.8] }]),
    ],
    engine: [
      { id: "engine", name: "2JZ-GTE engine", at: [0, 0.79, -1.55], text: "3.0-liter inline six with an iron block, twin belt-driven cams and four valves per cylinder, 320 horsepower in the 1994 US Turbo." },
      { id: "ignition", name: "Ignition coils", when: "ecu=0,1", at: [0, 0.822, -1.16], text: "Hidden under this cover. There is no distributor: the engine computer decides when each coil fires." },
      { id: "intake", name: "Intake chamber", when: "engine=0,1", at: [-0.275, 0.82, -1.17], text: "Stores boosted air and feeds one runner to each cylinder." },
      { id: "throttle", name: "Twin throttle valves", when: "engine=0,1", at: [-0.285, 0.79, -1.45], text: "The gas pedal opens one. The traction control computer can close the other when the rear wheels spin." },
      { id: "intercooler", name: "Intercooler hose", when: "ic=0;engine=0,1", at: [-0.305, 0.735, -1.66], text: "Brings the compressed air back from the intercooler behind the front bumper, cooled and denser." },
      { id: "turbos", name: "Twin turbochargers", when: "turbo=0", at: [0.3, 0.665, -1.4], text: "They take turns. The first builds boost from low revs, the second joins in at around 4,000 rpm." },
      { id: "airflow", name: "Air cleaner and airflow meter", when: "air=0", at: [0.54, 0.722, -1.75], text: "Filters the air, then measures it so the engine computer knows how much fuel to inject." },
      { id: "cooling", name: "Radiator and fan", when: "cooling=0", at: [0.04, 0.665, -1.82], text: "The fan’s fluid coupling lets it ease off when the engine runs cool." },
      { id: "battery", name: "Battery", when: "weight=0", at: [-0.52, 0.72, -1.76], text: "Turns the starter and runs the lights." },
      { id: "fuses", name: "Fuse box", at: [-0.545, 0.77, -1.535], text: "Fuses and relays for the lights, the fan and the engine computer." },
      { id: "abs", name: "Anti-lock brake unit", at: [-0.585, 0.82, -1.03], text: "Eases the brake pressure many times a second when a wheel is about to lock." },
    ],
    mounts: { turbo: [0.32, 0.7, -1.3], manifold: [0.22, 0.63, -1.1], air: [0.46, 0.69, -1.72], ic: [-0.3, 0.77, -1.6], fuel: [-0.24, 0.78, -1.35], ecu1: [0.55, 0.78, -1.45], ecu2: [-0.04, 0.78, -1.2], engine1: [-0.49, 0.83, -1.15], engine2: [-0.28, 0.83, -1.15], cams: [0.08, 0.74, -1.62], cooling: [0.05, 0.7, -1.92], suspension: [0, 0.84, -1.26] },
    beam: [0.565, 0.631, -2.1],
  },
};

/** What there is to point out under the hood: factory parts still in place, then the upgrades. */
export const underHood = (id: CarId, levels: Levels): Component[] => {
  const home = GARAGE[id];
  const donor = engineOf(id, levels);
  const { engine, mounts } = GARAGE[donor];
  const move = MOVED[id + donor];
  const shift = (at: Point): Point => (move ? [at[0], at[1] + move[0], at[2] + move[1]] : at);
  const stays = ({ id }: { id: string }) => BODY.has(id);
  // In the older cars the 2JZ breathes through the 7M's air cleaner.
  const cleaner = GARAGE.mk3.engine.find(({ id }) => id === "airflow")!;
  const components = move
    ? [...engine.filter((part) => !stays(part)).map((part) => (part.id === "airflow" ? cleaner : { ...part, at: shift(part.at) })), ...home.engine.filter(stays)]
    : engine;
  return [
    ...components.filter(({ when }) => !when || shows(when, levels)),
    ...fittedParts(id, levels).flatMap(({ slot, id, name, text }) => {
      const own = home.mounts[id] ?? home.mounts[slot];
      const at = !move || BOLTED.has(id) || !(mounts[id] ?? mounts[slot]) ? own : slot === "air" ? GARAGE.mk3.mounts.air : shift((mounts[id] ?? mounts[slot])!);
      return at ? [{ id, name, text, at }] : [];
    }),
  ];
};
// What belongs to the car, whichever engine is in it.
const BODY = new Set(["cooling", "battery", "abs", "fuses"]);
const BOLTED = new Set<string>(["ecu1", "engine1", "cooling1", "suspension1", "weight1", "weight2"]);
// How far up and back each engine sits from its place in its own car, as in SWAPS of tuning.py.
const MOVED: Record<string, [up: number, back: number]> = { mk2mk3: [0, 0], mk2mk4: [-0.015, -0.04], mk3mk4: [-0.034, -0.03] };

export const panelIds = (exhibit: Exhibit) => Object.keys(exhibit.panels) as PanelId[];

type Orbit = { target: Point; yaw: number; pitch: number; distance: number };
/** Orbit for each view: what the camera circles, from where, and how close it may come. */
export const VIEWS: Record<Exclude<View, "cabin">, Orbit & { near: number; far: number; opens: PanelId[] }> = {
  outside: { target: [0, 0.62, 0], yaw: -2.42, pitch: 0.17, distance: 6.1, near: 3.1, far: 7.2, opens: [] },
  engine: { target: [0, 0.68, -1.42], yaw: -2.75, pitch: 0.74, distance: 2.25, near: 0.8, far: 3.4, opens: ["hood"] },
  trunk: { target: [0, 0.86, 1.6], yaw: -0.42, pitch: 0.42, distance: 2.9, near: 1.3, far: 4, opens: ["hatch"] },
};

/** Smooth start and stop for a panel on its way. */
export const ease = (t: number) => t * t * (3 - 2 * t);

/** One step of a panel towards open (1) or shut (0). */
export function advance(share: number, open: boolean, seconds: number, time: number) {
  const step = seconds / time;
  return open ? Math.min(1, share + step) : Math.max(0, share - step);
}

/** A closer look at the place an upgrade goes, which some panels must be open or shut for. */
export type Spot = Orbit & { view: Exclude<View, "cabin">; shuts?: PanelId[] };
const RIGHT = { view: "engine", yaw: 2.62, pitch: 0.72, distance: 1.25 } as const;
const LEFT = { view: "engine", yaw: -2.62, pitch: 0.72, distance: 1.35 } as const;
export const SPOTS: Record<Slot, Spot> = {
  swap: { view: "engine", target: [0, 0.66, -1.42], yaw: 2.8, pitch: 0.82, distance: 2 },
  turbo: { ...RIGHT, target: [0.24, 0.62, -1.38] },
  manifold: { ...RIGHT, target: [0.22, 0.62, -1.25] },
  air: { ...RIGHT, target: [0.36, 0.62, -1.62] },
  intake: { ...LEFT, target: [-0.24, 0.7, -1.42] },
  ic: { ...RIGHT, target: [0.12, 0.7, -1.45], distance: 1.75 },
  exhaust: { view: "outside", target: [-0.4, 0.4, 1.9], yaw: -0.5, pitch: 0.12, distance: 3.1, shuts: ["hatch"] },
  fuel: { ...LEFT, target: [-0.16, 0.7, -1.2], distance: 1.15 },
  ecu: { ...LEFT, target: [0, 0.74, -1.25], pitch: 0.95 },
  engine: { ...LEFT, target: [-0.2, 0.7, -1.3], distance: 1.55 },
  cams: { view: "engine", target: [0, 0.68, -1.45], yaw: 2.86, pitch: 0.68, distance: 1.3 },
  cooling: { view: "engine", target: [0, 0.6, -1.75], yaw: 2.95, pitch: 0.95, distance: 1.5 },
  tires: { view: "outside", target: [-0.6, 0.45, 1.1], yaw: -1.2, pitch: 0.12, distance: 3.1 },
  diff: { view: "outside", target: [0, 0.4, 1.9], yaw: -0.35, pitch: 0.05, distance: 3.2, shuts: ["hatch"] },
  brakes: { view: "outside", target: [-0.7, 0.36, -1.25], yaw: -1.75, pitch: 0.06, distance: 3.1 },
  suspension: { view: "engine", target: [0, 0.76, -1.3], yaw: 2.9, pitch: 0.72, distance: 1.75 },
  weight: { view: "outside", target: [0, 0.6, -0.9], yaw: 2.5, pitch: 0.42, distance: 4.2, shuts: ["hood"] },
};
