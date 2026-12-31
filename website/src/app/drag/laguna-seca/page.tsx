import type { Metadata } from "next";
import Laguna from "./Laguna";

export const metadata: Metadata = {
  title: "Laguna Seca in a Toyota Supra — MK2, MK3 and MK4 Time Trial",
  description:
    "Drive a Toyota Supra MK2, MK3 Turbo or MK4 Turbo around Laguna Seca, built from survey heights and aerial photos. Take on the Corkscrew and beat your best lap.",
  alternates: { canonical: "/drag/laguna-seca" },
};

export default function LagunaPage() {
  return <Laguna />;
}
