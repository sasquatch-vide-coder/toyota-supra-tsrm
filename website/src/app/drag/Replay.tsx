import { Aperture, ChevronLeft, ChevronRight, EyeOff, Pause, Play, Video, X } from "lucide-react";
import type { RefObject } from "react";
import type { Film, Showing } from "./film";
import type { Angle } from "./reel";
import styles from "./replay.module.css";

const NAMES: Record<Angle, string> = { trackside: "Trackside", follow: "Follow", cockpit: "Cockpit", free: "Free" };
const clock = (seconds: number) => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, "0")}`;

/** The bar under a replay. */
export function Replay({ film, showing, padded }: { film: RefObject<Film | undefined>; showing: Showing; padded: boolean }) {
  const { at, length, paused, speed, name, alone, angle, angles, bare } = showing;
  if (bare) return null;
  const key = (keyboard: string, xbox: string) => <kbd>{padded ? xbox : keyboard}</kbd>;
  const tell = (what: (film: Film) => void) => () => film.current && what(film.current);
  return (
    <section className={styles.replay} aria-label="Replay">
      <div className={styles.row}>
        <button className={styles.play} aria-label={paused ? "Play" : "Pause"} title={`${paused ? "Play" : "Pause"} (Space)`} onClick={tell((film) => film.play())}>
          {paused ? <Play /> : <Pause />}
        </button>
        <span>{clock(at)}</span>
        <input type="range" aria-label="Place in the replay" tabIndex={-1} min={0} max={length || 1} step={0.01} value={at} onChange={(event) => film.current?.seek(film.current.tape.from + Number(event.target.value))} />
        <span>{clock(length)}</span>
        <button title="Speed (Up and Down)" onClick={tell((film) => (film.speed === 2 ? film.pace(-9) : film.pace(1)))}>
          Speed <b>{speed}×</b>
        </button>
      </div>
      <div className={styles.row}>
        <div className={styles.angles} role="group" aria-label="Camera">
          {angles.map((one) => (
            <button key={one} aria-pressed={one === angle} title="Next camera (C)" onClick={tell((film) => film.use(one))}>
              {NAMES[one]}
            </button>
          ))}
          {key("C", "Y")}
        </div>
        {!alone && (
          <div className={styles.who}>
            <button aria-label="The car before" title="The car before (Q)" onClick={tell((film) => film.follow(-1))}>
              <ChevronLeft />
            </button>
            <b>{name}</b>
            <button aria-label="The next car" title="The next car (E)" onClick={tell((film) => film.follow(1))}>
              <ChevronRight />
            </button>
          </div>
        )}
        <button title="Save this picture (P)" onClick={tell((film) => film.shoot())}>
          <Aperture /> Save picture {key("P", "X")}
        </button>
        <button title="Hide these controls (H)" aria-label="Hide the controls" onClick={tell((film) => (film.bare = true))}>
          <EyeOff /> {key("H", "View")}
        </button>
        <button title="Back (Esc)" onClick={tell((film) => film.close())}>
          <X /> Close {key("Esc", "B")}
        </button>
      </div>
      <p>
        {angle === "free"
          ? padded
            ? "Left stick moves, right stick turns, triggers zoom"
            : "W A S D moves, R and F go up and down, drag to turn, scroll to zoom"
          : angle === "follow"
            ? padded
              ? "Right stick goes round the car, triggers zoom"
              : "Drag to go round the car, scroll to zoom"
            : ""}
      </p>
    </section>
  );
}

/** Opens one. */
export function Watch({ onClick, children, button }: { onClick: () => void; children: string; button: string }) {
  return (
    <button onClick={onClick} title="Watch what happened from trackside cameras (B)">
      <Video size={15} /> {children} <kbd>{button}</kbd>
    </button>
  );
}
