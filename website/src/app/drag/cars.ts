import type { Finish } from "./finishes";
import type { Look } from "./look";
import type { Tune } from "./tune";
import type { Levels } from "./upgrades";

// Everything that differs between the cars. The models themselves come from scripts/supra_model,
// which also fixes the positions below: metres, x to the right, y up, z towards the tail.

export type CarId = "mk2" | "mk3" | "mk4";
type Point = [x: number, y: number, z: number];

export type Car = {
  id: CarId;
  name: string;
  year: number;
  specs: string[];
  par: number; // quarter mile that starts to pay extra, s: a stock car, poorly launched
  drive: {
    redline: number;
    shift: number; // from here a shift counts as perfect
    ratios: number[];
    final: number;
    torque: [rpm: number, newtonMetres: number][]; // at full throttle and boost, straight between the points
    lag: number; // share of that torque missing until the turbo spools
    spool?: number; // times as quick to build boost as the factory turbos
    tire: number;
    mass: number;
    grip: number; // most the rear tires can push, N
    bite: number; // dropping the clutch at this rpm takes all of that grip, on an average run
    rolling: number;
    drag: number;
  };
  axles: [front: number, rear: number];
  hub: [x: number, y: number];
  eye: Point; // of the driver
  mirror: Point; // right door mirror as the driver sees it
  bulbs: [first: number, spacing: number, y: number]; // behind each tail lamp
  prints: Record<string, [x: number, y: number, width: number, height: number]>;
  needles: Record<string, (run: { rpm: number; mph: number; boost: number }) => number>; // degrees
  finishes?: Record<string, Partial<Finish>>;
  kit?: Levels; // upgrades fitted
  engine?: CarId; // whose engine is in it, if not its own
  tune?: Tune; // how it is set up, if not as it left the factory
  look?: Look;
};

export const CARS: Record<CarId, Car> = {
  mk2: {
    id: "mk2",
    name: "MK2",
    year: 1985,
    par: 17,
    specs: ["A60", "5M-GE", "5-speed"],
    drive: {
      redline: 6500,
      shift: 5900,
      ratios: [3.285, 1.894, 1.275, 1, 0.783], // W58
      final: 4.3,
      torque: [[0, 110], [1000, 150], [2000, 188], [3000, 212], [4400, 229.1], [5000, 218], [5600, 204.7], [6500, 155]], // 169 lb ft, 161 hp
      lag: 0,
      tire: 0.316,
      mass: 1430,
      grip: 7050,
      bite: 3500,
      rolling: 183,
      drag: 0.41,
    },
    axles: [-1.32, 1.295],
    hub: [0.735, 0.3128],
    eye: [-0.355, 1.112, 0.29],
    mirror: [0.93, 0.955, -0.43],
    bulbs: [0.335, 0.135, 0.655],
    prints: { plate: [1140, 860, 680, 340], badge: [1400, 1320, 240, 240] },
    needles: {
      tach: ({ rpm }) => 180 - (rpm / 1000) * 24.6,
      speedo: ({ mph }) => (mph < 20 ? 181 - mph * 0.9 : 163 - (mph - 20) * 1.5545),
    },
  },
  mk3: {
    id: "mk3",
    name: "MK3",
    year: 1989,
    par: 16,
    specs: ["A70", "7M-GTE", "5-speed"],
    drive: {
      redline: 6500,
      shift: 5900,
      ratios: [3.251, 1.955, 1.31, 1, 0.753], // R154
      final: 3.727,
      torque: [[0, 120], [1000, 180], [2000, 268], [3200, 344.4], [4000, 338], [5000, 316], [5600, 295], [6500, 226]], // 254 lb ft, 232 hp
      lag: 0.4,
      tire: 0.316,
      mass: 1690,
      grip: 9300,
      bite: 3900,
      rolling: 230,
      drag: 0.42,
    },
    axles: [-1.2975, 1.2975],
    hub: [0.735, 0.3157],
    eye: [-0.355, 1.112, 0.29],
    mirror: [0.88, 0.91, -0.288],
    bulbs: [0.365, 0.12, 0.7545],
    prints: { plate: [1100, 1220, 680, 340], badge: [1540, 1570, 240, 240] },
    needles: {
      tach: ({ rpm }) => 216 - (rpm / 8000) * 252,
      speedo: ({ mph }) => 216 - (mph / 160) * 252,
      boost: ({ boost }) => 158 - (0.15 + 0.67 * boost) * 136,
    },
    finishes: {
      paint: { color: [0.42, 0.006, 0.01] },
      leather: { color: [0.115, 0.113, 0.112] },
      insert: { color: [0.135, 0.133, 0.132] },
      carpet: { color: [0.075, 0.074, 0.074] },
      headliner: { color: [0.36, 0.355, 0.345] },
      pillar: { color: [0.12, 0.118, 0.116] },
    },
  },
  mk4: {
    id: "mk4",
    name: "MK4",
    year: 1994,
    par: 14.6,
    specs: ["A80", "2JZ-GTE", "6-speed"],
    drive: {
      redline: 6800,
      shift: 6200,
      ratios: [3.827, 2.36, 1.685, 1.312, 1, 0.793], // V160
      final: 3.266,
      torque: [[0, 130], [1000, 210], [2000, 325], [3000, 400], [4000, 427.1], [5000, 420], [5600, 406.9], [6800, 310]], // 315 lb ft, 320 hp
      lag: 0.3,
      tire: 0.3215,
      mass: 1660,
      grip: 10900,
      bite: 4400,
      rolling: 230,
      drag: 0.4,
    },
    axles: [-1.275, 1.275],
    hub: [0.762, 0.318],
    eye: [-0.355, 1.085, 0.4],
    mirror: [0.938, 0.94, -0.212],
    bulbs: [0.3597, 0.1087, 0.8155],
    prints: { plate: [1090, 1330, 680, 340], badge: [1052, 632, 240, 240] },
    needles: {
      tach: ({ rpm }) => 207.5 - (rpm / 1000) * 29.4,
      speedo: ({ mph }) => (mph < 20 ? 201 - mph * 1.075 : 179.5 - (mph - 20) * 1.49),
    },
    finishes: {
      paint: { color: [0.4, 0.405, 0.41], rough: 0.36, metal: 0.7 }, // Alpine Silver
      dash: { color: [0.026, 0.026, 0.028] },
      hard: { color: [0.017, 0.017, 0.018] },
      leather: { color: [0.021, 0.021, 0.023] },
      insert: { color: [0.03, 0.03, 0.033] },
      carpet: { color: [0.03, 0.03, 0.033] },
      headliner: { color: [0.16, 0.16, 0.166] },
      pillar: { color: [0.075, 0.075, 0.078] },
      stitch: { color: [0.034, 0.034, 0.036] },
      needle: { color: [0.9, 0.88, 0.84], lamp: [1, 0.62, 0.4] },
    },
  },
};
