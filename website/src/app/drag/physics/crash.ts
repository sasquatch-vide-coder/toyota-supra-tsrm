import { OUTLINE, POINTS, type Damage } from "./damage";
import type { Wall } from "./ground";
import type { Vehicle } from "./vehicle";

// Crashes that take as long as real ones do. What touches pushes back no harder than the metal there can
// bear, and the rest of the speed goes into crushing it, over a tenth of a second and half a metre or so.

const STIFF = 2.6e7; // N/m for each metre of width, of metal that only springs
const TIRES = { stiff: 3e5, deep: 0.45 }; // a wall of tires gives that far before it is hard
const RUB = 0.3;
const HIGH = 0.45; // m above the road where bumpers and sills meet what they hit
// Share of the push left once the two come apart again; the harder the blow, the less springs back.
const springs = (force: number) => 0.4 / (1 + (force / 6e5) ** 2);
const TIRED = 0.12; // and from tires, which soak it up

type Hurt = Vehicle & { damage: Damage };
const seenX = [new Float64Array(POINTS), new Float64Array(POINTS)], seenZ = [new Float64Array(POINTS), new Float64Array(POINTS)];

/** The right and the back of a car on the ground plan, whatever it does in the air. */
function ways({ up, right, back }: Vehicle): [number, number, number, number] {
  if (up[1] > 0.9) return [right[0], right[2], back[0], back[2]];
  const size = Math.hypot(back[0], back[2]) || 1;
  const [x, z] = [back[0] / size, back[2] / size];
  return [z, -x, x, z];
}
/** Where the points of the outline are now. */
function spread(car: Hurt, n: 0 | 1) {
  const [rx, rz, bx, bz] = ways(car), { bend } = car.damage, { x, z } = car;
  for (let i = 0; i < POINTS; i++) {
    const a = OUTLINE.x[i] + bend[i * 2], b = OUTLINE.z[i] + bend[i * 2 + 1];
    seenX[n][i] = x + rx * a + bx * b;
    seenZ[n][i] = z + rz * a + bz * b;
  }
  return [rx, rz, bx, bz] as const;
}
/** How much of the width of a blow along a direction in the car falls to one point. */
function width(i: number, dx: number, dz: number) {
  const [a, b] = [(i + POINTS - 1) % POINTS, (i + 1) % POINTS];
  return Math.max(0.012, Math.abs((OUTLINE.x[b] - OUTLINE.x[a]) * -dz + (OUTLINE.z[b] - OUTLINE.z[a]) * dx) / 2);
}

/** How fast a place on the car moves. */
const speedAt = ({ position, velocity, turning }: Vehicle, x: number, z: number) => [velocity[0] + turning[1] * (z - position[2]), velocity[2] - turning[1] * (x - position[0])];

/** What pushes on a car in one step. */
class Push {
  private readonly sum = [0, 0, 0, 0, 0];
  private power = 0;
  private slide = 0;
  private at = [0, 0];
  private weight = 0;
  constructor(private readonly car: Hurt) {}
  add(x: number, z: number, ix: number, iz: number, slide: number, power: number) {
    const { position, setup } = this.car, { sum } = this;
    const [rx, ry, rz] = [x - position[0], HIGH - setup.center.height, z - position[2]];
    [ix, iz, ry * iz, rz * ix - rx * iz, -ry * ix].forEach((v, k) => (sum[k] += v));
    this.power += power;
    const force = Math.hypot(ix, iz);
    this.weight += force;
    this.slide += slide * force;
    this.at[0] += x * force;
    this.at[1] += z * force;
  }
  done(closing: number) {
    const { car, sum, weight } = this, { damage } = car;
    damage.settle();
    if (!weight) return 0;
    car.shove(sum[0], sum[1], sum[2], sum[3], sum[4]);
    const first = damage.since > 0.25;
    damage.since = 0;
    const [x, z] = [this.at[0] / weight - car.x, this.at[1] / weight - car.z], [rx, rz, bx, bz] = ways(car);
    const hard = this.power > 400;
    if (hard || damage.touch.power) {
      Object.assign(damage.touch, { x: x * rx + z * rz, y: HIGH, z: x * bx + z * bz, power: hard ? this.power : 0, slide: this.slide / weight });
      damage.version++;
    }
    car.impact = Math.max(car.impact, closing);
    // One blow, however many steps it takes.
    return first ? closing : 0;
  }
}

