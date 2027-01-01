import * as THREE from "three";
import type { Driven } from "./driven";

export const ANGLES = ["trackside", "follow", "cockpit", "free"] as const;
export type Angle = (typeof ANGLES)[number];
/** Where cameras stand beside a track, and which of them has the best view of a car. */
export type Site = {
  spots: readonly THREE.Vector3[];
  height(x: number, z: number): number;
  /** `now` is the one that is on, which is kept while it still sees the car. */
  best(x: number, z: number, now: number): number;
};
export type Hand = { move: [x: number, y: number]; look: [x: number, y: number]; rise: number; zoom: number };

const { clamp, degToRad, radToDeg, lerp } = THREE.MathUtils;
const CAR = 5.4; // m across that a camera keeps in the picture

/** The camera for a replay: on a tripod by the track, behind a car, or anywhere the player flies it. */
export class Rig {
  angle: Angle = "trackside";
  private spot = -1;
  private round = { yaw: 0.5, pitch: 0.16, far: 7 };
  private fly = { at: new THREE.Vector3(), yaw: 0, pitch: 0, fov: 45 };
  private heading = NaN;
  private lens = 30;
  private readonly aimed = new THREE.Vector3();
  private readonly goal = new THREE.Vector3();
  private readonly turn = new THREE.Euler(0, 0, 0, "YXZ");
  private cut = true;
  private placed = false; // the free camera has been put somewhere

  constructor(private readonly site: Site) {}

  use(angle: Angle, camera: THREE.PerspectiveCamera) {
    if (angle === "free") {
      // It starts from wherever the picture was taken last.
      this.fly.at.copy(camera.position);
      this.turn.setFromQuaternion(camera.quaternion);
      Object.assign(this.fly, { yaw: this.turn.y, pitch: this.turn.x, fov: clamp(camera.fov, 12, 70) });
      this.placed = true;
    }
    if (angle !== this.angle && angle !== "free") this.cut = true;
    this.angle = angle;
    this.heading = NaN;
  }
  /** The film jumps, or another car is in the picture. */
  jump() {
    if (this.angle !== "free") this.cut = true;
    this.heading = NaN;
    this.spot = -1;
  }
  drag(dx: number, dy: number) {
    const { round, fly } = this;
    if (this.angle === "follow") {
      round.yaw -= dx * 0.008;
      round.pitch = clamp(round.pitch + dy * 0.005, -0.06, 1.35);
    } else if (this.angle === "free") {
      const slow = fly.fov / 60;
      fly.yaw += dx * 0.0035 * slow;
      fly.pitch = clamp(fly.pitch + dy * 0.0035 * slow, -1.5, 1.5);
    }
  }
  zoom(by: number) {
    if (this.angle === "follow") this.round.far = clamp(this.round.far * by, 2.9, 30);
    else if (this.angle === "free") this.fly.fov = clamp(this.fly.fov * by, 8, 85);
  }
  /** What is held on the keys or the controller moves the camera on. */
  steer({ move, look, rise, zoom }: Hand, seconds: number) {
    if (look[0] || look[1]) this.drag(-look[0] * 420 * seconds, -look[1] * 420 * seconds * (this.angle === "free" ? 1 : -1));
    if (zoom) this.zoom(Math.exp(zoom * seconds * 1.1));
    if (this.angle !== "free" || !(move[0] || move[1] || rise)) return;
    const { fly } = this, step = 7 * seconds;
    const [sin, cos] = [Math.sin(fly.yaw), Math.cos(fly.yaw)];
    fly.at.x += (cos * move[0] + sin * move[1]) * step;
    fly.at.z += (cos * move[1] - sin * move[0]) * step;
    fly.at.y += rise * step * 0.6;
  }

  /** Points the camera at a car. Tells whether it is a cut, to where nothing in the last picture was. */
  aim(camera: THREE.PerspectiveCamera, { vehicle }: Driven, seconds: number) {
    const { site, round, fly, goal, aimed } = this;
    const { cut } = this;
    this.cut = false;
    const [x, z] = [vehicle.x, vehicle.z], y = vehicle.position[1] + 0.12;
    goal.set(x, y, z);
    if (this.angle === "free") {
      fly.at.y = Math.max(fly.at.y, site.height(fly.at.x, fly.at.z) + 0.25);
      camera.position.copy(fly.at);
      camera.quaternion.setFromEuler(this.turn.set(fly.pitch, fly.yaw, 0));
      camera.fov = fly.fov;
      return cut;
    }
    if (this.angle === "follow") {
      const { yaw } = vehicle;
      if (Number.isNaN(this.heading)) this.heading = yaw;
      const way = Math.atan2(Math.sin(yaw - this.heading), Math.cos(yaw - this.heading));
      this.heading += way * (1 - Math.exp(-seconds * 4));
      const a = this.heading + round.yaw, flat = Math.cos(round.pitch) * round.far;
      camera.position.set(x + Math.sin(a) * flat, y + 0.15 + Math.sin(round.pitch) * round.far, z + Math.cos(a) * flat);
      camera.position.y = Math.max(camera.position.y, site.height(camera.position.x, camera.position.z) + 0.3);
      camera.fov = 42;
      camera.lookAt(goal);
      return cut;
    }
    const spot = site.best(x, z, this.spot), fresh = spot !== this.spot || cut;
    this.spot = spot;
    camera.position.copy(site.spots[spot]);
    // Whoever turns it is a little behind a fast car.
    if (fresh) aimed.copy(goal);
    else aimed.lerp(goal, 1 - Math.exp(-seconds * 16));
    const far = camera.position.distanceTo(goal);
    const wide = clamp(radToDeg(2 * Math.atan((CAR * 1.15) / far / Math.max(1, camera.aspect * 0.62))), 7, 62);
    this.lens = fresh ? wide : lerp(this.lens, wide, 1 - Math.exp(-seconds * 3));
    camera.fov = this.lens;
    camera.lookAt(aimed);
    return fresh;
  }
  /** How wide the free camera sees, for the page. */
  get view() {
    return Math.round(radToDeg(degToRad(this.fly.fov)));
  }
}
