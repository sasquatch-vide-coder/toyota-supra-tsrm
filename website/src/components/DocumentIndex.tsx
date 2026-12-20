import Link from "next/link";
import { ChevronRight } from "lucide-react";
import type { ModelDef } from "@/lib/models";
import type { SectionInfo } from "@/types";
import CarProfile from "./CarProfile";
import SectionGrid from "./SectionGrid";

export default function DocumentIndex({ model, doc, sections }: {
  model: ModelDef; doc: "tsrm" | "ewd"; sections: SectionInfo[];
}) {
  const pages = sections.reduce((sum, s) => sum + s.pages, 0);
  return (
    <div className="index-page">
      <div className="index-heading">
        <div>
          <Link className="breadcrumb" href={`/${model.id}`}>{model.name} · {model.generation}<ChevronRight size={15} /></Link>
          <h1 className="display">{doc === "tsrm" ? "Repair manual" : "Wiring diagrams"}</h1>
          <p className="hint">{model.engines} · {sections.length} sections · {pages.toLocaleString("en-US")} pages</p>
        </div>
        <CarProfile model={model.id} />
      </div>
      <SectionGrid base={`/${model.id}/${doc}`} sections={sections} />
    </div>
  );
}
