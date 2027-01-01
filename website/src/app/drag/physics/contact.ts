import { hitCar, hitWalls } from "./crash";
import type { Vehicle } from "./vehicle";
import type { Wall } from "./ground";

// Cars against walls and each other, on the ground plan: the body is a rectangle.

const BOUNCE = 0.18;
const RUB = 0.35;

/** Pushes the car away from something at a point, along a direction, by a depth. Returns the speed of the knock. */
function knock(car: Vehicle, x: number, z: number, nx: number, nz: number, depth: number, other?: Vehicle) {
  const { mass, inertia } = car.setup;
  const at = (one: Vehicle) => {
    const [rx, rz] = [x - one.position[0], z - one.position[2]];
    return { rx, rz, vx: one.velocity[0] + one.turning[1] * rz, vz: one.velocity[2] - one.turning[1] * rx };
  };
  const [mine, theirs] = [at(car), other && at(other)];
  const [vx, vz] = [mine.vx - (theirs?.vx ?? 0), mine.vz - (theirs?.vz ?? 0)];
  const closing = -(vx * nx + vz * nz);
  // How easily the point gives way: the car's mass, and how readily it spins.
  const gives = (r: typeof mine, m: number, turn: number, dx: number, dz: number) => 1 / m + (r.rz * dx - r.rx * dz) ** 2 / turn;
  const ease = (dx: number, dz: number) =>
    gives(mine, mass, inertia[1], dx, dz) + (other && theirs ? gives(theirs, other.setup.mass, other.setup.inertia[1], dx, dz) : 0);
  const share = other ? 0.5 : 1;
  car.position[0] += nx * depth * share;
  car.position[2] += nz * depth * share;
  if (other) {
    other.position[0] -= nx * depth * share;
    other.position[2] -= nz * depth * share;
  }
  if (closing <= 0) return 0;
  const hit = ((1 + (closing > 1 ? BOUNCE : 0)) * closing) / ease(nx, nz);
  const [tx, tz] = [-nz, nx];
  const along = vx * tx + vz * tz;
  const rub = Math.max(-RUB * hit, Math.min(RUB * hit, -along / ease(tx, tz)));
  const [ix, iz] = [nx * hit + tx * rub, nz * hit + tz * rub];
  car.strike(x, z, ix, iz);
  other?.strike(x, z, -ix, -iz);
  car.impact = Math.max(car.impact, closing);
  if (other) other.impact = Math.max(other.impact, closing);
  return closing;
}

type Corner = [x: number, z: number];
/** The body's corners, seen from above. */
export function corners(car: Vehicle): Corner[] {
  const [width, front, rear] = car.setup.size;
  const { x, z } = car;
  const [right, back] = ways(car);
  return [[-width / 2, front], [width / 2, front], [width / 2, rear], [-width / 2, rear]].map(([a, b]): Corner => [x + right[0] * a + back[0] * b, z + right[2] * a + back[2] * b]);
}
/** Its right and its back on the ground plan. A car on its side still takes up its whole room there. */
function ways({ up, right, back }: Vehicle) {
  if (up[1] > 0.9) return [right, back];
  const size = Math.hypot(back[0], back[2]) || 1;
  const [x, z] = [back[0] / size, back[2] / size];
  return [[z, 0, -x], [x, 0, z]];
}

/** Whether a car can be damaged. */
const breaks = (car: Vehicle): car is Parameters<typeof hitWalls>[0] => !!car.damage;

/** Keeps a car off the walls. Returns how hard it hit, m/s. */
export function bound(car: Vehicle, walls: readonly Wall[]) {
  if (breaks(car)) return hitWalls(car, walls);
  let hardest = 0;
  const { x, z } = car;
  const [right, back] = ways(car);
  const [width, front, rear] = car.setup.size;
  const reach = Math.hypot(width / 2, Math.max(-front, rear)) + 0.1;
  let points: Corner[] | undefined;
  for (const [ax, az, bx, bz] of walls) {
    if (Math.max(ax, bx) < x - reach || Math.min(ax, bx) > x + reach || Math.max(az, bz) < z - reach || Math.min(az, bz) > z + reach) continue;
    const length = Math.hypot(bx - ax, bz - az);
    const [dx, dz] = [(bx - ax) / length, (bz - az) / length];
    // The wall stops the car on the side that its middle is on.
    const side = Math.sign((x - ax) * -dz + (z - az) * dx) || 1;
    const [nx, nz] = [-dz * side, dx * side];
    points = corners(car);
    for (const [px, pz] of points) {
      const depth = -((px - ax) * nx + (pz - az) * nz);
      const along = (px - ax) * dx + (pz - az) * dz;
      if (depth > 0 && along >= 0 && along <= length) hardest = Math.max(hardest, knock(car, px, pz, nx, nz, depth));
    }
    // The end of a wall can poke between the corners.
    for (const [ex, ez] of [[ax, az], [bx, bz]]) {
      const across = (ex - car.x) * right[0] + (ez - car.z) * right[2],
        behind = (ex - car.x) * back[0] + (ez - car.z) * back[2];
      const sides = [width / 2 - Math.abs(across), behind - front, rear - behind];
      const depth = Math.min(...sides);
      if (depth <= 0) continue;
      const way = sides.indexOf(depth);
      const [ox, oz] = way ? [back[0], back[2]] : [right[0], right[2]];
      const s = way === 1 ? 1 : way === 2 ? -1 : -Math.sign(across) || 1;
      hardest = Math.max(hardest, knock(car, ex, ez, ox * s, oz * s, depth));
    }
  }
  return hardest;
}

/** Keeps two cars apart. */
export function collide(a: Vehicle, b: Vehicle) {
  if (Math.hypot(a.x - b.x, a.z - b.z) > 6) return 0;
  if (breaks(a) && breaks(b)) return hitCar(a, b);
  const [mine, theirs] = [corners(a), corners(b)];
  let least = Infinity,
    nx = 0,
    nz = 0;
  for (const { right, back } of [a, b])
    for (const [x, , z] of [right, back]) {
      const size = Math.hypot(x, z);
      const [ax, az] = [x / size, z / size];
      const spans = [mine, theirs].map((points) => {
        const along = points.map(([px, pz]) => px * ax + pz * az);
        return [Math.min(...along), Math.max(...along)];
      });
      const [over, under] = [spans[1][1] - spans[0][0], spans[0][1] - spans[1][0]];
      if (over <= 0 || under <= 0) return 0;
      if (Math.min(over, under) < least) {
        least = Math.min(over, under);
        const way = over < under ? 1 : -1;
        [nx, nz] = [ax * way, az * way];
      }
    }
  // Where they touch: the middle of whatever corners are inside the other car.
  const inside = (points: Corner[], car: Vehicle) =>
    points.filter(([px, pz]) => {
      const [width, front, rear] = car.setup.size;
      const across = (px - car.x) * car.right[0] + (pz - car.z) * car.right[2],
        behind = (px - car.x) * car.back[0] + (pz - car.z) * car.back[2];
      return Math.abs(across) <= width / 2 + 0.01 && behind >= front - 0.01 && behind <= rear + 0.01;
    });
  const touching = [...inside(mine, b), ...inside(theirs, a)];
  const middle = (i: 0 | 1) => (touching.length ? touching.reduce((sum, point) => sum + point[i], 0) / touching.length : i ? (a.z + b.z) / 2 : (a.x + b.x) / 2);
  return knock(a, middle(0), middle(1), nx, nz, least, b);
}
