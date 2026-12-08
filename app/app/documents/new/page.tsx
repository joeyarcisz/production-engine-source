import type { Metadata } from "next";
import Link from "next/link";
import DocumentCreator from "@/components/documents/DocumentCreator";
import ProductionDocumentEditor from "@/components/documents/ProductionDocumentEditor";
import { getProductionDocumentTemplate } from "@/lib/production-document-library";
import { AdminPaperPage } from "@/components/admin/AdminPaper";

export const metadata: Metadata = { title: "New document · Production Engine" };

function firstParam(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

export default async function NewDocumentPage({
  searchParams,
}: {
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = searchParams ? await searchParams : {};
  const template = firstParam(params.template);
  const isCrewInvoice = template === "crew-invoice";
  const starter = template ? getProductionDocumentTemplate(template) : undefined;
  if (starter) {
    return <ProductionDocumentEditor template={starter} projectId={firstParam(params.projectId)} />;
  }

  return (
    <AdminPaperPage width="wide">
      <header>
        <Link
          href="/app/documents"
          className="text-xs uppercase tracking-wider text-muted hover:text-white"
        >
          ← Documents
        </Link>
        <p className="mt-5 text-xs uppercase tracking-[.24em] text-muted">
          Documents
        </p>
        <h1 className="mt-1 text-3xl font-semibold text-white">
          {isCrewInvoice ? "Create Crew Invoice" : "New document"}
        </h1>
        {!isCrewInvoice && (
          <p className="mt-2 text-sm text-chrome">
            Pick a template, check the details, and create a draft to review.
          </p>
        )}
      </header>
      <DocumentCreator />
    </AdminPaperPage>
  );
}
