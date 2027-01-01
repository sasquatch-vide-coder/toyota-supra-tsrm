import { useState } from "react";
import { X } from "lucide-react";
import { bill, CALIPER_NAMES, CALIPERS, COATS, DESIGNS, METAL_NAMES, METALS, PAINTS, TINTS, type Look, type wardrobe } from "../look";
import { dollars } from "../purse";
import shop from "./garage.module.css";
import styles from "./looks.module.css";

const TABS = ["Paint", "Wheels", "Details"] as const;
type Tab = (typeof TABS)[number];

/** Paint, wheels and glass. Anything can be tried on for nothing and is paid for at the end. */
export function Looks({ closet, look, bank, brakes, onTry, onShow, onBuy, onClose }: {
  closet: ReturnType<typeof wardrobe>;
  look: Look; // as it is being tried on
  bank: number;
  brakes: boolean; // ones with calipers that take a color
  onTry: (look: Look) => void;
  onShow: (what: Tab) => void;
  onBuy: () => void;
  onClose: () => void;
}) {
  const [tab, setTab] = useState<Tab>("Paint");
  const lines = bill(closet, look);
  const total = lines.reduce((sum, [, price]) => sum + price, 0);
  const changed = JSON.stringify(look) !== JSON.stringify(closet.look);
  const swatches = (colors: readonly string[], names: readonly string[], now: string | undefined, pick: (color: string) => void, what: string) => (
    <div className={styles.swatches} role="group" aria-label={what}>
      {colors.map((color, i) => (
        <button key={color} type="button" title={names[i]} aria-label={names[i]} aria-pressed={now === color} style={{ background: color }} onClick={() => pick(color)} />
      ))}
      <label title="Any color you like" data-on={!!now && !colors.includes(now)}>
        <input type="color" aria-label={`Any other ${what.toLowerCase()}`} value={now ?? "#a30d12"} onChange={(event) => pick(event.target.value)} />
      </label>
    </div>
  );
  return (
    <section className={`${shop.shop} ${styles.looks}`} aria-label="Paint and wheels">
      <button type="button" className={shop.close} aria-label="Close paint and wheels" onClick={onClose}>
        <X size={18} />
      </button>
      <h2>Paint and wheels</h2>
      <p>Try anything on. You pay when you keep it.</p>
      <div className={shop.shelves} role="group" aria-label="What to change">
        {TABS.map((one) => (
          <button key={one} type="button" aria-pressed={one === tab} onClick={() => (setTab(one), onShow(one))}>
            {one}
          </button>
        ))}
      </div>
      <div className={styles.body}>
        {tab === "Paint" && (
          <>
            <h3>Color</h3>
            <button type="button" className={styles.wide} aria-pressed={!look.paint} onClick={() => onTry({ ...look, paint: undefined, coat: "gloss" })}>
              Factory color
            </button>
            {swatches(PAINTS.map(({ color }) => color), PAINTS.map(({ name }) => name), look.paint, (paint) => onTry({ ...look, paint }), "Paint color")}
            <h3>Finish</h3>
            <div className={styles.row} role="group" aria-label="Finish">
              {COATS.map(({ id, name, price }) => (
                <button key={id} type="button" aria-pressed={!!look.paint && look.coat === id} onClick={() => onTry({ ...look, paint: look.paint ?? PAINTS[4].color, coat: id })}>
                  {name} <small>{dollars(price)}</small>
                </button>
              ))}
            </div>
          </>
        )}
        {tab === "Wheels" && (
          <>
            <ul tabIndex={0} aria-label="Wheels">
              {DESIGNS.map(({ id, name, price, text }) => (
                <li key={id}>
                  <div>
                    <h3>{name}</h3>
                    <p>{text}</p>
                  </div>
                  <button type="button" aria-pressed={look.wheels === id} aria-label={`Try the ${name} wheels`} onClick={() => onTry({ ...look, wheels: id })}>
                    {closet.owned.includes(id) ? "Yours" : dollars(price)}
                  </button>
                </li>
              ))}
            </ul>
            {look.wheels !== "stock" && (
              <>
                <h3>Color of the wheels</h3>
                {swatches(METALS, METAL_NAMES, look.metal, (metal) => onTry({ ...look, metal }), "Wheel color")}
              </>
            )}
          </>
        )}
        {tab === "Details" && (
          <>
            <h3>Window tint</h3>
            <div className={styles.row} role="group" aria-label="Window tint">
              {TINTS.map(({ id, name, price }) => (
                <button key={id} type="button" aria-pressed={look.tint === id} onClick={() => onTry({ ...look, tint: id })}>
                  {name} <small>{price ? dollars(price) : "None"}</small>
                </button>
              ))}
            </div>
            <h3>Brake calipers</h3>
            {brakes ? swatches(CALIPERS, CALIPER_NAMES, look.calipers, (calipers) => onTry({ ...look, calipers }), "Caliper color") : <p>Fit a big brake kit from Upgrades and you can pick its color here.</p>}
          </>
        )}
      </div>
      <div className={styles.till} data-open={changed}>
        <p role="status">{lines.length ? lines.map(([what, price]) => `${what} ${dollars(price)}`).join(", ") : changed ? "Nothing to pay" : "Nothing changed yet"}</p>
        <button type="button" aria-disabled={!changed} onClick={() => changed && onTry(closet.look)}>
          Undo
        </button>
        <button type="button" className={styles.pay} aria-disabled={!changed || total > bank} onClick={() => changed && total <= bank && onBuy()}>
          {total > bank ? `${dollars(total - bank)} short` : total ? `Keep it for ${dollars(total)}` : "Keep it"}
        </button>
      </div>
    </section>
  );
}
