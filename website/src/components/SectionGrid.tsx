import Link from "next/link";
import { ChevronRight } from "lucide-react";
import type { SectionInfo } from "@/types";

export type Section = Omit<SectionInfo, "page_index">;

export default function SectionGrid({ sections, base }: { sections: Section[]; base: string }) {
  return (
    <div className="section-grid">
      {sections.map(s => (
        <Link href={`${base}/${s.code}`} key={s.code}>
          <span className="section-code">{s.code}</span>
          <span>{s.name}<small>{s.pages} {s.pages === 1 ? "page" : "pages"}</small></span>
          <ChevronRight size={16} />
        </Link>
      ))}
    </div>
  );
}
