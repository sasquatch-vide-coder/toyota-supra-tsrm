import fs from "node:fs";
import path from "node:path";
import { loadPage } from "./pages";
import { loadSections } from "./sections";
import { pageTopic } from "./page-titles";
import { searchIndex } from "./search-index";
import type { SearchEntry, SearchResult } from "@/types";

const indexes = new Map<string, SearchEntry[]>();

// Repair manuals have a pre-built index. Wiring diagrams only ship with per-page OCR.
function getIndex(directory: string) {
  let index = indexes.get(directory);
  if (!index) {
    const file = path.join(process.cwd(), "src/content", directory, "search-index.json");
    const entries: SearchEntry[] = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, "utf8")) : [];
    const text = new Map(entries.map(e => [`${e.section}/${e.page}`, e.text]));
    index = loadSections(directory).flatMap(s => s.page_index.map(p => {
      const body = text.get(`${s.code}/${p.page}`) ?? loadPage(directory, s.code, p.page)?.ocr_text ?? "";
      return { ...p, section: s.code, text: body,
        title: pageTopic(directory, s.code, p.page, p.title, p.section_header, body) };
    }));
    indexes.set(directory, index);
  }
  return index;
}

export function localSearch(directory: string, query: string): SearchResult[] {
  const names = new Map(loadSections(directory).map(s => [s.code, s.name]));
  return searchIndex(getIndex(directory), names, query);
}

// For questions that aren't in the answer library, require all significant terms.
// Prefer matches in headings and keep the snippet centered on a matching term.
export function searchTerms(directory: string, terms: string[]): SearchResult[] {
  const words = [...new Set(terms.filter(t => t.length >= 2))].slice(0, 10);
  if (!words.length) return [];
  const names = new Map(loadSections(directory).map(s => [s.code, s.name]));
  const hits: SearchResult[] = [];
  getIndex(directory).forEach(({ title, section_header, section, page, text }, id) => {
    const heading = (title + " " + section_header).toLowerCase();
    const body = text.toLowerCase();
    let score = 0;
    let start = -1;
    for (const word of words) {
      const pos = body.indexOf(word);
      const inHeading = heading.includes(word);
      if (pos < 0 && !inHeading) return;
      if (start < 0 && pos >= 0) start = Math.max(0, pos - 60);
      score += inHeading ? 3 : 1;
    }
    hits.push({ id, title, section_header, section, page, score: score / words.length,
      section_name: names.get(section) ?? section,
      content_text: text.slice(Math.max(0, start), Math.max(0, start) + 300) });
  });
  return hits.sort((a, b) => b.score - a.score).slice(0, 20);
}
