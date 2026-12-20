"use client";

import { useParams, useSearchParams } from "next/navigation";
import { Suspense } from "react";
import SearchPanel from "@/components/SearchPanel";

function ManualSearch() {
  const params = useSearchParams();
  const { model } = useParams<{ model: string }>();
  return (
    <div className="wrap search-page">
      <h1 className="display">Search manuals</h1>
      <SearchPanel initialModel={params.get("model") || model} initialDoc={params.get("doc") || "tsrm"}
        initialQuery={params.get("q")?.slice(0, 160)} />
    </div>
  );
}

export default function SearchClient() {
  return <Suspense><ManualSearch /></Suspense>;
}
