import type { Metadata } from "next";
import DragStrip from "./DragStrip";

export const metadata: Metadata = {
  title: "Supra Drag Strip — MK2, MK3 and MK4 Quarter-Mile Time Trial",
  description:
    "Launch a Toyota Supra MK2, MK3 Turbo or MK4 Turbo down the quarter mile. Race the computer, a friend or another driver online, and try to beat your best elapsed time.",
  alternates: { canonical: "/drag" },
};

export default function DragPage() {
  return <DragStrip />;
}
