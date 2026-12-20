import fs from "node:fs";
import path from "node:path";
import { loadPage } from "./pages";
import { loadSections } from "./sections";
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
    index = loadSections(directory).flatMap(s => s.page_index.map(p => ({
      ...p,
      section: s.code,
      text: text.get(`${s.code}/${p.page}`) ?? loadPage(directory, s.code, p.page)?.ocr_text ?? "",
    })));
    indexes.set(directory, index);
  }
  return index;
}

export function localSearch(directory: string, query: string): SearchResult[] {
  const names = new Map(loadSections(directory).map(s => [s.code, s.name]));
  return searchIndex(getIndex(directory), names, query);
}
