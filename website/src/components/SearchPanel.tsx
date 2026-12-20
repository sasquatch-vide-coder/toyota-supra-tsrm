"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useContext, useEffect, useRef, useState } from "react";
import { OfflineLibrary } from "./OfflineLibrary";
import { ChevronRight, Search } from "lucide-react";
import { MODELS } from "@/lib/models";
import { ocrSnippet, titleCase } from "@/lib/seo";
import type { SearchResult } from "@/types";

type Hit = SearchResult & { model: string; doc: string };
const href = (hit: Hit) => `/${hit.model}/${hit.doc}/${hit.section}/${hit.page}`;

export default function SearchPanel({ initialModel = "all", initialDoc = "both", initialQuery = "", onNavigate }: {
  initialModel?: string;
  initialDoc?: string;
  initialQuery?: string;
  onNavigate?: () => void;
}) {
  const [query, setQuery] = useState(initialQuery);
  const [model, setModel] = useState(initialModel);
  const [doc, setDoc] = useState(initialDoc);
  const [results, setResults] = useState<Hit[]>([]);
  const [status, setStatus] = useState("");
  const [active, setActive] = useState(-1);
  const list = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const router = useRouter();
  const offline = useContext(OfflineLibrary);
  const term = query.trim();
  const inDialog = Boolean(onNavigate);

  useEffect(() => {
    const controller = new AbortController();
    setResults([]);
    setActive(-1);
    setStatus(term.length >= 2 ? "Searching…" : "");
    const timer = setTimeout(async () => {
      const params = new URLSearchParams({ q: term, model, doc });
      if (!inDialog && !offline) window.history.replaceState(null, "", "?" + params);
      if (term.length < 2) return;
      try {
        let results: Hit[];
        if (offline) {
          results = offline.search(term, doc);
        } else {
          const response = await fetch("/api/search?" + params, { signal: controller.signal });
          if (!response.ok) throw Error();
          results = (await response.json()).results;
        }
        if (controller.signal.aborted) return;
        setResults(results);
        setStatus(results.length ? "" : "No pages found. Try a shorter term or change the filters.");
      } catch {
        if (!controller.signal.aborted) setStatus("Search is unavailable. Try again in a moment.");
      }
    }, 240);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [term, model, doc, inDialog, offline]);

  useEffect(() => {
    if (active >= 0) list.current?.children[active]?.scrollIntoView({ block: "nearest" });
  }, [active]);

  return (
    <div className="search-panel">
      <label className="filter-field">
        <Search size={20} />
        <input type="search" ref={input} autoFocus={!initialQuery} value={query} maxLength={160}
          placeholder="Search for a part, procedure, or spec…" aria-label="Search text"
          onChange={e => setQuery(e.target.value)}
          onKeyDown={e => {
            if (!results.length) return;
            if (e.key === "Enter") {
              onNavigate?.();
              router.push(href(results[Math.max(0, active)]));
            }
            if (e.key === "ArrowDown" || e.key === "ArrowUp") {
              e.preventDefault();
              setActive(i => Math.max(0, Math.min(results.length - 1, i + (e.key === "ArrowUp" ? -1 : 1))));
            }
          }} />
      </label>
      <div className="search-filters">
        {!offline && <select aria-label="Generation" value={model} onChange={e => setModel(e.target.value)}>
          <option value="all">All generations</option>
          {MODELS.map(m => <option key={m.id} value={m.id}>{m.name} · {m.generation}</option>)}
        </select>}
        <select aria-label="Document type" value={doc} onChange={e => setDoc(e.target.value)}>
          <option value="both">All documents</option>
          <option value="tsrm">Repair manuals</option>
          <option value="ewd">Wiring diagrams</option>
        </select>
      </div>
      {term.length < 2 ? (
        <div className="suggestions">
          <p className="hint">{term ? "Type at least two characters." : "Common searches"}</p>
          {(doc === "ewd" ? ["Headlight", "Ground", "Relay"] : ["Timing belt", "Oil pressure", "Water pump"]).map(q =>
            <button key={q} onClick={() => { setQuery(q); input.current?.focus(); }}>{q}</button>
          )}
        </div>
      ) : <p className="hint" role="status">{status || `Top matches for “${term}”`}</p>}
      <div ref={list} className="search-hits">
        {results.map((hit, i) => (
          <Link key={href(hit)} prefetch={false} href={href(hit)} className={active === i ? "selected" : ""}>
            <small>{hit.model} · {hit.doc} · {hit.section}-{hit.page}</small>
            <strong>{titleCase(hit.title || hit.section_header || hit.section_name)}</strong>
            <span>{ocrSnippet(hit.content_text, 125)}</span>
            <ChevronRight size={17} />
          </Link>
        ))}
      </div>
    </div>
  );
}
