import Link from "next/link";
import WorkshopHeader from "@/components/WorkshopHeader";
import { MODELS, type ModelDef } from "@/lib/models";
import { answers, answerPath } from "@/lib/answers";
import AnswerList from "./AnswerList";

export function indexMetadata(model?: ModelDef) {
  const name = model ? `${model.name} ${model.generation} (${model.engines})` : "Toyota Supra MK2, MK3 and MK4";
  return {
    title: `${name} Quick Answers`,
    description: `Find ${name} torque specs, fluid capacities, ignition settings, relay locations and diagnostic codes with links to Toyota’s factory manual scans.`,
    alternates: { canonical: model ? "/answers/" + model.id : "/answers" },
  };
}

export function AnswerIndex({ model }: { model?: ModelDef }) {
  const items = answers.filter(a => !model || model.id === a.model);
  const meta = indexMetadata(model);
  return (
    <>
      <WorkshopHeader />
      <main className="wrap answers-index">
        <div className="eyebrow">{model ? model.name + " · " + model.generation : "Toyota Supra"}</div>
        <h1 className="display">Quick <em>Answers</em></h1>
        <p className="hint">Factory specs and troubleshooting notes. Every answer links to the original manual page.</p>
        <nav className="answer-tabs" aria-label="Answers by generation">
          <Link href="/answers" aria-current={!model ? "page" : undefined}>All</Link>
          {MODELS.map(m => <Link key={m.id} href={`/answers/${m.id}`} aria-current={m === model ? "page" : undefined}>
            {m.id.toUpperCase()} <span>{m.generation}</span>
          </Link>)}
        </nav>
        <AnswerList key={model?.id} model={model?.id} items={items} />
        {model && <Link className="text-link" href={`/${model.id}`}>Browse {model.name} manuals →</Link>}
      </main>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify({
        "@context": "https://schema.org", "@type": "CollectionPage", name: meta.title,
        url: "https://tsrm.sasquatchvc.com" + meta.alternates.canonical,
        mainEntity: { "@type": "ItemList", itemListElement: items.map((item, i) => ({
          "@type": "ListItem", position: i + 1, name: item.question,
          url: "https://tsrm.sasquatchvc.com" + answerPath(item),
        })) },
      }) }} />
    </>
  );
}
