import { NextResponse } from "next/server";
import { MODELS, shortName } from "@/lib/models";
import { loadSections } from "@/lib/sections";

// /llms.txt — site guide for LLM-based agents (https://llmstxt.org).
// Lists what the site contains, how to read pages as JSON/Markdown, and how to search.

const BASE = "https://tsrm.sasquatchvc.com";

export function GET() {
  const lines: string[] = [
    "# TSRM — Toyota Supra Technical Service Repair Manuals",
    "",
    "> Free, searchable Toyota Supra factory service manuals (TSRM), and electrical wiring diagrams (EWD) for the MK2 (A60, 1982–1986), MK3 (A70, 1986.5–1992) and MK4 (A80, 1993–2002). Pages are scanned images with OCR transcripts where available.",
    "",
    "Not affiliated with Toyota Motor Corporation. Content is scanned factory documentation; verify critical values (torque specs, part numbers) against the page image.",
    "",
    "## How agents should read this site",
    "",
    `- Page (HTML): ${BASE}/{model}/{tsrm|ewd}/{SECTION}/{page} — page scan plus an OCR transcript in a <details> block, BreadcrumbList + TechArticle JSON-LD.`,
    `- Page (JSON): ${BASE}/api/pages/{model}/{tsrm|ewd}/{SECTION}/{page} — title, section, ocr_text, image URL, prev/next links. CORS enabled.`,
    `- Page (Markdown): same URL with ?format=md, or send Accept: text/markdown.`,
    `- [Quick Answers](${BASE}/answers) includes factory specifications and diagnostic notes. Follow the cited scans for test conditions, model years and full procedures.`,
    `- Search questions and pages at ${BASE}/api/search?q={query}&model=all&doc=both. JSON includes answers with source paths and results with manual page paths. Use model=mk2, mk3 or mk4 and doc=tsrm or ewd to narrow results.`,
    `- Sitemap: ${BASE}/sitemap.xml (all pages). Robots: ${BASE}/robots.txt (AI crawlers allowed).`,
    "",
    "Model ids: mk2 (A60), mk3 (A70), mk4 (A80). Document ids: tsrm (repair manual), ewd (wiring diagrams). Section codes are upper-case (EM, FI, BR, …); pages are 1-based integers.",
    "",
  ];

  for (const m of MODELS) {
    const tsrm = loadSections(m.id);
    const ewd = loadSections(`${m.id}-ewd`);
    const pages = (s: { pages: number }[]) => s.reduce((sum, x) => sum + x.pages, 0).toLocaleString();

    lines.push(`## ${shortName(m)} Toyota Supra (${m.generation}) — ${m.year} — ${m.engines}`, "");
    lines.push(`- [${m.name} hub](${BASE}/${m.id}): ${m.summary}`);
    lines.push(`- [${m.name} Quick Answers](${BASE}/answers/${m.id})`);
    if (tsrm.length) {
      lines.push(`- [Repair Manual](${BASE}/${m.id}/tsrm): ${tsrm.length} sections, ${pages(tsrm)} pages`);
      for (const s of tsrm) lines.push(`  - [${s.name} (${s.code})](${BASE}/${m.id}/tsrm/${s.code}): ${s.pages} pages`);
    }
    if (ewd.length) {
      lines.push(`- [Wiring Diagrams](${BASE}/${m.id}/ewd): ${ewd.length} sections, ${pages(ewd)} pages`);
      for (const s of ewd) lines.push(`  - [${s.name} (${s.code})](${BASE}/${m.id}/ewd/${s.code}): ${s.pages} pages`);
    }
    lines.push("");
  }

  lines.push(
    "## Optional",
    "",
    `- [Offline downloads](${BASE}/#downloads): per-model ZIP archives with every page image and an offline HTML viewer`,
    ""
  );

  return new NextResponse(lines.join("\n"), {
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "Cache-Control": "public, s-maxage=86400, stale-while-revalidate=604800",
      "Access-Control-Allow-Origin": "*",
    },
  });
}
