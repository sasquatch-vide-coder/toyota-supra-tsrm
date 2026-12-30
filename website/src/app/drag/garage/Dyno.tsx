import { useState, type PointerEvent } from "react";
import type { Car } from "../cars";
import { dyno, reading, type Reading } from "../engine";
import styles from "./garage.module.css";

const WIDTH = 280;
const PLOT = { left: 30, right: 272, top: 8, bottom: 112 };
const RPM = [1000, 7000];
const x = (rpm: number) => PLOT.left + ((rpm - RPM[0]) / (RPM[1] - RPM[0])) * (PLOT.right - PLOT.left);
const whole = (value: number) => Math.round(value).toLocaleString("en-US");

/** The car's rated output, always in sight. */
export function Output({ car }: { car: Car }) {
  const { power, torque } = dyno(car.drive);
  return (
    <dl className={styles.output}>
      <div>
        <dt>Power</dt>
        <dd>
          <b>{whole(power.hp)}</b> hp
        </dd>
      </div>
      <div>
        <dt>Torque</dt>
        <dd>
          <b>{whole(torque.lbft)}</b> lb-ft
        </dd>
      </div>
    </dl>
  );
}

/** Power and torque across the rev range, on a scale the cars share, over what the engine made when stock. */
export function Dyno({ car, stock }: { car: Car; stock: Car }) {
  const [at, setAt] = useState<number>();
  const { readings, power, torque } = dyno(car.drive);
  const top = Math.max(400, Math.ceil(Math.max(power.hp, torque.lbft) / 100) * 100);
  const y = (value: number) => PLOT.bottom - (value / top) * (PLOT.bottom - PLOT.top);
  const line = (key: "hp" | "lbft", from = readings) => from.map((r, i) => `${i ? "L" : "M"}${x(r.rpm).toFixed(1)} ${y(r[key]).toFixed(1)}`).join("");
  const before = car === stock ? undefined : dyno(stock.drive);
  const now = at === undefined ? undefined : reading(car.drive, at);
  const point = (r: Reading, key: "hp" | "lbft") => <circle cx={x(r.rpm)} cy={y(r[key])} r={4} className={styles[key]} />;

  function follow(event: PointerEvent<SVGSVGElement>) {
    const box = event.currentTarget.getBoundingClientRect();
    const rpm = RPM[0] + ((((event.clientX - box.left) / box.width) * WIDTH - PLOT.left) / (PLOT.right - PLOT.left)) * (RPM[1] - RPM[0]);
    setAt(Math.min(car.drive.redline, Math.max(RPM[0], Math.round(rpm / 100) * 100)));
  }

  return (
    <figure className={styles.dyno}>
      <figcaption>
        <h3>
          Engine output <span>{now ? `at ${whole(now.rpm)} rpm` : "at its peak"}</span>
        </h3>
        <div>
          <i className={styles.hp} />
          Power <b>{whole((now ?? power).hp)} hp</b>
          {!now && <span>{whole(power.rpm)} rpm</span>}
        </div>
        <div>
          <i className={styles.lbft} />
          Torque <b>{whole((now ?? torque).lbft)} lb-ft</b>
          {!now && <span>{whole(torque.rpm)} rpm</span>}
        </div>
        {before && (
          <div>
            <i className={styles.before} />
            Stock <b>{whole(before.power.hp)} hp</b>
            <span>{whole(before.torque.lbft)} lb-ft</span>
          </div>
        )}
      </figcaption>
      <svg viewBox={`0 0 ${WIDTH} 132`} aria-hidden="true" onPointerMove={follow} onPointerDown={follow} onPointerLeave={() => setAt(undefined)}>
        {[0, top / 2, top].map((value) => (
          <g key={value}>
            <path d={`M${PLOT.left} ${y(value)}H${PLOT.right}`} className={styles.grid} />
            <text x={PLOT.left - 6} y={y(value) + 3.5} textAnchor="end">
              {value}
            </text>
          </g>
        ))}
        {[1, 2, 3, 4, 5, 6, 7].map((k) => (
          <text key={k} x={x(k * 1000)} y={127} textAnchor="middle">
            {k === 7 ? "7k" : k}
          </text>
        ))}
        {now && <path d={`M${x(now.rpm)} ${PLOT.top}V${PLOT.bottom}`} className={styles.hair} />}
        {before && <path d={line("lbft", before.readings) + line("hp", before.readings)} className={styles.before} />}
        <path d={line("lbft")} className={styles.lbft} />
        <path d={line("hp")} className={styles.hp} />
        {point(now ?? torque, "lbft")}
        {point(now ?? power, "hp")}
      </svg>
      <table className="sr-only">
        <caption>Supra {car.name} engine output</caption>
        <thead>
          <tr>
            <th>RPM</th>
            <th>Horsepower</th>
            <th>Torque, lb-ft</th>
          </tr>
        </thead>
        <tbody>
          {readings
            .filter(({ rpm }) => rpm % 1000 === 0)
            .map((r) => (
              <tr key={r.rpm}>
                <td>{whole(r.rpm)}</td>
                <td>{whole(r.hp)}</td>
                <td>{whole(r.lbft)}</td>
              </tr>
            ))}
        </tbody>
      </table>
    </figure>
  );
}
