import type { Car, CarId } from "./cars";
import { bestPass } from "./simulation";
import { carOf, cleanName, myName, understood } from "./online";
import { lapOf, paceOf } from "./laguna-seca/ace";
import type { Circuit } from "./laguna-seca/circuit";
import { read, type Trace } from "./laguna-seca/ghost";
import { power } from "./match";
import { keep, recall } from "./storage";
import { classFor, CLASSES } from "./upgrades";

// The best times of everybody who wants theirs on the board, by course and class. Each player has one in each.

export const COURSES = ["quarter-mile", "laguna-seca", "laguna-seca-wet"] as const;
export type Course = (typeof COURSES)[number];
export const COURSE_NAMES: Record<Course, string> = { "quarter-mile": "Quarter mile", "laguna-seca": "Laguna Seca", "laguna-seca-wet": "Laguna Seca in the rain" };
/** Goes up when the cars come to drive differently, as older times are then no longer comparable. */
export const RULES = 1;
export const SHOWN = 20; // on the board

/** One line of the board. */
export type Row = { id: string; name: string; car: CarId; hp: number; time: number };
/** What is known of the car that did it. */
type Setup = { car: string; levels: unknown; tune?: unknown; look?: unknown };
export type Entry = { course: Course; league: string; name: string; car: CarId; hp: number; time: number; setup: Setup; path?: readonly number[] };
export type Told = { course: Course; time: number; name: string; setup: Setup; path?: readonly number[] };

const WHOLE = 0.94; // share of the time that a perfect driver would need which is still believed
const PLAYER = /^[a-z0-9]{24}$/;
export const isPlayer = (key: unknown): key is string => typeof key === "string" && PLAYER.test(key);

/** Whether a car really can have gone round like this: along the whole road, on it, and no faster than any car goes. */
export function around({ time, path }: Trace, circuit: Circuit) {
  let way = 0, last: number | undefined, out = 0;
  for (let i = 0; i < path.length; i += 4) {
    const spot = circuit.locate(path[i], path[i + 1]);
    if (!spot) return false;
    const { along, off, station, share } = spot;
    if (Math.abs(off) > circuit.edge(off, station, share) + 3.4) out++;
    if (i && Math.hypot(path[i] - path[i - 4], path[i + 1] - path[i - 3]) > 10) return false; // 100 m/s
    if (last !== undefined) {
      const gone = along - last;
      way += gone - Math.round(gone / circuit.total) * circuit.total;
    }
    last = along;
  }
  return out < 4 && Math.abs(way - circuit.total) < 25 && time > 30;
}

/** Another browser may send anything, so a time only counts if a car like that could have done it. */
export function judged(said: unknown, circuit?: Circuit): Entry | undefined {
  const { course, time, name, setup, path } = (said && typeof said === "object" ? said : {}) as Record<string, unknown>;
  if (!COURSES.includes(course as Course) || typeof time !== "number" || !(time > 4 && time < 600)) return;
  const shown = cleanName(name).trim();
  const state = understood({ ...(setup && typeof setup === "object" ? setup : {}), name: shown });
  if (!shown || !state) return;
  const car = carOf(state);
  const entry: Entry = {
    course: course as Course, league: classFor(state.car, state.levels).name, name: shown, car: state.car, hp: power(car), time: Math.round(time * 1000) / 1000,
    setup: { car: state.car, levels: state.levels, tune: state.tune, look: state.look },
  };
  if (course === "quarter-mile") return time > WHOLE * bestPass(car, 1 / 120) ? entry : undefined;
  if (!circuit || circuit.wet !== (course === "laguna-seca-wet") || !Array.isArray(path) || path.length > 24_000) return;
  const lap = read(JSON.stringify({ time, path }));
  if (!lap || !around(lap, circuit) || time < WHOLE * lapOf(car, circuit, paceOf(car, circuit, 1))) return;
  return { ...entry, path: path as number[] };
}
export const isLeague = (name: unknown): name is string => CLASSES.some((one) => one.name === name);
export const isCourse = (name: unknown): name is Course => COURSES.includes(name as Course);

