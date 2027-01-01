"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import { Camera, CloudRain, Flag, Maximize, Minimize, Mouse, RotateCcw, Timer, Trophy, Users, Volume2, VolumeX, Warehouse } from "lucide-react";
import { engineSound } from "../audio";
import { CARS, type Car, type CarId } from "../cars";
import { Fps } from "../Fps";
import { Film, type Showing } from "../film";
import { Board } from "../Board";
import { controller, type PadButton } from "../gamepad";
import { Gauge } from "../Gauge";
import { Lobby, type LobbyState } from "../Lobby";
import { myCar } from "../mine";
import { carOf, coat, connect, lagunaSeat, myName, type Message, type Seat } from "../online";
import { balance, dollars, earn } from "../purse";
import { Replay, Watch } from "../Replay";
import { ANYONE, ROOM } from "../rooms";
import { CAR_KEY, keep, recall } from "../storage";
import { Tape } from "../tape";
import { lapBy, log, type Row } from "../times";
import { classFor, fittedTo, shelf } from "../upgrades";
import { crashes, setCrashes } from "../crashes";
import { Hurt, hurtOf } from "../Hurt";
import { lanesOf } from "./ace";
import { cameras } from "./cameras";
import { loadCircuit, soaked, type Circuit } from "./circuit";
import { Drive, SECTORS, type Lap } from "./drive";
import { power } from "../match";
import { Ghost, packed, read, written } from "./ghost";
import { GUIDES, type Guide } from "./guide";
import { darkness, heard, Other, report, WORTH, yields, type State } from "./online";
import { CHOICES, entrants, LEVELS, purses, Race, type Entrant, type Rules } from "./race";
import { Tires, wheelsOf } from "./Tires";
import shared from "../drag.module.css";
import styles from "./laguna.module.css";

const garage = Object.values(CARS);
const [MANUAL, AIDS, RACE, GUIDE, ALONE] = ["tsrm-laguna-manual", "tsrm-laguna-aids-off", "tsrm-laguna-race", "tsrm-laguna-line", "tsrm-laguna-ghost-off"];
const WEATHER = "tsrm-laguna-rain";
// Laps in the rain are kept by themselves.
const bestKey = (id: CarId, wet: boolean) => `tsrm-${id}-laguna-seca${wet ? "-wet" : ""}`;
const ghostKey = (id: CarId, wet: boolean) => `tsrm-${id}-laguna-ghost${wet ? "-wet" : ""}`;
const GUIDE_NAMES: Record<Guide, string> = { full: "Full", braking: "Braking only", off: "Off" };
type Command = keyof Rules | "crash" | "times" | "replay" | "weather" | "ghost" | "guide" | "camera" | "sound" | "rescue" | "grid" | "manual" | "aids" | "up" | "down" | "previous" | "next" | CarId;
type Pedal = "gas" | "brake" | "stop" | "left" | "right";

/** The best lap in this car, with the time at every mark along it. */
function record(id: CarId, wet: boolean): { best?: Lap; marks: number[] } {
  try {
    const { time, sectors, marks } = JSON.parse(recall(bestKey(id, wet)) ?? "");
    if ([time, ...sectors, ...marks].every(Number.isFinite) && time > 30) return { best: { time, sectors, clean: true }, marks };
  } catch {
    /* None yet. */
  }
  return { marks: [] };
}

/** The kind of race the player chose last; alone on the track until they choose one. */
function agreed(): Rules {
  const rules: Rules = { rivals: 0, laps: 3, level: "regular" };
  try {
    const saved = JSON.parse(recall(RACE) ?? "{}");
    for (const key of Object.keys(CHOICES) as (keyof Rules)[]) if ((CHOICES[key] as unknown[]).includes(saved?.[key])) Object.assign(rules, { [key]: saved[key] });
  } catch {
    /* None yet. */
  }
  return rules;
}

const clock = (seconds: number) => `${Math.floor(seconds / 60)}:${(Math.floor((seconds % 60) * 1000) / 1000).toFixed(3).padStart(6, "0")}`;
const gap = (seconds: number, digits = 2) => (seconds < 0 ? "−" : "+") + Math.abs(seconds).toFixed(digits);

function readout(drive: Drive) {
  const { car, phase, speed, rpm, gear, along, lap, time, clean, last, best, behind, stuck, wrong, throttle, braking, sectors, manual } = drive;
  return {
    ...{ car, phase, speed, rpm, gear, along, lap, time, clean, last, best, behind, stuck, wrong, throttle, braking, manual },
    sectors: [...sectors],
    aids: drive.vehicle.assist,
    wheels: wheelsOf(drive),
    hurt: hurtOf(drive.vehicle),
    crippled: !!drive.vehicle.damage?.crippled,
    mending: drive.mending,
    fade: drive.vehicle.setup.discs?.fade ?? Infinity,
    x: drive.vehicle.x,
    z: drive.vehicle.z,
  };
}
type Readout = ReturnType<typeof readout>;

const sheen = ([r, g, b]: [number, number, number]) => `rgb(${[r, g, b].map((v) => Math.round(255 * Math.min(1, v) ** (1 / 2.4))).join(" ")})`;
const CLOSE = 25; // m between cars on the track that count as racing each other

/** How the race stands. */
function standing(race: Race, paid: boolean) {
  const { phase, me, order, rules, result, player, cut } = race;
  return {
    ...{ phase, result, cut, paid },
    lamp: player.light,
    since: phase === "racing" ? race.clock : 0,
    laps: rules.laps,
    lap: Math.min(rules.laps, me.lap),
    place: order.indexOf(me) + 1,
    rows: order.map((racer, i) => ({
      name: racer.name,
      car: racer.entrant.car.name,
      self: racer.self,
      paint: racer.entrant.paint && sheen(racer.entrant.paint),
      gap: i ? race.behind(racer, order[0]) : undefined,
      time: racer.finished,
      gone: racer.entrant.other?.gone,
      best: racer.laps.length ? Math.min(...racer.laps) : undefined,
      near: Math.abs(racer.progress - me.progress) < CLOSE,
      x: racer.drive.vehicle.x,
      z: racer.drive.vehicle.z,
    })),
  };
}
type Standing = ReturnType<typeof standing>;
/** The cars that came to race, each kind once. */
const kinds = (cars: readonly Car[]) => [...new Set(cars.map((car) => `${car.name} ${power(car).toLocaleString("en-US")} hp`))];
const onlinePurse = (car: Car, rules: Rules) => purses(car.kit ?? {}, car.id, { ...rules, rivals: 1, level: "pro" }).map((amount) => Math.round((amount * WORTH) / 10) * 10);
const nth = (place: number) => place + (["th", "st", "nd", "rd"][place] ?? "th");

