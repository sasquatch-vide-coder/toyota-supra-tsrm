"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { Fragment, useEffect, useRef, useState } from "react";
import {
  Camera,
  ChevronsRight,
  Flag,
  Maximize,
  Minimize,
  Moon,
  Mouse,
  RotateCcw,
  Route,
  Sunset,
  Timer,
  Trophy,
  Volume2,
  VolumeX,
  Warehouse,
  Shield,
} from "lucide-react";
import { engineSound } from "./audio";
import { Fps } from "./Fps";
import { Gauge } from "./Gauge";
import { CARS, type Car, type CarId } from "./cars";
import { myCar } from "./mine";
import { balance, dollars, earn, prize, type Prize } from "./purse";
import { Driver, RIVALS, type RivalId } from "./rival";
import { EXITS } from "./course";
import { collide } from "./physics/contact";
import { Board } from "./Board";
import { Film, type Showing } from "./film";
import { controller, type PadButton } from "./gamepad";
import { Replay, Watch } from "./Replay";
import { STANDS } from "./stands";
import { Tape } from "./tape";
import { log } from "./times";
import { FINISH, IDLE, Run } from "./simulation";
import { crashes, setCrashes } from "./crashes";
import { Hurt, hurtOf } from "./Hurt";
import { STEP } from "./physics/vehicle";
import { carOf, coat, connect, myName, Player, report, seat, understood, type Message, type Seat, type State } from "./online";
import { Lobby, type LobbyState } from "./Lobby";
import { ANYONE, ROOM } from "./rooms";
import { matches, power } from "./match";
import { classFor, CLASSES, fittedTo, shelf } from "./upgrades";
import { CAR_KEY, keep, recall } from "./storage";
import styles from "./drag.module.css";

const garage = Object.values(CARS);
const rivals = Object.values(RIVALS);
const RIVAL_KEY = "tsrm-drag-rival";
const lastRival = () => RIVALS[recall(RIVAL_KEY) as RivalId] ?? RIVALS.dale;
/** The player's car as they left it in the garage, the class that puts it in, and what each rival brings to race it. */
function entry(id: CarId) {
  const levels = fittedTo(id, shelf(id));
  const car = myCar(id);
  const cars = matches(car);
  return { car, league: classFor(id, levels), field: rivals.map((_, i) => cars[i % cars.length]) };
}
const NIGHT_KEY = "tsrm-drag-night";
type Command = "action" | "crash" | "times" | "replay" | "night" | "camera" | "reset" | "sound" | "previous" | "next" | CarId;
type Pedal = "gas" | "lift" | "left" | "right" | "held";
const WHY: Record<string, string> = { wall: "hit the wall", line: "crossed the center line", crash: "crashed" };
const NOWHERE = { x: 0, z: 0, yaw: 0 };
const LET_GO: Record<Pedal, boolean> = { gas: false, lift: false, left: false, right: false, held: false };

// Times from before the tires could spin (v1) are not comparable.
const bestKey = (car: Car) => `tsrm-${car.id}-quarter-mile-v2`;
const launchKey = (car: Car) => `tsrm-${car.id}-last-launch`;
const lastLaunch = (car: Car) => Number(recall(launchKey(car))) || 0;
function bestOf(car: Car) {
  const value = Number(recall(bestKey(car)));
  return value > 0 && Number.isFinite(value) ? value : 0;
}

/** A car's paint, as it looks in the sun, for its marker on the page. */
const swatch = (paint: readonly number[]) => `rgb(${paint.map((c) => Math.round(255 * Math.min(1, c * 1.5) ** (1 / 2.2))).join(" ")})`;

function readout(run: Run) {
  const { car, phase, side, elapsed, sixtyFoot, trapSpeed, reaction, launch, bite, lift, gas, throttle, noteTime, shiftNote, fault, slip, held, behindWater } = run;
  const { distance, speed, rpm, gear, light, shiftReady, spinning, verdict, staged, inBox, heat, toBeam, braking } = run;
  return {
    ...{ car, phase, side, elapsed, sixtyFoot, trapSpeed, reaction, launch, bite, lift, gas, throttle, noteTime, shiftNote, fault, slip, held, behindWater },
    ...{ distance, speed, rpm, gear, light, shiftReady, spinning, verdict, staged, inBox, heat, toBeam, braking },
    led: !!run.pilot,
    hurt: hurtOf(run.vehicle),
    wet: run.vehicle.wheels[2].wet > 0.3,
    z: run.vehicle.z,
    out: Math.abs(run.vehicle.x - 3.5),
  };
}
type Readout = ReturnType<typeof readout>;

/** What to do next, on the way to the line and on the way back. */
function advice(run: Readout, foe: string, waiting: boolean) {
  if (run.phase === "ready") {
    if (run.led) return run.toBeam > 7.7 ? "Keep holding to start your burnout" : "Rolling up to the line";
    if (waiting) return `Staged. Waiting for ${foe}`;
    if (run.staged) return "Staged. Start when you’re ready";
    if (run.inBox) return run.heat > 145 ? "Too hot, that’s enough" : run.spinning ? "Keep holding until they’re hot, then let go" : "Hold for a burnout, let go to roll to the line";
    if (run.toBeam < -0.4) return "Too far, this puts you back on the line";
    return run.behindWater ? "The car drives itself into the water" : "The car stages itself";
  }
  if (run.z < -FINISH - 20 && run.out < 9) {
    const exit = EXITS.find((z) => run.z > z + 8);
    if (!exit) return "Stop before the sand";
    const feet = Math.round((run.z - exit) / 0.3048 / 50) * 50;
    return run.speed > 22 ? `Brake! Exit on the left in ${feet} ft` : `Turn off to the left in ${feet} ft`;
  }
  if (run.out > 9) return run.z > -(run.speed ** 2) / 16 ? "Brake for the bend, then left into your lane" : "Follow the road back to the start";
  return run.z < 0 ? "Brake and take an exit on the left" : "Pull into your lane, facing the strip";
}