// ---------------------------------------------------------------- in the browser

const KEY = "tsrm-drag-player", SHARED = "tsrm-drag-times-shared";
const bestKey = (course: Course, league: string) => `tsrm-times-${course}-${league}`;
type Kept = Omit<Told, "name"> & { sent?: string };

/** Whether the player wants their times on the board. They need a name there. */
export const sharing = () => !!recall(SHARED) && !!myName();
/** What tells this player's times from others'. The server only keeps a fingerprint of it. */
function secret() {
  const saved = recall(KEY);
  if (isPlayer(saved)) return saved;
  const key = Array.from(crypto.getRandomValues(new Uint8Array(24)), (n) => "abcdefghijklmnopqrstuvwxyz0123456789"[n % 36]).join("");
  keep(KEY, key);
  return key;
}
export function mine(course: Course, league: string): Kept | undefined {
  try {
    const kept = JSON.parse(recall(bestKey(course, league)) ?? "null");
    if (kept && typeof kept.time === "number") return kept;
  } catch {
    /* None yet. */
  }
}
const post = (body: object) => fetch("/api/drag/times", { method: "POST", body: JSON.stringify({ key: secret(), ...body }) });

/** Puts a time on the board. */
async function send(league: string, kept: Kept) {
  const { sent: _, ...told } = kept;
  const response = await post({ entry: { ...told, name: myName() } });
  if (response.status === 422) return; // from before the cars changed, perhaps
  if (!response.ok) throw new Error(`The board did not take it (${response.status})`);
  const { id, place } = (await response.json()) as { id: string; place: number };
  // A better one may have come along meanwhile.
  if (mine(kept.course, league)?.time === kept.time) keep(bestKey(kept.course, league), JSON.stringify({ ...told, sent: id }));
  return place;
}
/** Remembers a time if it is the player's best in its class. Resolves to its place, if it went onto the board. */
export async function log(course: Course, car: Car, time: number, path?: readonly number[]) {
  const { id, kit = {}, tune, look } = car;
  const league = classFor(id, kit).name;
  if ((mine(course, league)?.time ?? Infinity) <= time) return;
  const kept: Kept = { course, time, setup: { car: id, levels: kit, tune, look }, ...(path && { path }) };
  keep(bestKey(course, league), JSON.stringify(kept));
  if (!sharing()) return;
  const place = await send(league, kept);
  return place && { place, league };
}
/** Starts putting this player's times on the board, with those they have already. */
export async function share() {
  keep(SHARED, "1");
  for (const course of COURSES)
    for (const { name } of CLASSES) {
      const kept = mine(course, name);
      if (kept && !kept.sent) await send(name, kept);
    }
}
/** Takes them all off again. */
export async function withdraw() {
  const response = await post({ forget: true });
  if (!response.ok) throw new Error("The times are still on the board");
  keep(SHARED, "");
  for (const course of COURSES)
    for (const { name } of CLASSES) {
      const kept = mine(course, name);
      if (kept) keep(bestKey(course, name), JSON.stringify({ ...kept, sent: undefined }));
    }
}
export async function board(course: Course, league: string, signal?: AbortSignal): Promise<Row[]> {
  const response = await fetch(`/api/drag/times?${new URLSearchParams({ course, league })}`, { signal });
  if (!response.ok) throw new Error("No board");
  return (await response.json()).rows;
}
/** Somebody's lap, with the car they drove. */
export async function lapBy(id: string): Promise<{ name: string; car: Car; lap: Trace } | undefined> {
  const response = await fetch(`/api/drag/times?${new URLSearchParams({ id })}`);
  if (!response.ok) return;
  const { name, setup, time, path } = await response.json();
  const state = understood({ ...setup, name });
  const lap = read(JSON.stringify({ time, path }));
  return state && lap && { name: state.name, car: carOf(state), lap };
}
