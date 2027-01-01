import type * as THREE from "three";

// Aftermarket tires, modelled by scripts/supra_model/tires.py to go on the factory rims.
const FACTORY = "wheel_tire";
const SETS = [
  { front: FACTORY, rear: FACTORY },
  { front: FACTORY, rear: "radial" },
  { front: "runner", rear: "slick" },
  { front: "lap", rear: "lap" },
  { front: "racer", rear: "racer" },
];
const NAMES = new Set(SETS.flatMap(({ front, rear }) => [front, rear]));

export const isTire = (name: string) => NAMES.has(name);
const wanted = (wheel: THREE.Object3D, level: number) => (SETS[level] ?? SETS[0])[wheel.position.z > 0 ? "rear" : "front"];

/** Gives each wheel a copy of the tire, if one of the sets puts it there. */
export function hang(wheels: THREE.Object3D[], tire: THREE.Object3D) {
  for (const wheel of wheels) {
    if (!SETS.some((_, level) => wanted(wheel, level) === tire.name)) continue;
    const copy = tire.clone();
    copy.visible = false;
    wheel.add(copy);
  }
}
/** Shows this set, or the factory tires until it is here. */
export function mount(wheels: THREE.Object3D[], level = 0) {
  for (const wheel of wheels) {
    const name = wanted(wheel, level);
    const here = wheel.children.some((item) => item.name === name);
    for (const item of wheel.children) if (isTire(item.name)) item.visible = item.name === (here ? name : FACTORY);
  }
}
