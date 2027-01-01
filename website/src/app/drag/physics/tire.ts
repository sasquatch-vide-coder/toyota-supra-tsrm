// How a tire holds the road. Slip is counted in units of the slip at which it holds best, along the
// car and across it together, so a wheel that spins has little left to steer or brake with.

export type Rubber = {
  grip: number; // most it can hold, times its load
  slip: [along: number, across: number]; // share of the road speed, and tangent of the angle, where that is
  warmth: number; // share of its grip that comes and goes with its temperature
  side?: number; // share of that hold it has left when it is pushed sideways, 1 unless told
  wears?: number; // how quickly it wears down; not at all unless told
  rain?: number; // share of its grip that water takes
};
export const WET = 0.22; // that share for a tire that does not say

const SHAPE = 1.45; // the lower, the more is left once it slides
const RISE = Math.tan(Math.PI / (2 * SHAPE));
/** Share of the most it can hold, at so many times the best slip. */
export const hold = (slip: number) => Math.sin(SHAPE * Math.atan(RISE * slip));

export const AMBIENT = 25; // °C
/** Neither cold nor hot: what a car's grip is rated at. */
export const RATED = 60;
const [HOT, GREASY] = [105, 150];

/** How the tread's temperature changes its grip. */
export function warmed(warmth: number, temperature: number) {
  if (temperature <= HOT) {
    const x = (temperature - RATED) / (temperature < RATED ? RATED - AMBIENT : HOT - RATED);
    return 1 + warmth * (x < 0 ? x * (1 + 0.35 * (1 + x)) : 0.55 * x * (2 - x));
  }
  return 1 + warmth * 0.55 - Math.min(0.3, Math.max(0, temperature - GREASY) * 0.0028);
}
