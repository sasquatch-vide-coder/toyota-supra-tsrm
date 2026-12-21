export const systems = ["Ignition", "Oil & cooling", "Drivetrain", "Maintenance", "Diagnostics", "Electrical"] as const;

export interface Entry {
  slug: string;
  system: typeof systems[number];
  question: string;
  answer: string;
  detail: string;
  sources: [string, ...string[]]; // Archive paths (section/page or ewd/section/page), not printed folios.
  engine?: "7M-GE" | "7M-GTE" | "2JZ-GE" | "2JZ-GTE";
  keywords?: string;
}

export interface Answer extends Entry {
  model: string;
}
