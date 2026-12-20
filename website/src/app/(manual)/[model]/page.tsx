import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getModel, getModelIds, shortName } from "@/lib/models";
import { getDocuments, getDocumentRoute } from "@/lib/documents";
import { loadSections } from "@/lib/sections";
import { getDownloadInfo } from "@/lib/downloads";

import WorkshopHeader from "@/components/WorkshopHeader";
import CarProfile from "@/components/CarProfile";
import SectionGrid from "@/components/SectionGrid";
import { ArrowUpRight, BookOpen, Download, Zap } from "lucide-react";

export function generateStaticParams() {
  return getModelIds().map((model) => ({ model }));
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ model: string }>;
}): Promise<Metadata> {
  const { model } = await params;
  const m = getModel(model);
  if (!m) return {};

  const tsrm = loadSections(model);
  const ewd = loadSections(`${model}-ewd`);
  const pages = [...tsrm, ...ewd].reduce((sum, s) => sum + s.pages, 0);
  const short = shortName(m);

  return {
    title: { absolute: `${short} Toyota Supra (${m.generation}) Service Manual & Wiring Diagrams | TSRM` },
    description: `${m.year} Toyota Supra ${m.generation} (${m.engines}) factory service manual online: ${tsrm.length} repair manual sections, ${ewd.length} wiring diagram sections, ${pages.toLocaleString()} pages. Free, searchable, AI-upscaled, with offline ZIP download.`,
    alternates: { canonical: `/${model}` },
  };
}

export default async function ModelHubPage({
  params,
}: {
  params: Promise<{ model: string }>;
}) {
  const { model } = await params;
  const m = getModel(model);
  if (!m) notFound();

  const docs = getDocuments(model);
  const tsrm = loadSections(model);
  const ewd = loadSections(`${model}-ewd`);
  const tsrmPages = tsrm.reduce((sum, s) => sum + s.pages, 0);
  const ewdPages = ewd.reduce((sum, s) => sum + s.pages, 0);
  const download = getDownloadInfo(model);
  const short = shortName(m);

  const docStats: Record<string, string> = {
    manual: `${tsrm.length} sections · ${tsrmPages.toLocaleString()} pages`,
    ewd: `${ewd.length} sections · ${ewdPages.toLocaleString()} pages`,
  };


  return (
    <>
      <WorkshopHeader model={model} />
      <main className="wrap hub">
        <div className="hub-intro">
          <div>
            <Link className="breadcrumb" href="/#collections">← All generations</Link>
            <h1 className="display">{m.name} <em>{m.generation}</em></h1>
            <p>{m.year} · {m.engines}</p>
          </div>
          <CarProfile model={model} />
        </div>
        <div className="hub-docs">
          {docs.map(doc => (
            <Link key={doc.type} href={`/${model}/${getDocumentRoute(doc)}`}>
              {doc.type === "manual" ? <BookOpen /> : <Zap />}
              <div>
                <h2>{doc.label}</h2>
                <p>{doc.description}</p>
                <small>{docStats[doc.type]}</small>
              </div>
              <ArrowUpRight />
            </Link>
          ))}
        </div>
        {download && <a href={`/api/download/${model}`} download={download.filename} className="text-link"><Download size={18} /> Download offline ZIP · {download.sizeFormatted}</a>}
        <div className="section-heading"><h2 className="display">Repair sections</h2></div>
        <SectionGrid base={`/${model}/tsrm`} sections={tsrm} />
        <details className="section-group">
          <summary>Wiring sections <span>{ewd.length} sections</span></summary>
          <SectionGrid base={`/${model}/ewd`} sections={ewd} />
        </details>
        <p className="hint">{m.summary}</p>
      </main>

      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: JSON.stringify({
            "@context": "https://schema.org",
            "@graph": [
              {
                "@type": "BreadcrumbList",
                itemListElement: [
                  { "@type": "ListItem", position: 1, name: "TSRM", item: "https://tsrm.sasquatchvc.com" },
                  { "@type": "ListItem", position: 2, name: m.name, item: `https://tsrm.sasquatchvc.com/${model}` },
                ],
              },
              {
                "@type": "CollectionPage",
                name: `${short} Toyota Supra (${m.generation}) Service Manual & Wiring Diagrams`,
                url: `https://tsrm.sasquatchvc.com/${model}`,
                description: m.summary,
                inLanguage: "en-US",
                about: {
                  "@type": "Vehicle",
                  name: `Toyota Supra ${m.generation}`,
                  model: m.generation,
                  vehicleModelDate: m.year,
                  vehicleEngine: { "@type": "EngineSpecification", name: m.engines },
                  manufacturer: { "@type": "Organization", name: "Toyota" },
                },
                hasPart: docs.map((doc) => ({
                  "@type": "Book",
                  name: `${m.name} ${doc.label}`,
                  url: `https://tsrm.sasquatchvc.com/${model}/${getDocumentRoute(doc)}`,
                })),
                publisher: { "@type": "Organization", name: "TSRM", url: "https://tsrm.sasquatchvc.com" },
              },
            ],
          }),
        }}
      />
    </>
  );
}
