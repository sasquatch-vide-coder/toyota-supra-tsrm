import type { Metadata } from "next";
import Garage from "./Garage";

export const metadata: Metadata = {
  title: "Supra Garage — Explore the MK2, MK3 and MK4 in 3D",
  description:
    "Walk around the Toyota Supra MK2, MK3 Turbo and MK4 Turbo. Open the hood, doors and hatch, sit behind the wheel and start the engine.",
  alternates: { canonical: "/drag/garage" },
};

export default function GaragePage() {
  return <Garage />;
}
