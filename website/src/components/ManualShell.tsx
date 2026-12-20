"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { List, Search, X } from "lucide-react";
import WorkshopHeader from "./WorkshopHeader";
import type { Section } from "./SectionGrid";

export default function ManualShell({ children, model, doc, sections }: {
  children: React.ReactNode;
  model: string;
  doc: "tsrm" | "ewd";
  sections: Section[];
}) {
  const path = usePathname();
  const base = `/${model}/${doc}`;
  const current = path.split("/")[3];
  const [filter, setFilter] = useState("");
  const drawer = useRef<HTMLDialogElement>(null);
  const aside = useRef<HTMLElement>(null);
  const main = useRef<HTMLElement>(null);
  const matched = sections.filter(s => (s.code + " " + s.name).toLowerCase().includes(filter.trim().toLowerCase()));

  useEffect(() => {
    main.current?.scrollTo(0, 0);
    drawer.current?.close();
    setFilter("");
  }, [path]);

  useEffect(() => {
    aside.current?.querySelector("[aria-current]")?.scrollIntoView({ block: "nearest" });
  }, [current]);

  const navigation = (
    <>
      <div className="sidebar-title">
        <Link href={base}>All sections</Link>
        <button className="icon-btn" onClick={() => drawer.current?.close()} aria-label="Close sections"><X size={20} /></button>
      </div>
      <label className="filter-field">
        <Search size={17} />
        <input aria-label="Filter sections" type="search" placeholder="Filter sections…" value={filter} onChange={e => setFilter(e.target.value)} />
      </label>
      <nav aria-label="Manual sections">
        {matched.map(s => (
          <Link href={`${base}/${s.code}`} key={s.code} aria-current={current === s.code ? "page" : undefined}>
            <span>{s.code}</span>{s.name}
          </Link>
        ))}
        {!matched.length && <p className="hint">No matching sections.</p>}
      </nav>
    </>
  );

  return (
    <div className="reader">
      <WorkshopHeader model={model} doc={doc}>
        <button className="icon-btn sections-toggle" onClick={() => drawer.current?.showModal()} aria-label="Browse sections">
          <List />
        </button>
      </WorkshopHeader>
      <div className="reader-body">
        <aside ref={aside} className="side-index">{navigation}</aside>
        <dialog className="drawer" aria-label="Browse sections" ref={drawer}
          onClick={e => {
            if (e.target === e.currentTarget || (e.target as Element).closest("a")) drawer.current?.close();
          }}>
          <div className="side-index">{navigation}</div>
        </dialog>
        <main ref={main} className="reader-content">{children}</main>
      </div>
    </div>
  );
}
