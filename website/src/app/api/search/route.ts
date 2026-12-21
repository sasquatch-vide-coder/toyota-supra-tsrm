import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { answers, answerPath, sourcesFor } from "@/lib/answers";
import { parseQuestion, matchAnswers } from "@/lib/questions";
import { loadPage } from "@/lib/pages";
import { loadSections } from "@/lib/sections";
import { pageTopic } from "@/lib/page-titles";
import { localSearch, searchTerms } from "@/lib/local-search";
import { getModelIds } from "@/lib/models";
import type { SearchResult } from "@/types";

async function search(directory: string, query: string): Promise<SearchResult[]> {
  if (db) {
    try {
      // JSON keeps bigint page IDs numeric for the existing search client.
      const { rows } = await db.query<{ hit: SearchResult }>(
        "SELECT row_to_json(hit) AS hit FROM public.hybrid_search($1, 20, $2) AS hit",
        [query, directory],
      );
      return rows.map(row => row.hit);
    } catch {
      console.error("PostgreSQL search failed, using local search");
    }
  }
  return localSearch(directory, query);
}

export async function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams;
  const query = params.get("q")?.trim() ?? "";
  // Keep the original ?model=mk3-ewd API alongside the library filters.
  const model = params.get("model") ?? "mk3";
  const doc = model.endsWith("-ewd") ? "ewd" : params.get("doc") ?? "tsrm";
  const ids = getModelIds().filter(id => model === "all" || id === model || id + "-ewd" === model);
  if (query.length < 2 || query.length > 160 || !ids.length || !["both", "ewd", "tsrm"].includes(doc)) {
    return NextResponse.json({ results: [], error: "Invalid search parameters" }, { status: 400 });
  }

  const documents = doc === "both" ? ["tsrm", "ewd"] : [doc];
  const parsed = parseQuestion(query);
  const models = ids.filter(id => parsed.modelIds.includes(id));
  const matchesEngine = (heading: string) => {
    const engines = heading.toUpperCase().replace(/[–—]/g, "-").match(/\b(?:2JZ|7M|5M)-G(?:T)?E\b/g);
    return !engines || engines.some(parsed.matchesEngine);
  };
  const matches = matchAnswers(answers.filter(a => models.includes(a.model)), parsed)
    .map(a => ({ ...a, sources: sourcesFor(a).filter(s => documents.includes(s.doc)) }))
    .filter(a => a.sources.length).slice(0, 5);

  // Keep scan results usable by older API clients even for question-only matches.
  const cited = matches.flatMap(a => a.sources.map(source => ({ ...source, model: a.model })));
  const pinned = cited.filter((s, i) => cited.findIndex(c => c.url === s.url) === i)
    .flatMap(({ directory, section, page, model, doc, url }, i) => {
      const data = loadPage(directory, section, page);
      // A shared answer may cite a separate scan for each engine.
      if (!data || !matchesEngine(data.title)) return [];
      return [{ id: -1 - i, model, doc, url, section, page, title: data.title, section_header: data.section_header,
        section_name: loadSections(directory).find(s => s.code === section)?.name ?? section,
        content_text: (data.ocr_text || "").slice(0, 300), score: 4 }];
    });
  const groups = await Promise.all(models.flatMap(id => documents.map(async type => {
    const directory = type === "ewd" ? id + "-ewd" : id;
    const hits = await search(directory, query);
    return hits.map(hit => ({ ...hit, model: id, doc: type,
      title: pageTopic(directory, hit.section, hit.page, hit.title, hit.section_header, hit.content_text) }));
  })));
  if (!pinned.length && groups.every(group => !group.length)) {
    const terms = parsed.terms.filter(t => !["test", "replace", "install", "remove", "change", "fix"].includes(t));
    if (terms.length && (terms.length > 1 || terms[0] !== query.toLowerCase())) {
      for (const id of models) for (const type of documents) {
        const directory = type === "ewd" ? id + "-ewd" : id;
        groups.push(searchTerms(directory, terms).map(hit => ({ ...hit, model: id, doc: type })));
      }
    }
  }
  // Interleave equally ranked hits, so all generations can appear near the top.
  const pages = groups.flatMap(group => group.map((hit, rank) => ({ hit, rank })))
    .sort((a, b) => b.hit.score - a.hit.score || a.rank - b.rank)
    .map(({ hit }) => ({ ...hit, url: `/${hit.model}/${hit.doc}/${hit.section}/${hit.page}` }))
    .filter(hit => !pinned.some(p => p.url === hit.url))
    .filter(hit => matchesEngine([hit.title, hit.section_header, hit.section_name].join(" ")));
  const quick = matches.map(a => ({ model: a.model, question: a.question, answer: a.answer,
    url: answerPath(a), sources: a.sources.map(s => s.url).filter(url => pinned.some(p => p.url === url)) }));
  return NextResponse.json({ results: [...pinned, ...pages], answers: quick }, { headers: {
    "Access-Control-Allow-Origin": "*",
    "Cache-Control": "public, s-maxage=3600, stale-while-revalidate=86400",
  } });
}
