"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { ChevronDown, ChevronLeft, ChevronRight } from "lucide-react";
import { SaveButton } from "./Bookmarks";

interface NavLink {
  section: string;
  page: number;
  sectionName?: string;
}

export default function PageNavBar({ model, docType, section, sectionName, pageNum, pageNumbers, prevLink, nextLink, pageTitle }: {
  model: string;
  docType: "tsrm" | "ewd";
  section: string;
  sectionName: string;
  pageNum: number;
  pageNumbers: number[];
  prevLink: NavLink | null;
  nextLink: NavLink | null;
  pageTitle?: string;
}) {
  const router = useRouter();
  const base = `/${model}/${docType}`;
  const sectionPath = `${base}/${section}`;

  function step(link: NavLink | null, next: boolean) {
    const icon = next ? <ChevronRight size={20} /> : <ChevronLeft size={20} />;
    if (!link) return <button className="icon-btn" disabled>{icon}</button>;
    return (
      <Link href={`${base}/${link.section}/${link.page}`} className="icon-btn"
        aria-label={next ? "Next page" : "Previous page"} title={`${link.section}-${link.page}`}>
        {icon}
      </Link>
    );
  }

  return (
    <div className="scan-nav">
      <h1>
        <Link href={sectionPath}><strong>{section}</strong><span>{sectionName}</span></Link>
        <span className="sr-only">{pageTitle ? ` — ${pageTitle}` : ""}, page {pageNum}</span>
      </h1>
      <div className="page-step">
        {step(prevLink, false)}
        <label>
          {pageNum} / {pageNumbers.at(-1)} <ChevronDown size={14} />
          <select aria-label="Jump to page" value={pageNum} onChange={e => router.push(sectionPath + "/" + e.target.value)}>
            {pageNumbers.map(number => <option key={number} value={number}>{section}-{number}</option>)}
          </select>
        </label>
        {step(nextLink, true)}
      </div>
      <SaveButton page={{
        href: sectionPath + "/" + pageNum,
        title: pageTitle || sectionName,
        reference: `${model.toUpperCase()} · ${docType.toUpperCase()} · ${section}-${pageNum}`,
      }} />
    </div>
  );
}
