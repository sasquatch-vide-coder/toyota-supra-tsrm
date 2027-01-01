import { CARS, type Car, type CarId } from "./cars";
import { readable } from "./physics/damage";
import { dressed, pigment, seen, type Look } from "./look";
import { arrival } from "./rival";
import { COUNTDOWN, LIMITS, Run, type Phase, type Told } from "./simulation";
import { classFor, partsFor, tuned, type Levels } from "./upgrades";
import { keep, recall } from "./storage";
import { dialed, sound, type Tune } from "./tune";

// Racing another player. Each browser drives its own car on its own countdown and tells the other how
// it is going, so a slow connection never costs anyone time: see rooms.ts for the server's part.

const NAME_KEY = "tsrm-drag-name";
export const NAME_LENGTH = 14;
export const PURSE = 500; // for beating another player, times what their car's class pays
const PHASES: Phase[] = ["ready", "countdown", "green", "running", "foul", "finished"];
export type Report = Told & {
  race: number; // 0 before the lights
  at: number; // s on their clock since the race was started
  hurt?: string; // what crashes did to the car
};
/** Everything a player says of themselves; each message replaces the one before. */
export type State = {
  name: string;
  car: CarId;
  levels: Levels;
  tune?: Tune;
  look?: Look;
  ready: number; // 0 until they are, and a new number each time
  crash?: boolean; // whether crashes damage the cars; only if both want that
  run?: Report;
};

export const report = (run: Run, race: number, at: number): Report => {
  const { damage } = run.vehicle;
  return { ...run.tell(), race, at: +at.toFixed(5), ...(damage && !damage.sound && { hurt: damage.write() }) };
};

