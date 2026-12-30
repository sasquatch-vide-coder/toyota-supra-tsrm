import type { Car } from "./cars";

type Curve = Car["drive"]["torque"];
export type Reading = { rpm: number; hp: number; lbft: number };

/** Torque at the crank, N m, with the throttle and any turbo wide open. */
export function torqueAt(curve: Curve, rpm: number) {
  let i = 1;
  while (i < curve.length - 1 && rpm > curve[i][0]) i++;
  const [[from, low], [to, high]] = [curve[i - 1], curve[i]];
  return low + ((high - low) * (rpm - from)) / (to - from);
}

export function reading({ torque }: Car["drive"], rpm: number): Reading {
  const newtonMetres = torqueAt(torque, rpm);
  return { rpm, hp: (newtonMetres * rpm * 2 * Math.PI) / 60 / 745.7, lbft: newtonMetres * 0.737562 };
}

/** What a dyno would show: readings from 1,000 rpm to the redline and the best of each. */
export function dyno(drive: Car["drive"]) {
  const readings: Reading[] = [];
  for (let rpm = 1000; rpm <= drive.redline; rpm += 100) readings.push(reading(drive, rpm));
  const best = (key: "hp" | "lbft") => readings.reduce((a, b) => (b[key] > a[key] ? b : a));
  return { readings, power: best("hp"), torque: best("lbft") };
}
