import fs from "fs";
import path from "path";
import { SectionInfo } from "@/types";

export function loadSections(model: string): SectionInfo[] {
  const filePath = path.join(process.cwd(), "src", "content", model, "sections.json");
  try {
    const sections: SectionInfo[] = JSON.parse(fs.readFileSync(filePath, "utf-8"));
    // The printed page numbers can skip scans. Count only indexed pages.
    return sections.map(s => ({ ...s, pages: s.page_index?.length ?? s.pages }));
  } catch {
    return [];
  }
}
