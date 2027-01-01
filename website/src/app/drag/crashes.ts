import { keep, recall } from "./storage";

const OFF = "tsrm-drag-crash-off";
/** Whether the player wants crashes to damage the cars, on the strip and on the track alike. */
export const crashes = () => !recall(OFF);
export const setCrashes = (on: boolean) => keep(OFF, on ? "" : "1");
