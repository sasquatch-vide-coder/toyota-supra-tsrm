"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { Armchair, Car as CarIcon, ChevronsRight, Lightbulb, Luggage, Mouse, PaintBucket, Power, SlidersHorizontal, Volume2, VolumeX, Wallet, Wrench, X, Zap } from "lucide-react";
import { engineSound } from "../audio";
import { Fps } from "../Fps";
import { CARS, type CarId } from "../cars";
import { controller, highlight, type PadButton } from "../gamepad";
import { dressed, dressUp, PLAIN, wardrobe, type Look } from "../look";
import { myCar } from "../mine";
import { balance, dollars } from "../purse";
import { bestPass, Run } from "../simulation";
import { dialed, saveTune, savedTune, sound as sane, STANDARD, type Tune } from "../tune";
import { CAR_KEY, keep, recall } from "../storage";
import { buy, fit, fittedTo, shelf, tuned, type Shelf, type Slot } from "../upgrades";
import shared from "../drag.module.css";
import { Dyno, Output } from "./Dyno";
import { GARAGE, panelIds, SPOTS, underHood, VIEWS, type PanelId, type Spot, type View } from "./parts";
import { Looks } from "./Looks";
import { Shop } from "./Shop";
import { Tuning } from "./Tuning";
import styles from "./garage.module.css";

const SHOWN = Object.values(CARS).filter(({ id }) => GARAGE[id]);
const LOOKS: { id: View; name: string; icon: typeof Wrench }[] = [
  { id: "outside", name: "Outside", icon: CarIcon },
  { id: "engine", name: "Engine", icon: Wrench },
  { id: "cabin", name: "Cabin", icon: Armchair },
  { id: "trunk", name: "Trunk", icon: Luggage },
];
type Scene = NonNullable<Awaited<ReturnType<typeof import("./scene").createGarage>>>;
type Open = Record<PanelId, boolean>;
/** The panels at the side: upgrades, paint and wheels, and settings. */
type Desk = "shop" | "looks" | "tune";
const DESKS: { id: Desk; name: string; icon: typeof Wrench }[] = [
  { id: "shop", name: "Upgrade", icon: Zap },
  { id: "tune", name: "Tune", icon: SlidersHorizontal },
  { id: "looks", name: "Paint", icon: PaintBucket },
];
const CORNERS: Record<"Paint" | "Wheels" | "Details", Spot> = {
  Paint: { ...VIEWS.outside, view: "outside" },
  Wheels: { view: "outside", target: [-0.5, 0.42, 0], yaw: -1.62, pitch: 0.06, distance: 4.6 },
  Details: { view: "outside", target: [-0.5, 0.6, 0], yaw: -1.95, pitch: 0.1, distance: 4.6 },
};
const allAt = (open: boolean): Open => ({ hood: open, doorL: open, doorR: open, hatch: open, lamps: open, fuel: open });

