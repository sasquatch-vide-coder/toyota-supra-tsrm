import { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { ArrowRight, ArrowUpRight, BookOpen, ChevronDown, Search, Zap } from "lucide-react";
import { getModel, shortName } from "@/lib/models";
import { searchIndex } from "@/lib/search-index";
import { distinctPageTitle } from "@/lib/seo";
import type { SectionInfo, SectionPageInfo } from "@/types";
import DocumentIndex from "@/components/DocumentIndex";
import EwdViewer from "@/components/EwdViewer";
import ManualShell from "@/components/ManualShell";
import { OfflineLibrary } from "@/components/OfflineLibrary";
import PageIndex from "@/components/PageIndex";
import PageNavBar from "@/components/PageNavBar";
import SearchPanel from "@/components/SearchPanel";
import SectionGrid from "@/components/SectionGrid";
import WorkshopHeader from "@/components/WorkshopHeader";
import Link from "./link";
import { usePathname, useRouter } from "./navigation";
import "../src/app/globals.css";
import "./viewer.css";

type Doc = "tsrm" | "ewd";
type Page = SectionPageInfo & { text: string };
type Section = Omit<SectionInfo, "page_index"> & { page_index: Page[] };
type Library = { model: string; tsrm: Section[]; ewd: Section[] };

const data: Library = JSON.parse(document.getElementById("library")!.textContent!);
const model = getModel(data.model)!;
const docs = [
  { id: "tsrm", title: "Repair manual", icon: BookOpen },
  { id: "ewd", title: "Wiring diagrams", icon: Zap },
] as const;

function index(doc: Doc) {
  const sections = data[doc];
  const names = new Map(sections.map(s => [s.code, s.name]));
  const entries = sections.flatMap(s => s.page_index.map(p => ({ ...p, section: s.code })));
  return { names, entries };
}

const indexes = { tsrm: index("tsrm"), ewd: index("ewd") };
const offline = {
  model: model.id,
  search(term: string, filter: string) {
    return docs.flatMap(({ id }) => {
      if (filter !== "both" && filter !== id) return [];
      const { entries, names } = indexes[id];
      return searchIndex(entries, names, term).map(hit => ({ ...hit, model: model.id, doc: id }));
    }).sort((a, b) => b.score - a.score);
  },
};

const searchPath = (q: string) => `/${model.id}/search?q=${encodeURIComponent(q)}`;

function Home() {
  const router = useRouter();
  const [missingAssets, setMissingAssets] = useState(false);
  return (
    <>
      <section className="hero">
        <div className="hero-photos" aria-hidden>
          <div className="hero-photo" data-model={model.id}>
            <img src={`workshop/${model.id}-hero.webp`} alt="" onError={() => setMissingAssets(true)} />
          </div>
        </div>
        <div className="wrap hero-inner">
          <div className="hero-copy">
            <p className="eyebrow">Offline factory manuals</p>
            <h1 className="display">{shortName(model)} <em>Supra</em></h1>
            <p className="intro">{model.generation} · {model.year} · {model.engines}</p>
            <form className="hero-search" role="search" onSubmit={event => {
              event.preventDefault();
              router.push(searchPath(String(new FormData(event.currentTarget).get("q") || "").trim()));
            }}>
              <Search size={22} />
              <input type="search" name="q" maxLength={160} placeholder="Search manuals…" aria-label="Search both manuals" />
              <button className="primary">Search <ArrowRight size={18} /></button>
            </form>
            <div className="queries">
              <span>Popular</span>
              {["Timing belt", "Head gasket", "Oil pressure"].map(q => <Link key={q} href={searchPath(q)}>{q}</Link>)}
            </div>
          </div>
        </div>
      </section>
      <div className="wrap library">
        {missingAssets && (
          <p className="extraction-help" role="alert">
            Some files are missing. Extract the entire ZIP, then open viewer.html inside the extracted folder.
          </p>
        )}
        <div className="hub-docs">
          {docs.map(({ id, title, icon: Icon }) => (
            <Link key={id} href={`/${model.id}/${id}`}>
              <Icon />
              <div>
                <h2>{title}</h2>
                <p>{data[id].length} sections · {indexes[id].entries.length.toLocaleString()} pages</p>
              </div>
              <ArrowUpRight />
            </Link>
          ))}
        </div>
        <section>
          <div className="section-heading"><h2 className="display">Browse by section</h2></div>
          {docs.map(({ id, title }) => (
            <details className="section-group" key={id} name="sections">
              <summary>{title}<span>{data[id].length} sections</span><ChevronDown size={18} /></summary>
              <SectionGrid sections={data[id]} base={`/${model.id}/${id}`} />
            </details>
          ))}
        </section>
      </div>
    </>
  );
}

function Scan({ doc, section, page }: { doc: Doc; section: Section; page: Page }) {
  const entries = indexes[doc].entries;
  const pos = entries.findIndex(p => p.section === section.code && p.page === page.page);
  const prev = entries[pos - 1];
  const next = entries[pos + 1];
  const src = `${doc}/${section.code}/${section.code}_${String(page.page).padStart(3, "0")}.png`;
  const title = distinctPageTitle(page.title, page.section_header, section.name);

  useEffect(() => {
    function turn(event: KeyboardEvent) {
      if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey || document.querySelector("dialog[open]")) return;
      if (event.target instanceof Element && event.target.closest("input, select, textarea")) return;
      const target = event.key === "ArrowLeft" ? prev : event.key === "ArrowRight" ? next : null;
      if (target) {
        event.preventDefault();
        location.hash = `/${model.id}/${doc}/${target.section}/${target.page}`;
      }
    }
    window.addEventListener("keydown", turn);
    return () => window.removeEventListener("keydown", turn);
  }, [doc, prev, next]);

  return (
    <>
      <div className="scan-layout">
        <PageNavBar model={model.id} docType={doc} section={section.code} sectionName={section.name}
          pageNum={page.page} pageNumbers={section.page_index.map(p => p.page)} pageTitle={title}
          prevLink={prev ?? null} nextLink={next ?? null} />
        <div style={{ flex: 1, minHeight: 0 }}>
          <EwdViewer src={src} alt={`${model.name} · ${section.name} · ${section.code}-${page.page}`} />
        </div>
      </div>
      {page.text && (
        <details className="ocr-text" id="transcript">
          <summary>Page text (OCR transcript)</summary>
          <p>Check critical specifications against the original scan.</p>
          <pre>{page.text}</pre>
        </details>
      )}
    </>
  );
}

