import type { Vehicle } from "./vehicle";

/**
 * Turns two keys or buttons into hands on a wheel: it takes a moment to turn, and turns less the faster the
 * car goes. The front wheels go where the player points them and nowhere else.
 */
export class Helm {
  private held = 0;

  steer(car: Vehicle, wanted: number, dt: number) {
    const speed = Math.max(0, car.speed);
    const quick = wanted && wanted * this.held >= 0 ? 3.2 : 6;
    this.held += Math.max(-quick * dt, Math.min(quick * dt, wanted - this.held));
    const { setup, controls } = car;
    const base = setup.axles[1] - setup.axles[0];
    const most = Math.min(setup.lock, (base * 8) / Math.max(1, speed * speed) + 0.045);
    controls.steer = (this.held * most) / setup.lock;
  }
}
