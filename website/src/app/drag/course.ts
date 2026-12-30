import { ASPHALT, type Ground, type Surface, type Wall } from "./physics/ground";
import { Route } from "./physics/pilot";

// Where everything at the raceway is, for the cars and for the eye. The strip runs towards -z between
// two walls. Past the finish each lane has two ways off to its own side, onto a road that leads back
// behind the stands to the start. Both sides mirror each other about the middle, so places are given
// as metres out from there; side -1 is the player's, on the left, and 1 the other.

export const FINISH = 1320 * 0.3048;
export const MIDDLE = 3.5;
export const LANE = 3.5; // out from the middle to the middle of a lane
export type Side = -1 | 1;

export const START = 2.3; // z of a car whose front wheels are in the beams
export const BEAM = 0.4; // m it may be off and still be staged
export const BOX = { from: 12, to: 17.5, start: 22.5 }; // the water, and where a car waits to drive in
export const EDGE = 8.165; // face of the walls along the strip
export const GRID = 40; // z where those begin
export const EXITS = [-600, -775]; // z where the ways off begin to turn
export const END = -868; // the last wall
export const SAND = -806; // and the sand in front of it
export const RETURN = 34; // the road back
export const ROAD = 8; // its width
const VERGE = 5; // from its middle to the rail
const [TURN, BACK] = [16, 14.5]; // radii off the strip and onto the road back
const [CORNER, LINE_UP] = [14, 12]; // and of the turns at the far end, into the lanes
const TOP = 48;
export const APRON = { from: 42, to: 72, out: 40 };

type Spot = [out: number, z: number];
const arc = (out: number, z: number, radius: number, from: number, to: number): Spot[] => {
  const steps = Math.max(2, Math.ceil((Math.abs(to - from) * radius) / 1.6));
  return Array.from({ length: steps + 1 }, (_, i) => {
    const a = from + ((to - from) * i) / steps;
    return [out + radius * Math.cos(a), z + radius * Math.sin(a)];
  });
};
const { PI } = Math;
/** Off the strip and round to the road back, this much to the outside of the middle of the way. */
const off = (z: number, wide = 0): Spot[] => [
  ...arc(LANE + TURN, z, TURN + wide, -PI, -PI / 2),
  ...arc(LANE + TURN, z - TURN + BACK, BACK + wide, -PI / 2, 0).slice(1),
];
const lineUp = (wide = 0): Spot[] => [
  ...arc(RETURN - CORNER, TOP, CORNER + wide, 0, PI / 2),
  ...arc(LANE + LINE_UP, TOP + CORNER - LINE_UP, LINE_UP + wide, PI / 2, PI),
];
/** The middle of each road beside the strip: both ways off, then the way back. */
export const ROADS: Spot[][] = [off(EXITS[0]), [...off(EXITS[1]), ...straight(RETURN, EXITS[1] - TURN + BACK, TOP), ...lineUp()]];

function straight(out: number, from: number, to: number): Spot[] {
  const steps = Math.ceil(Math.abs(to - from) / 12);
  return Array.from({ length: steps - 1 }, (_, i) => [out, from + ((to - from) * (i + 1)) / steps]);
}
const onStrip = ([out]: Spot) => out > EDGE;
const [near, far] = EXITS;
const inner = RETURN - VERGE;
/** Rails along the roads, as lines of points. */
export const RAILS: Spot[][] = [
  // Outside, from the last way off all the way round to the middle of the apron.
  [...off(far, VERGE).filter(onStrip), ...arc(RETURN - CORNER, TOP, CORNER + VERGE, 0, PI / 2), [0, TOP + CORNER + VERGE]],
  // Inside: between the two ways off, then from the first of them to the start.
  [...off(far, -VERGE).filter(onStrip), ...off(near, VERGE).filter(([out]) => onStrip([out, 0]) && out < inner).reverse()],
  [...off(near, -VERGE).filter(onStrip), ...lineUp(-VERGE), [EDGE, GRID]],
];
/** The walls along the strip, as stretches of z. */
export const BARRIERS: [from: number, to: number][] = [
  [GRID, RAILS[2][0][1]],
  [RAILS[1].at(-1)![1], RAILS[1][0][1]],
  [RAILS[0][0][1], END],
];

export const across = (side: Side, out: number) => MIDDLE + side * out;
export const outOf = (side: Side, x: number) => (x - MIDDLE) * side;
export const laneOf = (side: Side) => across(side, LANE);

const SIDES: Side[] = [-1, 1];
export const WALLS: Wall[] = [
  ...SIDES.flatMap((side) => {
    const line = (points: Spot[]) => points.slice(1).map(([out, z], i): Wall => [across(side, points[i][0]), points[i][1], across(side, out), z]);
    return [...RAILS.flatMap(line), ...BARRIERS.flatMap(([from, to]) => line([[EDGE, from], [EDGE, to]]))];
  }),
  [across(-1, EDGE), END, across(1, EDGE), END],
];

const PREPARED: Surface = { grip: 1, drag: 1 };
const WATER: Surface = { grip: 0.62, drag: 1.2, wet: true };
const TRAP: Surface = { grip: 0.55, drag: 26 };
const GRASS: Surface = { grip: 0.5, drag: 5 };

export const ground: Ground = (x, z, spot) => {
  const out = Math.abs(x - MIDDLE);
  if (out < 9) {
    spot.surface = z < SAND ? TRAP : z > BOX.from && z < BOX.to && Math.abs(out - LANE) < 1.7 ? WATER : z < BOX.from && z > -FINISH - 40 ? PREPARED : ASPHALT;
  } else {
    // Between the rails everything but a strip of grass at their feet is paved.
    spot.surface = z < TOP && z > near && Math.abs(out - RETURN) > ROAD / 2 + 0.3 ? GRASS : ASPHALT;
  }
};

const route = (side: Side, points: Spot[]) => new Route(points.map(([out, z]) => [across(side, out), z] as const));
/** Down the strip and past the finish. */
export const downTrack = (side: Side) => route(side, [[LANE, 60], ...Array.from({ length: 90 }, (_, i): Spot => [LANE, 50 - i * 10])]);
/** From the lane, by one of the ways off, back round to where the next run begins. */
export const homeward = (side: Side, exit: 0 | 1) =>
  route(side, [
    ...straight(LANE, -FINISH, EXITS[exit]),
    ...off(EXITS[exit]),
    ...straight(RETURN, EXITS[exit] - TURN + BACK, TOP),
    ...lineUp(),
    [LANE, 40],
    [LANE, BOX.start + 1],
    [LANE, BOX.start],
  ]);
/** Up to the starting line, from however far back. */
export const toLine = (side: Side) => route(side, [[LANE, 60], ...Array.from({ length: 28 }, (_, i): Spot => [LANE, 58 - i * 2]), [LANE, START]]);
export const toWater = (side: Side) => route(side, [[LANE, 60], ...Array.from({ length: 20 }, (_, i): Spot => [LANE, 58 - i * 2]), [LANE, 9.9]]);
