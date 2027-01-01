import { OUTLINE, POINTS } from "./physics/damage";
import type { Vehicle } from "./physics/vehicle";
import styles from "./hurt.module.css";

const CORNERS = ["Left front", "Right front", "Left rear", "Right rear"];
const made = new WeakMap<Vehicle, { version: number; hurt: ReturnType<typeof look> }>();

function look(vehicle: Vehicle) {
  const damage = vehicle.damage!;
  const { bend, dead, power, heat, coolant, leak, glass, car: { wheels, setup } } = damage;
  const points = Array.from({ length: POINTS }, (_, i) => [OUTLINE.x[i] + bend[i * 2], OUTLINE.z[i] + bend[i * 2 + 1]].map((v) => (v * 20).toFixed(1)).join()).join(" ");
  const notes: string[] = [];
  if (dead) notes.push("Engine dead");
  else if (heat > 118) notes.push("Overheating, losing power");
  else if (power < 0.95) notes.push("Engine damaged");
  else if (coolant < 0.97) notes.push("Coolant leaking");
  if (!dead && leak > 0.15 && setup.engine.lag > 0) notes.push("Boost leaking");
  wheels.forEach(({ gone, flat, toe }, i) => {
    if (gone) notes.push(CORNERS[i] + " wheel torn off");
    else if (flat) notes.push(CORNERS[i] + " tire flat");
    else if (Math.abs(toe) > 0.03) notes.push(CORNERS[i] + " wheel bent");
  });
  if (!notes.length && glass.some((v) => v > 0.3)) notes.push("Broken glass");
  return {
    points,
    notes: notes.length > 3 ? [...notes.slice(0, 2), `and ${notes.length - 2} more`] : notes,
    wheels: wheels.map(({ gone, flat, toe }, i) => ({ x: ((i % 2 ? 1 : -1) * setup.track * 10) * 0.9, z: setup.axles[i >> 1] * 20, turn: (-toe * 180) / Math.PI, state: gone ? "gone" : flat ? "flat" : Math.abs(toe) > 0.03 ? "bent" : "fine" })),
    engine: dead ? "dead" : heat > 118 || power < 0.8 ? "hot" : coolant < 0.97 || leak > 0.15 ? "leaks" : "fine",
  };
}
/** What there is to show of a car's damage, if there is any. */
export function hurtOf(vehicle: Vehicle) {
  const { damage } = vehicle;
  if (!damage || (damage.sound && !damage.roof.some((v) => v > 0.01))) return;
  const known = made.get(vehicle);
  if (known?.version === damage.version) return known.hurt;
  const hurt = look(vehicle);
  made.set(vehicle, { version: damage.version, hurt });
  return hurt;
}

/** The car from above as it is bent now, and what no longer works. */
export function Hurt({ hurt, fix }: { hurt: NonNullable<ReturnType<typeof hurtOf>>; fix?: React.ReactNode }) {
  return (
    <section className={styles.hurt} aria-label="Damage">
      <svg viewBox="-24 -50 48 100" aria-hidden="true">
        {hurt.wheels.map(({ x, z, turn, state }, i) => (
          <rect key={i} x={-2.6} y={-6.4} width={5.2} height={12.8} rx={1.6} data-state={state} transform={`translate(${x} ${z}) rotate(${turn})`} />
        ))}
        <polygon points={hurt.points} />
        <rect x={-7} y={-35} width={14} height={15} rx={2} data-state={hurt.engine} className={styles.engine} />
        <path d="M-12 -12 L-10 -3 H10 L12 -12 Z M-10 22 L-12 32 H12 L10 22 Z" />
      </svg>
      <ul>
        {hurt.notes.length ? hurt.notes.map((note) => <li key={note}>{note}</li>) : <li>Body damage</li>}
        {fix && <li className={styles.fix}>{fix}</li>}
      </ul>
    </section>
  );
}
