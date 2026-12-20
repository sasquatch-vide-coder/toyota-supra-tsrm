import Link from "next/link";
import WorkshopHeader from "@/components/WorkshopHeader";

export default function NotFound() {
  return (
    <>
      <WorkshopHeader />
      <main className="wrap search-page">
        <p className="eyebrow">Error 404</p>
        <h1 className="display">Page not found</h1>
        <Link className="primary" href="/#collections">Browse Supra manuals</Link>
      </main>
    </>
  );
}
