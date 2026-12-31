"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import { Camera, Flag, Maximize, Minimize, Mouse, RotateCcw, Timer, Trophy, Volume2, VolumeX, Warehouse } from "lucide-react";
import { engineSound } from "../audio";
import { CARS, type CarId } from "../cars";
import { Fps } from "../Fps";
import { controller, type PadButton } from "../gamepad";
import { Gauge } from "../Gauge";
import { CAR_KEY, keep, recall } from "../storage";
import { fittedTo, shelf, tuned } from "../upgrades";
import { loadCircuit, type Circuit } from "./circuit";
import { Drive, SECTORS, type Lap } from "./drive";
import shared from "../drag.module.css";
import styles from "./laguna.module.css";

const garage = Object.values(CARS);
const [MANUAL, AIDS] = ["tsrm-laguna-manual", "tsrm-laguna-aids-off"];
const bestKey = (id: CarId) => `tsrm-${id}-laguna-seca`;
type Command = "camera" | "sound" | "rescue" | "grid" | "manual" | "aids" | "up" | "down" | "previous" | "next" | CarId;
type Pedal = "gas" | "brake" | "stop" | "left" | "right";

/** The best lap in this car, with the time at every mark along it. */
function record(id: CarId): { best?: Lap; marks: number[] } {
  try {
    const { time, sectors, marks } = JSON.parse(recall(bestKey(id)) ?? "");
    if ([time, ...sectors, ...marks].every(Number.isFinite) && time > 30) return { best: { time, sectors, clean: true }, marks };
  } catch {
    /* None yet. */
  }
  return { marks: [] };
}

const clock = (seconds: number) => `${Math.floor(seconds / 60)}:${(Math.floor((seconds % 60) * 1000) / 1000).toFixed(3).padStart(6, "0")}`;
const gap = (seconds: number, digits = 2) => (seconds < 0 ? "−" : "+") + Math.abs(seconds).toFixed(digits);

function readout(drive: Drive) {
  const { car, phase, speed, rpm, gear, along, lap, time, clean, last, best, behind, stuck, wrong, throttle, braking, sectors, manual } = drive;
  return {
    ...{ car, phase, speed, rpm, gear, along, lap, time, clean, last, best, behind, stuck, wrong, throttle, braking, manual },
    sectors: [...sectors],
    aids: drive.vehicle.assist,
    x: drive.vehicle.x,
    z: drive.vehicle.z,
  };
}
type Readout = ReturnType<typeof readout>;

