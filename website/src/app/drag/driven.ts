import type { Run } from "./simulation";

/** What can be seen and heard of a car that is being driven, on the strip or on a circuit. */
export type Driven = Pick<Run, "car" | "vehicle" | "phase" | "loaded" | "braking" | "rpm" | "speed" | "boost" | "gear" | "throttle" | "shiftTime" | "light" | "knock" | "slip" | "heat" | "spinning">;
/** The same on the strip, with what its lights and boards show. */
export type Passing = Driven & Pick<Run, "distance" | "elapsed" | "trapSpeed" | "reaction">;
/** And on a circuit: how far round the lap it is, and how often it has been set down somewhere. */
export type Circling = Driven & { along: number; placed: number };