function Viewer() {
  const path = usePathname();
  const [route, query] = path.split("?");
  const [, , doc, code, number] = route.split("/");
  useEffect(() => { window.scrollTo(0, 0); }, [path]);

  if (doc === "tsrm" || doc === "ewd") {
    const sections = data[doc];
    const section = sections.find(s => s.code === code);
    const page = section?.page_index.find(p => String(p.page) === number);
    return (
      <ManualShell model={model.id} doc={doc} sections={sections}>
        {!section ? <DocumentIndex model={model} doc={doc} sections={sections} />
          : !page ? <PageIndex key={path} section={section} model={model.id} doc={doc} />
          : <Scan key={path} doc={doc} section={section} page={page} />}
      </ManualShell>
    );
  }

  return (
    <>
      <WorkshopHeader model={model.id} />
      {doc === "search" ? (
        <main className="wrap search-page">
          <h1 className="display">Search {model.name}</h1>
          <SearchPanel key={path} initialModel={model.id} initialQuery={new URLSearchParams(query).get("q")?.slice(0, 160)} />
        </main>
      ) : <main><Home /></main>}
    </>
  );
}

createRoot(document.getElementById("root")!).render(
  <OfflineLibrary.Provider value={offline}><Viewer /></OfflineLibrary.Provider>
);
