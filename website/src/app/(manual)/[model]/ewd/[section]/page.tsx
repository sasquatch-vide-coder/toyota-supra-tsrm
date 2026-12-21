import type { Metadata } from "next";
import { withPageTitles } from "@/lib/pages";
import PageIndex from "@/components/PageIndex";
import { notFound } from "next/navigation";
import { loadSections } from "@/lib/sections";
import { getModel, shortName } from "@/lib/models";
import { titleCase } from "@/lib/seo";

export function generateStaticParams() {
  return [];
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ model: string; section: string }>;
}): Promise<Metadata> {
  const { model, section } = await params;
  const modelDef = getModel(model);
  if (!modelDef) return {};

  const sections = loadSections(`${model}-ewd`);
  const raw = sections.find((s) => s.code === section);
  const sectionInfo = raw && withPageTitles(`${model}-ewd`, raw);
  if (!sectionInfo) return {};

  const topics = Array.from(
    new Set((sectionInfo.page_index || []).map((p) => titleCase(p.title)).filter((t) => t && t.toLowerCase() !== sectionInfo.name.toLowerCase()))
  ).slice(0, 5);
  const firstPage = sectionInfo.page_index?.[0]?.page ?? 1;
  const imageSrc = `/images/${model}-ewd/${section}/${section}_${String(firstPage).padStart(3, "0")}.png`;

  return {
    title: `${sectionInfo.name} — ${shortName(modelDef)} Toyota Supra Wiring Diagrams`,
    description: `${sectionInfo.name} wiring diagrams for the ${shortName(modelDef)} Toyota Supra (${modelDef.generation}) — ${sectionInfo.pages} pages${topics.length ? `: ${topics.join(", ")}` : ""}.`,
    alternates: { canonical: `/${model}/ewd/${section}` },
    openGraph: { images: [imageSrc] },
  };
}

export default async function EwdSectionPage({
  params,
}: {
  params: Promise<{ model: string; section: string }>;
}) {
  const { model, section } = await params;
  const modelDef = getModel(model);
  if (!modelDef) notFound();

  const sections = loadSections(`${model}-ewd`);
  const raw = sections.find((s) => s.code === section);
  const sectionInfo = raw && withPageTitles(`${model}-ewd`, raw);
  if (!sectionInfo) notFound();

  return (
    <>
      <PageIndex section={sectionInfo} model={model} doc="ewd" />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: JSON.stringify({
            "@context": "https://schema.org",
            "@type": "BreadcrumbList",
            itemListElement: [
              {
                "@type": "ListItem",
                position: 1,
                name: "TSRM",
                item: "https://tsrm.sasquatchvc.com",
              },
              {
                "@type": "ListItem",
                position: 2,
                name: modelDef.name,
                item: `https://tsrm.sasquatchvc.com/${model}`,
              },
              {
                "@type": "ListItem",
                position: 3,
                name: "Wiring Diagrams",
                item: `https://tsrm.sasquatchvc.com/${model}/ewd`,
              },
              {
                "@type": "ListItem",
                position: 4,
                name: sectionInfo.name,
                item: `https://tsrm.sasquatchvc.com/${model}/ewd/${section}`,
              },
            ],
          }),
        }}
      />
    </>
  );
}
