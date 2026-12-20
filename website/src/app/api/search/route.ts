import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { localSearch } from "@/lib/local-search";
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
  const groups = await Promise.all(ids.flatMap(id => documents.map(async type => {
    const hits = await search(type === "ewd" ? id + "-ewd" : id, query);
    return hits.map(hit => ({ ...hit, model: id, doc: type }));
  })));
  // Interleave equally ranked hits, so all generations can appear near the top.
  const results = groups.flatMap(group => group.map((hit, rank) => ({ hit, rank })))
    .sort((a, b) => b.hit.score - a.hit.score || a.rank - b.rank)
    .map(({ hit }) => hit);
  return NextResponse.json({ results }, { headers: {
    "Access-Control-Allow-Origin": "*",
    "Cache-Control": "public, s-maxage=3600, stale-while-revalidate=86400",
  } });
}
