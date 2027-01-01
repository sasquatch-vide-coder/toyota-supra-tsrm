import type { Drive } from "./drive";
import styles from "./laguna.module.css";

/** How warm and worn each tire is, and how hot its brake. */
export const wheelsOf = (drive: Drive) => drive.vehicle.wheels.map(({ temperature, worn, disc }) => ({ heat: temperature, worn, disc }));

const SHADES: [number, [number, number, number]][] = [[40, [72, 134, 236]], [62, [62, 190, 150]], [100, [86, 200, 92]], [125, [244, 176, 44]], [155, [240, 62, 46]]];
function shade(heat: number) {
  const i = Math.max(1, SHADES.findIndex(([at]) => at > heat));
  const [[a, from], [b, to]] = heat > 155 ? [SHADES[3], SHADES[4]] : [SHADES[i - 1], SHADES[i]];
  const t = Math.max(0, Math.min(1, (heat - a) / (b - a)));
  return `rgb(${from.map((v, k) => Math.round(v + (to[k] - v) * t)).join(" ")})`;
}
const word = (heat: number) => (heat < 50 ? "Cold" : heat < 115 ? "Good" : "Hot");

/** The four tires from above: colored by heat, as tall as the tread that is left, and the brakes inside them. */
export function Tires({ wheels, fade, wet }: { wheels: ReturnType<typeof wheelsOf>; fade: number; wet: boolean }) {
  const hottest = Math.max(...wheels.map(({ disc }) => disc));
  const mean = wheels.reduce((sum, { heat }) => sum + heat / 4, 0);
  return (
    <div className={styles.tires} role="img" aria-label={`Tires ${word(mean).toLowerCase()}, ${Math.round(100 - 100 * Math.max(...wheels.map(({ worn }) => worn)))}% tread left${hottest > fade ? ", brakes fading" : ""}`}>
      {wheels.map(({ heat, worn, disc }, i) => (
        <div key={i}>
          <i>
            <b style={{ height: `${100 - 100 * worn}%`, background: shade(heat) }} />
          </i>
          <em style={{ opacity: Math.max(0.15, Math.min(1, disc / fade)), background: disc > fade ? "#ff4a2c" : "#c9cdd4" }} />
          <span>{Math.round(heat)}°</span>
        </div>
      ))}
      <p data-hot={hottest > fade || mean > 115 || undefined}>{hottest > fade ? "Brakes fading" : `${wet ? "Wet" : word(mean)} tires`}</p>
    </div>
  );
}
