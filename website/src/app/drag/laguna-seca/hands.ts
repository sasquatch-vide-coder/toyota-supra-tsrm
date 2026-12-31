import type { Vehicle } from "../physics/vehicle";

const FURTHER = 0.045; // rad past the bend itself, which the tires need to pull the car round

/**
 * Hands on the wheel, for a circuit. A key turns it as far as is any use at that speed and no further; a stick
 * asks for its share of that. Once the tail steps out there is more to be had the other way, to catch it.
 * The wheels only ever go where the player points them.
 */
export class Hands {
  private held = 0;

  turn(car: Vehicle, wanted: number, keys: boolean, dt: number) {
    const { setup, controls } = car;
    const speed = Math.max(0, car.speed);
    if (keys) {
      // Turning in takes a moment, and longer the faster the car goes; letting go is quicker.
      const calm = 1 / (1 + speed / 26);
      const quick = (wanted && wanted * this.held >= 0 ? 4 : 7) * calm;
      this.held += Math.max(-quick * dt, Math.min(quick * dt, wanted - this.held));
    } else this.held += (wanted * (0.55 + 0.45 * Math.abs(wanted)) - this.held) * Math.min(1, 16 * dt);
    const base = setup.axles[1] - setup.axles[0];
    const hold = setup.tires[0].grip * (setup.tires[0].side ?? 1);
    const bend = (base * 9.81 * hold) / Math.max(20, speed * speed);
    let most = bend + FURTHER / (1 + (speed / 42) ** 2);
    // How far the car travels to the side of where it points, positive to the left.
    const drift = speed > 4 ? Math.atan2(-car.sideways, speed) : 0;
    if (this.held * drift > 0) most = Math.max(most, 0.35 * most + Math.abs(drift));
    controls.steer = Math.max(-1, Math.min(1, (this.held * Math.min(setup.lock, most)) / setup.lock));
  }
}
