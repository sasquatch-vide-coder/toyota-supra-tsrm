import type { Metadata } from "next";
import WorkshopHeader from "@/components/WorkshopHeader";
import StatsClient from "./StatsClient";
import "./stats.css";

export const metadata: Metadata = {
  title: "Site Stats",
  robots: { index: false, follow: false },
};

export default function StatsPage() {
  return (
    <>
      <WorkshopHeader />
      <StatsClient />
    </>
  );
}
