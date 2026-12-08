"use client";
/* eslint-disable react-hooks/set-state-in-effect */

import { useState, useEffect, useCallback } from "react";
import Link from "next/link";
import { toast } from "sonner";
import { useConfirmDialog } from "@/components/admin/ConfirmDialog";
import { copyText } from "@/lib/clipboard";
import { canOpenPublicDocumentLink } from "@/lib/public-document-access";
import { documentShareResultMessage } from "@/lib/document-share";
import ExampleRecordTag from "@/components/admin/ExampleRecordTag";
import {
  ApiMessageError,
  readApiError,
  displayErrorMessage,
} from "@/lib/safe-error";
import type { InvoiceDisplayStatus } from "@/lib/invoice-display";
import { EmptyState } from "@/components/app/EmptyState";

interface DocTemplate {
  id: string;
  name: string;
  slug: string;
  category: string;
  requiresSignature: boolean;
  isExternal: boolean;
}

interface DocProject {
  id: string;
  title: string;
}

interface DocumentRow {
  id: string;
  formData?: { documentTitle?: unknown };
  token: string;
  status: string;
  invoiceDisplayStatus: InvoiceDisplayStatus | null;
  recipientName: string | null;
  recipientEmail: string | null;
  person: { id: string; displayName: string; primaryEmail: string | null } | null;
  lastEmailSentAt: string | null;
  lastEmailRecipient: string | null;
  lastEmailProviderId: string | null;
  lastEmailError: string | null;
  createdAt: string;
  completedAt: string | null;
  expiresAt: string | null;
  template: DocTemplate;
  project: DocProject | null;
}

interface Stats {
  total: number;
  awaiting: number;
  completedToday: number;
  overdue: number;
}

const STATUS_COLORS: Record<string, string> = {
  DRAFT: "bg-[#44434a] text-[#fffaf2]",
  SENT: "bg-[#8fa4d8] text-[#17213a]",
  VIEWED: "bg-[#b9916f] text-[#2f2922]",
  COMPLETED: "bg-[#2f6249] text-[#fffaf2]",
  EXPIRED: "bg-[#7e2f2f] text-[#fffaf2]",
  CANCELLED: "bg-[#5d5348] text-[#fffaf2]",
  INVOICE_SENT: "bg-[#8fa4d8] text-[#17213a]",
  INVOICE_VIEWED: "bg-[#b9916f] text-[#2f2922]",
  INVOICE_OVERDUE: "bg-[#7e2f2f] text-[#fffaf2]",
  INVOICE_PAID: "bg-[#2f6249] text-[#fffaf2]",
  INVOICE_CANCELLED: "bg-[#5d5348] text-[#fffaf2]",
};

const STATUS_FALLBACK_CLASS = "bg-[#44434a] text-[#fffaf2]";
const STATUS_BADGE_CLASS =
  "inline-flex min-w-[6rem] items-center justify-center rounded px-2.5 py-1 text-[11px] font-semibold uppercase leading-none tracking-[0.06em] shadow-[inset_0_0_0_1px_rgba(47,41,34,0.08)]";

const INVOICE_STATUS_LABELS: Record<InvoiceDisplayStatus, string> = {
  draft: "Draft",
  sent: "Sent",
  viewed: "Viewed",
  overdue: "Overdue",
  paid: "Paid",
  cancelled: "Cancelled",
  void: "Void",
};

function documentStatusLabel(doc: Pick<DocumentRow, "status" | "lastEmailSentAt" | "invoiceDisplayStatus">): string {
  if (doc.invoiceDisplayStatus) {
    return INVOICE_STATUS_LABELS[doc.invoiceDisplayStatus];
  }
  if (doc.status === "DRAFT") return "Created";
  if (doc.status === "SENT") return doc.lastEmailSentAt ? "Emailed" : "Ready";
  if (doc.status === "VIEWED") return "Viewed";
  if (doc.status === "COMPLETED") return "Completed";
  if (doc.status === "EXPIRED") return "Expired";
  if (doc.status === "CANCELLED") return "Cancelled";
  return doc.status;
}

function documentStatusColorKey(doc: Pick<DocumentRow, "status" | "invoiceDisplayStatus">): string {
  return doc.invoiceDisplayStatus
    ? `INVOICE_${doc.invoiceDisplayStatus.toUpperCase()}`
    : doc.status;
}