/** The circuit from above, north up, with the cars on it. */
function Chart({ circuit, x, z, others = [], ghost }: { circuit: Circuit; x: number; z: number; others?: Standing["rows"]; ghost: { x?: number; z?: number } }) {
  const drawn = useMemo(() => {
    const at = (i: number) => `${circuit.z[i].toFixed(1)} ${(-circuit.x[i]).toFixed(1)}`;
    const between = (from: number, to: number) => {
      const steps = [];
      for (let i = Math.round(from / circuit.step); i <= to / circuit.step; i += 3) steps.push(at(i % circuit.n));
      return "M" + steps.join("L");
    };
    const xs = Array.from(circuit.z),
      ys = Array.from(circuit.x, (v) => -v);
    const [left, right, top, bottom] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
    const start = circuit.place(0);
    return {
      box: [left - 70, top - 70, right - left + 140, bottom - top + 140].join(" "),
      loop: between(0, circuit.total) + "Z",
      line: [circuit.place(0, 26), circuit.place(0, -26)].map((p) => `${p.z.toFixed(1)} ${(-p.x).toFixed(1)}`),
      start,
      corners: circuit.corners.filter(([no]) => no !== "8A" && no !== "1").map(([no, , , apex]) => {
        // On the outside of the bend, where there is room.
        const bend = circuit.place(apex + 40).yaw - circuit.place(apex - 40).yaw;
        const spot = circuit.place(apex, Math.sin(bend) > 0 ? -54 : 54);
        return { no, x: spot.z, y: -spot.x };
      }),
    };
  }, [circuit]);
  return (
    <svg className={styles.map} viewBox={drawn.box} aria-hidden="true">
      <path d={drawn.loop} className={styles.edge} />
      <path d={drawn.loop} className={styles.road} />
      <path d={`M${drawn.line.join("L")}`} className={styles.line} />
      {drawn.corners.map(({ no, x, y }) => (
        <text key={no} x={x} y={y + 16}>
          {no}
        </text>
      ))}
      {others.map((other) => !other.self && <circle key={other.name} cx={other.z} cy={-other.x} r={17} style={{ fill: other.paint }} />)}
      {ghost.x !== undefined && <circle cx={ghost.z} cy={-ghost.x} r={17} className={styles.ghost} />}
      <circle cx={z} cy={-x} r={21} />
    </svg>
  );
}

/** The corner the car is in or coming to. */
function cornerAt(circuit: Circuit, along: number) {
  const found = circuit.corners.find(([, , from, , to]) => along >= from - 170 && along <= to) ?? undefined;
  if (!found) return undefined;
  const [no, name] = found;
  return { no, name };
}

