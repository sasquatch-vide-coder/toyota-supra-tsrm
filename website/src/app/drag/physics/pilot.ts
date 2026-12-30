import type { Vehicle } from "./vehicle";

type Point = readonly [x: number, z: number];

/** A line to drive, with how sharply it bends at every point. */
export class Route {
  readonly along: number[] = [0]; // m from the start
  readonly bend: number[]; // 1/m

  constructor(readonly points: readonly Point[]) {
    for (let i = 1; i < points.length; i++) this.along.push(this.along[i - 1] + Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]));
    this.bend = points.map((b, i) => {
      const [a, c] = [points[Math.max(0, i - 1)], points[Math.min(points.length - 1, i + 1)]];
      const [ux, uz, wx, wz] = [b[0] - a[0], b[1] - a[1], c[0] - b[0], c[1] - b[1]];
      const [u, w] = [Math.hypot(ux, uz), Math.hypot(wx, wz)];
      return u && w ? Math.abs(Math.atan2(ux * wz - uz * wx, ux * wx + uz * wz)) / ((u + w) / 2) : 0;
    });
  }
  get length() {
    return this.along[this.along.length - 1];
  }
  at(distance: number, from = 0): Point {
    const { along, points } = this;
    let i = Math.max(1, Math.min(points.length - 1, from));
    while (i < points.length - 1 && along[i] < distance) i++;
    const share = Math.max(0, Math.min(1, (distance - along[i - 1]) / (along[i] - along[i - 1])));
    return [points[i - 1][0] + (points[i][0] - points[i - 1][0]) * share, points[i - 1][1] + (points[i][1] - points[i - 1][1]) * share];
  }
}

/** Steers a car along a line and slows it for the bends, on a drag strip or a circuit alike. */
export class Pilot {
  private near = 0;
  private slowing = false;

  constructor(
    readonly route: Route,
    private readonly pace: { top: number; corner: number; brake: number; stop?: boolean } = { top: 18, corner: 4, brake: 5 },
  ) {}

  /** Metres of the line that are left. */
  left(car: Vehicle) {
    this.follow(car);
    const { points, along } = this.route;
    const i = Math.min(this.near, points.length - 2);
    const [ax, az] = points[i];
    const [bx, bz] = points[i + 1];
    const size = along[i + 1] - along[i];
    const past = ((car.x - ax) * (bx - ax) + (car.z - az) * (bz - az)) / size;
    return this.route.length - along[i] - past;
  }
  private follow(car: Vehicle) {
    const { points } = this.route;
    const far = (i: number) => Math.hypot(points[i][0] - car.x, points[i][1] - car.z);
    while (this.near < points.length - 1 && far(this.near + 1) <= far(this.near)) this.near++;
  }

  /** Turns the wheel towards the line some way ahead. */
  steer(car: Vehicle) {
    const speed = Math.max(0, car.speed);
    const { setup, controls, right, back } = car;
    const ahead = this.route.at(this.route.length - this.left(car) + 3.5 + 0.55 * speed, this.near);
    const [dx, dz] = [ahead[0] - car.x, ahead[1] - car.z];
    const across = -(dx * right[0] + dz * right[2]); // to the left
    const reach = Math.max(1, dx * dx + dz * dz);
    const base = setup.axles[1] - setup.axles[0];
    // Past the end of the line there is nothing to aim for but straight on.
    const curve = dx * -back[0] + dz * -back[2] > 0.5 ? (2 * across) / reach : 0;
    const angle = Math.atan(base * curve * (1 + 0.0012 * speed * speed)) + 0.6 * Math.atan2(-car.sideways, speed + 3);
    controls.steer += (Math.max(-1, Math.min(1, angle / setup.lock)) - controls.steer) * 0.08;
  }

  drive(car: Vehicle) {
    this.steer(car);
    const { route, pace } = this;
    const speed = car.speed;
    const left = this.left(car);
    const here = route.length - left;
    let wanted = pace.top;
    for (let i = this.near; i < route.points.length; i++) {
      const ahead = Math.max(0, route.along[i] - here - 2);
      if (ahead > 260) break;
      if (route.bend[i] > 1e-4) wanted = Math.min(wanted, Math.sqrt(pace.corner / route.bend[i] + 2 * pace.brake * ahead));
    }
    if (pace.stop) wanted = Math.min(wanted, Math.sqrt(Math.max(0, 2 * Math.min(pace.brake, 1.6) * (left - 0.02))));
    const { controls } = car;
    const off = wanted - speed;
    const there = pace.stop && left < 0.1;
    // One steady press of the brake rather than a tap at every moment it is a little too fast.
    this.slowing = there || (this.slowing ? off < 0.3 : off < -0.15);
    controls.throttle = off > 0 && !this.slowing ? Math.min(0.75, 0.12 + off * 0.22) : 0;
    controls.brake = there ? Math.min(1, 0.12 - off * 0.3) : this.slowing ? Math.max(0.03, Math.min(1, 0.065 - off * 0.25)) : 0;
  }
}