export const cleanName = (name: unknown) =>
  typeof name === "string" ? name.replace(/[^\p{L}\p{N} '.-]/gu, "").replace(/\s+/g, " ").trimStart().slice(0, NAME_LENGTH) : "";
export const myName = () => cleanName(recall(NAME_KEY));
export const nameMe = (name: string) => keep(NAME_KEY, cleanName(name));

/** Another browser may send anything at all, so nothing is used that a real one could not have sent. */
export function understood(said: unknown): State | undefined {
  if (!said || typeof said !== "object") return;
  const { name, car, levels, tune, look, ready, run, crash } = said as Record<string, unknown>;
  if (typeof car !== "string" || !Object.hasOwn(CARS, car)) return;
  const id = car as CarId;
  const wanted = (levels && typeof levels === "object" ? levels : {}) as Levels;
  const fitted: Levels = {};
  // An engine decides which other parts there are.
  for (const part of partsFor(id)) if (part.slot === "swap" && wanted.swap === part.level) fitted.swap = part.level;
  for (const { slot, level } of partsFor(id, fitted)) if (slot !== "swap" && wanted[slot] === level) fitted[slot] = level;
  const state: State = { name: cleanName(name).trim(), car: id, levels: fitted, tune: sound(tune, fitted), look: seen(look), ready: typeof ready === "number" ? ready : 0, crash: crash === true };
  if (run && typeof run === "object") {
    const told = run as Record<string, unknown>;
    const within = (key: string, [least, most]: [number, number]) => typeof told[key] === "number" && told[key] >= least && told[key] <= most;
    const likely = within("race", [0, Number.MAX_VALUE]) && within("at", [0, 1e5]) && Object.entries(LIMITS).every(([key, limits]) => within(key, limits));
    const gears = tuned(id, fitted).drive.ratios.length;
    if (likely && PHASES.includes(told.phase as Phase) && Number.isInteger(told.gear) && +told.gear! <= gears && Number.isInteger(told.fault))
      state.run = { ...(told as Report), gas: told.gas === true, lift: told.lift === true, hurt: readable(told.hurt) ? told.hurt : undefined };
  }
  return state;
}

/** The car of another player, as they left it in their garage. */
export const carOf = ({ car, levels, tune, look }: Omit<State, "run">): Car => {
  const whole = dialed(tuned(car, levels), sound(tune, levels));
  return look ? dressed(whole, look) : whole;
};
/** Its colour here: their own, or that of the factory unless both are alike. */
export const coat = ({ car: theirs, look }: Omit<State, "run">, mine: CarId): [number, number, number] =>
  look?.paint ? pigment(look.paint) : theirs === mine ? [0.012, 0.06, 0.3] : ((CARS[theirs].finishes?.paint?.color as [number, number, number] | undefined) ?? [0.8, 0.8, 0.775]);

const SILENCE = 10; // s before a player who says nothing has lost the race

/**
 * The player in the other lane. Their last report is run on from there by the same physics, as reports
 * take a moment to arrive, and any difference with the next one is made up smoothly.
 */
export class Player {
  readonly run: Run;
  readonly pay: number;
  last?: Report;
  gone = false; // left during the race, or lost the connection
  private clock = 0;
  private started = false;
  private quiet = 0;
  /** How far the car is shown from where it is. */
  readonly offset = { x: 0, z: 0, yaw: 0 };

  constructor(
    readonly name: string,
    car: Car,
    readonly paint: [number, number, number],
  ) {
    this.run = new Run(car, () => 0.5, 1, "water");
    this.run.remote = true;
    this.pay = PURSE * classFor(car.id, car.kit ?? {}).pays;
  }

  /** Their car is in the beams, by their own word. */
  get staged() {
    return this.last?.phase === "ready" && this.run.staged;
  }
  start() {
    this.started = true;
    this.last = undefined;
    Object.assign(this.offset, { x: 0, z: 0, yaw: 0 });
    this.run.park("line");
    this.run.act();
  }

  advance(seconds: number) {
    this.quiet += seconds;
    if (this.started) {
      this.clock += seconds;
      if (this.quiet > SILENCE && !this.over) this.gone = true;
      if (this.quiet > 1.5 && this.over) return; // on to their next run already
    } else if (this.quiet > 1.5) return; // standing still, so there is nothing to tell
    const fade = Math.exp(-5 * seconds);
    for (const key of ["x", "z", "yaw"] as const) this.offset[key] *= fade;
    this.run.advance(seconds);
  }

  hear(told: Report) {
    if (this.gone || !!told.race !== this.started || (this.last && told.at < this.last.at)) return;
    const { offset, run } = this;
    const { vehicle } = run;
    const [x, z, yaw] = [vehicle.x + offset.x, vehicle.z + offset.z, vehicle.yaw + offset.yaw];
    const fresh = !this.last && !this.started;
    this.quiet = 0;
    this.last = told;
    run.hear(told);
    vehicle.damage?.hear(told.hurt);
    run.advance(this.started ? Math.min(1.5, Math.max(0, this.clock - told.at)) : 0.1);
    Object.assign(offset, { x: x - vehicle.x, z: z - vehicle.z, yaw: Math.atan2(Math.sin(yaw - vehicle.yaw), Math.cos(yaw - vehicle.yaw)) });
    // A car that was put back somewhere else does not glide there.
    if (fresh || Math.hypot(offset.x, offset.z) > 25) Object.assign(offset, { x: 0, z: 0, yaw: 0 });
  }

  /** Whether their race is over, by their own word. */
  get over() {
    return this.last?.phase === "finished" || this.last?.phase === "foul";
  }

  /** Who won, once that is certain: a car that is still on its way may already be home at their end. */
  result(mine: Run) {
    const line = arrival(mine);
    const theirs = this.last ? arrival(this.last) : Infinity;
    const known = mine.phase === "foul" || !!mine.fault || (mine.phase === "finished" && (this.gone || this.over || (this.last?.at ?? 0) >= line));
    return { won: known && line < theirs, margin: Number.isFinite(line) && Number.isFinite(theirs) ? Math.abs(line - theirs) : undefined, known };
  }
}


export type Message = {
  room?: string;
  race?: number;
  used?: unknown;
  foe?: unknown;
  here?: boolean;
  start?: number;
  pole?: boolean; // in front on the grid
  error?: "full" | "busy";
  lost?: boolean; // the connection, for now
};


export type Seat = { room: string; me: string };
const random = (length: number, letters: string) =>
  Array.from(crypto.getRandomValues(new Uint8Array(length)), (n) => letters[n % letters.length]).join("");

/** This tab's seat, which outlasts a trip to the garage. */
const seats = (key: string, track: string) => ({
  take: (room: string = track + random(8, "ABCDEFGHJKMNPQRSTUVWXYZ23456789")): Seat => ({ room, me: random(24, "abcdefghijklmnopqrstuvwxyz0123456789") }),
  recall(): Seat | undefined {
    try {
      const { room, me } = JSON.parse(sessionStorage.getItem(key) ?? "null") ?? {};
      if (typeof room === "string" && typeof me === "string") return { room, me };
    } catch {
      /* Nothing to go back to. */
    }
  },
  keep(value?: Seat) {
    try {
      if (value) sessionStorage.setItem(key, JSON.stringify(value));
      else sessionStorage.removeItem(key);
    } catch {
      /* A trip to the garage then ends the race. */
    }
  },
});
export const seat = seats("tsrm-drag-seat", "");
export const lagunaSeat = seats("tsrm-laguna-seat", "L");
export const invitation = (room: string) => `${location.origin}/drag${room.startsWith("L") ? "/laguna-seca" : ""}?race=${room}`;

/** The connection to the room, which comes back by itself when it drops. */
export function connect<Said extends object = State>({ room, me }: Seat, hear: (message: Message) => void) {
  let source: EventSource;
  let code = ""; // of the room, once the server has given this player a seat
  let latest: Said | undefined;
  let sending = false,
    unsent = false,
    closed = false;
  let watchdog: ReturnType<typeof setTimeout>;

  function open() {
    if (closed) return;
    source?.close();
    source = new EventSource(`/api/drag?room=${room}&me=${me}`);
    source.onmessage = ({ data }) => {
      listen();
      const message = JSON.parse(data) as Message;
      if (message.error) close();
      if (message.room) {
        code = message.room;
        void send();
      }
      hear(message);
    };
    source.onerror = () => {
      hear({ lost: true });
      if (source.readyState === EventSource.CLOSED) listen(2000);
    };
    listen();
  }
  // The server speaks up every 15 seconds. Silence means that the line is dead without saying so.
  function listen(patience = 40_000) {
    clearTimeout(watchdog);
    if (!closed) watchdog = setTimeout(open, patience);
  }
  // One message at a time, so they arrive in order; only the latest state matters.
  async function send() {
    unsent = true;
    if (sending || !code) return;
    sending = true;
    while (unsent && latest && !closed) {
      unsent = false;
      try {
        const { status } = await fetch("/api/drag", { method: "POST", body: JSON.stringify({ room: code, me, state: latest }) });
        if (status !== 429) continue; // a room that is gone comes back with the next hello
      } catch {
        /* Offline for the moment. */
      }
      unsent = true;
      await new Promise((resolve) => setTimeout(resolve, 400));
    }
    sending = false;
  }
  function close() {
    closed = true;
    clearTimeout(watchdog);
    source.close();
  }
  open();
  return {
    say(state: Said) {
      latest = state;
      void send();
    },
    leave() {
      close();
      void fetch("/api/drag", { method: "POST", body: JSON.stringify({ room: code || room, me, leave: true }), keepalive: true }).catch(() => {});
    },
    close,
  };
}
