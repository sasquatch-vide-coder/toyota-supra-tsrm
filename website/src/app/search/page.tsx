import WorkshopHeader from "@/components/WorkshopHeader";
import SearchPanel from "@/components/SearchPanel";
import { getModel } from "@/lib/models";

export const metadata = { title: "Search all manuals", robots: { index: false, follow: true } };

export default async function SearchPage({ searchParams }: {
  searchParams: Promise<{ q?: string; model?: string; doc?: string }>;
}) {
  const { q, model, doc } = await searchParams;
  return (
    <>
      <WorkshopHeader />
      <main className="wrap search-page">
        <h1 className="display">Search manuals</h1>
        <SearchPanel initialQuery={typeof q === "string" ? q.slice(0, 160) : ""}
          initialModel={model && getModel(model) ? model : "all"}
          initialDoc={doc === "tsrm" || doc === "ewd" ? doc : "both"} />
      </main>
    </>
  );
}
