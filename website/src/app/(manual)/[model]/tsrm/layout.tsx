import { notFound } from "next/navigation";
import { getModel } from "@/lib/models";
import { loadSections } from "@/lib/sections";
import ManualShell from "@/components/ManualShell";

export default async function DocumentLayout({ children, params }: {
  children: React.ReactNode;
  params: Promise<{ model: string }>;
}) {
  const { model } = await params;
  if (!getModel(model)) notFound();
  const sections = loadSections(model).map(({ code, name, pages }) => ({ code, name, pages }));

  return <ManualShell model={model} doc="tsrm" sections={sections}>{children}</ManualShell>;
}
