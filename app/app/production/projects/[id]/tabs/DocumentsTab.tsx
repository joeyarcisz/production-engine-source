"use client";
/* eslint-disable react-hooks/set-state-in-effect */

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useConfirmDialog } from "@/components/admin/ConfirmDialog";
import DialogShell from "@/components/admin/DialogShell";
import { SourceRow, sheetActionClasses, sheetPrimaryClasses } from "@/components/admin/AddSheetParts";
import { EmptyState } from "@/components/app/EmptyState";
import { copyText } from "@/lib/clipboard";
import { formatAdminDate } from "@/lib/dates";
import { canOpenPublicDocumentLink } from "@/lib/public-document-access";
import { toast } from "sonner";

interface DocumentEntry {
  id: string;
  formData?: { documentTitle?: unknown };
  token: string;
  status: string;
  recipientName: string | null;
  createdAt: string;
  completedAt: string | null;
  template: { name: string; slug?: string; isExternal: boolean };
  project: { id: string; title: string } | null;
  crewInvoice: {
    id: string;
    status: string;
    paymentMethod: string | null;
    paidAt: string | null;
    crewMember: { id: string; name: string } | null;
  } | null;
}

export interface DocumentsTabProps {
  projectId: string;
}

export default function DocumentsTab({ projectId }: DocumentsTabProps) {
  const { confirm, ConfirmDialogEl } = useConfirmDialog();
  const [documents, setDocuments] = useState<DocumentEntry[]>([]);
  const [addSheetOpen, setAddSheetOpen] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [copied, setCopied] = useState<string | null>(null);

  const loadDocuments = useCallback(
    async (signal?: AbortSignal) => {
      setLoading(true);
      setLoadError(null);
      let timeoutId: number | undefined;
      try {
        timeoutId = window.setTimeout(() => {
          if (!signal?.aborted) {
            setLoadError(
              "Project documents are taking longer than expected. Refresh or try again.",
            );
            setLoading(false);
          }
        }, 10000);
        const response = await fetch(`/api/documents?projectId=${projectId}`, {
          credentials: "include",
          signal,
        });
        const data = await response.json();
        if (!response.ok) {
          throw new Error(data?.error || "Failed to load documents");
        }
        setDocuments(data.documents || []);
      } catch (error) {
        if (error instanceof DOMException && error.name === "AbortError")
          return;
        setLoadError(
          "Project documents could not be loaded. Refresh the page and try again.",
        );
      } finally {
        if (timeoutId) window.clearTimeout(timeoutId);
        if (!signal?.aborted) setLoading(false);
      }
    },
    [projectId],
  );

  useEffect(() => {
    const controller = new AbortController();
    void loadDocuments(controller.signal);
    return () => controller.abort();
  }, [loadDocuments]);

  function publicPathForStatus(doc: DocumentEntry) {
    // PE has no /doc/[token] route (donor-only); /d/[token] renders completed too.
    return `/d/${doc.token}`;
  }

  async function copyLink(doc: DocumentEntry) {
    if (!(await copyText(`${window.location.origin}${publicPathForStatus(doc)}`))) return;
    setCopied(doc.token);
    setTimeout(() => setCopied(null), 2000);
  }

  async function cancelDocument(docId: string) {
    if (
      !(await confirm({
        message:
          "Remove this document from active work? If it was already emailed or linked to accounting, Production Engine will revoke it and keep the internal audit record.",
        destructive: true,
      }))
    )
      return;
    const res = await fetch(`/api/documents/${docId}`, {
      method: "DELETE",
      credentials: "include",
    });
    if (res.ok) {
      setDocuments((prev) => prev.filter((d) => d.id !== docId));
    } else {
      toast.error("The document could not be removed. Try again.");
    }
  }

  function statusLabel(doc: DocumentEntry) {
    if (doc.crewInvoice?.status === "PAID") return "Invoice paid";
    if (doc.crewInvoice?.status === "RETURNED") return "Invoice returned";
    if (doc.status === "DRAFT") return "Created";
    if (doc.status === "SENT") return "Ready";
    if (doc.status === "VIEWED") return "Viewed";
    if (doc.status === "COMPLETED") return "Completed";
    return doc.status.toLowerCase();
  }

  return (
    <div className="dashboard-card">
      <div className="dashboard-card-header">
        <div>
          <h2 className="text-xs uppercase tracking-widest text-white font-[family-name:var(--font-heading)]">
            Documents
          </h2>
          <p className="text-[10px] text-muted mt-0.5">
            Working documents, invoices, releases, and deal memos for this project.
          </p>
        </div>
        <button type="button" hidden data-project-add-door onClick={() => setAddSheetOpen(true)} />
      </div>
      {/* One door for every way a project document starts: the three the
          producer reaches for most, then the full template library. Each row
          opens the same page the separate buttons did. */}
      <DialogShell
        open={addSheetOpen}
        onClose={() => setAddSheetOpen(false)}
        title="New document"
        description="Pick what you are writing."
      >
        <ul className="divide-y divide-card-border">
          <SourceRow
            name="Client invoice"
            detail="Bill the client for this job."
            action={
              <Link href={`/app/documents/new?template=client-invoice&projectId=${projectId}`} className={sheetPrimaryClasses}>
                Invoice client
              </Link>
            }
          />
          <SourceRow
            name="Crew invoice"
            detail="An invoice from a crew member for their days on this job."
            action={
              <Link href={`/app/documents/new?template=crew-invoice&projectId=${projectId}`} className={sheetActionClasses}>
                New crew invoice
              </Link>
            }
          />
          <SourceRow
            name="Crew deal memo"
            detail="Rate, days and terms for one crew member."
            action={
              <Link href={`/app/documents/new?template=crew-deal-memo&projectId=${projectId}`} className={sheetActionClasses}>
                New crew memo
              </Link>
            }
          />
          <SourceRow
            name="From a template"
            detail="Releases, contracts and every other production template."
            action={
              <Link href={`/app/documents/templates?projectId=${projectId}`} className={sheetActionClasses}>
                Browse templates
              </Link>
            }
          />
        </ul>
      </DialogShell>
      <div className="dashboard-card-body space-y-4">
        {loading ? (
          <p className="text-muted text-sm">Loading...</p>
        ) : loadError ? (
          <div className="flex flex-wrap items-center gap-3">
            <p className="text-amber-100 text-sm">{loadError}</p>
            <button
              type="button"
              onClick={() => void loadDocuments()}
              className="border border-card-border px-3 py-2 text-[10px] uppercase tracking-widest text-steel transition-colors hover:border-steel hover:bg-white/5 font-[family-name:var(--font-heading)]"
            >
              Try again
            </button>
          </div>
        ) : documents.length === 0 ? (
          <EmptyState
            title="No documents linked to this project yet."
            detail="Choose a production template to fill out and save here, or use New document above for an invoice or crew memo. Documents saved with this project selected stay together in this list."
            secondary={{ label: "Document templates", href: `/app/documents/templates?projectId=${projectId}` }}
          />
        ) : (
          <div className="space-y-2">
            {documents.map((doc) => (
              <div
                key={doc.id}
                className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 p-3 border border-card-border/50"
              >
                <div className="min-w-0">
                  <Link
                    href={`/app/documents/${doc.id}`}
                    className="text-sm text-white hover:text-steel"
                  >
                    {doc.template.slug?.startsWith("starter-") && typeof doc.formData?.documentTitle === "string" ? doc.formData.documentTitle || doc.template.name : doc.template.name}
                  </Link>
                  {doc.recipientName && (
                    <span className="text-muted text-xs ml-2">
                      {doc.recipientName}
                    </span>
                  )}
                  {doc.crewInvoice?.crewMember ? (
                    <span className="text-muted text-xs ml-2">
                      Crew invoice
                    </span>
                  ) : null}
                  <p className="text-muted text-[10px] mt-0.5">
                    {formatAdminDate(doc.createdAt)}
                    {doc.crewInvoice?.paymentMethod
                      ? ` / ${doc.crewInvoice.paymentMethod}`
                      : ""}
                  </p>
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  <span
                    className={`whitespace-nowrap text-[10px] px-2 py-0.5 rounded ${
                      doc.crewInvoice?.status === "PAID" ||
                      doc.status === "COMPLETED"
                        ? "bg-green-900/50 text-green-300"
                        : doc.crewInvoice?.status === "RETURNED" ||
                            doc.status === "VIEWED"
                          ? "bg-[#8a6228]/12 text-[#8a6228]"
                          : doc.status === "SENT"
                            ? "bg-[#2f6b7a]/12 text-[#2f6b7a]"
                            : "bg-zinc-700 text-zinc-300"
                    }`}
                  >
                    {statusLabel(doc)}
                  </span>
                  {canOpenPublicDocumentLink(doc) && (
                    <button
                      onClick={() => copyLink(doc)}
                      className="whitespace-nowrap text-[10px] text-muted hover:text-steel"
                    >
                      {copied === doc.token ? "Copied!" : "Copy Link"}
                    </button>
                  )}
                  {["DRAFT", "SENT"].includes(doc.status) && (
                    <button
                      onClick={() => cancelDocument(doc.id)}
                      className="whitespace-nowrap text-[10px] text-red-400/60 hover:text-red-400 transition-colors"
                    >
                      Remove
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
      {ConfirmDialogEl}
    </div>
  );
}
