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

  return {
    title: `${shortName(modelDef)} Toyota Supra (${modelDef.generation}) Wiring Diagrams (EWD)`,
    description: `Factory electrical wiring diagrams (EWD) for the ${modelDef.year} Toyota Supra ${modelDef.generation}: system circuit diagrams, connector and ground locations, relay and junction block layouts, power source charts. Free, searchable, AI-upscaled.`,
    alternates: { canonical: `/${model}/ewd` },
  };
}

export default async function EwdLandingPage({
  params,
}: {
  params: Promise<{ model: string }>;
}) {
  const { model } = await params;
  const modelDef = getModel(model);
  if (!modelDef) notFound();

  const contentDir = `${model}-ewd`;
  const sections = loadSections(contentDir);

  return <DocumentIndex model={modelDef} doc="ewd" sections={sections} />;
}
