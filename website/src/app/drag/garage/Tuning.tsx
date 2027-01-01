import { X } from "lucide-react";
import type { Car } from "../cars";
import { dialsFor, STANDARD, unlocked, untouched, type Dial, type Tune } from "../tune";
import shop from "./garage.module.css";
import styles from "./looks.module.css";

function said(dial: Dial, value: number, car: Car) {
  switch (dial.key) {
    case "final":
      return car.drive.final.toFixed(2) + ":1";
    case "close":
      return car.drive.ratios[0].toFixed(2) + " first";
    case "bias":
      return Math.round(value * 100) + "% front";
    case "ride":
      return value ? `${(value / 25.4).toFixed(1)} in lower` : "Factory";
    case "boost":
      return `${value > 1 ? "+" : value < 1 ? "−" : ""}${Math.abs(Math.round((value - 1) * 100))}%`;
    default:
      return value + " psi";
  }
}

/** What the player sets up with a wrench. It costs nothing and is kept at once. */
export function Tuning({ car, tune, time, lap, onSet, onClose }: {
  car: Car; // as it is set up now
  tune: Tune;
  time: number; // s over the quarter mile with a perfect driver
  lap?: number; // s round Laguna Seca, about, once it is worked out
  onSet: (tune: Tune) => void;
  onClose: () => void;
}) {
  const levels = car.kit ?? {};
  const set = (dial: Dial, value: number) => onSet({ ...tune, [dial.key]: Math.min(dial.most, Math.max(dial.least, Math.round(value / dial.step) * dial.step)) });
  return (
    <section className={shop.shop} aria-label="Tuning">
      <button type="button" className={shop.close} aria-label="Close tuning" onClick={onClose}>
        <X size={18} />
      </button>
      <h2>Tune</h2>
      <p role="status">
        <b>{time.toFixed(2)} s</b> quarter mile at best
        <br />
        {lap === undefined ? "Working out a lap of Laguna Seca" : <>About <b>{Math.floor(lap / 60)}:{(lap % 60).toFixed(1).padStart(4, "0")}</b> round Laguna Seca</>}
      </p>
      <ul tabIndex={0} aria-label="Settings">
        {dialsFor(car).map((dial) => {
          const { key, name, least, most, step, low, high, text, needs } = dial;
          const open = unlocked(dial, levels);
          return (
            <li key={key} className={styles.dial} data-locked={!open}>
              <header>
                <h3>{name}</h3>
                <b>{said(dial, tune[key], car)}</b>
              </header>
              {open ? (
                <>
                  <div className={styles.slide}>
                    <button type="button" aria-label={`${name}: ${low}`} onClick={() => set(dial, tune[key] - step * Math.max(1, Math.round((most - least) / step / 22)))}>
                      −
                    </button>
                    <input type="range" aria-label={name} min={least} max={most} step={step} value={tune[key]} onChange={(event) => set(dial, Number(event.target.value))} />
                    <button type="button" aria-label={`${name}: ${high}`} onClick={() => set(dial, tune[key] + step * Math.max(1, Math.round((most - least) / step / 22)))}>
                      +
                    </button>
                  </div>
                  <div className={styles.ends} aria-hidden="true">
                    <span>{low}</span>
                    <span>{high}</span>
                  </div>
                  <p>{text}</p>
                </>
              ) : (
                <strong>Needs {needs!.name}</strong>
              )}
            </li>
          );
        })}
      </ul>
      <div className={styles.till}>
        <p>Saved as you go</p>
        <button type="button" aria-disabled={untouched(tune)} onClick={() => onSet({ ...STANDARD })}>
          Factory settings
        </button>
      </div>
    </section>
  );
}
