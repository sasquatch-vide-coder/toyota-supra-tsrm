import { answers, answerPath } from "@/lib/answers";
import type { MetadataRoute } from "next";
import { getModelIds } from "@/lib/models";
import { loadSections } from "@/lib/sections";

// Deployment timestamps change on every extraction. Omit lastmod without a reliable revision date.
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const baseUrl = "https://tsrm.sasquatchvc.com";
  const entries: MetadataRoute.Sitemap = [];

  // Homepage
  entries.push({
    url: baseUrl,
    changeFrequency: "monthly",
    priority: 1.0,
  });

  entries.push({ url: `${baseUrl}/drag` });
  entries.push({ url: `${baseUrl}/drag/garage` });
  entries.push({ url: `${baseUrl}/drag/laguna-seca` });
  entries.push({ url: `${baseUrl}/answers` });
  for (const item of answers) entries.push({ url: baseUrl + answerPath(item) });

  for (const model of getModelIds()) {
    entries.push({ url: `${baseUrl}/answers/${model}` });
    const tsrmSections = loadSections(model);
    const ewdSections = loadSections(`${model}-ewd`);

    // Model hub page
    entries.push({
      url: `${baseUrl}/${model}`,
      changeFrequency: "monthly",
      priority: 0.9,
    });

    // ── Repair manual (TSRM) ──
    if (tsrmSections.length > 0) {
      entries.push({
        url: `${baseUrl}/${model}/tsrm`,
        changeFrequency: "monthly",
        priority: 0.8,
      });

      for (const section of tsrmSections) {
        entries.push({
          url: `${baseUrl}/${model}/tsrm/${section.code}`,
          changeFrequency: "monthly",
          priority: 0.7,
        });
        if (section.page_index) {
          for (const page of section.page_index) {
            entries.push({
              url: `${baseUrl}/${model}/tsrm/${section.code}/${page.page}`,
              changeFrequency: "yearly",
              priority: 0.5,
            });
          }
        }
      }
    }

    // ── Wiring diagrams (EWD) ──
    if (ewdSections.length > 0) {
      entries.push({
        url: `${baseUrl}/${model}/ewd`,
        changeFrequency: "monthly",
        priority: 0.8,
      });

      for (const section of ewdSections) {
        entries.push({
          url: `${baseUrl}/${model}/ewd/${section.code}`,
          changeFrequency: "monthly",
          priority: 0.7,
        });
        if (section.page_index) {
          for (const page of section.page_index) {
            entries.push({
              url: `${baseUrl}/${model}/ewd/${section.code}/${page.page}`,
              changeFrequency: "yearly",
              priority: 0.5,
            });
          }
        }
      }
    }
  }

  return entries;
}
