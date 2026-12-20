import type { SearchEntry, SearchResult } from "@/types";

export function searchIndex(entries: SearchEntry[], names: Map<string, string>, query: string): SearchResult[] {
  const term = query.toLowerCase();
  const results: SearchResult[] = [];
  entries.forEach(({ title, section_header, section, page, text }, id) => {
    const match = text.toLowerCase().indexOf(term);
    const score = title?.toLowerCase().includes(term) ? 3
      : section_header?.toLowerCase().includes(term) ? 2 : match >= 0 ? 1 : 0;
    if (!score) return;
    const start = Math.max(0, match - 80);
    results.push({
      id, section, page, title, section_header, score,
      section_name: names.get(section) ?? section,
      content_text: text.slice(start, start + 300),
    });
  });
  return results.sort((a, b) => b.score - a.score).slice(0, 20);
}
