"use client";

import Link from "next/link";
import { Search, ChevronRight } from "lucide-react";
import { useState } from "react";
import type { SectionInfo } from "@/types";
import { titleCase } from "@/lib/seo";

export default function PageIndex({ section, model, doc }: {
  section: SectionInfo; model: string; doc: "tsrm" | "ewd";
}) {
  const [filter, setFilter] = useState("");
  const term = filter.toLowerCase().trim();
  const pages = section.page_index.filter(p =>
    `${section.code}-${p.page} ${p.title} ${p.section_header}`.toLowerCase().includes(term));
  const base = `/${model}/${doc}`;
  return (
    <div className="index-page">
      <Link className="breadcrumb" href={base}>{model.toUpperCase()} · {doc === "tsrm" ? "Repair manual" : "Wiring diagrams"} <ChevronRight size={15} />{section.code}</Link>
      <h1 className="display">{section.name}</h1>
      <div className="page-filter">
        <p className="hint" role="status">{pages.length} {pages.length === 1 ? "page" : "pages"}</p>
        <label className="filter-field">
          <Search size={18} />
          <input type="search" placeholder="Filter by title or page…" aria-label="Filter pages" value={filter} onChange={e => setFilter(e.target.value)} />
        </label>
      </div>
      <div className="page-list">
        {pages.map(p => (
          <Link key={p.page} prefetch={false} href={`${base}/${section.code}/${p.page}`}>
            <span>{section.code}-{p.page}</span>
            {titleCase(p.title || p.section_header) || `Page ${p.page}`}
            <ChevronRight size={18} />
          </Link>
        ))}
        {!pages.length && <p className="hint">No matching pages. Try a different title or page number.</p>}
      </div>
    </div>
  );
}
