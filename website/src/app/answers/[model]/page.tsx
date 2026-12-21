import { notFound } from "next/navigation";
import { getModel, getModelIds } from "@/lib/models";
import { AnswerIndex, indexMetadata } from "../AnswerIndex";

type Props = { params: Promise<{ model: string }> };

export function generateStaticParams() {
  return getModelIds().map(model => ({ model }));
}

export async function generateMetadata({ params }: Props) {
  return indexMetadata(getModel((await params).model));
}

export default async function ModelAnswers({ params }: Props) {
  const model = getModel((await params).model);
  if (!model) notFound();
  return <AnswerIndex model={model} />;
}