export default function DocumentDashboard() {
  const [documents, setDocuments] = useState<DocumentRow[]>([]);
  const [stats, setStats] = useState<Stats>({
    total: 0,
    awaiting: 0,
    completedToday: 0,
    overdue: 0,
  });
  const [statusFilter, setStatusFilter] = useState("");
  const [search, setSearch] = useState("");
  const [copied, setCopied] = useState<string | null>(null);
  const [sharing, setSharing] = useState<string | null>(null);
  // `error` is the failed LOAD only, rendered with a Retry beside the table.
  // Feedback for a row action goes to a toast instead: these buttons sit in a
  // table that runs well past the fold, and a message rendered up here is off
  // screen for every row but the first few.
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);
  const { confirm, ConfirmDialogEl } = useConfirmDialog();

  const fetchDocuments = useCallback(async () => {
    const params = new URLSearchParams();
    if (statusFilter) params.set("status", statusFilter);
    if (search) params.set("search", search);

    try {
      const res = await fetch(`/api/documents?${params.toString()}`);
      // A failed load must not read as "you have no documents". A session that
      // dies while this page is mounted returns 401 here; the rows went 4 -> 0
      // and the page rendered "No documents found. Create your first document."
      // with nothing to indicate anything had gone wrong.
      if (!res.ok) {
        throw new ApiMessageError(
          res.status === 401
            ? "Your session expired. Sign in again to see your documents."
            : await readApiError(res, "Documents could not be loaded. Try again."),
        );
      }
      const data = await res.json();
      setDocuments(data.documents || []);
      setStats(
        data.stats || { total: 0, awaiting: 0, completedToday: 0, overdue: 0 }
      );
      setLoadFailed(false);
    } catch (err) {
      setLoadFailed(true);
      setError(
        displayErrorMessage(err, "Documents could not be loaded. Try again."),
      );
    } finally {
      setLoading(false);
    }
  }, [statusFilter, search]);

  useEffect(() => {
    fetchDocuments();
  }, [fetchDocuments]);

  function publicPathForStatus(doc: DocumentRow) {
    // PE has no /doc/[token] route (donor-only); /d/[token] renders completed too.
    return `/d/${doc.token}`;
  }

  function canEmailPublicDocument(doc: DocumentRow) {
    return doc.template.isExternal && !["CANCELLED", "EXPIRED"].includes(doc.status);
  }

  async function copyLink(doc: DocumentRow) {
    if (!canOpenPublicDocumentLink(doc)) {
      toast.error("Email this document before copying its public link.");
      return;
    }
    if (!(await copyText(`${window.location.origin}${publicPathForStatus(doc)}`))) return;
    setCopied(doc.token);
    setTimeout(() => setCopied(null), 2000);
  }

  async function shareDocument(doc: DocumentRow) {
    if (!canEmailPublicDocument(doc)) {
      toast.error("This document is internal and cannot be shared publicly.");
      return;
    }
    // Reachable: canEmailPublicDocument asks whether the template is external
    // and live, not whether anyone is on the other end. A document with no
    // recipient still renders Mark Sent.
    if (!doc.recipientEmail) {
      toast.error("Add a recipient email before sharing this document.");
      return;
    }

    const completed = doc.status === "COMPLETED";
    const ok = await confirm({
      message: `Mark this ${completed ? "completed document" : "document"} as sent to ${doc.recipientEmail} and activate its signing link? Email delivery is parked, so you will need to send the link yourself.`,
    });
    if (!ok) return;

    setSharing(doc.id);
    try {
      const res = await fetch(`/api/documents/${doc.id}/share`, {
        method: "POST",
        credentials: "include",
      });
      if (!res.ok) {
        throw new ApiMessageError(
          await readApiError(res, "The document could not be shared. Try again."),
        );
      }
      const data = await res.json().catch(() => ({}));
      toast.success(documentShareResultMessage(data, doc.recipientEmail));
      fetchDocuments();
    } catch (err) {
      toast.error(
        displayErrorMessage(err, "The document could not be shared. Try again."),
      );
    } finally {
      setSharing(null);
    }
  }

  async function cancelDocument(id: string) {
    if (!await confirm({ message: "Remove this document from active work? If it was already emailed or linked to accounting, Production Engine will revoke it and keep the internal audit record.", destructive: true }))
      return;
    // There was no else here. A refused or failed delete returned the producer
    // to a table with the row still in it and nothing said, which reads as the
    // button being broken rather than the removal being declined.
    try {
      const res = await fetch(`/api/documents/${id}`, { method: "DELETE" });
      if (!res.ok) {
        throw new ApiMessageError(
          await readApiError(res, "The document could not be removed. Try again."),
        );
      }
      setDocuments((prev) => prev.filter((doc) => doc.id !== id));
      fetchDocuments();
    } catch (err) {
      toast.error(
        displayErrorMessage(err, "The document could not be removed. Try again."),
      );
    }
  }

  function MobileActions({ doc }: { doc: DocumentRow }) {
    const canEmail = canEmailPublicDocument(doc);
    const canCopy = canOpenPublicDocumentLink(doc);
    const canRemove = ["DRAFT", "SENT"].includes(doc.status);
    const completed = doc.status === "COMPLETED";

    return (
      <details className="sm:hidden">
        <summary className="cursor-pointer select-none text-xs uppercase tracking-wider text-steel hover:text-white">
          Actions
        </summary>
        <div className="mt-2 flex flex-wrap items-center justify-end gap-3">
          <Link
            href={`/app/documents/${doc.id}`}
            className="text-xs text-steel hover:text-white"
          >
            View
          </Link>
          {canEmail && (
            <button
              type="button"
              onClick={() => shareDocument(doc)}
              disabled={sharing === doc.id}
              className="text-xs text-steel hover:text-white disabled:opacity-60"
              title={completed ? "Email completed document copy" : "Email document link"}
            >
              {sharing === doc.id ? "Marking sent..." : "Mark Sent"}
            </button>
          )}
          {canCopy && (
            <button
              type="button"
              onClick={() => copyLink(doc)}
              className="text-xs text-muted hover:text-steel"
            >
              {copied === doc.token ? "Copied!" : "Copy Link"}
            </button>
          )}
          {canRemove && (
            <button
              onClick={() => cancelDocument(doc.id)}
              className="text-xs text-red-400 hover:text-red-300"
            >
              Remove
            </button>
          )}
        </div>
      </details>
    );
  }

  if (loading) {
    return (
      <div className="text-chrome text-sm py-12 text-center">
        Loading documents...
      </div>
    );
  }

  return (
    <div>
      {/* One line of state.
          This was four centred tiles with the count set as a 2xl numeral. On a
          real workspace three of them read 0, so the largest thing above the
          list was emptiness rendered as a focal point, three times over, and
          the one number a producer acts on sat in the last of four identical
          boxes with no more weight than the rest.

          A count means something once there is one, so it prints only when
          there is. The exception leads, because overdue paperwork is the only
          item here that changes what you do next. The route still counts all
          four over the whole filtered set; see documents-list-invoice-status. */}
      <p className="mb-5 text-sm leading-relaxed text-chrome">
        <span className="text-steel">
          {stats.total} document{stats.total === 1 ? "" : "s"}
        </span>
        {stats.overdue > 0 || stats.awaiting > 0 ? (
          <>
            {". "}
            {stats.overdue > 0 ? (
              <span className="text-red-300">{stats.overdue} overdue</span>
            ) : null}
            {stats.overdue > 0 && stats.awaiting > 0 ? ", " : null}
            {stats.awaiting > 0 ? `${stats.awaiting} awaiting return` : null}
            {"."}
          </>
        ) : (
          ". Nothing is overdue and nothing is waiting on anyone."
        )}
        {stats.completedToday > 0
          ? ` ${stats.completedToday} came back today.`
          : ""}
      </p>

      {/* Filter Bar */}
      <div className="flex flex-col sm:flex-row gap-3 mb-4">
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="bg-black border border-card-border rounded px-3 py-2 text-steel text-sm focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60 focus:border-steel"
        >
          <option value="">Active Documents</option>
          <option value="DRAFT">Draft</option>
          <option value="SENT">Ready</option>
          <option value="VIEWED">Viewed</option>
          <option value="COMPLETED">Completed</option>
          <option value="EXPIRED">Expired</option>
          <option value="CANCELLED">Removed</option>
        </select>
        <input aria-label="Search by name, template, or project..."
          type="text"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search by name, template, or project..."
          className="flex-1 bg-black border border-card-border rounded px-3 py-2 text-steel text-sm focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60 focus:border-steel"
        />
      </div>

      {/* Table */}
      {loadFailed ? (
        <div
          role="alert"
          className="bg-card border border-red-800 rounded-lg p-12 text-center"
        >
          <p className="text-red-300 text-sm">
            {error ?? "Documents could not be loaded."}
          </p>
          <p className="text-muted text-xs mt-2">
            This is a failed load, not an empty list. Your documents are still
            here.
          </p>
          <button
            type="button"
            onClick={() => fetchDocuments()}
            className="inline-block mt-3 text-steel text-sm hover:text-white"
          >
            Retry
          </button>
        </div>
      ) : documents.length === 0 ? (
        <div className="bg-card border border-card-border rounded-lg p-12">
          {statusFilter || search ? (
            <p className="text-chrome text-sm text-center">
              No documents match that filter.
            </p>
          ) : (
            <EmptyState
              title="No saved documents yet."
              detail="Create a document from a template. Once saved, your draft or completed document appears here."
              action={{
                label: "Create your first document",
                href: "/app/documents/templates",
              }}
            />
          )}
        </div>
      ) : (
        <div className="bg-card border border-card-border rounded-lg overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-card-border">
                  <th className="text-left px-4 py-3 text-chrome text-xs uppercase tracking-wider font-normal">
                    Document
                  </th>
                  <th className="text-left px-4 py-3 text-chrome text-xs uppercase tracking-wider font-normal">
                    Recipient
                  </th>
                  <th className="text-left px-4 py-3 text-chrome text-xs uppercase tracking-wider font-normal hidden md:table-cell">
                    Project
                  </th>
                  <th className="text-left px-4 py-3 text-chrome text-xs uppercase tracking-wider font-normal">
                    Status
                  </th>
                  <th className="text-left px-4 py-3 text-chrome text-xs uppercase tracking-wider font-normal hidden sm:table-cell">
                    Created
                  </th>
                  <th className="text-right px-4 py-3 text-chrome text-xs uppercase tracking-wider font-normal">
                    Actions
                  </th>
                </tr>
              </thead>
              <tbody>
                {documents.map((doc) => (
                  <tr
                    key={doc.id}
                    className="border-b border-card-border/50 hover:bg-card-border/10"
                  >
                    <td className="px-4 py-3 text-steel">
                      {doc.template.slug.startsWith("starter-") && typeof doc.formData?.documentTitle === "string"
                        ? doc.formData.documentTitle || doc.template.name
                        : doc.template.name}
                      {doc.template.slug.startsWith("starter-") && <p className="mt-1 text-xs text-muted">{doc.template.name}</p>}
                      <ExampleRecordTag recordId={doc.id} />
                    </td>
                    <td className="px-4 py-3 text-chrome">
                      <div>{doc.recipientName || doc.person?.displayName || (doc.template.slug.startsWith("starter-") ? "Workspace document" : "---")}</div>
                      {doc.person && (
                        <Link
                          href={`/app/people/${doc.person.id}/documents`}
                          className="mt-1 block text-[11px] text-muted hover:text-steel"
                        >
                          Contact file
                        </Link>
                      )}
                    </td>
                    <td className="px-4 py-3 text-chrome hidden md:table-cell">
                      {doc.project?.title || "---"}
                    </td>
                    <td className="px-4 py-3">
                      <span
                        className={`${STATUS_BADGE_CLASS} ${
                          STATUS_COLORS[documentStatusColorKey(doc)] || STATUS_FALLBACK_CLASS
                        }`}
                      >
                        {documentStatusLabel(doc)}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-chrome text-xs hidden sm:table-cell">
                      {new Date(doc.createdAt).toLocaleDateString()}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <MobileActions doc={doc} />
                      <div className="hidden sm:flex items-center justify-end gap-2">
                        <Link
                          href={`/app/documents/${doc.id}`}
                          className="text-xs text-steel hover:text-white"
                        >
                          View
                        </Link>
                        {canEmailPublicDocument(doc) && (
                          <button
                            type="button"
                            onClick={() => shareDocument(doc)}
                            disabled={sharing === doc.id}
                            className="text-xs text-steel hover:text-white"
                            title={
                              doc.status === "COMPLETED"
                                ? "Email completed document copy"
                                : "Email document link"
                            }
                          >
                            {sharing === doc.id ? "Marking sent..." : "Mark Sent"}
                          </button>
                        )}
                        {canOpenPublicDocumentLink(doc) && (
                            <button
                              type="button"
                              onClick={() => copyLink(doc)}
                              className="text-xs text-muted hover:text-steel"
                            >
                              {copied === doc.token ? "Copied!" : "Copy Link"}
                            </button>
                          )}
                        {["DRAFT", "SENT"].includes(doc.status) && (
                          <button
                            onClick={() => cancelDocument(doc.id)}
                            className="text-xs text-red-400 hover:text-red-300"
                          >
                            Remove
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
      {ConfirmDialogEl}
    </div>
  );
}
