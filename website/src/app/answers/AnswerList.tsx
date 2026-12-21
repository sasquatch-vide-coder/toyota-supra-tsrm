"use client";

import { useState } from "react";
import Link from "next/link";
import { ChevronRight, Search } from "lucide-react";
import { MODELS } from "@/lib/models";
import { systems, type Answer } from "@/lib/answers/types";
import { appliesToEngine, matchAnswers, parseQuestion } from "@/lib/questions";

export default function AnswerList({ items, model }: { items: Answer[]; model?: string }) {
  const [engine, setEngine] = useState("");
  const [system, setSystem] = useState("");
  const [query, setQuery] = useState("");
  const engines = MODELS.filter(m => !model || model === m.id).flatMap(m => m.engines.split(" / "));
  const filtered = items.filter(a => (!engine || appliesToEngine(a, engine)) && (!system || system === a.system));
  const matches = query.trim() ? matchAnswers(filtered, parseQuestion(query), true) : filtered;
  return (
    <>
      <div className="answer-filters">
        <label className="filter-field">
          <Search size={19} />
          <input type="search" value={query} onChange={e => setQuery(e.target.value)} maxLength={160}
            placeholder="Try “plug gap” or “code 52”" aria-label="Filter questions" />
        </label>
        <div className="search-filters">
          <select value={engine} aria-label="Engine" onChange={e => setEngine(e.target.value)}>
            <option value="">All engines</option>
            {engines.map(e => <option key={e}>{e}</option>)}
          </select>
          <select value={system} aria-label="System" onChange={e => setSystem(e.target.value)}>
            <option value="">All systems</option>
            {systems.map(s => <option key={s}>{s}</option>)}
          </select>
        </div>
      </div>
      <div className="answer-count hint">
        <span role="status">{matches.length} {matches.length === 1 ? "answer" : "answers"}</span>
        {(engine || system || query) && <button className="text-link" onClick={() => {
          setEngine(""); setSystem(""); setQuery("");
        }}>Clear filters</button>}
      </div>
      {!matches.length && <p>No matching answers. <Link className="text-link" href={`/search?model=${model || "all"}&q=${encodeURIComponent(query)}`}>Search the manuals →</Link></p>}
      {systems.map(s => {
        const group = matches.filter(item => item.system === s);
        return group.length > 0 && (
          <section key={s} className="answer-group">
            <h2 className="display">{s}</h2>
            <div className="answer-links">
              {group.map(item => <Link key={item.model + item.slug} href={`/answers/${item.model}/${item.slug}`} prefetch={false}>
                <small>{item.model}{item.engine && " · " + item.engine}</small>
                <strong>{item.question}</strong>
                <ChevronRight size={18} />
              </Link>)}
            </div>
          </section>
        );
      })}
    </>
  );
}