/** The push of something hard, or of tires, that is so deep in; and how deep it gets for a push. */
const pushes = (depth: number, soft: boolean) => (soft ? TIRES.stiff * Math.min(depth, TIRES.deep) + STIFF * Math.max(0, depth - TIRES.deep) : STIFF * depth);
const gives = (force: number, soft: boolean) => {
  const most = TIRES.stiff * TIRES.deep;
  return !soft ? force / STIFF : force < most ? force / TIRES.stiff : TIRES.deep + (force - most) / STIFF;
};

/** Keeps a car off the walls, and crushes it where it hits them. Returns how hard it hit, m/s. */
export function hitWalls(car: Hurt, walls: readonly Wall[]) {
  const { damage, x, z } = car;
  const reach = 2.5;
  let push: Push | undefined, hardest = 0, way: readonly [number, number, number, number] | undefined;

  const touch = (i: number, end: boolean, share: number, px: number, pz: number, nx: number, nz: number, depth: number, wide: number, soft: boolean) => {
    const [rx, rz, bx, bz] = way!;
    const [dx, dz] = [nx * rx + nz * rz, nx * bx + nz * bz];
    const bears = damage.strength(i, dx, dz);
    let force = pushes(depth, soft);
    if (force > bears) {
      const far = depth - gives(bears, soft);
      force = bears;
      if (end) damage.crushAt(i, share, dx, dz, far, force * wide * far);
      else damage.crush(i, dx, dz, far, force * wide * far);
    }
    const [vx, vz] = speedAt(car, px, pz);
    const out = vx * nx + vz * nz, along = -vx * nz + vz * nx;
    if (out > 0.02) force *= soft ? TIRED : springs(force);
    const rub = (-RUB * force * along) / (Math.abs(along) + 0.3);
    const time = car.pace * wide;
    push ??= new Push(car);
    push.add(px, pz, (force * nx - rub * nz) * time, (force * nz + rub * nx) * time, Math.abs(along), Math.abs(rub * along) * wide);
    if (Math.abs(along) > 1) damage.scrape(i, Math.abs(along) * car.pace * (soft ? 0.2 : 0.6));
    hardest = Math.max(hardest, -out);
  };

  for (const wall of walls) {
    const [ax, az, bx, bz, soft = false] = wall;
    if (Math.max(ax, bx) < x - reach || Math.min(ax, bx) > x + reach || Math.max(az, bz) < z - reach || Math.min(az, bz) > z + reach) continue;
    const length = Math.hypot(bx - ax, bz - az);
    const [dx, dz] = [(bx - ax) / length, (bz - az) / length];
    const off = (x - ax) * -dz + (z - az) * dx;
    if (Math.abs(off) > reach) continue;
    way ??= spread(car, 0);
    // The wall stops the car on the side that its middle is on.
    const side = Math.sign(off) || 1;
    const [nx, nz] = [-dz * side, dx * side];
    const [lx, lz] = [nx * way[0] + nz * way[1], nx * way[2] + nz * way[3]];
    // Someone who runs into the end of a wall has it come in, and its sides touch nothing that faces the same way.
    const middle = (x - ax) * dx + (z - az) * dz;
    const poked = (middle < 0 && inside(0, ax, az)) || (middle > length && inside(0, bx, bz));
    for (let i = 0; i < POINTS; i++) {
      const [px, pz] = [seenX[0][i] - ax, seenZ[0][i] - az];
      const depth = -(px * nx + pz * nz);
      if (depth <= 0 || (poked && (depth > 0.3 || OUTLINE.nx[i] * lx + OUTLINE.nz[i] * lz > -0.5))) continue;
      const along = px * dx + pz * dz;
      if (along >= 0 && along <= length) touch(i, false, 0, seenX[0][i], seenZ[0][i], nx, nz, depth, width(i, lx, lz), soft);
    }
    // The end of a wall can poke in between the points.
    for (const [ex, ez] of [[ax, az], [bx, bz]]) {
      if (Math.abs(ex - x) > reach || Math.abs(ez - z) > reach || !inside(0, ex, ez)) continue;
      let least = Infinity, at = 0, share = 0;
      for (let i = 0; i < POINTS; i++) {
        const j = (i + 1) % POINTS;
        const [sx, sz] = [seenX[0][j] - seenX[0][i], seenZ[0][j] - seenZ[0][i]];
        const t = Math.max(0, Math.min(1, ((ex - seenX[0][i]) * sx + (ez - seenZ[0][i]) * sz) / (sx * sx + sz * sz || 1)));
        const gap = Math.hypot(seenX[0][i] + sx * t - ex, seenZ[0][i] + sz * t - ez);
        if (gap < least) [least, at, share] = [gap, i, t];
      }
      const [ox, oz] = [-OUTLINE.nx[at], -OUTLINE.nz[at]];
      touch(at, true, share, ex, ez, way[0] * ox + way[2] * oz, way[1] * ox + way[3] * oz, least, 0.42, soft);
    }
  }
  return push ? push.done(hardest) : 0;
}

