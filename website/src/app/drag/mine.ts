import type { Car, CarId } from "./cars";
import { dressed, wardrobe } from "./look";
import { dialed, savedTune } from "./tune";
import { fittedTo, shelf, tuned } from "./upgrades";

/** One of the player's cars, just as they left it in the garage. */
export function myCar(id: CarId): Car {
  const levels = fittedTo(id, shelf(id));
  return dressed(dialed(tuned(id, levels), savedTune(id, levels)), wardrobe(id).look);
}