export default function DragStrip() {
  const root = useRef<HTMLElement>(null);
  const screen = useRef<HTMLCanvasElement>(null);
  const router = useRouter();
  const [padded, setPadded] = useState(false); // played with a controller rather than the keyboard
  const command = useRef<(cmd: Command, clicked?: boolean) => void>(() => {});
  const pedal = useRef<(pedal: Pedal, held: boolean) => void>(() => {});
  const [mark, setMark] = useState(0); // rpm of the last launch
  const [night, setNight] = useState<boolean>();
  const [crash, setCrash] = useState(true); // crashes damage the cars
  const [run, setRun] = useState(() => readout(new Run(CARS.mk2)));
  const [arriving, setArriving] = useState<CarId>();
  const [missed, setMissed] = useState<CarId>();
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);
  const [cockpit, setCockpit] = useState(false);
  const [muted, setMuted] = useState(false);
  const [full, setFull] = useState(false);
  const [fullscreenAvailable, setFullscreenAvailable] = useState(false);
  const [best, setBest] = useState(0);
  const [record, setRecord] = useState(false);
  const [paid, setPaid] = useState<Prize & { bank: number }>();
  const [rival, setRival] = useState(RIVALS.dale);
  const [league, setLeague] = useState(CLASSES[0]);
  const [field, setField] = useState<{ car: string; engine: string; hp: number }[]>([]);
  const [foe, setFoe] = useState({ name: RIVALS.dale.name, paint: RIVALS.dale.paint, phase: "ready", distance: 0, elapsed: 0, gone: false, fault: "" });
  const [holding, setHolding] = useState(false); // staged, until the other car is too
  const [result, setResult] = useState<ReturnType<Player["result"]>>();
  const [lobby, setLobby] = useState<LobbyState>({});
  const [online, setOnline] = useState(false); // the tab that is open
  const [name, setName] = useState("");
  const reel = useRef<Film>(undefined); // the replay being watched
  const [showing, setShowing] = useState<Showing>();
  const [taped, setTaped] = useState(false); // there is something to watch
  const [times, setTimes] = useState(false); // the leaderboard is open
  const [posted, setPosted] = useState("");
  const net = useRef({ join: (_room?: string) => {}, leave: () => {}, rename: () => {} });
  const challenge = useRef<(id: RivalId) => void>(() => {});

  useEffect(() => setNight(!!recall(NIGHT_KEY)), []);
  useEffect(() => {
    if (night === undefined) return;
    setReady(false);
    const canvas = screen.current!;
    setFullscreenAvailable(document.fullscreenEnabled);
    const ending = new AbortController();
    const { signal } = ending;
    let mine = entry((garage.find((car) => car.id === recall(CAR_KEY)) ?? CARS.mk2).id);
    let current = new Run(mine.car, Math.random, -1, "water");
    let done = 0; // when the last run was finished
    let waiting = false; // to start once the other car is in the beams
    let against = lastRival();
    // Online: the seat this player has, who has the other one, and the race the two of them are in.
    let place: Seat | undefined;
    let link: ReturnType<typeof connect> | undefined;
    let other: State | undefined;
    let here = false,
      lost = false;
    let ready = 0,
      race = 0,
      told: State["run"];
    let settled = false,
      beaten = false; // the record, in this run
    let driver = opponent();
    let previous = performance.now(),
      lastPaint = 0;
    let frame = 0;
    let view = false,
      silent = false,
      swapping = false,
      saved = bestOf(current.car);
    // What the player's hands are doing, on the keys and on a controller.
    const keys = { ...LET_GO };
    let pad = { gas: 0, lift: 0, steer: 0, held: false };
    const xbox = controller();
    const busy = () => Object.values(keys).some(Boolean) || !!(pad.gas || pad.lift || pad.steer || pad.held);
    function drive() {
      Object.assign(current, {
        gas: keys.gas || pad.gas > 0,
        squeeze: keys.gas ? 1 : pad.gas || 1,
        lift: keys.lift || pad.lift > 0,
        press: keys.lift ? 1 : pad.lift || 1,
        held: keys.held || pad.held,
        steer: Number(keys.left) - Number(keys.right) || pad.steer,
      });
    }
    let tape: Tape | undefined; // of the last race
    let over_: AbortController | undefined; // ends the replay
    /** Films both cars from the moment the lights are set off. */
    function film(dt: number) {
      if (current.phase === "ready") return;
      if (tape?.cars[0] !== current || tape.cars[1] !== driver.run) {
        tape = new Tape([current, driver.run]);
        setTaped(true);
      }
      tape.note(dt, [undefined, driver.offset]);
    }
    function forget() {
      tape = undefined;
      setTaped(false);
    }
    function watch() {
      if (!strip || !tape || tape.length < 1 || (!over() && current.phase !== "ready")) return;
      for (const which of Object.keys(keys) as Pedal[]) pedal.current(which, false);
      ending_();
      over_ = new AbortController();
      reel.current = new Film(tape, ["You", driver.name], STANDS, canvas, over_.signal);
      setShowing(reel.current.state);
      xbox.settle();
      hear();
    }
    /** Back from a replay to where the cars are now. */
    function ending_() {
      over_?.abort();
      reel.current = undefined;
      setShowing(undefined);
    }
    function project(now: number) {
      const film = reel.current!;
      const dt = Math.min(0.1, Math.max(0, (now - previous) / 1000));
      previous = now;
      const { gas, brake, look, move, pressed, used } = xbox.read();
      if (used) setPadded(true);
      film.hold({ gas, brake, look, move, pressed });
      if (film.over) {
        ending_();
        xbox.settle();
        setRun(readout(current));
        return;
      }
      film.advance(dt);
      const [mine, theirs] = film.cast, on = film.cast[film.focus];
      strip!.draw(mine, { run: theirs, offset: NOWHERE }, film.angle === "cockpit" && film.focus === 0, now, false, film.view);
      film.drawn(canvas, "supra-drag-strip");
      audio?.update(on, silent || document.hidden || film.paused, on === mine ? theirs : mine);
      setShowing(film.state);
    }
    let audio: ReturnType<typeof engineSound> | undefined;
    let strip: Awaited<ReturnType<typeof import("./renderer").createRenderer>>;
    arm();
    setCrash(crashes());
    setRun(readout(current));
    setBest(saved);
    setMark(lastLaunch(current.car));
    setRival(against);
    showField();

    /** Lets crashes do damage if the player wants that, and the other one too. */
    function arm() {
      const on = crashes() && (!other || !!other.crash);
      for (const { vehicle } of [current, driver.run]) vehicle.breakable(on);
    }
    const over = () => current.phase === "finished" || current.phase === "foul";
    // Strangers only get to see each other's car.
    const title = ({ name, car }: State) => (place?.room === ANYONE.strip || !name ? CARS[car].name + " driver" : name);
    function opponent(): Driver | Player {
      const found = other && new Player(title(other), carOf(other), coat(other, mine.car.id));
      if (found && other?.run && !other.run.race) found.hear(other.run);
      return found ?? new Driver(against, mine.field[rivals.indexOf(against)], Math.random, "water");
    }
    function showField() {
      setLeague(mine.league);
      setField(mine.field.map((car) => ({ car: car.name, engine: car.specs[1], hp: power(car) })));
    }
    function showFoe() {
      const { name, paint, run, gone } = driver;
      const { phase, elapsed } = driver instanceof Player ? (driver.last ?? { phase: "ready", elapsed: 0 }) : run;
      setFoe({ name, paint, phase, elapsed, gone, fault: run.fault, distance: run.distance - driver.offset.z });
      setResult(driver.result(current));
    }
    function showLobby(error?: Message["error"]) {
      setLobby({
        room: place && (place.room === ANYONE.strip ? "" : place.room),
        open: place?.room === ANYONE.strip,
        lost,
        error,
        ready: !!ready,
        foe: other && { name: title(other), car: CARS[other.car].name, league: classFor(other.car, other.levels).name, ready: !!other.ready, here, crash: !!other.crash },
      });
    }
    /** Brings the cars behind the water for a new run, or lets one that was driven back carry on from there. */
    function stage(id: CarId, back?: Run) {
      mine = entry(id);
      showField();
      driver = opponent();
      current = new Run(mine.car, Math.random, -1, "water");
      arm();
      if (back) current.carryOn(back);
      race = 0;
      told = undefined;
      hold(false);
      settled = beaten = false;
      setRecord(false);
      setPaid(undefined);
      showFoe();
      if (back) {
        // It rolls on into the water by itself, whatever is still held from the drive back.
        xbox.settle();
        pad = { gas: 0, lift: 0, steer: 0, held: false };
        centered = false;
        current.roll();
      } else drive();
      setRun(readout(current));
      lineUp();
      progress();
    }
    /** Another opponent, or none, for a car that stays where it is. */
    function oppose() {
      forget();
      driver = opponent();
      arm();
      hold(false);
      showFoe();
      lineUp();
    }
    function hold(yes: boolean) {
      waiting = yes;
      setHolding(yes);
      if (driver instanceof Driver) driver.hurried = yes;
    }
    function lineUp() {
      strip?.place(mine.car, driver.run.car, driver.paint).catch((error) => {
        console.error(error);
        if (!signal.aborted) setMissed(driver.run.car.id);
      });
    }

    function tell() {
      if (!place) return;
      const { id, kit = {}, tune, look } = mine.car;
      link?.say({ name: place.room === ANYONE.strip ? "" : myName(), car: id, levels: kit, tune, look, ready, crash: crashes(), run: told });
    }
    /** Tells the other player how the run is going. The last report stands until the next race. */
    function progress() {
      if (!place) return;
      told = report(current, race, race ? current.clock : 0);
      tell();
    }
    function begin(id: number) {
      ready = 0;
      if (!other) return;
      if (reel.current) ending_();
      if (current.phase !== "ready") stage(mine.car.id);
      else if (!(driver instanceof Player)) oppose();
      tick(performance.now());
      race = id;
      // The other browser saw this car on the line, so that is where it starts.
      if (!current.staged) current.park("line");
      current.act();
      driver.start();
      progress();
      showLobby();
      setRun(readout(current));
    }
    function join(room?: string) {
      const saved = seat.recall();
      link?.close();
      place = saved && saved.room === room ? saved : seat.take(room);
      seat.keep(place);
      other = undefined;
      ready = 0;
      told = undefined;
      lost = false;
      link = connect(place, listen);
      setOnline(true);
      tell();
      showLobby();
    }
    function leave(error?: Message["error"]) {
      link?.[error ? "close" : "leave"]();
      place = link = other = undefined;
      ready = 0;
      seat.keep();
      if (driver instanceof Player && current.phase === "ready") oppose();
      showLobby(error);
    }
    function listen(message: Message) {
      if (message.error) return leave(message.error);
      if (message.lost || message.room) lost = !!message.lost;
      if (message.foe !== undefined) {
        const car = (state?: State) => state && JSON.stringify([state.car, state.levels, state.tune, state.look, state.name, state.crash]);
        const before = car(other);
        other = understood(message.foe);
        here = !!message.here;
        if (driver instanceof Player && race) {
          tick(performance.now());
          if (other?.run?.race === race) driver.hear(other.run);
          else if (!other && !driver.over) driver.gone = true;
          showFoe();
        }
        if (!other) ready = 0;
        // Whoever shows up during a run against the computer waits for the end of it.
        if (car(other) !== before && current.phase === "ready") oppose();
        if (driver instanceof Player && !race && other?.run && !other.run.race) driver.hear(other.run);
      }
      // The server started the race while this player's line was down.
      const start = message.start ?? (ready && message.used === ready ? message.race : 0);
      if (start) begin(start);
      showLobby();
    }
    net.current = { join, leave: () => leave(), rename: tell };
    function hear() {
      if (silent || !window.AudioContext) return;
      audio ??= engineSound();
      audio.resume();
    }
    function tick(now: number) {
      const dt = Math.max(0, (now - previous) / 1000);
      previous = Math.max(previous, now);
      // Another player does not wait for this one to come back to the page.
      if ((document.hidden && !race) || !strip) return;
      const racing = current.phase === "running";
      const theirs = driver.run.phase + driver.gone;
      const knocked = current.knock;
      const [me, them] = [current.vehicle, driver.run.vehicle];
      // A crash between the two takes a tenth of a second, so it needs every step of it.
      const close = me.damage && Math.hypot(me.x - them.x, me.z - them.z) < 6 + 0.1 * (Math.abs(me.speed) + Math.abs(them.speed));
      for (let left = dt; left > 1e-9; left -= STEP) {
        const step = close ? Math.min(left, STEP) : left;
        driver.advance(step);
        current.advance(step);
        const hit = collide(me, them);
        if (me.damage) current.knock = Math.max(current.knock, hit);
        if (!close) break;
      }
      film(dt);
      if (current.knock > knocked + 0.5) xbox.rumble(Math.min(1, 0.3 + current.knock / 12), 0.5, 260);
      else if (current.spinning && now - shook > 90 && xbox.live()) {
        shook = now;
        xbox.rumble(0.08, 0.35, 120);
      }
      if (waiting && !current.staged) hold(false);
      if (waiting && driver.staged) set();
      if (ready && !current.staged && current.phase === "ready") {
        ready = 0;
        tell();
        showLobby();
      }
      if (current.returned) return stage(mine.car.id, current);
      if (driver.run.phase + driver.gone !== theirs) showFoe();
      if (racing && current.phase === "finished") {
        // A first time is a record on the slip, but there was nothing to beat.
        done = now;
        beaten = !current.fault && saved > 0 && current.elapsed < saved;
        showFoe();
        setRun(readout(current));
        progress();
        setPosted("");
        if (!current.fault)
          void log("quarter-mile", current.car, Math.round(current.elapsed * 1000) / 1000)
            .then((went) => went && !signal.aborted && setPosted(`Number ${went.place} on the ${went.league} leaderboard`))
            .catch(() => !signal.aborted && setPosted("Couldn’t post this time to the leaderboard"));
        if (!current.fault && (!saved || current.elapsed < saved)) {
          saved = current.elapsed;
          setRecord(true);
          setBest(saved);
          keep(bestKey(current.car), String(saved));
        }
      }
      const { won, known } = driver.result(current);
      if (current.phase === "finished" && known && !settled) {
        settled = true;
        const pay = prize(current, won, driver instanceof Player ? driver.pay : against.purse * mine.league.pays, beaten);
        setPaid({ ...pay, bank: earn(pay.total) });
        showFoe();
      }
      audio?.update(current, silent || document.hidden, driver.run);
    }

    /** Sets off the lights for a race against the computer. */
    function set() {
      hold(false);
      driver.start();
      current.act();
      progress();
      setRun(readout(current));
    }

    let shook = 0;
    let centered = true; // the stick has been let go since the car took over
    /** Does what the controller says. */
    function play() {
      const { gas, brake, steer, look, down, pressed, used } = xbox.read();
      if (used) setPadded(true);
      const open = root.current?.querySelector<HTMLDialogElement>("dialog[open]");
      if (open) {
        if (pressed.includes("B")) open.close();
        return;
      }
      strip?.look(...look);
      centered ||= !steer;
      const now = { gas, lift: brake, steer: centered ? steer : 0, held: down.has("A") || down.has("RB") };
      const before = pad;
      if ((Object.keys(now) as (keyof typeof now)[]).some((key) => now[key] !== before[key])) {
        const run = current;
        tick(performance.now());
        if (current !== run) return; // just back from the drive round, where it carries on by itself
        pad = now;
        drive();
        if (!over() && (!now.gas !== !before.gas || !now.lift !== !before.lift)) progress();
      }
      if (pressed.length) hear();
      const parked = current.phase === "ready";
      const step = (by: number) => challenge.current(rivals[(rivals.indexOf(against) + by + rivals.length) % rivals.length].id);
      const does: Partial<Record<PadButton, () => void>> = {
        A: () => command.current("action"),
        RB: () => command.current("action"),
        B: () => over() && command.current("reset"),
        Menu: () => command.current(parked && current.behindWater ? "crash" : "reset"),
        Y: () => command.current("camera"),
        X: () => (parked || over()) && router.push("/drag/garage"),
        Left: () => command.current("previous"),
        Right: () => command.current("next"),
        LS: () => command.current("night"),
        RS: () => command.current("replay"),
        Up: () => step(-1),
        Down: () => step(1),
        View: () => {
          if (!parked) return;
          if (!place) return join(ANYONE.strip);
          leave();
          setOnline(false);
        },
      };
      for (const button of pressed) does[button]?.();
    }

    let rest = ""; // where everything stood
    function animate(now: number) {
      frame = requestAnimationFrame(animate);
      if (document.hidden || !strip) return;
      if (reel.current) return project(now);
      play();
      const stands = [current, driver.run].map(({ phase, rpm, pilot, vehicle: { x, z } }) => [phase, rpm, !!pilot, x.toFixed(3), z.toFixed(3)].join()).join();
      const idle = stands === rest && !busy() && (current.rpm === IDLE || current.phase === "foul");
      rest = stands;
      const resting = idle && !strip.held();
      if (resting && now - lastPaint < 1000 / 24) return;
      lastPaint = now;
      const updateHud = !idle && current.phase !== "foul";
      tick(now);
      strip.draw(current, driver, view, now, resting);
      if (updateHud) {
        setRun(readout(current));
        showFoe();
      }
    }

    async function swap(car: Car) {
      if (!strip || swapping || current.phase !== "ready" || car.id === current.car.id) return;
      swapping = true;
      setMissed(undefined);
      setArriving(car.id);
      try {
        await strip.load(car);
        if (signal.aborted || current.phase !== "ready") return;
        ready = 0;
        forget();
        stage(car.id);
        setMark(lastLaunch(car));
        saved = bestOf(car);
        keep(CAR_KEY, car.id);
        setBest(saved);
        showLobby();
      } catch (error) {
        console.error(error);
        if (!signal.aborted) setMissed(car.id);
      } finally {
        swapping = false;
        setArriving(undefined);
      }
    }

    challenge.current = (id) => {
      if (!strip || swapping || current.phase !== "ready" || other || id === against.id) return;
      against = RIVALS[id];
      keep(RIVAL_KEY, id);
      setRival(against);
      oppose();
    };

    command.current = (cmd, clicked) => {
      if (!strip || (reel.current && cmd !== "sound")) return;
      if (cmd === "replay") return watch();
      if (cmd === "crash") {
        if (current.phase !== "ready" || ready) return;
        setCrashes(!crashes());
        setCrash(crashes());
        arm();
        tell();
        return setRun(readout(current));
      }
      if (cmd === "times") return void (current.phase === "ready" && !ready && setTimes(true));
      if (cmd in CARS) return void swap(CARS[cmd as CarId]);
      if (cmd === "night") {
        // Another sky and other lights: the whole place is built anew.
        if (swapping || current.phase !== "ready" || ready) return;
        keep(NIGHT_KEY, night ? "" : "1");
        setNight(!night);
        return;
      }
      if (cmd === "previous" || cmd === "next") {
        const step = cmd === "next" ? 1 : garage.length - 1;
        return void swap(garage[(garage.indexOf(CARS[current.car.id]) + step) % garage.length]);
      }
      // The car on the line is about to be replaced, so it cannot start a run.
      if (swapping && (cmd === "action" || cmd === "reset")) return;
      const retry = over();
      // The last click to shift may come a moment after the finish.
      if (cmd === "reset" && clicked && current.phase === "finished" && performance.now() - done < 1200) return;
      // From there on that button is the brake.
      if (cmd === "action" && current.phase === "finished") return;
      // The other player is still racing this car, so it stays on the strip.
      if (cmd === "reset" && race && !retry && driver instanceof Player && !driver.over && !driver.gone) return;
      tick(performance.now());
      if (cmd === "camera") {
        view = !view;
        setCockpit(view);
      }
      if (cmd === "sound") {
        silent = !silent;
        setMuted(silent);
      }
      if (cmd === "reset" || (cmd === "action" && retry)) {
        ready = 0;
        stage(current.car.id);
        showLobby();
      } else if (cmd === "action" && current.phase === "ready" && !current.staged) {
        current.roll();
      } else if (cmd === "action" && current.phase === "ready" && driver instanceof Player) {
        ready = ready ? 0 : Date.now();
        progress();
        showLobby();
      } else if (cmd === "action" && current.phase === "ready") {
        hold(!waiting);
        if (waiting && driver.staged) set();
      } else if (cmd === "action") {
        const waiting = current.phase === "green";
        current.act();
        if (waiting) {
          setMark(current.launch);
          keep(launchKey(current.car), String(Math.round(current.launch)));
        }
        progress();
      }
      if (cmd === "action" || cmd === "sound") hear();
      audio?.update(current, silent, driver.run);
      setRun(readout(current));
    };

    pedal.current = (which, held) => {
      if (!strip || held === keys[which]) return;
      tick(performance.now());
      keys[which] = held;
      drive();
      if (held) hear();
      if (!over()) progress();
      setRun(readout(current));
    };

    const pedals: Record<string, Pedal> = {
      ...{ KeyW: "gas", KeyS: "lift", KeyA: "left", KeyD: "right" },
      ...{ ArrowUp: "gas", ArrowDown: "lift", ArrowLeft: "left", ArrowRight: "right" },
    };
    const release = () => {
      for (const which of Object.keys(keys) as Pedal[]) pedal.current(which, false);
    };
    function keyboard(event: KeyboardEvent) {
      if (event.altKey || event.ctrlKey || event.metaKey || event.target instanceof HTMLInputElement || (event.target instanceof Element && event.target.closest("dialog"))) return;
      setPadded(false);
      if (reel.current) {
        if (event.target instanceof HTMLButtonElement && event.target.matches(":focus-visible") && (event.code === "Space" || event.code === "Enter")) return;
        if (reel.current.key(event.code, true)) event.preventDefault();
        else if (event.code === "KeyM" && !event.repeat) command.current("sound");
        return;
      }
      if (event.code in pedals) {
        event.preventDefault();
        pedal.current(pedals[event.code], true);
        return;
      }
      if (
        event.code === "Space" &&
        event.target instanceof HTMLButtonElement &&
        event.target.matches(":focus-visible")
      )
        return;
      const commands: Record<string, Command> = {
        Space: "action",
        KeyC: "camera",
        KeyR: "reset",
        KeyM: "sound",
        KeyQ: "previous",
        KeyE: "next",
        KeyN: "night",
        KeyB: "replay",
        KeyJ: "times",
        KeyK: "crash",
      };
      const place = /^Digit([1-9])$/.exec(event.code);
      if (place && rivals[+place[1] - 1]) return challenge.current(rivals[+place[1] - 1].id);
      const cmd = commands[event.code];
      if (!cmd) return;
      event.preventDefault();
      if (event.repeat) return;
      if (cmd === "action") pedal.current("held", true); // first, or a burnout would end as it begins
      command.current(cmd);
    }
    window.addEventListener("keydown", keyboard, { signal });
    window.addEventListener("keyup", ({ code }) => {
      if (reel.current) reel.current.key(code, false);
      else if (code in pedals || code === "Space") pedal.current(pedals[code] ?? "held", false);
    }, { signal });
    window.addEventListener("blur", () => (reel.current ? reel.current.release() : release()), { signal });
    document.addEventListener("fullscreenchange", () => setFull(!!document.fullscreenElement), { signal });
    document.addEventListener(
      "visibilitychange",
      () => {
        if (!race) previous = performance.now();
        if (!reel.current) audio?.update(current, document.hidden || silent, driver.run);
      },
      { signal },
    );
    canvas.addEventListener(
      "webglcontextlost",
      () => {
        setFailed(true);
        ending.abort();
      },
      { signal },
    );
    import("./renderer")
      .then(async (module) => {
        if (signal.aborted) return;
        strip = await module.createRenderer(canvas, signal, current.car, driver.paint, night);
        previous = performance.now();
        if (!strip || signal.aborted) return;
        lineUp();
        strip.draw(current, driver, view, performance.now());
        setReady(true);
        frame = requestAnimationFrame(animate);
      })
      .catch((error) => {
        if (!signal.aborted) {
          console.error(error);
          setFailed(true);
        }
      });

    // An invitation, or the seat from before a trip to the garage.
    setName(myName());
    const invited = new URLSearchParams(location.search).get("race")?.toUpperCase() ?? "";
    if (ROOM.test(invited) && !invited.startsWith("L")) {
      history.replaceState(null, "", location.pathname);
      join(invited);
    } else if (seat.recall()) join(seat.recall()!.room);
    let spoken = "";
    // Browsers slow this down on a hidden page, but keep it going.
    const reports = setInterval(() => {
      if (!place || (!other && !race)) return;
      if (document.hidden) tick(performance.now());
      // Nothing new to tell of a car that stands still.
      const { x, z } = current.vehicle;
      const news = [current.phase, x.toFixed(2), z.toFixed(2), current.rpm.toFixed(), current.gas, current.lift, current.staged].join();
      if (news === spoken) return;
      spoken = news;
      progress();
    }, 100);

    signal.addEventListener(
      "abort",
      () => {
        cancelAnimationFrame(frame);
        clearInterval(reports);
        ending_();
        link?.close(); // the seat stays free for a while
        net.current = { join: () => {}, leave: () => {}, rename: () => {} };
        audio?.dispose();
        command.current = pedal.current = challenge.current = () => {};
      },
      { once: true },
    );
    return () => ending.abort();
  }, [router, night]);

  const staged = run.phase === "ready";
  const gap = Math.round((foe.distance - run.distance) / 0.3048); // feet they lead by
  const by = result?.margin === undefined ? "" : ` by ${result.margin.toFixed(3)} s`;
  const finished = run.phase === "finished";
  const foul = run.phase === "foul";
  const waiting = run.phase === "countdown";
  const green = run.phase === "green";
  const shift = run.shiftReady && !run.spinning && run.rpm >= run.car.drive.shift;
  const topGear = run.gear === run.car.drive.ratios.length;
  const racing = run.phase === "running";
  const paired = staged && lobby.foe;
  const parked = staged && run.speed < 0.4 && !run.led;
  const text = finished
    ? "Skip the drive back"
    : staged && !run.staged
    ? run.led
      ? "Rolling"
      : run.behindWater
        ? "Into the water"
        : run.inBox
          ? "Hold: burnout"
          : "Roll to the line"
    : paired
    ? lobby.ready
      ? "Ready, waiting"
      : "Ready"
    : staged
      ? holding
        ? "Staged, waiting"
        : "Start run"
      : waiting
      ? "Wait for green"
      : green
        ? "Launch"
        : topGear
          ? "Top gear"
          : shift
            ? "Shift now"
            : "Shift up";
  const hint = paired && run.staged
    ? lobby.ready
      ? `Starts when ${paired.name} is ready too`
      : `Say when you’re ready to race ${paired.name}`
    : staged || finished
      ? advice(run, foe.name, holding)
      : waiting
      ? "Bring the revs up and hold them there"
      : green
        ? "Launch at full throttle"
        : run.spinning
          ? "Wheelspin! Lift until it grips"
          : run.fault
            ? `You ${WHY[run.fault]}, this run is lost`
          : run.lift
            ? "Back on the gas"
            : run.gear === 1 && run.bite < 0.86
              ? "Bogged down, launch with more revs"
              : run.noteTime > 0
                ? run.shiftNote
                : topGear
                  ? "Full throttle"
                  : `Shift at ${run.car.drive.shift.toLocaleString("en-US")} RPM`;
  const key = (keyboard: string, xbox: string) => <kbd>{padded ? xbox : keyboard}</kbd>;
  const action = (title: string, cmd: Command = "action") => (
    <button
      type="button"
      className={styles.action}
      data-active={green || shift}
      data-wait={waiting || finished || run.led || holding || !!(paired && lobby.ready)}
      onPointerDown={(event) => {
        if (event.button) return;
        if (cmd === "action") {
          event.currentTarget.setPointerCapture(event.pointerId);
          pedal.current("held", true);
        }
        command.current(cmd, true);
      }}
      onLostPointerCapture={() => pedal.current("held", false)}
      onClick={(event) => {
        if (event.detail === 0) command.current(cmd);
      }}
    >
      {cmd === "reset" ? key("R", "B") : foul ? key("Space", "B") : key("Space", "A")}
      {title}
      <ChevronsRight size={24} />
    </button>
  );

  return (
    <main
      ref={root}
      className={styles.game}
      data-cockpit={cockpit}
      data-pad={padded}
      onClick={(event) => {
        if (event.detail > 0 && document.activeElement instanceof HTMLButtonElement)
          document.activeElement.blur();
      }}
    >
      <canvas
        key={String(night)}
        className={styles.screen}
        ref={screen}
        aria-label={`Toyota Supra ${run.car.name} on a quarter-mile drag strip`}
      />

      <div className={styles.shade} />
      <Fps />
      {showing && <Replay film={reel} showing={showing} padded={padded} />}
      {times && <Board course="quarter-mile" league={league.name} close={() => setTimes(false)} />}
      <header className={styles.header} hidden={!!showing}>
        <div className={styles.brand}>
          <Link href="/" aria-label="Back to TSRM" className="logo">
            <span className="stripes" />
            TSRM
          </Link>
          <div>
            <h1>Drag strip</h1>
            <span>
              ¼ mile <b>/</b> Head to head
            </span>
          </div>
        </div>
        {ready && !failed && (
          <nav className={styles.tools} aria-label="Driving controls">
            <Link href="/drag/garage" title="Explore your car in the garage" aria-label="Garage" prefetch={false}>
              <Warehouse />
              <span>Garage</span>
            </Link>
            <Link href="/drag/laguna-seca" title="Drive laps of Laguna Seca" aria-label="Laguna Seca" prefetch={false}>
              <Route />
              <span>Laguna Seca</span>
            </Link>
            {staged && (
              <button title="Best times (J)" aria-label="Leaderboard" onClick={() => command.current("times")}>
                <Trophy />
              </button>
            )}
            {staged && (
              <button title={`${night ? "Race at sunset" : "Race at night"} (N)`} aria-label="Race at night" aria-pressed={night} onClick={() => command.current("night")}>
                {night ? <Moon /> : <Sunset />}

              </button>
            )}
            <button
              title="Change camera (C)"
              aria-label="Toggle cockpit view"
              aria-pressed={cockpit}
              onClick={() => command.current("camera")}
            >
              <Camera />
              <span>{cockpit ? "Cockpit" : "Chase"}</span>
              {key("C", "Y")}
            </button>
            <button title="Restart (R)" aria-label="Restart run" onClick={() => command.current("reset")}>
              <RotateCcw />
            </button>
            <button
              title="Sound (M)"
              aria-label="Mute engine"
              aria-pressed={muted}
              onClick={() => command.current("sound")}
            >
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
      {!ready || failed ? (
        <div className={styles.loading} role="status">
          {failed ? (
            <>
              <h2>Couldn’t load the strip</h2>
              <p>Check your connection and enable WebGL 2 in your browser.</p>
              <button onClick={() => location.reload()}>Try again</button>
            </>
          ) : (
            <>
              <span className="stripes" />
              Loading track
            </>
          )}
        </div>
      ) : showing ? null : (
        <>
          <div className={styles.telemetry}>
            <div>
              <Timer size={17} />
              <span>
                {run.elapsed.toFixed(3)} <em>s</em>
              </span>
            </div>
            <div>
              <Trophy size={15} />
              <span>
                {best ? best.toFixed(3) : "--.---"} <em>PB</em>
              </span>
            </div>
          </div>
          {!staged && !finished && !foul && (
            <div className={styles.progress}>
              <span>{Math.min(1320, Math.floor(run.distance / 0.3048))} ft</span>
              <div>
                <i style={{ width: Math.min(100, (run.distance / FINISH) * 100) + "%" }} />
                <b style={{ left: Math.min(100, (foe.distance / FINISH) * 100) + "%", background: swatch(foe.paint) }} />
              </div>
              <Flag size={14} fill="currentColor" />
              <p>
                {foe.gone
                  ? foe.name + " left the race"
                  : foe.fault
                    ? `${foe.name} ${WHY[foe.fault]}`
                    : foe.phase === "foul"
                    ? foe.name + " jumped the lights"
                    : Math.abs(gap) < 1
                      ? "Level with " + foe.name
                    : `${foe.name} ${Math.abs(gap)} ft ${gap > 0 ? "ahead" : "behind"}`}
              </p>
            </div>
          )}
          {parked && (
            <div className={styles.rivals} role="group" aria-label="Choose who to race">
              <span>
                {league.name} class, race
                <span className={styles.tabs}>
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
              {online ? (
                <Lobby lobby={lobby} net={net} idle="Win against a real driver for up to $4,000 plus bonuses." anyone={ANYONE.strip} name={name} setName={setName} />
              ) : (
              <div>
                {rivals.map(({ id, name, level, purse, paint }, i) => (
                  <button
                    key={id}
                    title={`${level}${field[i] ? `, ${field[i].car} with a ${field[i].engine}` : ""} (${i + 1})`}
                    aria-label={`Race ${name}, ${level}${field[i] ? `, in an ${field[i].car} with ${field[i].hp} horsepower` : ""}, for ${dollars(purse * league.pays)}`}
                    aria-pressed={id === rival.id}
                    onClick={() => challenge.current(id)}
                  >
                    <strong>
                      <i style={{ background: swatch(paint) }} />
                      {name}
                    </strong>
                    {field[i] && <span>{field[i].car}, {field[i].hp.toLocaleString("en-US")} hp</span>}
                    {level} <b>{dollars(purse * league.pays)}</b>
                  </button>
                ))}
              </div>
              )}
            </div>
          )}
          {(finished || foul) && (
            <section role="status" className={styles.results} data-driving={finished}>
              <div className={styles.slip}>
                <div className={styles.eyebrow}>
                  {foul
                    ? run.fault ? `You ${WHY[run.fault]}` : "Red light"
                    : !result?.known
                      ? `Too close to call, waiting for ${foe.name}`
                      : run.fault
                        ? `You ${WHY[run.fault]}`
                      : result.won
                        ? foe.fault
                          ? `You win, ${foe.name} ${WHY[foe.fault]}`
                          : foe.phase === "foul"
                            ? `You win, ${foe.name} jumped`
                          : foe.gone
                            ? `You win, ${foe.name} left`
                            : "You win" + by
                        : `${foe.name} wins` + by}
                </div>
                <h2>
                  {foul ? (
                    run.fault ? "Wrecked" : "False start"
                  ) : (
                    <>
                      {run.elapsed.toFixed(3)} <em>s</em>
                    </>
                  )}
                </h2>
                {foul ? (
                  <p>
                    {run.fault ? `Steer with ${padded ? "the left stick" : "A and D"} to stay in the middle of your lane.` : "Wait for the green lights before launching."}{" "}
                    {foe.fault || foe.phase === "foul" ? `${foe.name} ${foe.fault ? "is out" : "jumped"} too, so nobody wins.` : foe.gone ? `${foe.name} left the race.` : `${foe.name} wins this one.`}
                    <br />
                    Bank <b>{dollars(balance())}</b>
                  </p>
                ) : (
                  <dl>
                    {[
                      [foe.name + "’s time", foe.phase === "finished" ? foe.elapsed.toFixed(3) + " s" : foe.fault ? "Wrecked" : foe.phase === "foul" ? "Red light" : "–"],
                      ["Your best", record ? "New best!" : best ? best.toFixed(3) + " s" : "–"],
                      ["Reaction", run.reaction.toFixed(3) + " s"],
                      ["Launch", `${(Math.round(run.launch / 10) * 10).toLocaleString("en-US")} rpm, ${run.verdict}`],
                      ["60 ft", run.sixtyFoot.toFixed(3) + " s"],
                      ["Trap speed", run.trapSpeed.toFixed(2) + " mph"],
                    ].map(([k, v]) => (
                      <div key={k}>
                        <dt>{k}</dt>
                        <dd>{v}</dd>
                      </div>
                    ))}
                  </dl>
                )}
                {finished && posted && <p className={styles.posted}>{posted}</p>}
                {finished && paid && (
                  <div className={styles.prize}>
                    <h3>
                      Prize money <b>{paid.total ? "+" : ""}{dollars(paid.total)}</b>
                    </h3>
                    <ul>
                      {paid.lines.map(([what, amount]) => (
                        <li key={what}>
                          {what} <b>{dollars(amount)}</b>
                        </li>
                      ))}
                    </ul>
                    <p>
                      {!paid.total && "Only a win pays. "}Bank <b>{dollars(paid.bank)}</b>
                    </p>
                  </div>
                )}
                {foul && action("Race again")}
                {taped && (
                  <div className={styles.watch}>
                    <Watch onClick={() => command.current("replay")} button={padded ? "RS" : "B"}>
                      Watch the replay
                    </Watch>
                  </div>
                )}
              </div>
            </section>
          )}
          {!foul && (
            <>
              {!finished && <div className={styles.carInfo}>
                {staged && (
                  <button className={styles.damage} title="Whether crashes damage the cars (K)" aria-pressed={crash} onClick={() => command.current("crash")}>
                    <Shield size={15} /> Crash damage <b>{!crash ? "Off" : lobby.foe && !lobby.foe.crash ? "Off for them" : "On"}</b> {key("K", "Menu")}
                  </button>
                )}
                {parked && (
                  <div className={styles.garage} role="group" aria-label="Choose your car">
                    {garage.map(({ id, name }) => (
                      <button
                        key={id}
                        title="Change car (Q E)"
                        aria-label={"Drive the Supra " + name}
                        aria-pressed={id === run.car.id}
                        aria-busy={id === arriving}
                        onClick={() => command.current(id)}
                      >
                        {name}
                      </button>
                    ))}
                    <span role="status">
                      {arriving
                        ? `Bringing the ${CARS[arriving].name} to the line`
                        : missed && `Couldn’t load the ${CARS[missed].name}. Try again.`}
                    </span>
                  </div>
                )}
                <div className={styles.eyebrow}>{run.car.year} Toyota</div>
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
              </div>}
              <div className={styles.prompt} aria-live="polite">
                {waiting && (
                  <div className={styles.lamps}>
                    {[0, 1, 2].map((i) => (
                      <i key={i} data-on={run.light === i} />
                    ))}
                  </div>
                )}
                {(staged || finished) && run.heat > 27 && (
                  <div className={styles.heat} data-state={run.heat > 150 ? "greasy" : run.heat > 85 ? "hot" : "cold"}>
                    Rear tires
                    <span>
                      <i style={{ width: Math.min(100, ((run.heat - 25) / 150) * 100) + "%" }} />
                    </span>
                    {run.heat > 150 ? "Greasy" : run.wet ? "Wet" : run.heat > 85 ? "Hot" : run.heat > 50 ? "Warm" : "Cold"}
                  </div>
                )}
                <div className={styles.pedals}>
                  {(waiting || green ? (["gas"] as const) : racing ? (["lift"] as const) : (["lift", "gas"] as const)).map((which) => (
                    <div key={which} className={styles.gas} data-spin={run.spinning && which === "gas"} data-on={run[which] || (which === "lift" && finished && run.held)}>
                      <i style={{ width: (which === "gas" || racing ? run.throttle * 100 : run.braking ? 100 : 0) + "%" }} />
                      {which === "gas" ? key("W", "RT") : key(finished ? "Space" : "S", "LT")} {racing ? "Hold to lift" : which === "lift" ? "Brake" : staged || finished ? "Gas" : "Hold for gas"}
                    </div>
                  ))}
                </div>
                {finished ? action(text, "reset") : action(text)}
                <span data-spin={run.spinning && racing}>{hint}</span>
                {parked && run.behindWater && taped && (
                  <div className={styles.watch}>
                    <Watch onClick={() => command.current("replay")} button={padded ? "RS" : "B"}>
                      Replay of the last race
                    </Watch>
                  </div>
                )}
                {parked && !run.staged && (
                  <span className={styles.keys}>
                    {padded ? (
                      <>
                        <kbd>LS</kbd> steer <kbd>RS</kbd> look <kbd>◄►</kbd> car <kbd>▲▼</kbd> opponent <kbd>X</kbd> garage <kbd>View</kbd> online
                      </>
                    ) : (
                      <>
                        <kbd>W</kbd> gas <kbd>S</kbd> brake <kbd>A</kbd> <kbd>D</kbd> steer
                        <Mouse size={14} /> drag to look around
                      </>
                    )}
                  </span>
                )}
              </div>
              <Gauge {...run} mark={racing ? 0 : mark} />
              {run.hurt && !finished && <Hurt hurt={run.hurt} fix={<>{key("R", "Menu")} A new run fixes it</>} />}
            </>
          )}
        </>
      )}
    </main>
  );
}