/** Whether a place lies within an outline. */
function inside(n: 0 | 1, x: number, z: number) {
  const [xs, zs] = [seenX[n], seenZ[n]];
  let within = false;
  for (let i = 0, j = POINTS - 1; i < POINTS; j = i++) if (zs[i] > z !== zs[j] > z && x < ((xs[j] - xs[i]) * (z - zs[i])) / (zs[j] - zs[i]) + xs[i]) within = !within;
  return within;
}
/** How far it is out of an outline from a place within it, and between which points. */
function exit(n: 0 | 1, x: number, z: number, dx: number, dz: number) {
  const [xs, zs] = [seenX[n], seenZ[n]];
  let far = Infinity, at = 0, share = 0;
  for (let i = 0; i < POINTS; i++) {
    const j = (i + 1) % POINTS;
    const [sx, sz, ox, oz] = [xs[j] - xs[i], zs[j] - zs[i], xs[i] - x, zs[i] - z];
    const cross = dx * sz - dz * sx;
    if (Math.abs(cross) < 1e-9) continue;
    const t = (ox * sz - oz * sx) / cross, s = (ox * dz - oz * dx) / cross;
    if (t >= 0 && s >= 0 && s <= 1 && t < far) [far, at, share] = [t, i, s];
  }
  return { far, at, share };
}

// Which way two cars that touch push each other apart; it stays the same for as long as they do.
type Apart = { angle: number; on: Vehicle; at: number };
const apart = new WeakMap<Vehicle, WeakMap<Vehicle, Apart>>();

/** The shortest way out for two sound cars, seen from above, towards the first. */
function shortest(a: Vehicle, b: Vehicle): Apart | undefined {
  const [p, q] = [ways(a), ways(b)];
  let least = Infinity, found: Apart | undefined;
  for (const [on, way] of [[a, p], [b, q]] as const)
    for (const k of [0, 2]) {
      const [nx, nz] = [way[k], way[k + 1]];
      const half = ([rx, rz, bx, bz]: readonly number[]) => 0.87 * Math.abs(rx * nx + rz * nz) + 2.28 * Math.abs(bx * nx + bz * nz);
      const off = (a.x - b.x) * nx + (a.z - b.z) * nz;
      const over = half(p) + half(q) - Math.abs(off);
      if (over <= 0) return;
      const s = Math.sign(off) || 1;
      if (over < least) [least, found] = [over, { on, angle: Math.atan2(nx * s, nz * s) - on.yaw, at: a.time }];
    }
  return found;
}

