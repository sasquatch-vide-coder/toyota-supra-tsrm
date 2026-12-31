import type { Run } from "./simulation";

/** What can be seen and heard of a car that is being driven, on the strip or on a circuit. */
export type Driven = Pick<Run, "car" | "vehicle" | "phase" | "loaded" | "braking" | "rpm" | "speed" | "boost" | "gear" | "throttle" | "shiftTime" | "light" | "knock" | "slip" | "heat" | "spinning">;
