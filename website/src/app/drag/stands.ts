import { Vector3 } from "three";
import { across, END, FINISH, RETURN, type Side } from "./course";
import type { Site } from "./reel";

const at = (side: Side, out: number, up: number, z: number) => new Vector3(across(side, out), up, z);
/** Cameras along the strip, just inside the walls, and by the roads back. */
export const STANDS: Site = {
  spots: [
    at(-1, 7.2, 1.1, 13),
    at(1, 7.3, 0.9, -24),
    at(-1, 7.3, 1.5, -92),
    at(1, 7.3, 1.2, -190),
    at(-1, 7.3, 1.9, -300),
    at(1, 7.3, 1.4, -FINISH - 14),
    at(-1, 7.3, 2.4, -540),
    at(1, 7.3, 2.2, -690),
    at(-1, 2, 3.6, END + 6),
    ...([-1, 1] as const).flatMap((side) => [-610, -420, -200, -20, 62].map((z) => at(side, RETURN - 6.5, 2.6, z))),
  ],
  height: () => 0,
  best(x, z, now) {
    const { spots } = this;
    const far = (i: number) => Math.hypot(spots[i].x - x, spots[i].z - z);
    let best = 0;
    for (let i = 1; i < spots.length; i++) if (far(i) < far(best)) best = i;
    return now >= 0 && far(now) < far(best) + 18 ? now : best;
  },
};
