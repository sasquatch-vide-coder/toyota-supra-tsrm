import { useState } from "react";
import { Check, X } from "lucide-react";
import type { CarId } from "../cars";
import { dyno } from "../engine";
import { circuitOf } from "../physics/setup";
import { dollars } from "../purse";
import { change, classFor, fittedTo, missing, partsFor, potential, tuned, type Levels, type Part, type Shelf, type Slot } from "../upgrades";
import styles from "./garage.module.css";

const SHELVES: { name: string; slots: Slot[] }[] = [
  { name: "Turbo", slots: ["turbo", "manifold", "ic"] },
  { name: "Air", slots: ["air", "intake", "exhaust"] },
  { name: "Engine", slots: ["swap", "engine", "cams", "cooling"] },
  { name: "Fuel", slots: ["fuel", "ecu"] },
  { name: "Tires", slots: ["tires", "brakes"] },
  { name: "Chassis", slots: ["suspension", "diff", "weight"] },
];
const power = (id: CarId, levels: Levels) => Math.round(dyno(tuned(id, levels).drive).power.hp);
const cornering = (id: CarId, levels: Levels) => {
  const [front, rear] = circuitOf(tuned(id, levels)).tires.map(({ grip, side = 1 }) => grip * side);
  return Math.min(front, rear);
};
const fades = (id: CarId, level: number) => circuitOf(tuned(id, { brakes: level })).discs!.fade;
const signed = (value: number, digits = 0) => (value < 0 ? "−" : "+") + Math.abs(value).toFixed(digits);

/** Upgrades for the car in the garage: buy them, then swap them at will. */
export function Shop({ id, own, bank, onShow, onBuy, onFit, onClose }: {
  id: CarId;
  own: Shelf;
  bank: number;
  onShow: (slot: Slot) => void; // the player turns to this part of the car
  onBuy: (part: Part) => void;
  onFit: (part: Part, on: boolean) => void;
  onClose: () => void;
}) {
  const [shelf, setShelf] = useState(SHELVES[0]);
  const levels = fittedTo(id, own);
  const [now, time] = [power(id, levels), potential(id, levels)];
  const { name, pays } = classFor(id, levels);
  return (
    <section className={styles.shop} aria-label="Upgrades">
      <button type="button" className={styles.close} aria-label="Close upgrades" onClick={onClose}>
        <X size={18} />
      </button>
      <h2>Upgrades</h2>
      <p role="status">
        <b>{now.toLocaleString("en-US")} hp</b>, {time.toFixed(2)} s at best
        <br />
        {name} class{pays > 1 && `, wins pay ${pays}×`}
      </p>
      <div className={styles.shelves} role="group" aria-label="Kind of upgrade">
        {SHELVES.map((one) => (
          <button
            key={one.name}
            type="button"
            aria-pressed={one === shelf}
            onClick={() => {
              setShelf(one);
              onShow(one.slots[0]);
            }}
          >
            {one.name}
          </button>
        ))}
      </div>
      <ul key={shelf.name} tabIndex={0} aria-label={shelf.name + " upgrades"}>
        {shelf.slots
          .flatMap((slot) => partsFor(id, levels).filter((part) => part.slot === slot))
          .map((part) => {
            const on = !!own[part.id];
            const other = change(id, levels, part, !on);
            const side = on ? -1 : 1;
            const gain = side * (power(id, other) - now);
            const quicker = side * (potential(id, other) - time);
            const first = on ? [] : missing(id, part, levels);
            const corner = side * (cornering(id, other) - cornering(id, levels));
            const short = part.price - bank;
            return (
              <li key={part.id}>
                <div>
                  <h3>{part.name}</h3>
                  <p>{part.text}</p>
                  {first.length ? (
                    <strong>Needs {first.map((need) => need.name.replace(/^[A-Z](?=[a-z])/, (letter) => letter.toLowerCase())).join(" and ")}</strong>
                  ) : (
                    <strong>
                      {gain !== 0 && signed(gain) + " hp, "}
                      {part.slot === "brakes" ? `${fades(id, part.level)} °C before they fade` : signed(quicker, 2) + " s"}
                      {Math.abs(corner) > 0.004 && `, ${signed(corner, 2)} g in corners`}
                    </strong>
                  )}
                </div>
                {part.id in own ? (
                  <button
                    type="button"
                    aria-disabled={first.length > 0}
                    aria-label={on ? part.name + " fitted" : "Fit " + part.name}
                    aria-pressed={on}
                    title={on ? "Take it off" : "Put it on"}
                    onClick={() => {
                      if (first.length) return;
                      onFit(part, !on);
                      onShow(part.slot);
                    }}
                  >
                    {on ? <><Check size={15} /> Fitted</> : "Fit"}
                  </button>
                ) : (
                  <button
                    type="button"
                    className={styles.buy}
                    aria-disabled={short > 0 || first.length > 0}
                    aria-label={`Buy ${part.name} for ${dollars(part.price)}`}
                    onClick={() => {
                      if (short > 0 || first.length) return;
                      onBuy(part);
                      onShow(part.slot);
                    }}
                  >
                    {dollars(part.price)}
                    {short > 0 && <small>{dollars(short)} short</small>}
                  </button>
                )}
              </li>
            );
          })}
      </ul>
    </section>
  );
}