export default function Laguna() {
  const root = useRef<HTMLElement>(null);
  const screen = useRef<HTMLCanvasElement>(null);
  const router = useRouter();
  const command = useRef<(cmd: Command) => void>(() => {});
  const [rain, setRain] = useState<boolean>();
  const [circuit, setCircuit] = useState<Circuit>();
  const [run, setRun] = useState<Readout>();
  const [rules, setRules] = useState<Rules>();
  const [field, setField] = useState<"coming" | "missed">();
  const [stand, setStand] = useState<Standing>();
  const [against, setAgainst] = useState<string[]>([]);
  const [guide, setGuide] = useState<Guide>("full");
  const [haunted, setHaunted] = useState<{ on: boolean; time?: number; who?: string; x?: number; z?: number }>({ on: true });
  const [crash, setCrash] = useState(true); // crashes damage the cars
  const [times, setTimes] = useState(false); // the leaderboard is open
  const [posted, setPosted] = useState("");
  const haunt = useRef<(row: Row) => Promise<boolean>>(async () => false);
  const [online, setOnline] = useState(false); // the page to find another player
  const [lobby, setLobby] = useState<LobbyState>({});
  const [name, setName] = useState("");
  const chosen_ = useRef(0); // when the weather and the laps were chosen; outlasts a change of weather
  const net = useRef<{ join: (room?: string) => void; leave: () => void; rename: () => void }>({ join: () => {}, leave: () => {}, rename: () => {} });
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);
  const [arriving, setArriving] = useState<CarId>();
  const [missed, setMissed] = useState<CarId>();
  const [cockpit, setCockpit] = useState(false);
  const [muted, setMuted] = useState(false);
  const [padded, setPadded] = useState(false);
  const [full, setFull] = useState(false);
  const [fullscreenAvailable, setFullscreenAvailable] = useState(false);
  const reel = useRef<Film>(undefined); // the replay being watched
  const [showing, setShowing] = useState<Showing>();
  const [taped, setTaped] = useState(false); // there is something to watch
  const [done, setDone] = useState<{ lap: Lap; before?: Lap; at: number }>(); // the lap just finished, for a moment

  useEffect(() => setRain(!!recall(WEATHER)), []);
  useEffect(() => {
    if (rain === undefined) return;
    const wet = rain;
    setReady(false);
    const canvas = screen.current!;
    setFullscreenAvailable(document.fullscreenEnabled);
    const ending = new AbortController();
    const { signal } = ending;
    let track: Circuit | undefined;
    let current: Drive;
    let wanted = agreed();
    let race: Race | undefined, // if there are others to race
      entered: Entrant[] = [],
      gathered = false, // their cars stand on the grid
      paid = false;
    let renderer: Awaited<ReturnType<typeof import("./renderer").createRenderer>>;
    let audio: ReturnType<typeof engineSound> | undefined;
    let view = false,
      silent = false,
      swapping = false;
    let previous = 0,
      lastPaint = 0,
      frame = 0,
      shook = 0;
    let stood = 0,
      filmed = false;
    let shown: ReturnType<typeof setTimeout> | undefined;
    const keys: Record<Pedal, boolean> = { gas: false, brake: false, stop: false, left: false, right: false };
    let pad = { gas: 0, brake: 0, steer: 0 };
    const xbox = controller();
    let ghost: Ghost | undefined; // the best lap in this car, to chase when there is nobody else
    let guest: { name: string; ghost: Ghost } | undefined; // somebody else's lap to chase instead
    let chasing = !recall(ALONE);
    let ahead = false; // whether the ghost is on the track now
    let painted = GUIDES.find((one) => one === recall(GUIDE)) ?? GUIDES[0];
    let tape: Tape | undefined; // of the last drive
    let over: AbortController | undefined; // ends the replay
    let stands: ReturnType<typeof cameras> | undefined;
    // Another player: the seat in the room, the line to it, what they said last, and the race with them.
    let place: Seat | undefined, link: ReturnType<typeof connect<State>> | undefined, other: State | undefined;
    let here = false,
      lost = false,
      pole = true, // in front on the grid, next time
      front = true, // and this time
      set = 0, // when the player said to be ready
      lifted = false, // the gas, since they came to the grid
      joined = 0; // the race that is on
    let told: ReturnType<typeof report> | undefined;

    /** Films everybody from the moment they set off. */
    function film(dt: number) {
      if (current.phase === "ready") return;
      const cars = [current, ...others()];
      if (!tape || tape.cars.length !== cars.length || tape.cars.some((car, i) => car !== cars[i])) tape = new Tape(cars);
      tape.note(dt);
    }
    function forget() {
      tape = undefined;
      setTaped(false);
    }
    function watch() {
      if (!renderer || !tape || tape.length < 1 || set) return;
      (Object.keys(keys) as Pedal[]).forEach((which) => press(which, false));
      over = new AbortController();
      stands ??= cameras(track!);
      const names = ["You", ...(race?.rivals.map(({ name }) => name) ?? [])];
      const film = new Film(tape, names.slice(0, tape.cars.length), stands, canvas, over.signal);
      // After a race from the start, after a drive alone the last minute of it.
      if (!race) film.seek(Math.max(tape.from, tape.to - 60));
      xbox.settle();
      reel.current = film;
      setShowing(film.state);
      hear();
    }
    function project(now: number) {
      const film = reel.current!;
      const dt = Math.min(0.1, Math.max(0, (now - previous) / 1000));
      previous = now;
      const { gas, brake, look, move, pressed, used } = xbox.read();
      if (used) setPadded(true);
      film.hold({ gas, brake, look, move, pressed });
      if (film.over) {
        over?.abort();
        reel.current = undefined;
        setShowing(undefined);
        xbox.settle();
        show();
        return;
      }
      film.advance(dt);
      const [mine, ...rest] = film.cast;
      const inside = film.angle === "cockpit" && film.focus === 0;
      renderer!.draw(mine, inside, now, false, rest, undefined, film.view);
      film.drawn(canvas, "supra-laguna-seca");
      const on = film.cast[film.focus];
      audio?.update(on, silent || document.hidden || film.paused, undefined, film.cast.filter((one) => one !== on));
      setShowing(film.state);
    }

    /** A car as the player left it in the garage, waiting on the grid. */
    function enter(id: CarId) {
      forget();
      filmed = false;
      current = new Drive(myCar(id), track!);
      const { best, marks } = record(id, wet);
      current.best = best;
      current.bestMarks = marks;
      current.manual = !!recall(MANUAL);
      current.vehicle.assist = !recall(AIDS);
      const lap = read(recall(ghostKey(id, wet)));
      ghost = lap && new Ghost(current.car, track!, lap);
      ahead = false;
      summon();
      setDone(undefined);
      assemble();
    }
    /** Finds out who is to race, the other player before any computer, and has them brought. */
    function assemble() {
      set = 0;
      if (other) entered = [{ name: title(other), paint: coat(other, current.car.id), car: carOf(other), lanes: lanesOf(carOf(other), track!, 0.6) }];
      else entered = wanted.rivals ? entrants(current.car, track!, wanted) : [];
      line();
      show();
      void gather();
      tell();
      showLobby();
    }
    const title = ({ name, car }: State) => (place?.room === ANYONE.laguna || !name ? CARS[car].name + " driver" : name);
    const foe = () => race?.rivals[0]?.entrant.other;
    /** Whether both are to race on the same track, and just as far. */
    const agreeing = () => !!other && other.wet === wet && other.laps === wanted.laps;

    function showLobby(error?: Message["error"]) {
      const open = place?.room === ANYONE.laguna;
      setLobby({
        room: place && (open ? "" : place.room),
        open,
        lost,
        error,
        ready: !!set,
        foe: other && { name: title(other), car: CARS[other.car].name, league: classFor(other.car, other.levels).name, ready: !!other.ready, here: here && agreeing(), crash: !!other.crash },
      });
    }
    function tell() {
      if (!place || !current) return;
      const { id, kit = {}, tune, look } = current.car;
      link?.say({ name: place.room === ANYONE.laguna ? "" : myName(), car: id, levels: kit, tune, look, ready: set, crash: crashes(), wet, laps: wanted.laps, chosen: chosen_.current, run: told });
    }
    /** Tells the other player how the race is going. What was said last stands until the next one. */
    function progress() {
      if (!joined || !race) return;
      told = report(current, joined, race.since, race.me.laps, race.me.finished);
      tell();
    }
    /** Takes over the other's choice of weather and laps, if it is the later one. */
    function adopt() {
      if (!other || !waiting() || joined || !yields({ wet, laps: wanted.laps, chosen: chosen_.current }, other)) return;
      chosen_.current = other.chosen;
      if (other.laps !== wanted.laps) {
        wanted = { ...wanted, laps: other.laps };
        keep(RACE, JSON.stringify(wanted));
        set = 0;
        line();
        show();
      }
      if (other.wet !== wet) {
        set = 0;
        keep(WEATHER, other.wet ? "1" : "");
        setRain(other.wet);
      }
      tell();
    }
    function begin(id: number, first: boolean) {
      set = 0;
      if (!other || !entered[0]) return;
      if (reel.current) {
        over?.abort();
        reel.current = undefined;
        setShowing(undefined);
      }
      setTimes(false);
      setDone(undefined);
      forget();
      filmed = false;
      tick(performance.now());
      joined = id;
      front = first;
      line();
      foe()?.start(id);
      race!.go();
      progress();
      show();
      showLobby();
    }
    function join(room?: string) {
      const saved = lagunaSeat.recall();
      link?.close();
      // Whoever invites has chosen the weather and the laps.
      if (!room) chosen_.current = Math.max(1, chosen_.current);
      place = saved && saved.room === room ? saved : lagunaSeat.take(room);
      lagunaSeat.keep(place);
      other = told = undefined;
      set = 0;
      lost = false;
      link = connect<State>(place, listen);
      setOnline(true);
      tell();
      showLobby();
    }
    function leave(error?: Message["error"]) {
      link?.[error ? "close" : "leave"]();
      const had = other;
      place = link = other = undefined;
      set = 0;
      lagunaSeat.keep();
      if (had && waiting() && !joined) assemble();
      showLobby(error);
    }
    function listen(message: Message) {
      if (signal.aborted) return;
      if (message.error) return leave(message.error);
      if (message.lost || message.room) lost = !!message.lost;
      const turned = message.pole !== undefined && !message.start && message.pole !== pole;
      if (message.pole !== undefined && !message.start) pole = message.pole;
      if (message.foe !== undefined) {
        const car = (state?: State) => state && JSON.stringify([state.car, state.levels, state.tune, state.look, state.name, state.crash]);
        const before = car(other);
        other = heard(message.foe);
        here = !!message.here;
        const rival = joined ? foe() : undefined;
        if (rival) {
          tick(performance.now());
          const run = other?.run;
          if (run?.race === rival.race) rival.hear(run);
          else if (rival.last && !rival.last.finished) rival.gone = true;
        } else if (waiting()) {
          // Whoever shows up during a drive alone waits for the end of it.
          if (car(other) !== before) assemble();
          else if (turned && other) line();
          adopt();
        }
        if (!other) set = 0;
      }
      // The server started the race while this player's line was down.
      if (message.start) begin(message.start, !!message.pole);
      else if (set && message.used === set && message.race) begin(message.race, !message.pole);
      showLobby();
    }
    net.current = { join, leave: () => leave(), rename: tell };
    /** Fetches the car the ghost drives. Without it the track is only a little emptier. */
    function summon() {
      const one = chased();
      if (one && chasing) void renderer?.haunt(one.drive.car).catch(console.error);
    }
    const chased = () => guest?.ghost ?? ghost;
    haunt.current = async ({ id }) => {
      const found = await lapBy(id);
      if (!found || signal.aborted || !track || !current || current.phase !== "ready") return false;
      guest = { name: found.name, ghost: new Ghost(found.car, track, found.lap) };
      chasing = true;
      keep(ALONE, "");
      // Nobody else is on the track with it.
      if (wanted.rivals) {
        wanted = { ...wanted, rivals: 0 };
        keep(RACE, JSON.stringify(wanted));
        entered = [];
        forget();
        line();
        void gather();
      }
      summon();
      show();
      return true;
    };
    /** Paints the racing line on the road, or some of it. */
    function showLine(next: Guide) {
      painted = next;
      setGuide(next);
      renderer?.guide(next);
    }
    /** Lines everybody up for the start. */
    function line() {
      paid = false;
      setAgainst(kinds(entered.map((one) => one.car)));
      const { car } = current;
      current.held = false;
      current.angle = undefined;
      current.vehicle.shelter = 0;
      current.manual = !!recall(MANUAL);
      lifted = false;
      if (entered.length && other) {
        entered[0].other = new Other(entered[0].car, track!);
        race = new Race(current, lanesOf(car, track!, 0.6), entered, wanted, onlinePurse(car, wanted), Math.random, { place: (joined ? front : pole) ? 0 : 1, dark: darkness(joined) });
        entered[0].other.show(0);
        race.ready = gathered;
      } else if (entered.length) {
        const levels = fittedTo(car.id, shelf(car.id));
        race = new Race(current, lanesOf(car, track!, 0.6), entered, wanted, purses(levels, car.id, wanted));
        race.ready = gathered;
      } else {
        race = undefined;
        current.light = -1;
        current.grid();
      }
      arm();
      drive();
    }
    /** Lets crashes do damage if the player wants that, and the other one too. */
    function arm() {
      const on = crashes() && (!other || !!other.crash);
      setCrash(crashes());
      current.vehicle.breakable(on);
      for (const { drive } of race?.rivals ?? []) drive.vehicle.breakable(on);
    }
    /** Has the others' cars brought to the grid. */
    async function gather() {
      if (!renderer) return;
      gathered = false;
      if (race) race.ready = false;
      setField(entered.length ? "coming" : undefined);
      const cars = entered;
      try {
        if (!(await renderer.field(cars)) || cars !== entered) return;
        gathered = true;
        if (race) race.ready = true;
        setField(undefined);
      } catch (error) {
        console.error(error);
        if (!signal.aborted && cars === entered) setField("missed");
      }
    }
    function show(now = 0) {
      setRun(readout(current));
      setRules(wanted);
      const one = chased();
      setHaunted({ on: chasing, time: one?.lap.time, who: guest?.name, ...(ahead && { x: one!.drive.vehicle.x, z: one!.drive.vehicle.z }) });
      // Nobody reads the order of the race faster than this.
      if (now && now - stood < 100) return;
      stood = now;
      setStand(race && standing(race, paid));
    }
    const others = () => race?.rivals.map(({ entrant, drive }) => entrant.other?.seen ?? drive) ?? [];
    const waiting = () => current.phase === "ready";
    function drive() {
      if (!current) return;
      const keyed = Number(keys.left) - Number(keys.right);
      Object.assign(current, {
        gas: keys.gas ? 1 : pad.gas,
        brake: keys.brake || keys.stop ? 1 : pad.brake,
        steer: keyed || pad.steer,
        keys: !!keyed || !pad.steer,
      });
    }
    function hear() {
      if (silent || !window.AudioContext) return;
      audio ??= engineSound(true, wet);
      audio.resume();
    }
    function tick(now: number) {
      // Another player does not wait for this one to come back to the page.
      const dt = Math.min(joined ? 5 : 0.25, Math.max(0, (now - previous) / 1000));
      previous = Math.max(previous, now);
      if ((document.hidden && !joined) || !renderer) return;
      const { last, best, knock } = current;
      if (race) race.advance(dt);
      else current.advance(dt);
      foe()?.show(dt);
      if (other && waiting() && !joined) {
        if (!current.gas) lifted = true;
        else if (lifted && !set && gathered && here && agreeing()) {
          set = Date.now();
          tell();
          showLobby();
        }
      }
      film(dt);
      if (!!tape !== filmed) setTaped((filmed = !!tape));
      if (race?.result && !paid) {
        paid = true;
        if (race.result.pay.total) earn(race.result.pay.total);
        progress();
      }
      if (current.last && current.last !== last) {
        const { time, clean, path } = current.last;
        setPosted("");
        if (clean && path)
          void log(wet ? "laguna-seca-wet" : "laguna-seca", current.car, time, packed({ time, path }))
            .then((went) => went && !signal.aborted && setPosted(`${nth(went.place)} on the ${went.league} leaderboard`))
            .catch(() => !signal.aborted && setPosted("Couldn’t post this lap to the leaderboard"));
        if (clean && path && (!ghost || time < ghost.lap.time)) {
          keep(ghostKey(current.car.id, wet), written({ time, path }));
          ghost = new Ghost(current.car, track!, { time, path });
          summon();
        }
        setDone({ lap: current.last, before: best, at: now });
        clearTimeout(shown);
        shown = setTimeout(() => setDone(undefined), 7000);
        if (current.best === current.last) {
          const { time, sectors } = current.best;
          keep(bestKey(current.car.id, wet), JSON.stringify({ time, sectors, marks: current.bestMarks.map((t) => Math.round(t * 1000) / 1000) }));
        }
      }
      if (current.knock > knock + 0.5) xbox.rumble(Math.min(1, 0.3 + current.knock / 12), 0.5, 260);
      else if (now - shook > 90 && xbox.live()) {
        const felt = (what: string) => current.vehicle.wheels.some(({ load, ground }) => load > 200 && ground.surface.feel === what) && current.speed > 4;
        const sliding = current.vehicle.wheels.some((wheel) => wheel.slip > 1.4 && Math.hypot(wheel.slide, wheel.vSide) > 1.5 && wheel.load > 200);
        const [strong, weak] = felt("curb") ? [0.35, 0.3] : felt("loose") ? [0.22, 0.45] : sliding ? [0.05, 0.3] : [0, 0];
        if (strong) {
          shook = now;
          xbox.rumble(strong, weak, 120);
        }
      }
      ahead = !!chased() && chasing && !race && current.lap > 0 && chased()!.at(current.time);
      audio?.update(current, silent || document.hidden, undefined, others());
    }

    /** Does what the controller says. */
    function play() {
      const { gas, brake, steer, look, pressed, used } = xbox.read();
      if (used) setPadded(true);
      const open = root.current?.querySelector<HTMLDialogElement>("dialog[open]");
      if (open) {
        if (pressed.includes("B")) open.close();
        return;
      }
      renderer?.look(...look);
      pad = { gas, brake, steer };
      drive();
      if (pressed.length) hear();
      const parked = current.phase === "ready";
      const choosing = wanted.rivals > 0 || !!other;
      const does: Partial<Record<PadButton, Command>> = {
        RB: "up",
        LB: "down",
        B: "rescue",
        Menu: "grid",
        Y: "camera",
        View: "guide",
        ...((race?.result || parked) && { RS: "replay" }),
        ...(parked && { LS: "weather", Menu: unmet() ? "grid" : "crash", Left: "previous", Right: "next", Up: "manual", Down: "aids", A: "rivals", ...(choosing ? { LB: "laps", RB: "level" } : { LB: "ghost" }) }),
      };
      for (const button of pressed) {
        if (button === "X" && parked) router.push("/drag/garage");
        else if (does[button]) command.current(does[button]);
      }
    }

    let rest = "";
    function animate(now: number) {
      frame = requestAnimationFrame(animate);
      if (document.hidden || !renderer) return;
      if (reel.current) return project(now);
      play();
      const { phase, rpm, gas, brake, steer, vehicle } = current;
      const stands = [phase, rpm.toFixed(), vehicle.x.toFixed(3), vehicle.z.toFixed(3), vehicle.controls.steer.toFixed(3)].join();
      const idle = stands === rest && !gas && !brake && !steer && phase !== "countdown";
      rest = stands;
      const resting = idle && !renderer.held();
      if (resting && now - lastPaint < 1000 / 24) return;
      lastPaint = now;
      tick(now);
      renderer.draw(current, view, now, resting, others(), ahead ? chased()!.drive : undefined);
      if (!idle || phase === "running") show(now);
    }

    async function swap(id: CarId) {
      if (!renderer || swapping || current.phase !== "ready" || id === current.car.id) return;
      swapping = true;
      setMissed(undefined);
      setArriving(id);
      try {
        await renderer.load(CARS[id]);
        if (signal.aborted || current.phase !== "ready") return;
        enter(id);
        keep(CAR_KEY, id);
        await renderer.place(current.car);
      } catch (error) {
        console.error(error);
        if (!signal.aborted) setMissed(id);
      } finally {
        swapping = false;
        setArriving(undefined);
      }
    }

    command.current = (cmd) => {
      if (!renderer || (reel.current && cmd !== "sound")) return;
      if (cmd === "replay") return watch();
      if (cmd === "crash") {
        // In the middle of a race the rules stay what they were.
        if (race && !waiting()) return;
        setCrashes(!crashes());
        set = 0;
        arm();
        tell();
        showLobby();
        return show();
      }
      if (cmd === "times") return void (waiting() && !set && setTimes(true));
      if (cmd in CARS) return void swap(cmd as CarId);
      if (cmd === "weather") {
        // Another sky and another road: the whole place is built anew.
        if (!waiting() || swapping) return;
        chosen_.current = Date.now();
        set = 0;
        tell();
        keep(WEATHER, wet ? "" : "1");
        setRain(!wet);
        return;
      }
      const parked = waiting();
      if (cmd in CHOICES) {
        // The next choice of who to race, how far, or against how good a driver.
        if (!parked || swapping || (other && cmd !== "laps")) return;
        const key = cmd as keyof Rules, all = CHOICES[key] as unknown[];
        wanted = { ...wanted, [key]: all[(all.indexOf(wanted[key]) + 1) % all.length] };
        keep(RACE, JSON.stringify(wanted));
        forget();
        filmed = false;
        if (cmd === "laps") chosen_.current = Date.now();
        if (other) {
          set = 0;
          line();
          show();
          tell();
          return showLobby();
        }
        const before = entered;
        entered = wanted.rivals ? entrants(current.car, track!, wanted) : [];
        // The same people in the same cars are there already.
        const same = gathered && entered.length === before.length && entered.every(({ name, car }, i) => name === before[i].name && car.id === before[i].car.id);
        line();
        show();
        if (!same) void gather();
        return;
      }
      // On the grid the keys that change gear change the car.
      if (parked && (cmd === "up" || cmd === "down") && !padHeld()) cmd = cmd === "up" ? "next" : "previous";
      if (cmd === "previous" || cmd === "next") {
        const step = cmd === "next" ? 1 : garage.length - 1;
        return void swap(garage[(garage.indexOf(CARS[current.car.id]) + step) % garage.length].id);
      }
      if (!reel.current) tick(performance.now());
      if (cmd === "camera") setCockpit((view = !view));
      else if (cmd === "sound") {
        setMuted((silent = !silent));
        hear();
        audio?.update(current, silent, undefined, others());
      } else if (cmd === "manual") {
        current.manual = !current.manual;
        keep(MANUAL, current.manual ? "1" : "");
      } else if (cmd === "ghost") {
        // From somebody else's lap to the player's own, to none.
        if (guest && chasing) guest = undefined;
        else chasing = !chasing;
        keep(ALONE, chasing ? "" : "1");
        summon();
      } else if (cmd === "guide") {
        showLine(GUIDES[(GUIDES.indexOf(painted) + 1) % GUIDES.length]);
        keep(GUIDE, painted);
      } else if (cmd === "aids") {
        current.vehicle.assist = !current.vehicle.assist;
        keep(AIDS, current.vehicle.assist ? "" : "1");
      } else if (cmd === "rescue") {
        if (race?.phase === "racing") race.rescue(race.me);
        else if (!race && !parked) current.rescue();
      } else if (cmd === "grid") {
        setDone(undefined);
        const against = entered.length > 0 && !!entered[0].other;
        // The other player still has to hear how it ended; who leaves before the end gives up.
        if (joined && !race?.result) told = undefined;
        joined = 0;
        if (against || other || set) {
          assemble();
          adopt();
        } else {
          line();
          if (unmet()) void gather();
        }
      } else if (current.manual && !current.held) current.shift(cmd === "up" ? 1 : -1);
      show();
    };
    const unmet = () => entered.length > 0 && !gathered;
    /** Whether the controller is what the player is using. */
    const padHeld = () => root.current?.dataset.pad === "true";

    const pedals: Record<string, Pedal> = {
      ...{ KeyW: "gas", KeyS: "brake", KeyA: "left", KeyD: "right", Space: "stop" },
      ...{ ArrowUp: "gas", ArrowDown: "brake", ArrowLeft: "left", ArrowRight: "right" },
    };
    const commands: Record<string, Command> = { KeyE: "up", KeyQ: "down", KeyC: "camera", KeyM: "sound", KeyR: "rescue", KeyG: "grid", KeyT: "manual", KeyH: "guide", KeyV: "ghost", KeyB: "replay", KeyJ: "times", KeyN: "weather", KeyK: "crash", KeyO: "rivals", KeyL: "laps", KeyP: "level" };
    function press(which: Pedal, held: boolean) {
      if (!renderer || keys[which] === held) return;
      tick(performance.now());
      keys[which] = held;
      drive();
      if (held) hear();
    }
    window.addEventListener("keydown", (event) => {
      if (event.altKey || event.ctrlKey || event.metaKey || event.target instanceof HTMLInputElement) return;
      const { code, target } = event;
      if (target instanceof Element && target.closest("dialog")) return;
      if (reel.current) {
        if (target instanceof HTMLButtonElement && target.matches(":focus-visible") && (code === "Space" || code === "Enter")) return;
        setPadded(false);
        if (reel.current.key(code, true)) event.preventDefault();
        else if (code === "KeyM" && !event.repeat) command.current("sound");
        return;
      }
      if (code === "Space" && target instanceof HTMLButtonElement && target.matches(":focus-visible")) return;
      if (!(code in pedals) && !(code in commands)) return;
      setPadded(false);
      if (root.current) root.current.dataset.pad = "false";
      event.preventDefault();
      if (code in pedals) press(pedals[code], true);
      else if (!event.repeat) command.current(commands[code]);
    }, { signal });
    window.addEventListener("keyup", ({ code }) => (reel.current ? reel.current.key(code, false) : code in pedals && press(pedals[code], false)), { signal });
    window.addEventListener("blur", () => reel.current?.release() ?? (Object.keys(keys) as Pedal[]).forEach((which) => press(which, false)), { signal });
    document.addEventListener("fullscreenchange", () => setFull(!!document.fullscreenElement), { signal });
    document.addEventListener("visibilitychange", () => {
      previous = performance.now();
      if (current && !reel.current) audio?.update(current, document.hidden || silent, undefined, others());
    }, { signal });
    canvas.addEventListener("webglcontextlost", () => {
      setFailed(true);
      ending.abort();
    }, { signal });

    Promise.all([loadCircuit(signal), import("./renderer")])
      .then(async ([loaded, module]) => {
        if (signal.aborted) return;
        track = wet ? soaked(loaded) : loaded;
        setCircuit(track);
        enter((garage.find((car) => car.id === recall(CAR_KEY)) ?? CARS.mk2).id);
        renderer = await module.createRenderer(canvas, signal, track, current.car);
        previous = performance.now();
        if (!renderer || signal.aborted) return;
        showLine(painted);
        summon();
        renderer.draw(current, view, previous);
        void gather();
        setReady(true);
        // An invitation, or the seat from before a trip to the garage.
        setName(myName());
        const invited = new URLSearchParams(location.search).get("race")?.toUpperCase() ?? "";
        if (ROOM.test(invited) && invited.startsWith("L")) {
          history.replaceState(null, "", location.pathname);
          join(invited);
        } else if (lagunaSeat.recall()) join(lagunaSeat.recall()!.room);
        frame = requestAnimationFrame(animate);
      })
      .catch((error) => {
        if (signal.aborted) return;
        console.error(error);
        setFailed(true);
      });

    let spoken = "";
    // Browsers slow this down on a hidden page, but keep it going.
    const reports = setInterval(() => {
      if (!place || !joined || !race) return;
      if (document.hidden) tick(performance.now());
      // Nothing new to tell of a car that stands still, except now and then that it is still there.
      const { x, z } = current.vehicle;
      const news = [current.phase, x.toFixed(2), z.toFixed(2), current.rpm.toFixed(), current.gas, current.brake, Math.floor(race.since)].join();
      if (news === spoken) return;
      spoken = news;
      progress();
    }, 100);

    signal.addEventListener("abort", () => {
      clearInterval(reports);
      link?.close(); // the seat stays free for a while
      net.current = { join: () => {}, leave: () => {}, rename: () => {} };
      cancelAnimationFrame(frame);
      clearTimeout(shown);
      over?.abort();
      reel.current = undefined;
      setShowing(undefined);
      audio?.dispose();
      command.current = () => {};
    }, { once: true });
    return () => ending.abort();
  }, [router, rain]);

  const key = (keyboard: string, xbox: string) => <kbd>{padded ? xbox : keyboard}</kbd>;
  const parked = run?.phase === "ready";
  const corner = circuit && run && !parked ? cornerAt(circuit, run.along) : undefined;
  const again = run && run.lap > 0;
  const racing = stand && !parked ? stand : undefined;
  const over = racing?.result;
  const chosen = run?.car.id;
  const pays = useMemo(() => (rules && lobby.foe && run ? onlinePurse(run.car, rules) : rules?.rivals && chosen ? purses(fittedTo(chosen, shelf(chosen)), chosen, rules) : []), [rules, chosen, lobby.foe]); // eslint-disable-line react-hooks/exhaustive-deps
  const gone = racing && !over && racing.rows.find((row) => row.gone);
  const note = !run || parked || over || racing?.phase === "lights"
    ? ""
    : gone
      ? `${gone.name} left the race. Finish it to win.`
    : racing?.cut
      ? "Back to where you left the track"
      : run.wrong > 0.8
        ? "Wrong way"
        : run.mending > 0
          ? `Fixing the car, ${Math.ceil(run.mending)} s`
        : run.stuck > 1.2
          ? "Back on the road"
          : racing
            ? "" // off the track only costs time
            : !again
              ? "The clock starts at the line"
              : !run.clean
                ? "Off the track, this lap doesn’t count"
                : "";
  const splits = run && [...SECTORS, 0].map((_, i) => {
    const at = done ? done.lap.sectors[i] : run.sectors[i];
    const best = (done ? done.before : run.best)?.sectors[i];
    return at === undefined ? undefined : { at, by: best === undefined ? undefined : at - best };
  });
  const late = !done && !racing && again && run.clean ? run.behind : undefined;

  return (
    <main
      ref={root}
      className={shared.game}
      data-cockpit={cockpit}
      data-pad={padded}
      onClick={(event) => {
        if (event.detail > 0 && document.activeElement instanceof HTMLButtonElement) document.activeElement.blur();
      }}
    >
      <canvas key={String(rain)} className={shared.screen} ref={screen} aria-label={`Toyota Supra ${run?.car.name ?? ""} on the Laguna Seca race track`} />
      <div className={`${shared.shade} ${styles.shade}`} />
      <Fps />
      {showing && <Replay film={reel} showing={showing} padded={padded} />}
      {times && run && <Board course={rain ? "laguna-seca-wet" : "laguna-seca"} league={classFor(run.car.id, run.car.kit ?? {}).name} close={() => setTimes(false)} race={lobby.foe ? undefined : (row) => haunt.current(row)} />}
      <header hidden={!!showing} className={shared.header}>
        <div className={shared.brand}>
          <Link href="/" aria-label="Back to TSRM" className="logo">
            <span className="stripes" />
            TSRM
          </Link>
          <div>
            <h1>Laguna Seca</h1>
            <span>
              2.238 miles <b>/</b> 11 turns
            </span>
          </div>
        </div>
        {ready && !failed && (
          <nav className={shared.tools} aria-label="Driving controls">
            <Link href="/drag/garage" title="Explore your car in the garage" aria-label="Garage" prefetch={false}>
              <Warehouse />
              <span>Garage</span>
            </Link>
            <Link href="/drag" title="Race the quarter mile" aria-label="Drag strip" prefetch={false}>
              <Flag />
              <span>Drag strip</span>
            </Link>
            {run?.phase === "ready" && (
              <button title="Best times (J)" aria-label="Leaderboard" onClick={() => command.current("times")}>
                <Trophy />
              </button>
            )}
            <button title="Change camera (C)" aria-label="Toggle cockpit view" aria-pressed={cockpit} onClick={() => command.current("camera")}>
              <Camera />
              <span>{cockpit ? "Cockpit" : "Chase"}</span>
              {key("C", "Y")}
            </button>
            <button title="Back to the grid (G)" aria-label="Back to the grid" onClick={() => command.current("grid")}>
              <RotateCcw />
            </button>
            <button title="Sound (M)" aria-label="Mute sound" aria-pressed={muted} onClick={() => command.current("sound")}>
              {muted ? <VolumeX /> : <Volume2 />}
            </button>
            {fullscreenAvailable && (
              <button
                title="Full screen"
                aria-label="Toggle full screen"
                aria-pressed={full}
                onClick={async () => {
                  try {
                    if (document.fullscreenElement) await document.exitFullscreen();
                    else await root.current?.requestFullscreen();
                  } catch {
                    setFullscreenAvailable(false);
                  }
                }}
              >
                {full ? <Minimize /> : <Maximize />}
              </button>
            )}
          </nav>
        )}
      </header>
      {!ready || failed || !run || !circuit ? (
        <div className={shared.loading} role="status">
          {failed ? (
            <>
              <h2>Couldn’t load the track</h2>
              <p>Check your connection and that your browser can show 3D graphics.</p>
              <button onClick={() => location.reload()}>Try again</button>
            </>
          ) : (
            <>
              <span className="stripes" />
              Loading Laguna Seca
            </>
          )}
        </div>
      ) : showing ? null : (
        <>
          <div className={shared.telemetry}>
            <div data-void={again && !run.clean ? "" : undefined} className={styles.time}>
              <Timer size={17} />
              <span>{clock(done ? done.lap.time : again ? run.time : 0)}</span>
            </div>
            <div>
              <Trophy size={15} />
              <span>
                {run.best ? clock(run.best.time) : "-:--.---"} <em>PB</em>
              </span>
            </div>
          </div>
          {parked && (
            <div className={shared.rivals} role="group" aria-label="Choose who to race">
              <span>
                Race against
                <span className={shared.tabs}>
                  <button
                    aria-pressed={!online}
                    onClick={() => {
                      if (lobby.room !== undefined) net.current.leave();
                      setOnline(false);
                    }}
                  >
                    Computer
                  </button>
                  <button aria-pressed={online} onClick={() => setOnline(true)}>
                    Online
                  </button>
                </span>
              </span>
              {online && <Lobby lobby={lobby} net={net} idle="Beating a real driver pays half as much again as beating a pro." anyone={ANYONE.laguna} name={name} setName={setName} />}
            </div>
          )}
          {(again || done) && !over && (
            <div className={styles.lap}>
              <ol aria-label="Sector times">
                {splits!.map((split, i) => (
                  <li key={i} data-gain={split?.by === undefined ? undefined : split.by < 0}>
                    <b>S{i + 1}</b> {split ? (split.by === undefined ? clock(split.at) : gap(split.by)) : "–"}
                  </li>
                ))}
              </ol>
              {done ? (
                <p role="status" data-gain={done.lap.clean && (!done.before || done.lap.time < done.before.time)}>
                  {!done.lap.clean
                    ? "Off the track, that lap didn’t count"
                    : !done.before
                      ? "First lap on the board"
                      : done.lap.time < done.before.time
                        ? `New best lap by ${(done.before.time - done.lap.time).toFixed(3)} s`
                        : `${gap(done.lap.time - done.before.time, 3)} s off your best`}
                  {posted && <small>{posted}</small>}
                </p>
              ) : (
                late !== undefined && (
                  <p className={styles.late} data-gain={late < 0}>
                    {gap(late)}
                  </p>
                )
              )}
            </div>
          )}
          {racing && !over && (
            <section className={styles.order} aria-label="Race order">
              <p>
                <b>{nth(racing.place)}</b> of {racing.rows.length}
                <span>
                  Lap <b>{racing.lap}</b>/{racing.laps}
                </span>
              </p>
              <ol>
                {racing.rows.map((row, i) => (
                  <li key={row.name} data-self={row.self} data-near={row.near}>
                    <b>{i + 1}</b>
                    <i style={{ background: row.paint }} />
                    {row.name} <small>{row.car}</small>
                    <span>{row.gap === undefined ? "" : gap(row.gap, 1)}</span>
                  </li>
                ))}
              </ol>
            </section>
          )}
          {racing && (racing.phase === "lights" || (racing.phase === "racing" && racing.since < 1.4)) && (
            <div className={styles.lights} role="status" aria-label={racing.phase === "lights" ? "Wait for the lights to go out" : "Go"}>
              {[0, 1, 2].map((i) => (
                <i key={i} data-on={racing.phase === "lights" && i <= racing.lamp} />
              ))}
              <b>{racing.phase === "lights" ? "" : "Go!"}</b>
            </div>
          )}
          {over && (
            <section className={styles.result} aria-label="Result of the race">
              <h2>
                {over.place === 1 ? "You won" : nth(over.place)} <em>{over.place === 1 ? "" : `of ${racing.rows.length}`}</em>
              </h2>
              <ol>
                {racing.rows.map((row, i) => (
                  <li key={row.name} data-self={row.self}>
                    <b>{i + 1}</b>
                    <i style={{ background: row.paint }} />
                    {row.name} <small>{row.car}</small>
                    <span>{row.gone ? "left the race" : row.time === undefined ? "still racing" : i ? gap(row.time - racing.rows[0].time!, 1) : clock(row.time)}</span>
                    <small>{row.best && clock(row.best)}</small>
                  </li>
                ))}
              </ol>
              {over.pay.lines.map(([what, amount]) => (
                <p key={what}>
                  {what} <b>{dollars(amount)}</b>
                </p>
              ))}
              <p>
                Bank <b>{dollars(balance())}</b>
              </p>
              <button onClick={() => command.current("replay")}>{key("B", "RS")} Watch the replay</button>
              <button onClick={() => command.current("grid")}>{key("G", "Menu")} Back to the grid</button>
            </section>
          )}
          {parked ? (
            <div className={shared.carInfo}>
              <div className={shared.garage} role="group" aria-label="Choose your car">
                {garage.map(({ id, name }) => (
                  <button key={id} title="Change car (Q E)" aria-label={"Drive the Supra " + name} aria-pressed={id === run.car.id} aria-busy={id === arriving} onClick={() => command.current(id)}>
                    {name}
                  </button>
                ))}
                <span role="status">{arriving ? `Bringing the ${CARS[arriving].name} to the grid` : missed && `Couldn’t load the ${CARS[missed].name}. Try again.`}</span>
              </div>
              <div className={shared.eyebrow}>{run.car.year} Toyota</div>
              <h2>
                Supra <em>{run.car.name}</em>
              </h2>
              <span>
                {run.car.specs.map((spec, i) => (
                  <Fragment key={spec}>
                    {i > 0 && <b>/</b>} {spec}{" "}
                  </Fragment>
                ))}
              </span>
            </div>
          ) : (
            <div className={styles.where}>
              <Chart circuit={circuit} x={run.x} z={run.z} others={racing?.rows} ghost={haunted} />
              <p>
                {corner && (
                  <>
                    <b>{corner.no}</b> {corner.name || "Turn " + corner.no}
                  </>
                )}
              </p>
            </div>
          )}
          {parked && (
            <a className={styles.credit} href="/drag/credits.txt" target="_blank" rel="noopener">
              Map data © OpenStreetMap contributors, terrain and photos USGS
            </a>
          )}
          <div className={`${shared.prompt} ${styles.prompt}`} aria-live="polite">
            {note && (
              <p className={styles.note} data-urgent={run.wrong > 0.8}>
                {run.stuck > 1.2 && key("R", "B")} {note}
              </p>
            )}
            {parked && (
              <>
                {rules && (
                  <div className={styles.choices}>
                    {!lobby.foe && (
                      <button title="Race against computer drivers (O)" onClick={() => command.current("rivals")}>
                        <Users size={15} /> Opponents <b>{rules.rivals || "None"}</b> {key("O", "A")}
                      </button>
                    )}
                    {!rules.rivals && !lobby.foe && (
                      <button title="Your best clean lap in this car, driven beside you (V)" onClick={() => command.current("ghost")}>
                        Ghost car {haunted.on && haunted.who && `(${haunted.who})`} <b>{!haunted.on ? "Off" : haunted.time ? clock(haunted.time) : "After your first clean lap"}</b> {key("V", "LB")}
                      </button>
                    )}
                    {(rules.rivals > 0 || lobby.foe) && (
                      <button title="Length of the race (L)" onClick={() => command.current("laps")}>
                        Laps <b>{rules.laps}</b> {key("L", "LB")}
                      </button>
                    )}
                    {rules.rivals > 0 && !lobby.foe && (
                      <button title="How good the other drivers are (P)" onClick={() => command.current("level")}>
                        Drivers <b>{LEVELS[rules.level].name}</b> {key("P", "RB")}
                      </button>
                    )}
                    <button aria-pressed={rain} title="A dry evening or a day of rain (N)" onClick={() => command.current("weather")}>
                      <CloudRain size={15} /> Weather <b>{rain ? "Rain" : "Dry"}</b> {key("N", "LS")}
                    </button>
                  </div>
                )}
                {against.length > 0 && <p className={styles.purse}>Against {against.map((car) => <span key={car}>{car}</span>)}</p>}
                {rain && (run.car.kit?.tires ?? 0) === 4 && <p className={styles.purse}>Racing slicks have almost no grip in the rain. Put other tires on in the garage.</p>}
                {pays.length > 0 && (
                  <p className={styles.purse}>
                    {pays.map((amount, i) => (
                      <span key={i}>
                        {["Win", "2nd", "3rd"][i]} <b>{dollars(amount)}</b>
                      </span>
                    ))}
                  </p>
                )}
                <div className={styles.choices}>
                  <button aria-pressed={crash} title="Whether crashes damage the cars (K)" onClick={() => command.current("crash")}>
                    Crash damage <b>{!crash ? "Off" : lobby.foe && !lobby.foe.crash ? "Off for them" : "On"}</b> {key("K", "Menu")}
                  </button>
                  <button title="The fast way round, painted on the road: green to keep going, yellow to ease off, red to brake (H)" onClick={() => command.current("guide")}>
                    Racing line <b>{GUIDE_NAMES[guide]}</b> {key("H", "View")}
                  </button>
                  <button aria-pressed={run.manual} title="Automatic or manual gearbox (T)" onClick={() => command.current("manual")}>
                    Gearbox <b>{run.manual ? "Manual" : "Automatic"}</b>
                  </button>
                  <button aria-pressed={!run.aids} title="Traction control and anti-lock brakes" onClick={() => command.current("aids")}>
                    Traction control and ABS <b>{run.aids ? "On" : "Off"}</b>
                  </button>
                  {taped && <Watch onClick={() => command.current("replay")} button={padded ? "RS" : "B"}>Replay</Watch>}
                </div>
                {field ? (
                  <p className={styles.go} role="status">
                    {field === "coming" ? "Your opponents are coming to the grid" : <>{key("G", "Menu")} Couldn’t load their cars. Try again.</>}
                  </p>
                ) : (
                  <p className={styles.go}>
                    {key("W", "RT")} {lobby.foe ? (lobby.ready ? `Waiting for ${lobby.foe.name}` : lobby.foe.here ? "Press the gas when you’re ready" : `${lobby.foe.name} isn’t here yet`) : rules?.rivals ? "Press the gas to start the race" : "Hold the gas to drive off"}
                  </p>
                )}
                <span className={shared.keys}>
                  {padded ? (
                    <>
                      <kbd>LT</kbd> brake <kbd>LS</kbd> steer {run.manual && (<><kbd>LB</kbd> <kbd>RB</kbd> gears</>)} <kbd>B</kbd> back on the road <kbd>◄►</kbd> car <kbd>▲</kbd> gearbox <kbd>▼</kbd> aids <kbd>X</kbd> garage
                    </>
                  ) : (
                    <>
                      <kbd>S</kbd> brake <kbd>A</kbd> <kbd>D</kbd> steer {run.manual && (<><kbd>Q</kbd> <kbd>E</kbd> gears</>)} <kbd>R</kbd> back on the road <kbd>G</kbd> to the grid
                      <Mouse size={14} /> look around
                    </>
                  )}
                </span>
              </>
            )}
          </div>
          <div className={styles.dash}>
            <div className={styles.pedals} aria-hidden="true">
              <i data-on={run.braking} style={{ height: run.braking ? "100%" : 0 }} />
              <i style={{ height: run.throttle * 100 + "%" }} />
            </div>
            {!parked && <Tires wheels={run.wheels} fade={run.fade} wet={!!rain} />}
            <Gauge {...run} />
          </div>
          {run.hurt && !over && <Hurt hurt={run.hurt} fix={run.crippled && <>{key("R", "B")} Fix the car</>} />}
        </>
      )}
    </main>
  );
}