/** Keeps two cars apart, and crushes the weaker spot of the two wherever they meet. Returns how hard they hit, m/s. */
export function hitCar(a: Hurt, b: Hurt) {
  if (Math.hypot(a.x - b.x, a.z - b.z) > 5) return 0;
  const fresh = shortest(a, b);
  if (!fresh) return 0;
  if (!apart.has(a)) apart.set(a, new WeakMap());
  const before = apart.get(a)!.get(b);
  const way = before && a.time - before.at < 0.15 && a.time >= before.at ? before : fresh;
  const [nx, nz] = [Math.sin(way.angle + way.on.yaw), Math.cos(way.angle + way.on.yaw)];
  const axes = [spread(a, 0), spread(b, 1)];
  const cars = [a, b], pushed = [new Push(a), new Push(b)];
  let hardest = 0, met = false;
  for (const mine of [0, 1] as const) {
    const other = (1 - mine) as 0 | 1, s = mine ? -1 : 1;
    const [me, them] = [cars[mine], cars[other]], [m, t] = [axes[mine], axes[other]];
    const [mx, mz] = [nx * s, nz * s]; // the way out for this one
    const [dx, dz] = [mx * m[0] + mz * m[1], mx * m[2] + mz * m[3]], [ex, ez] = [-(mx * t[0] + mz * t[1]), -(mx * t[2] + mz * t[3])];
    for (let i = 0; i < POINTS; i++) {
      const [px, pz] = [seenX[mine][i], seenZ[mine][i]];
      const [ox, oz] = [px - them.x, pz - them.z];
      if (Math.abs(ox * t[0] + oz * t[1]) > 1.1 || Math.abs(ox * t[2] + oz * t[3]) > 2.5 || !inside(other, px, pz)) continue;
      const { far, at, share } = exit(other, px, pz, mx, mz);
      if (!Number.isFinite(far) || far > 1.6) continue;
      met = true;
      const next = (at + 1) % POINTS;
      const bears = me.damage.strength(i, dx, dz), theirs = them.damage.strength(at, ex, ez) * (1 - share) + them.damage.strength(next, ex, ez) * share;
      const wide = width(i, dx, dz) / 2; // as the other car's points meet this one, too
      let force = STIFF * far;
      const most = Math.min(bears, theirs);
      if (force > most) {
        const deep = (far - most / STIFF) / 2, mineShare = theirs ** 4 / (bears ** 4 + theirs ** 4);
        force = most;
        me.damage.crush(i, dx, dz, deep * mineShare, force * wide * 2 * deep * mineShare);
        them.damage.crushAt(at, share, ex, ez, deep * (1 - mineShare), force * wide * 2 * deep * (1 - mineShare));
      }
      const [v, w] = [speedAt(me, px, pz), speedAt(them, px, pz)];
      const [vx, vz] = [v[0] - w[0], v[1] - w[1]];
      const out = vx * mx + vz * mz, along = -vx * mz + vz * mx;
      if (out > 0.02) force *= springs(force);
      const rub = (-RUB * force * along) / (Math.abs(along) + 0.3);
      const time = a.pace * wide, ix = (force * mx - rub * mz) * time, iz = (force * mz + rub * mx) * time;
      const power = Math.abs(rub * along) * wide;
      pushed[mine].add(px, pz, ix, iz, Math.abs(along), power);
      pushed[other].add(px, pz, -ix, -iz, Math.abs(along), power);
      if (Math.abs(along) > 1) {
        me.damage.scrape(i, Math.abs(along) * a.pace * 0.5);
        them.damage.scrape(at, Math.abs(along) * a.pace * 0.5);
      }
      hardest = Math.max(hardest, -out);
    }
  }
  if (!met) return 0;
  way.at = a.time;
  apart.get(a)!.set(b, way);
  return Math.max(pushed[0].done(hardest), pushed[1].done(hardest));
}
