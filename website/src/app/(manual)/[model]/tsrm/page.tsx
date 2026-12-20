import type { Metadata } from "next";
import DocumentIndex from "@/components/DocumentIndex";
import { notFound } from "next/navigation";
import { loadSections } from "@/lib/sections";
import { getModel, getModelIds, shortName } from "@/lib/models";

export function generateStaticParams() {
  return getModelIds().map((model) => ({ model }));
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ model: string }>;
}): Promise<Metadata> {
  const { model } = await params;
  const modelDef = getModel(model);
  if (!modelDef) return {};

  const sections = loadSections(model);
  const totalPages = sections.reduce((sum, s) => sum + s.pages, 0);

  return {
    title: `${shortName(modelDef)} Toyota Supra (${modelDef.generation}) Repair Manual`,
    description: `Complete ${modelDef.year} Toyota Supra ${modelDef.generation} factory service manual (${modelDef.engines}): ${sections.length} sections, ${totalPages.toLocaleString()} pages of repair procedures, torque specs, diagnostics and diagrams. Free, searchable, AI-upscaled scans.`,
    alternates: { canonical: `/${model}/tsrm` },
  };
}

export default async function TsrmLandingPage({
  params,
}: {
  params: Promise<{ model: string }>;
}) {
  const { model } = await params;
  const modelDef = getModel(model);
  if (!modelDef) notFound();

  const sections = loadSections(model);

  return <DocumentIndex model={modelDef} doc="tsrm" sections={sections} />;
}
