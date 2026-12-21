import { notFound } from "next/navigation";
import Link from "next/link";
import Image from "next/image";
import { ArrowUpRight, ArrowLeft, ChevronRight } from "lucide-react";
import WorkshopHeader from "@/components/WorkshopHeader";
import { getModel } from "@/lib/models";
import { getDocumentRoute, getDocuments } from "@/lib/documents";
import { answers, answerPath, relatedAnswers, sourcesFor } from "@/lib/answers";
import { loadPage } from "@/lib/pages";

const base = "https://tsrm.sasquatchvc.com";
type Props = { params: Promise<{ model: string; slug: string }> };

export function generateStaticParams() {
  return answers.map(({ model, slug }) => ({ model, slug }));
}

async function resolveAnswer({ params }: Props) {
  const { model, slug } = await params;
  const car = getModel(model);
  const entry = answers.find(a => a.model === model && a.slug === slug);
  if (!car || !entry) notFound();
  return { car, entry };
}

export async function generateMetadata(props: Props) {
  const { entry, car } = await resolveAnswer(props);
  return {
    title: `${entry.question} | ${car.name}`,
    description: entry.answer,
    alternates: { canonical: answerPath(entry) },
  };
}

export default async function AnswerPage(props: Props) {
  const { entry, car } = await resolveAnswer(props);
  const docs = getDocuments(car.id);
  const sources = sourcesFor(entry).map(source => {
    const { directory, section, page, doc } = source;
    const data = loadPage(directory, section, page);
    const book = docs.find(d => getDocumentRoute(d) === doc);
    if (!data || !book) throw new Error("Missing answer source " + source.url);
    const image = `/images/${directory}/${section}/${section}_${String(page).padStart(3, "0")}.png`;
    const label = doc === "ewd" ? "Wiring · " + book.description : book.description;
    return { ...source, image, label, title: data.title, ref: data.page_id || section + "-" + page };
  });
  const related = relatedAnswers(entry);
  const index = "/answers/" + car.id;
  const url = base + answerPath(entry);
  const engine = entry.engine || car.engines;
  const crumbs = [["TSRM", "/"], ["Quick Answers", "/answers"], [car.name, index], [entry.question, answerPath(entry)]];
  const schema = {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "TechArticle", url, headline: entry.question, description: entry.answer,
        articleBody: entry.answer + " " + entry.detail, articleSection: entry.system, inLanguage: "en-US",
        isPartOf: { "@type": "CollectionPage", name: car.name + " Quick Answers", url: base + index },
        about: { "@type": "Vehicle", name: "Toyota " + car.name, model: car.generation,
          vehicleEngine: { "@type": "EngineSpecification", name: engine } },
        publisher: { "@type": "Organization", name: "TSRM", url: base },
        citation: sources.map(s => ({ "@type": "CreativeWork", name: `${car.name} ${s.label} · ${s.ref} · ${s.title}`,
          url: base + s.url, image: base + s.image })),
      },
      { "@type": "BreadcrumbList", itemListElement: crumbs.map(([name, path], i) => ({
        "@type": "ListItem", position: i + 1, name, item: base + path,
      })) },
    ],
  };
  return (
    <>
      <WorkshopHeader />
      <main className="wrap answer-detail">
        <Link className="breadcrumb" href={index}><ArrowLeft size={16} /> {car.name} Quick Answers</Link>
        <article>
          <div className="answer-copy">
            <p className="eyebrow">{car.generation} · {entry.system}</p>
            <h1>{entry.question}</h1>
            <Link className="answer-model" href={`/${car.id}`}>{car.name} · {engine} <ArrowUpRight size={15} /></Link>
            <p className="answer-lead">{entry.answer}</p>
            <p>{entry.detail}</p>
          </div>
          <section className="answer-sources" aria-label="Factory sources">
            <h2 className="display">Factory sources</h2>
            {sources.map(s => (
              <Link href={s.url} key={s.url} prefetch={false}>
                <Image src={s.image} alt="" width={64} height={88} quality={85} />
                <span><small>{s.ref}</small><strong>{s.title}</strong><small>{s.label}</small></span>
                <ArrowUpRight size={18} />
              </Link>
            ))}
            <p className="hint">Check the scan for the full procedure and confirm the year, market and equipment match your Supra.</p>
          </section>
        </article>
        {related.length > 0 && <section>
          <div className="section-heading"><h2 className="display">Related answers</h2>
            <Link className="text-link" href={index}>All {car.id.toUpperCase()} answers →</Link>
          </div>
          <div className="answer-links">
            {related.map(item => (
              <Link key={item.slug} href={answerPath(item)}>
                <strong>{item.question}</strong>
                <ChevronRight size={18} />
              </Link>
            ))}
          </div>
        </section>}
      </main>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(schema).replace(/</g, "\\u003c") }} />
    </>
  );
}