export default function Garage() {
  const screen = useRef<HTMLCanvasElement>(null);
  const markers = useRef<HTMLDivElement>(null);
  const scene = useRef<Scene>(undefined);
  const sound = useRef<ReturnType<typeof engineSound>>(undefined);
  const silent = useRef(false);
  const [car, setCar] = useState(CARS.mk2);
  const [arriving, setArriving] = useState<CarId>();
  const [missed, setMissed] = useState<CarId>();
  const shown = GARAGE[car.id]!;
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);
  const [view, setView] = useState<View>("outside");
  const [open, setOpen] = useState<Open>(() => allAt(false));
  const [lights, setLights] = useState(false);
  const [running, setRunning] = useState(false);
  const [muted, setMuted] = useState(false);
  const [bank, setBank] = useState(0);
  const [part, setPart] = useState<string>();
  const [desk, setDesk] = useState<Desk>();
  const shopping = desk === "shop";
  const [tune, setTune] = useState<Tune>(STANDARD);
  const [closet, setCloset] = useState<ReturnType<typeof wardrobe>>({ look: PLAIN, owned: [] });
  const [tried, setTried] = useState<Look>(PLAIN); // what is being tried on
  const [lap, setLap] = useState<number>();
  const [own, setOwn] = useState<Shelf>({});
  const [spot, setSpot] = useState<Spot>();
  const levels = useMemo(() => fittedTo(car.id, own), [car, own]);
  const set = useMemo(() => sane(tune, levels), [tune, levels]);
  const built = useMemo(() => dialed(tuned(car.id, levels), set), [car, levels, set]);
  const best = useMemo(() => (desk === "tune" ? bestPass(built) : 0), [desk, built]);
  const heard = useRef(built);
  heard.current = built;

  const router = useRouter();
  const root = useRef<HTMLElement>(null);
  const [padded, setPadded] = useState(false); // looked at with a controller
  const press = useRef<(button: PadButton) => void>(() => {});
  const toggle = useRef<(id: PanelId) => void>(() => {});
  toggle.current = (id) => {
    if (id === "lamps" && open.lamps) setLights(false);
    if (id === "hood") {
      setPart(undefined);
      leave();
    }
    setOpen({ ...open, [id]: !open[id] });
  };

  useEffect(() => {
    const canvas = screen.current!;
    setBank(balance());
    const ending = new AbortController();
    const { signal } = ending;
    const xbox = controller();
    let last = performance.now(),
      moved = 0, // when the highlight was last moved by holding a direction
      revving = false;
    /** Does what the controller says. */
    function play(now: number, garage: Scene) {
      const { gas, brake, move, look, down, pressed, used } = xbox.read();
      const pixels = Math.min(50, now - last) * 0.55; // as a mouse would drag in that time
      last = now;
      if (used) setPadded(true);
      if (look[0] || look[1]) garage.turn(-look[0] * pixels, -look[1] * pixels);
      if (gas !== brake) garage.zoom(Math.exp((brake - gas) * pixels * 0.0022));
      if (down.has("X") !== revving) garage.rev((revving = down.has("X")));
      for (const button of pressed) press.current(button);
      // The left stick moves the highlight too, step by step while it is held.
      const far = Math.max(Math.abs(move[0]), Math.abs(move[1]));
      if (far < 0.5) moved = 0;
      else if (now - moved > 260) {
        moved = now;
        press.current(Math.abs(move[0]) > Math.abs(move[1]) ? (move[0] > 0 ? "Right" : "Left") : move[1] > 0 ? "Down" : "Up");
      }
    }
    let frame = 0;
    const first = SHOWN.find(({ id }) => id === recall(CAR_KEY)) ?? CARS.mk2;
    // The strip's engine note, idling here. Each car has its own.
    let note = new Run(first);

    function animate(now: number) {
      frame = requestAnimationFrame(animate);
      const garage = scene.current;
      if (document.hidden || !garage) return;
      play(now, garage);
      if (sound.current) {
        const like = heard.current.id === garage.car.id ? heard.current : garage.car;
        if (note.car !== like) note = new Run(like);
        note.rpm = garage.engine.rpm;
        sound.current.update(note, silent.current || garage.engine.rpm < 60);
      }
      if (!garage.draw(now)) return;
      const layer = markers.current;
      if (!layer) return;
      for (const { id, x, y, shown } of garage.marks()) {
        const dot = layer.querySelector<HTMLElement>(`[data-mark="${id}"]`);
        if (!dot) continue;
        dot.style.left = x + "%";
        dot.style.top = y + "%";
        dot.hidden = !shown;
      }
    }

    const quiet = () => {
      if (document.hidden) sound.current?.update(note, true);
    };
    document.addEventListener("visibilitychange", quiet, { signal });
    canvas.addEventListener(
      "webglcontextlost",
      () => {
        setFailed(true);
        ending.abort();
      },
      { signal },
    );
    import("./scene")
      .then(async ({ createGarage }) => {
        const made = await createGarage(canvas, signal, myCar(first.id), (id) => toggle.current(id));
        if (!made || signal.aborted) return;
        scene.current = made;
        setCar(first);
        settle(first.id);
        setReady(true);
        frame = requestAnimationFrame(animate);
      })
      .catch((error) => {
        if (signal.aborted) return;
        console.error(error);
        setFailed(true);
      });
    signal.addEventListener(
      "abort",
      () => {
        cancelAnimationFrame(frame);
        scene.current = undefined;
        sound.current?.dispose();
        sound.current = undefined;
      },
      { once: true },
    );
    document.addEventListener("keydown", () => setPadded(false), { signal });
    return () => ending.abort();
  }, []);

  useEffect(() => {
    for (const id of Object.keys(open) as PanelId[]) scene.current?.set(id, open[id]);
  }, [open, ready]);
  useEffect(() => {
    scene.current?.look(view, spot);
  }, [view, spot, ready]);
  // What is tried on, or set lower, shows at once.
  useEffect(() => {
    scene.current?.preview(dressed(built, tried));
  }, [built, tried, ready]);
  useEffect(() => {
    if (desk !== "tune") return;
    let late = false;
    const soon = setTimeout(async () => {
      const [{ loadCircuit }, { lapOf, paceOf }] = await Promise.all([import("../laguna-seca/circuit"), import("../laguna-seca/ace")]);
      const track = await loadCircuit(new AbortController().signal).catch(() => undefined);
      if (track && !late) setLap(lapOf(built, track, paceOf(built, track, 0.9)));
    }, 150);
    return () => {
      late = true;
      clearTimeout(soon);
    };
  }, [desk, built]);
  useEffect(() => {
    if (shopping) scene.current?.stock().catch(console.error); // tried again when a part goes on
    else scene.current?.refresh();
  }, [shopping, car]);
  useEffect(() => {
    scene.current?.headlights(lights);
  }, [lights, ready]);

  /** Reads what the player has done to a car. */
  function settle(id: CarId) {
    const now = shelf(id), closet = wardrobe(id);
    setOwn(now);
    setTune(savedTune(id, fittedTo(id, now)));
    setCloset(closet);
    setTried(closet.look);
  }
  /** Closes the panel at the side. What was only tried on comes off again. */
  function leave(to?: Desk) {
    setDesk(to);
    setTried(closet.look);
  }
  function visit(next: Desk) {
    if (next === "shop") return go("engine", "shop");
    setPart(undefined);
    leave(next);
    setSpot(next === "looks" ? CORNERS.Paint : undefined);
    setView("outside");
    if (anyOpen) setOpen(allAt(false));
  }
  function go(next: View, shop?: Desk) {
    setPart(undefined);
    leave(shop);
    setSpot(undefined);
    setView(next);
    if (next !== "cabin") {
      const opens = VIEWS[next].opens;
      if (opens.some((id) => !open[id])) setOpen({ ...open, ...Object.fromEntries(opens.map((id) => [id, true])) });
    }
  }
  /** Turns to where an upgrade goes. */
  function show(slot: Slot) {
    const next = SPOTS[slot];
    setSpot(next);
    setView(next.view);
    const moves = [...VIEWS[next.view].opens.map((id) => [id, true]), ...(next.shuts ?? []).map((id) => [id, false])] as [PanelId, boolean][];
    if (moves.some(([id, wide]) => open[id] !== wide)) setOpen({ ...open, ...Object.fromEntries(moves) });
  }
  function restock() {
    const now = shelf(car.id);
    setOwn(now);
    setBank(balance());
    scene.current?.fit(myCar(car.id)).catch(console.error);
  }
  function swap(id: CarId) {
    setMissed(undefined);
    setArriving(id === car.id ? undefined : id);
    scene.current
      ?.swap(myCar(id))
      .then((came) => {
        if (!came) return;
        setPart(undefined);
        setArriving(undefined);
        setCar(CARS[id]);
        settle(id);
        setRunning(!!scene.current?.engine.running);
        keep(CAR_KEY, id);
      })
      .catch(() => {
        setArriving(undefined);
        setMissed(id);
      });
  }
  function shine() {
    if (!lights) setOpen({ ...open, lamps: true });
    setLights(!lights);
  }
  function ignition() {
    const garage = scene.current;
    if (!garage) return;
    garage.engine.running = !running;
    garage.rev(false);
    setRunning(!running);
    if (!running && window.AudioContext) {
      sound.current ??= engineSound();
      sound.current.resume();
    }
  }
  const at = useRef({ x: 0, y: 0 }); // where the controller's highlight was
  press.current = (button) => {
    if (!root.current) return;
    const { activeElement } = document;
    if (button === "Up" || button === "Down" || button === "Left" || button === "Right") {
      if (!at.current.x) at.current = { x: innerWidth / 2, y: innerHeight };
      at.current = highlight(root.current, button, at.current);
    } else if (button === "A") {
      if (activeElement instanceof HTMLElement && root.current.contains(activeElement)) activeElement.click();
    } else if (button === "B") {
      if (desk) leave();
      else if (part) setPart(undefined);
      else if (view !== "outside") go("outside");
    } else if (button === "Y") ignition();
    else if (button === "LB" || button === "RB") {
      const all = LOOKS.length + DESKS.length;
      const next = ((desk ? LOOKS.length + DESKS.findIndex(({ id }) => id === desk) : LOOKS.findIndex(({ id }) => id === view)) + (button === "RB" ? 1 : all - 1)) % all;
      if (next >= LOOKS.length) visit(DESKS[next - LOOKS.length].id);
      else go(LOOKS[next].id);
    } else if (button === "Menu") {
      keep(CAR_KEY, car.id);
      router.push("/drag");
    }
  };
  const anyOpen = panelIds(shown).some((id) => open[id]);
  const components = underHood(car.id, levels);
  const chosen = components.find(({ id }) => id === part);
  const dot = (id: string, name: string, pressed: boolean, press: () => void) => (
    <button key={id} type="button" data-mark={id} className={styles.dot} aria-label={name} aria-pressed={pressed} hidden onClick={press}>
      <i />
      <span>{name}</span>
    </button>
  );

  return (
    <main ref={root} className={`${shared.game} ${styles.garage}`} data-view={view} data-pad={padded}>
      <canvas ref={screen} className={shared.screen} aria-label={shown.about} />
      <div className={styles.shade} />
      {ready && !failed && (
        <div ref={markers} className={styles.markers}>
          {view === "engine" && open.hood
            ? !shopping &&
              components.map(({ id, name }) => dot(id, name, part === id, () => setPart(part === id ? undefined : id)))
            : view !== "cabin" && panelIds(shown).map((id) => dot(id, shown.panels[id]!.name, open[id], () => toggle.current(id)))}
        </div>
      )}
      <Fps />
      <header className={shared.header}>
        <div className={shared.brand}>
          <Link href="/" aria-label="Back to TSRM" className="logo">
            <span className="stripes" />
            TSRM
          </Link>
          <div>
            <h1>Garage</h1>
            <span>
              {car.year} <b>/</b> Supra {car.name}
            </span>
          </div>
        </div>
        {ready && !failed && (
          <nav className={`${shared.tools} ${styles.tools}`} aria-label="Car controls">
            <span className={styles.bank} title="Win prize money on the strip">
              <Wallet />
              <span className="sr-only">Bank</span>
              {dollars(bank)}
            </span>
            {running && (
              <button
                type="button"
                title="Hold to rev"
                aria-label="Rev the engine"
                className={styles.rev}
                onPointerDown={(e) => {
                  e.currentTarget.setPointerCapture(e.pointerId);
                  scene.current?.rev(true);
                }}
                onLostPointerCapture={() => scene.current?.rev(false)}
                onKeyDown={(e) => (e.key === " " || e.key === "Enter") && scene.current?.rev(true)}
                onKeyUp={() => scene.current?.rev(false)}
                onBlur={() => scene.current?.rev(false)}
              >
                Rev
              </button>
            )}
            <button type="button" title={running ? "Stop engine" : "Start engine"} aria-label={running ? "Stop engine" : "Start engine"} aria-pressed={running} onClick={ignition}>
              <Power />
              <span>{running ? "Stop" : "Start"}</span>
            </button>
            <button type="button" title="Headlights" aria-label="Headlights" aria-pressed={lights} onClick={shine}>
              <Lightbulb />
              <span>Lights</span>
            </button>
            <button
              type="button"
              title="Sound"
              aria-label="Mute engine"
              aria-pressed={muted}
              onClick={() => {
                silent.current = !muted;
                setMuted(!muted);
              }}
            >
              {muted ? <VolumeX /> : <Volume2 />}
            </button>
          </nav>
        )}
      </header>
      {!ready || failed ? (
        <div className={shared.loading} role="status">
          {failed ? (
            <>
              <h2>Couldn’t open the garage</h2>
              <p>Check your connection and enable WebGL 2 in your browser.</p>
              <button onClick={() => location.reload()}>Try again</button>
            </>
          ) : (
            <>
              <span className="stripes" />
              Opening the garage
            </>
          )}
        </div>
      ) : (
        <div className={styles.footer}>
          <div className={styles.title}>
            {shopping ? (
              <Shop
                id={car.id}
                own={own}
                bank={bank}
                onShow={show}
                onBuy={(item) => {
                  buy(car.id, item);
                  restock();
                }}
                onFit={(item, on) => {
                  fit(car.id, item, on);
                  restock();
                }}
                onClose={() => leave()}
              />
            ) : desk === "looks" ? (
              <Looks
                closet={closet}
                look={tried}
                bank={bank}
                brakes={!!levels.brakes}
                onTry={setTried}
                onShow={(what) => {
                  setSpot(CORNERS[what]);
                  setView("outside");
                }}
                onBuy={() => {
                  if (!dressUp(car.id, tried)) return;
                  setCloset(wardrobe(car.id));
                  setBank(balance());
                }}
                onClose={() => leave()}
              />
            ) : desk === "tune" ? (
              <Tuning
                car={built}
                tune={set}
                time={best}
                lap={lap}
                onSet={(next) => {
                  setTune(next);
                  saveTune(car.id, next);
                }}
                onClose={() => leave()}
              />
            ) : chosen ? (
              <section className={styles.part} aria-live="polite">
                <button type="button" aria-label="Close" onClick={() => setPart(undefined)}>
                  <X size={18} />
                </button>
                <h2>{chosen.name}</h2>
                <p>{chosen.text}</p>
              </section>
            ) : (
              <>
                <div className={`${shared.garage} ${styles.cars}`} role="group" aria-label="Choose a car">
                  {SHOWN.map(({ id, name }) => (
                    <button key={id} type="button" aria-label={"Show the Supra " + name} aria-pressed={id === car.id} aria-busy={id === arriving} onClick={() => swap(id)}>
                      {name}
                    </button>
                  ))}
                  <span role="status">{arriving ? `Bringing in the ${CARS[arriving].name}` : missed && `Couldn’t load the ${CARS[missed].name}. Try again.`}</span>
                </div>
                <div className={shared.eyebrow}>{car.year} Toyota</div>
                <h2>
                  Supra <em>{car.name}</em>
                </h2>
                <Output car={built} />
                {padded ? (
                  <p>
                    <kbd>RS</kbd> look <kbd>LT</kbd> <kbd>RT</kbd> zoom <kbd>LS</kbd> choose <kbd>A</kbd> press
                    <br />
                    <kbd>LB</kbd> <kbd>RB</kbd> view <kbd>Y</kbd> engine <kbd>X</kbd> rev <kbd>Menu</kbd> race
                  </p>
                ) : (
                  <p>
                    <Mouse size={14} />
                    {view === "cabin" ? "Drag to look around" : view === "engine" && open.hood ? "Pick a part to learn what it does" : "Drag to turn the car, click a panel to open it"}
                  </p>
                )}
              </>
            )}
          </div>
          <div className={styles.middle}>
            <div className={styles.views} role="group" aria-label="View">
              {LOOKS.map(({ id, name, icon: Icon }) => (
                <button key={id} type="button" aria-pressed={view === id && !desk} onClick={() => go(id)}>
                  <Icon />
                  {name}
                </button>
              ))}
              {DESKS.map(({ id, name, icon: Icon }) => (
                <button key={id} type="button" aria-pressed={desk === id} onClick={() => visit(id)}>
                  <Icon />
                  {name}
                </button>
              ))}
            </div>
          </div>
          <div className={styles.actions}>
            {(view === "engine" || desk === "tune") && <Dyno car={built} stock={car} />}
            <button
              type="button"
              className={styles.all}
              onClick={() => {
                setPart(undefined);
                leave();
                if (anyOpen) setLights(false);
                setOpen(allAt(!anyOpen));
              }}
            >
              {anyOpen ? "Close everything" : "Open everything"}
            </button>
            <Link href="/drag" className={`${shared.action} ${styles.race}`} onClick={() => keep(CAR_KEY, car.id)}>
              Race it
              <ChevronsRight size={24} />
            </Link>
            <Link href="/drag/laguna-seca" className={styles.all} onClick={() => keep(CAR_KEY, car.id)} prefetch={false}>
              Drive Laguna Seca
            </Link>
          </div>
        </div>
      )}
    </main>
  );
}
