import fs from "fs";
import path from "path";
import { pageTopic } from "./page-titles";
import { PageData, SectionInfo } from "@/types";

/** Load one page's JSON from src/content/{contentDir}/{section}/{page}.json (contentDir e.g. "mk3" or "mk3-ewd"). */
function readPage(contentDir: string, section: string, page: number): PageData | null {
  const filePath = path.join(process.cwd(), "src", "content", contentDir, section, `${page}.json`);
  try {
    return JSON.parse(fs.readFileSync(filePath, "utf-8"));
  } catch {
    return null;
  }
}

export function loadPage(directory: string, section: string, page: number) {
  const data = readPage(directory, section, page);
  if (!data) return null;
  // The MK4 wiring foldouts are split across two scans with the heading on the first.
  const header = section === "WD" && directory === "mk4" && !data.title && !data.section_header
    ? readPage(directory, section, page - 1)?.title ?? "" : data.section_header;
  data.title = pageTopic(directory, section, page, data.title, header, data.ocr_text);
  return data;
}

// Only open untitled scans for the section being browsed, never the full library.
export function withPageTitles(directory: string, section: SectionInfo): SectionInfo {
  return { ...section, page_index: section.page_index.map(p => ({
    ...p,
    title: p.title?.trim() ? pageTopic(directory, section.code, p.page, p.title, p.section_header)
      : loadPage(directory, section.code, p.page)?.title || section.name,
  })) };
}
