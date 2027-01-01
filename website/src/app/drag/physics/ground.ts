// What the cars drive on and run into. A track of any shape is a function that says what is under a
// point, and a list of walls. Metres, x to the right, y up and z towards the viewer.

export type Surface = {
  grip: number; // times what the tires hold on a prepared strip
  drag: number; // times their rolling resistance
  wet?: boolean;
  feel?: "curb" | "loose"; // what it sounds and shakes like
};
export type Spot = { height: number; normal: [x: number, y: number, z: number]; surface: Surface };
/** Fills in what is under a point. Hills and banked corners need nothing more than this. */
export type Ground = (x: number, z: number, spot: Spot) => void;

export const ASPHALT: Surface = { grip: 0.92, drag: 1 };
export const flat =
  (surface: Surface): Ground =>
  (_x, _z, spot) => {
    spot.height = 0;
    spot.normal[0] = spot.normal[2] = 0;
    spot.normal[1] = 1;
    spot.surface = surface;
  };

/** A wall seen from above, which stops a car from either side; one of tires is soft. */
export type Wall = readonly [ax: number, az: number, bx: number, bz: number, soft?: boolean];