/** The circuit from above, north up, with the car on it. */
function Chart({ circuit, x, z }: { circuit: Circuit; x: number; z: number }) {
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
  const [circuit, setCircuit] = useState<Circuit>();
  const [run, setRun] = useState<Readout>();
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);
  const [arriving, setArriving] = useState<CarId>();
  const [missed, setMissed] = useState<CarId>();
  const [cockpit, setCockpit] = useState(false);
  const [muted, setMuted] = useState(false);
  const [padded, setPadded] = useState(false);
  const [full, setFull] = useState(false);
  const [fullscreenAvailable, setFullscreenAvailable] = useState(false);
  const [done, setDone] = useState<{ lap: Lap; before?: Lap; at: number }>(); // the lap just finished, for a moment

  useEffect(() => {
    const canvas = screen.current!;
    setFullscreenAvailable(document.fullscreenEnabled);
    const ending = new AbortController();
    const { signal } = ending;
    let track: Circuit | undefined;
    let current: Drive;
    let renderer: Awaited<ReturnType<typeof import("./renderer").createRenderer>>;
    let audio: ReturnType<typeof engineSound> | undefined;
    let view = false,
      silent = false,
      swapping = false;
    let previous = 0,
      lastPaint = 0,
      frame = 0,
      shook = 0;
    let shown: ReturnType<typeof setTimeout> | undefined;
    const keys: Record<Pedal, boolean> = { gas: false, brake: false, stop: false, left: false, right: false };
    let pad = { gas: 0, brake: 0, steer: 0 };
    const xbox = controller();

    /** A car as the player left it in the garage, waiting on the grid. */
    function enter(id: CarId) {
      current = new Drive(tuned(id, fittedTo(id, shelf(id))), track!);
      const { best, marks } = record(id);
      current.best = best;
      current.bestMarks = marks;
      current.manual = !!recall(MANUAL);
      current.vehicle.assist = !recall(AIDS);
      setDone(undefined);
      drive();
      setRun(readout(current));
    }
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
      audio ??= engineSound(true);
      audio.resume();
    }
    function tick(now: number) {
      const dt = Math.min(0.25, Math.max(0, (now - previous) / 1000));
      previous = Math.max(previous, now);
      if (document.hidden || !renderer) return;
      const { last, best, knock } = current;
      current.advance(dt);
      if (current.last && current.last !== last) {
        setDone({ lap: current.last, before: best, at: now });
        clearTimeout(shown);
        shown = setTimeout(() => setDone(undefined), 7000);
        if (current.best === current.last) {
          const { time, sectors } = current.best;
          keep(bestKey(current.car.id), JSON.stringify({ time, sectors, marks: current.bestMarks.map((t) => Math.round(t * 1000) / 1000) }));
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
      audio?.update(current, silent || document.hidden);
    }

    /** Does what the controller says. */
    function play() {
      const { gas, brake, steer, look, pressed, used } = xbox.read();
      if (used) setPadded(true);
      renderer?.look(...look);
      pad = { gas, brake, steer };
      drive();
      if (pressed.length) hear();
      const parked = current.phase === "ready";
      const does: Partial<Record<PadButton, Command>> = {
        RB: "up",
        LB: "down",
        B: "rescue",
        Menu: "grid",
        Y: "camera",
        ...(parked && { Left: "previous", Right: "next", Up: "manual", Down: "aids" }),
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
      play();
      const { phase, rpm, gas, brake, steer, vehicle } = current;
      const stands = [phase, rpm.toFixed(), vehicle.x.toFixed(3), vehicle.z.toFixed(3), vehicle.controls.steer.toFixed(3)].join();
      const idle = stands === rest && !gas && !brake && !steer;
      rest = stands;
      const resting = idle && !renderer.held();
      if (resting && now - lastPaint < 1000 / 24) return;
      lastPaint = now;
      tick(now);
      renderer.draw(current, view, now, resting);
      if (!idle || phase === "running") setRun(readout(current));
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
      if (!renderer) return;
      if (cmd in CARS) return void swap(cmd as CarId);
      const parked = current.phase === "ready";
      // On the grid the keys that change gear change the car.
      if (parked && (cmd === "up" || cmd === "down") && !padHeld()) cmd = cmd === "up" ? "next" : "previous";
      if (cmd === "previous" || cmd === "next") {
        const step = cmd === "next" ? 1 : garage.length - 1;
        return void swap(garage[(garage.indexOf(CARS[current.car.id]) + step) % garage.length].id);
      }
      tick(performance.now());
      if (cmd === "camera") setCockpit((view = !view));
      else if (cmd === "sound") {
        setMuted((silent = !silent));
        hear();
        audio?.update(current, silent);
      } else if (cmd === "manual") {
        current.manual = !current.manual;
        keep(MANUAL, current.manual ? "1" : "");
      } else if (cmd === "aids") {
        current.vehicle.assist = !current.vehicle.assist;
        keep(AIDS, current.vehicle.assist ? "" : "1");
      } else if (cmd === "rescue") {
        if (!parked) current.rescue();
      } else if (cmd === "grid") {
        current.grid();
        setDone(undefined);
      } else if (current.manual) current.shift(cmd === "up" ? 1 : -1);
      setRun(readout(current));
    };
    /** Whether the controller is what the player is using. */
    const padHeld = () => root.current?.dataset.pad === "true";

    const pedals: Record<string, Pedal> = {
      ...{ KeyW: "gas", KeyS: "brake", KeyA: "left", KeyD: "right", Space: "stop" },
      ...{ ArrowUp: "gas", ArrowDown: "brake", ArrowLeft: "left", ArrowRight: "right" },
    };
    const commands: Record<string, Command> = { KeyE: "up", KeyQ: "down", KeyC: "camera", KeyM: "sound", KeyR: "rescue", KeyG: "grid", KeyT: "manual" };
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
      if (code === "Space" && target instanceof HTMLButtonElement && target.matches(":focus-visible")) return;
      if (!(code in pedals) && !(code in commands)) return;
      setPadded(false);
      if (root.current) root.current.dataset.pad = "false";
      event.preventDefault();
      if (code in pedals) press(pedals[code], true);
      else if (!event.repeat) command.current(commands[code]);
    }, { signal });
    window.addEventListener("keyup", ({ code }) => code in pedals && press(pedals[code], false), { signal });
    window.addEventListener("blur", () => (Object.keys(keys) as Pedal[]).forEach((which) => press(which, false)), { signal });
    document.addEventListener("fullscreenchange", () => setFull(!!document.fullscreenElement), { signal });
    document.addEventListener("visibilitychange", () => {
      previous = performance.now();
      if (current) audio?.update(current, document.hidden || silent);
    }, { signal });
    canvas.addEventListener("webglcontextlost", () => {
      setFailed(true);
      ending.abort();
    }, { signal });

    Promise.all([loadCircuit(signal), import("./renderer")])
      .then(async ([loaded, module]) => {
        if (signal.aborted) return;
        track = loaded;
        setCircuit(loaded);
        enter((garage.find((car) => car.id === recall(CAR_KEY)) ?? CARS.mk2).id);
        renderer = await module.createRenderer(canvas, signal, loaded, current.car);
        previous = performance.now();
        if (!renderer || signal.aborted) return;
        renderer.draw(current, view, previous);
        setReady(true);
        frame = requestAnimationFrame(animate);
      })
      .catch((error) => {
        if (signal.aborted) return;
        console.error(error);
        setFailed(true);
      });

    signal.addEventListener("abort", () => {
      cancelAnimationFrame(frame);
      clearTimeout(shown);
      audio?.dispose();
      command.current = () => {};
    }, { once: true });
    return () => ending.abort();
  }, [router]);

  const key = (keyboard: string, xbox: string) => <kbd>{padded ? xbox : keyboard}</kbd>;
  const parked = run?.phase === "ready";
  const corner = circuit && run && !parked ? cornerAt(circuit, run.along) : undefined;
  const again = run && run.lap > 0;
  const note = !run || parked
    ? ""
    : run.wrong > 0.8
      ? "Wrong way"
      : run.stuck > 1.2
        ? "Back on the road"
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
  const late = !done && again && run.clean ? run.behind : undefined;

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
      <canvas className={shared.screen} ref={screen} aria-label={`Toyota Supra ${run?.car.name ?? ""} on the Laguna Seca race track`} />
      <div className={`${shared.shade} ${styles.shade}`} />
      <Fps />
      <header className={shared.header}>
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
      ) : (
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
          {(again || done) && (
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
              <Chart circuit={circuit} x={run.x} z={run.z} />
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
                <div className={styles.choices}>
                  <button aria-pressed={run.manual} title="Automatic or manual gearbox (T)" onClick={() => command.current("manual")}>
                    Gearbox <b>{run.manual ? "Manual" : "Automatic"}</b>
                  </button>
                  <button aria-pressed={!run.aids} title="Traction control and anti-lock brakes" onClick={() => command.current("aids")}>
                    Traction control and ABS <b>{run.aids ? "On" : "Off"}</b>
                  </button>
                </div>
                <p className={styles.go}>{key("W", "RT")} Hold the gas to drive off</p>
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
            <Gauge {...run} />
          </div>
        </>
      )}
    </main>
  );
}
