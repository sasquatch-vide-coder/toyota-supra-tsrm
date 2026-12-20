import type { Metadata } from "next";
import Link from "next/link";
import { ArrowUpRight, BookOpen, ChevronDown, ChevronRight, Download, List, Zap } from "lucide-react";
import { MODELS, shortName } from "@/lib/models";
import { loadSections } from "@/lib/sections";
import { getDownloadInfo } from "@/lib/downloads";
import WorkshopHeader, { Logo } from "@/components/WorkshopHeader";
import GarageHero from "@/components/GarageHero";
import CarProfile from "@/components/CarProfile";
import SectionGrid from "@/components/SectionGrid";

export const metadata: Metadata = {
  title: { absolute: "TSRM — Toyota Supra Technical Service Repair Manual" },
  alternates: { canonical: "/" },
};

export default function LandingPage() {
  const library = MODELS.map(model => ({
    model,
    sections: loadSections(model.id),
    download: getDownloadInfo(model.id),
  }));

  return (
    <>
      <WorkshopHeader />
      <main>
        <GarageHero />
        <div className="wrap library">
          <section id="collections">
            <div className="section-heading">
              <h2 className="display">Select your Supra</h2>
              <a className="text-link" href="#all-sections"><List size={17} /> Browse by section</a>
            </div>
            <div className="car-grid">
              {library.map(({ model: car }) => (
                <article className="car-card" key={car.id}>
                  <Link href={`/${car.id}`} className="model-link" aria-label={`View ${car.name} manuals`}>
                    <div className="model-line">
                      <h3 className="display">{shortName(car)}</h3>
                      <span className="chassis">{car.generation}</span>
                      <span className="year">{car.year}</span>
                    </div>
                    <CarProfile model={car.id} />
                    <div className="engine-line">{car.engines}<ArrowUpRight size={18} /></div>
                  </Link>
                  <div className="card-links">
                    <Link href={`/${car.id}/tsrm`}><BookOpen />Repair manual</Link>
                    <Link href={`/${car.id}/ewd`}><Zap />Wiring diagrams</Link>
                  </div>
                </article>
              ))}
            </div>
          </section>
          <section id="all-sections">
            <div className="section-heading"><h2 className="display">Browse by section</h2></div>
            {library.map(({ model, sections }) => (
              <details className="section-group" key={model.id} name="sections">
                <summary>
                  {model.name} <span>{sections.length} sections</span><ChevronDown size={18} />
                </summary>
                <SectionGrid sections={sections} base={`/${model.id}/tsrm`} />
              </details>
            ))}
          </section>
          <section id="downloads">
            <div className="section-heading"><h2 className="display">Offline downloads</h2></div>
            <p className="hint">Extract the entire ZIP and open <strong>viewer.html</strong> to search the repair manual and wiring diagrams offline.</p>
            <div className="download-grid">
              {library.map(({ model, download }) => download && (
                <a key={model.id} href={`/api/download/${model.id}`} download={download.filename}>
                  <Download size={21} />
                  <span>{model.name}<small>ZIP · {download.sizeFormatted}</small></span>
                  <ChevronRight size={18} />
                </a>
              ))}
            </div>
          </section>
        </div>
      </main>
      <footer><div className="wrap"><Logo /><span>Independent archive. Not affiliated with Toyota Motor Corporation.</span><a href="#collections">Back to manuals ↑</a></div></footer>
    </>
  );
}
