"use client";

import { useState, useEffect, useCallback } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { toast } from "sonner";
import { useConfirmDialog } from "@/components/admin/ConfirmDialog";
import { LoadFailureNotice } from "@/components/app/LoadFailureNotice";
import { copyText } from "@/lib/clipboard";
import { loadFailureMessage } from "@/lib/failure-honesty";
import type { FieldSchema } from "@/lib/document-types";
import { isDocumentFieldVisible } from "@/lib/document-field-visibility";
import { canOpenPublicDocumentLink } from "@/lib/public-document-access";
import { documentShareResultMessage } from "@/lib/document-share";
import ProjectPersonSearchField from "@/components/admin/production/ProjectPersonSearchField";
import { AdminPaperHeader } from "@/components/admin/AdminPaper";
import { coerceLineItemRows } from "@/lib/document-types";
import { formatDollars } from "@/lib/money";
import ClientInvoiceLifecyclePanel, {
  type InvoiceLedgerStatus,
} from "./ClientInvoiceLifecyclePanel";
import {
  ApiMessageError,
  readApiError,
  displayErrorMessage,
} from "@/lib/safe-error";

interface Signature {
  id: string;
  signerName: string;
  signerIP: string;
  userAgent: string;
  /** The column is agreedAt: the moment the signer accepted, not a send time. */
  agreedAt: string;
}

interface CrewInvoice {
  id: string;
  status: string;
  paymentMethod: string | null;
  paidAt: string | null;
  paidNote: string | null;
  qbBillId: string | null;
  qbBillSyncStatus: string | null;
  qbLastSyncedAt: string | null;
  qbSyncError: string | null;
  crewMember: {
    id: string;
    name: string;
    email: string | null;
    phone: string | null;
    role: string | null;
  };
}

interface Template {
  id: string;
  name: string;
  slug: string;
  category: string;
  description: string;
  requiresSignature: boolean;
  isExternal: boolean;
  fieldSchema: FieldSchema;
}

interface Project {
  id: string;
  title: string;
}

interface DocumentData {
  id: string;
  token: string;
  status: string;
  formData: Record<string, unknown>;
  recipientName: string | null;
  recipientEmail: string | null;
  lastEmailSentAt: string | null;
  lastEmailRecipient: string | null;
  lastEmailProviderId: string | null;
  lastEmailError: string | null;
  qbInvoiceId: string | null;
  qbInvoiceSyncStatus: string | null;
  qbInvoiceLastSyncedAt: string | null;
  qbInvoiceSyncError: string | null;
  createdAt: string;
  completedAt: string | null;
  expiresAt: string | null;
  template: Template;
  project: Project | null;
  signature: Signature | null;
  crewInvoice: CrewInvoice | null;
  invoiceLedgerStatus?: InvoiceLedgerStatus;
}

/**
 * A yyyy-mm-dd form value is a calendar date, not an instant. `new Date()`
 * reads it as UTC midnight, which prints the day before across the Americas,
 * so a Texas producer saw a due date one day early on every invoice.
 */
function formatCalendarDate(value: string): string | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value.trim());
  if (!match) return null;
  const [, year, month, day] = match;
  const date = new Date(Number(year), Number(month) - 1, Number(day));
  if (Number.isNaN(date.valueOf())) return null;
  return date.toLocaleDateString(undefined, {
    month: "long",
    day: "numeric",
    year: "numeric",
  });
}

/**
 * What has happened to this document, as a sentence.
 *
 * This used to be a coloured chip reading SENT, and a chip cannot distinguish
 * the two states a producer actually needs to tell apart: a link that is live
 * because they marked it sent by hand, and one the recipient was emailed. Both
 * were blue and said the same word.
 */
function documentStateSentence(
  document: Pick<DocumentData, "status" | "lastEmailSentAt" | "completedAt">,
): string {
  const on = (iso: string | null) =>
    iso ? new Date(iso).toLocaleDateString(undefined, { month: "short", day: "numeric" }) : null;
  if (document.status === "DRAFT") return "Not sent yet";
  if (document.status === "SENT") {
    const emailed = on(document.lastEmailSentAt);
    return emailed ? `Emailed ${emailed}` : "Link live, not emailed";
  }
  if (document.status === "VIEWED") return "Opened by the recipient";
  if (document.status === "COMPLETED") {
    const done = on(document.completedAt);
    return done ? `Completed ${done}` : "Completed";
  }
  if (document.status === "EXPIRED") return "Expired";
  if (document.status === "CANCELLED") return "Cancelled";
  return document.status;
}

function invoiceStatusLabel(
  invoiceStatus: string,
  documentStatus: string,
  lastEmailSentAt?: string | null,
): string {
  if (invoiceStatus === "SENT") {
    if (documentStatus === "DRAFT") return "Created";
    if (documentStatus === "SENT") return lastEmailSentAt ? "Emailed" : "Ready";
    if (documentStatus === "VIEWED") return "Viewed";
    return "Awaiting Return";
  }
  if (invoiceStatus === "RETURNED") return "Returned";
  if (invoiceStatus === "PAID") return "Paid";
  return invoiceStatus;
}

/**
 * One operational fact, its state, and the action that changes it.
 *
 * Module scope, not a closure inside the page: React treats a component
 * created during render as a new type on every render and throws away the
 * subtree, and `react-hooks/static-components` fails the build over it.
 */
function RecordRow({
  label,
  children,
  action,
}: {
  label: string;
  children: React.ReactNode;
  action?: React.ReactNode;
}) {
  return (
    <div className="flex flex-col gap-2 border-b border-card-border/60 px-4 py-3 last:border-b-0 sm:flex-row sm:items-baseline sm:gap-4">
      <p className="font-[family-name:var(--font-heading)] text-[10px] uppercase tracking-widest text-muted sm:w-28 sm:shrink-0">
        {label}
      </p>
      <div className="min-w-0 flex-1 text-sm text-chrome">{children}</div>
      {action ? <div className="shrink-0">{action}</div> : null}
    </div>
  );
}

export default function DocumentDetail({ id }: { id: string }) {
  const router = useRouter();
  const [doc, setDoc] = useState<DocumentData | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [sharing, setSharing] = useState(false);
  const [shareMessage, setShareMessage] = useState<string | null>(null);
  const [shareError, setShareError] = useState<string | null>(null);
  const [syncingQb, setSyncingQb] = useState(false);
  const [qbMessage, setQbMessage] = useState<string | null>(null);
  const [qbError, setQbError] = useState<string | null>(null);
  const [markingPaid, setMarkingPaid] = useState(false);
  const [isEditing, setIsEditing] = useState(false);
  const [editFormData, setEditFormData] = useState<Record<string, unknown>>({});
  const [editRecipientName, setEditRecipientName] = useState("");
  const [editRecipientEmail, setEditRecipientEmail] = useState("");
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const { confirm, ConfirmDialogEl } = useConfirmDialog();

  // The old catch turned off the spinner and did nothing else, so a 500 landed
  // on "Document not found." and a producer read a failed request as a deleted
  // contract. A real 404 keeps that copy; everything else says it failed.
  const loadDocument = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const res = await fetch(`/api/documents/${id}`);
      if (res.status === 404) {
        setDoc(null);
        return;
      }
      if (!res.ok) {
        throw new ApiMessageError(
          await readApiError(res, "This document could not be loaded."),
        );
      }
      setDoc(await res.json());
    } catch (error) {
      setLoadError(loadFailureMessage(error, "this document"));
    } finally {
      setLoading(false);
    }
  }, [id]);

  // Deferred one microtask, not called straight from the effect body.
  // react-hooks/set-state-in-effect resolves a zero-dependency useCallback and
  // inlines it, so a plain `void loadDocument()` reads as a synchronous setState
  // inside the effect and fails `npm run lint`. Handing loadDocument to a promise
  // callback is the shape the rule sanctions, and the mount render finishes
  // before any of this state lands.
  useEffect(() => {
    void Promise.resolve().then(loadDocument);
  }, [loadDocument]);

  // There was no status check here at all, so a non-ok response handed the
  // parsed ERROR BODY to setDoc and the detail view repainted itself from
  // whatever that payload contained: a 500 read as a corrupted document.
  //
  // Every caller runs this AFTER a write that already returned ok, so a failure
  // here undoes nothing. The write landed and the view is stale, which is the
  // distinction the copy has to carry. Class 2, reported here rather than
  // thrown, because each caller awaits this inside the try around its own write
  // and its catch would blame the write the producer just made succeed.
  const refreshDocument = useCallback(async () => {
    const staleAfterWrite =
      "Your change was saved. The document on screen could not be reloaded, so it may be out of date. Reload the page.";
    try {
      const res = await fetch(`/api/documents/${id}`);
      if (!res.ok) {
        toast.error(staleAfterWrite);
        return;
      }
      // Only replace the last good document once the response is known good.
      setDoc(await res.json());
    } catch (err) {
      toast.error(displayErrorMessage(err, staleAfterWrite));
    }
  }, [id]);

  // PE has no /doc/[token] route (donor-only). /d/[token] already renders the
  // completed state, so every status shares the same public path.
  function publicPathForStatus(document: DocumentData) {
    return `/d/${document.token}`;
  }

  function canEmailPublicDocument(document: DocumentData) {
    return document.template.isExternal && !["CANCELLED", "EXPIRED"].includes(document.status);
  }

  async function copyLink() {
    if (!doc) return;
    if (!(await copyText(`${window.location.origin}${publicPathForStatus(doc)}`))) return;
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }

  async function shareDocument() {
    if (!doc) return;
    setShareMessage(null);
    setShareError(null);
    if (!doc.recipientEmail) {
      setShareError("Add a recipient email before sharing this document.");
      return;
    }

    const ok = await confirm({
      message: `Mark this document as sent to ${doc.recipientEmail} and activate its signing link? Email delivery is parked, so you will need to send the link yourself.`,
    });
    if (!ok) return;

    setSharing(true);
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
      setShareMessage(documentShareResultMessage(data, doc.recipientEmail));
      await refreshDocument();
    } catch (err) {
      setShareError(
        displayErrorMessage(err, "The document could not be shared. Try again."),
      );
    } finally {
      setSharing(false);
    }
  }

  async function syncCrewInvoiceToQuickBooks() {
    if (!doc?.crewInvoice) return;
    setQbMessage(null);
    setQbError(null);
    const ok = await confirm({
      message:
        "Mirror this crew invoice to QuickBooks as a vendor bill? This does not issue payment.",
    });
    if (!ok) return;

    setSyncingQb(true);
    try {
      const res = await fetch("/api/admin/quickbooks/sync", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ entityType: "crew_bill", entityId: doc.crewInvoice.id }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || data.error) {
        // data.error is authored by our sync route and safe to display even
        // on a 200; anything else falls back below via displayErrorMessage.
        throw new ApiMessageError(
          typeof data.error === "string" && data.error.trim()
            ? data.error
            : "The QuickBooks sync did not complete. Try again.",
        );
      }
      setQbMessage(data.qbBillId ? `QuickBooks bill ${data.qbBillId} is linked.` : "QuickBooks sync completed.");
      await refreshDocument();
    } catch (err) {
      setQbError(
        displayErrorMessage(err, "The QuickBooks sync did not complete. Try again."),
      );
    } finally {
      setSyncingQb(false);
    }
  }

  async function syncClientInvoiceDocumentToQuickBooks() {
    if (!doc || doc.template.slug !== "client-invoice") return;
    setQbMessage(null);
    setQbError(null);
    const ok = await confirm({
      message:
        "Mirror this client invoice document to QuickBooks as a customer invoice? This creates the accounting invoice but does not email it from QuickBooks.",
    });
    if (!ok) return;

    setSyncingQb(true);
    try {
      const res = await fetch("/api/admin/quickbooks/sync", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ entityType: "client_invoice_document", entityId: doc.id }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || data.error) {
        throw new ApiMessageError(
          typeof data.error === "string" && data.error.trim()
            ? data.error
            : "The QuickBooks sync did not complete. Try again.",
        );
      }
      setQbMessage(
        data.qbInvoiceId
          ? `QuickBooks invoice ${data.qbInvoiceId} is linked.`
          : "QuickBooks sync completed.",
      );
      await refreshDocument();
    } catch (err) {
      setQbError(
        displayErrorMessage(err, "The QuickBooks sync did not complete. Try again."),
      );
    } finally {
      setSyncingQb(false);
    }
  }

  async function handleMarkPaid() {
    if (!doc?.crewInvoice) return;
    const note = prompt("Payment note (optional):");
    setMarkingPaid(true);
    try {
      const res = await fetch(`/api/crew-invoices/${doc.crewInvoice.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: "PAID", paidNote: note || null }),
      });
      if (!res.ok) {
        throw new ApiMessageError(
          await readApiError(res, "Could not mark this invoice paid. Try again."),
        );
      }
      await refreshDocument();
    } catch (err) {
      // The row stays on RETURNED either way, so silence here told a producer
      // their payment record landed when it did not.
      toast.error(
        displayErrorMessage(err, "Could not mark this invoice paid. Try again."),
      );
    } finally {
      setMarkingPaid(false);
    }
  }

  const startEditing = useCallback(() => {
    if (!doc) return;
    setEditFormData({ ...doc.formData });
    setEditRecipientName(doc.recipientName || "");
    setEditRecipientEmail(doc.recipientEmail || "");
    setIsEditing(true);
  }, [doc]);

  const cancelEditing = useCallback(() => {
    setIsEditing(false);
  }, []);

  const handleSaveEdit = useCallback(async () => {
    if (!doc) return;
    setSaving(true);
    try {
      const res = await fetch(`/api/documents/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          formData: editFormData,
          recipientName: editRecipientName || null,
          recipientEmail: editRecipientEmail || null,
        }),
      });
      if (!res.ok) {
        throw new ApiMessageError(
          await readApiError(res, "Could not save this document. Try again."),
        );
      }
      const updated = await res.json();
      setDoc({ ...doc, ...updated });
      setIsEditing(false);
    } catch (err) {
      toast.error(
        displayErrorMessage(err, "Could not save this document. Try again."),
      );
    } finally {
      setSaving(false);
    }
  }, [id, doc, editFormData, editRecipientName, editRecipientEmail]);

  const handleDeleteDocument = useCallback(async () => {
    if (!doc) return;
    if (!await confirm({ message: "Remove this document from active work? If it was already emailed or linked to accounting, Production Engine will revoke it and keep the internal audit record.", destructive: true })) return;
    setDeleting(true);
    try {
      const res = await fetch(`/api/documents/${id}`, { method: "DELETE" });
      if (!res.ok) {
        throw new ApiMessageError(
          await readApiError(res, "Could not remove this document. Try again."),
        );
      }
      router.push("/app/documents");
    } catch (err) {
      toast.error(
        displayErrorMessage(err, "Could not remove this document. Try again."),
      );
    } finally {
      setDeleting(false);
    }
  }, [id, doc, router, confirm]);

  /**
   * Read-only twin of LineItemsField. The editor renders rows; this renders
   * the same rows as a table with a total, so the producer can read what they
   * are billing without opening edit mode.
   */
  function LineItemsReadOnly({
    value,
    showTotal = true,
  }: {
    value: unknown;
    /** Off when the sheet already carries a heavier total directly beneath. */
    showTotal?: boolean;
  }) {
    const rows = coerceLineItemRows(value);
    if (rows.length === 0) return <p className="text-[13px] text-steel sm:text-sm">---</p>;
    const total = rows.reduce(
      (sum, row) => sum + (Number.isFinite(row.amount) ? row.amount : 0),
      0,
    );
    return (
      <>
        {/*
          A phone gets a list, not a table. Four money columns on a 375px screen
          either clip the amount or hide it behind a sideways scroll, which is
          the one number on the row a producer is reading for. Stacked, the
          description gets the full width and the arithmetic sits under it.
        */}
        <ul className="sm:hidden">
          {rows.map((row, index) => (
            <li
              key={index}
              className="border-t border-card-border py-2.5 first:border-t-0 first:pt-0"
            >
              <p className="text-[13px] leading-snug text-steel">
                {row.description || "---"}
              </p>
              <p className="mt-1 flex items-baseline justify-between gap-3 text-[12px] text-muted">
                <span className="tabular-nums">
                  {row.qty} × {formatDollars(row.unitPrice)}
                </span>
                <span className="tabular-nums text-steel">{formatDollars(row.amount)}</span>
              </p>
            </li>
          ))}
          {showTotal && (
            <li className="flex items-baseline justify-between gap-3 border-t border-card-border pt-2.5">
              <span className="text-[10px] uppercase tracking-wider text-chrome">Total</span>
              <span className="text-[13px] tabular-nums text-steel">{formatDollars(total)}</span>
            </li>
          )}
        </ul>

        <div className="hidden overflow-x-auto sm:block">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-chrome text-xs uppercase tracking-wider">
                <th className="py-1 pr-3 text-left font-normal">Description</th>
                <th className="py-1 px-3 text-right font-normal">Qty</th>
                <th className="py-1 px-3 text-right font-normal">Rate</th>
                <th className="py-1 pl-3 text-right font-normal">Amount</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row, index) => (
                <tr key={index} className="border-t border-card-border">
                  <td className="py-1.5 pr-3 text-steel">{row.description || "---"}</td>
                  <td className="py-1.5 px-3 text-right text-steel tabular-nums">{row.qty}</td>
                  <td className="py-1.5 px-3 text-right text-steel tabular-nums">
                    {formatDollars(row.unitPrice)}
                  </td>
                  <td className="py-1.5 pl-3 text-right text-steel tabular-nums">
                    {formatDollars(row.amount)}
                  </td>
                </tr>
              ))}
            </tbody>
            <tfoot hidden={!showTotal}>
              <tr className="border-t border-card-border">
                <td className="py-1.5 pr-3 text-chrome text-xs uppercase tracking-wider" colSpan={3}>
                  Total
                </td>
                <td className="py-1.5 pl-3 text-right text-steel tabular-nums">
                  {formatDollars(total)}
                </td>
              </tr>
            </tfoot>
          </table>
        </div>
      </>
    );
  }

  function formatFieldValue(value: unknown): string {
    if (value === null || value === undefined || value === "") return "---";
    if (typeof value === "boolean") return value ? "Yes" : "No";
    if (Array.isArray(value)) return value.join(", ");
    if (typeof value === "string") {
      const calendarDate = formatCalendarDate(value);
      if (calendarDate) return calendarDate;
      // Try parsing as address JSON
      try {
        const parsed = JSON.parse(value);
        if (parsed.street && parsed.city) {
          return `${parsed.street}, ${parsed.city}, ${parsed.state} ${parsed.zip}`;
        }
      } catch {
        // not JSON
      }
      // Check for date range
      if (value.includes("|")) {
        const [start, end] = value.split("|");
        if (start && end) return `${start} to ${end}`;
      }
    }
    return String(value);
  }

  if (loading) {
    return (
      <div className="p-4 sm:p-6 lg:p-8">
        <div className="mx-auto max-w-7xl text-chrome text-sm py-12 text-center">
          Loading document...
        </div>
      </div>
    );
  }

  if (loadError) {
    return (
      <div className="p-4 sm:p-6 lg:p-8">
        <div className="mx-auto max-w-7xl py-12">
          <LoadFailureNotice
            what="this document"
            detail={loadError}
            onRetry={() => void loadDocument()}
          />
          <Link
            href="/app/documents"
            className="text-steel text-sm hover:text-white mt-3 inline-block"
          >
            Back to Documents
          </Link>
        </div>
      </div>
    );
  }

  if (!doc) {
    return (
      <div className="p-4 sm:p-6 lg:p-8">
        <div className="mx-auto max-w-7xl text-center py-12">
          <p className="text-chrome text-sm">Document not found.</p>
          <Link
            href="/app/documents"
            className="text-steel text-sm hover:text-white mt-2 inline-block"
          >
            Back to Documents
          </Link>
        </div>
      </div>
    );
  }

  // `DocumentTemplate.fieldSchema` is an untyped Json column, so a row can hold
  // any shape at all and the type here is a promise, not a guarantee. Indexing
  // straight into `.sections` took the whole page down to the error boundary
  // for one malformed template. The public signing page already reads it this
  // way; the internal pages were the ones left bare.
  const templateSections = Array.isArray(doc.template.fieldSchema?.sections)
    ? doc.template.fieldSchema.sections
    : [];

  const isClientInvoiceDocument = doc.template.slug === "client-invoice";
  const hasLinkedClientQbInvoice = Boolean(
    doc.qbInvoiceId && doc.qbInvoiceId !== "__syncing__",
  );
  const qboLockedClientInvoice = isClientInvoiceDocument && hasLinkedClientQbInvoice;

  // The document's own name: its identifier when it has one, otherwise what
  // kind of document it is. Never the person. A location release titled
  // "Casey Park" reads as a contact record, and the party belongs on the line
  // that says who it was prepared for.
  const invoiceNumber =
    typeof doc.formData.invoiceNumber === "string" ? doc.formData.invoiceNumber : null;
  const headline = invoiceNumber || doc.template.name;

  // The invoice's own money, in the order the creator computes it. Falls back
  // to the line rows so a hand-edited document still shows a figure.
  const invoiceAmount = isClientInvoiceDocument
    ? (() => {
        const declared = [doc.formData.totalDue, doc.formData.subtotal].find(
          (candidate) => typeof candidate === "number" && Number.isFinite(candidate),
        );
        if (typeof declared === "number") return declared;
        const rows = coerceLineItemRows(doc.formData.lineItems);
        if (rows.length === 0) return null;
        return rows.reduce((sum, row) => sum + (Number.isFinite(row.amount) ? row.amount : 0), 0);
      })()
    : null;

  // Shown in the sheet's header band, so the body must not print them again:
  // "INVOICE NUMBER / INV-2026-001" directly under a title reading INV-2026-001
  // is the page telling the reader something they have already read.
  const invoiceDueDate =
    isClientInvoiceDocument && typeof doc.formData.dueDate === "string"
      ? formatCalendarDate(doc.formData.dueDate)
      : null;
  const fieldsShownInHeader = new Set(
    isClientInvoiceDocument && !isEditing
      ? [invoiceNumber ? "invoiceNumber" : "", invoiceDueDate ? "dueDate" : ""].filter(Boolean)
      : [],
  );

  const linkLive = canOpenPublicDocumentLink(doc);
  // An invoice is not signed, it is paid. Labelling its one prominent button
  // "Copy signing link" told a producer the client had to sign to settle it.
  const shareLinkLabel = doc.template.requiresSignature
    ? "Copy signing link"
    : "Copy client link";
  const primaryLabel =
    doc.status === "COMPLETED"
      ? linkLive
        ? "View completed record ↗"
        : null
      : linkLive
        ? copied
          ? "Copied"
          : shareLinkLabel
        : canEmailPublicDocument(doc)
          ? sharing
            ? "Marking sent…"
            : "Mark sent"
          : null;

  // Every control on this page is one of the two the workspace already uses:
  // the dark primary from the Projects header, and the bordered pill from its
  // status filters. Inventing a third weight here is what made the document
  // pages read as a different product than the list that links to them.
  const primaryAction =
    "rounded bg-steel px-3 py-1.5 font-[family-name:var(--font-heading)] text-[10px] uppercase tracking-widest transition-colors";
  const pill =
    "rounded-sm border border-card-border px-2.5 py-1 font-[family-name:var(--font-heading)] text-[10px] uppercase tracking-widest text-muted transition-colors hover:text-steel disabled:opacity-50";
  const colLabel =
    "font-[family-name:var(--font-heading)] text-[10px] uppercase tracking-widest text-muted";
  // Where you came from. Sentence case and no border, so a trail back to the
  // list never competes with a button that emails a client.
  const crumb =
    "decoration-card-border underline-offset-4 transition-colors hover:text-steel hover:underline";

  const created = new Date(doc.createdAt);
  // A ruled blank says "this is still waiting for a name". Printing one under a
  // document that is already completed says the opposite of the truth, and the
  // seeded example is exactly that case: COMPLETED, with no signature row.
  const signatureExpected =
    doc.template.requiresSignature &&
    !doc.signature &&
    !["COMPLETED", "CANCELLED", "EXPIRED"].includes(doc.status);

  /**
   * The sections that actually have something to show, resolved once so the
   * article can tell a one-section document from a many-section one.
   *
   * A section title is navigation: it earns a row of its own when there is
   * another section to tell it apart from. A location release has one, and the
   * band reading RELEASE was a full-width row carrying a single word directly
   * above the two facts it introduced.
   */
  const renderedSections = templateSections.flatMap((section, sectionIdx) => {
    const visibleData = isEditing ? editFormData : doc.formData;
    const fields = isEditing
      ? section.fields.filter((field) => isDocumentFieldVisible(field, visibleData))
      : section.fields.filter(
          (f) =>
            isDocumentFieldVisible(f, visibleData) &&
            doc.formData[f.name] !== undefined &&
            doc.formData[f.name] !== null &&
            doc.formData[f.name] !== "" &&
            !fieldsShownInHeader.has(f.name),
        );
    return fields.length === 0
      ? []
      : [{ key: sectionIdx, title: section.title, sectionFields: fields }];
  });

  /**
   * Whether the workspace has anything to say about this document beyond the
   * fact that it exists. An invoice has billing state and a QuickBooks mirror,
   * a crew bill has a payee and a status. A location release has neither, and
   * boxing its one line of metadata gave a second bordered panel the same
   * weight as the document itself.
   */
  const hasWorkspaceRows = isClientInvoiceDocument || Boolean(doc.crewInvoice);

  const removeRecordControl = ["DRAFT", "SENT"].includes(doc.status) ? (
    <button
      type="button"
      onClick={handleDeleteDocument}
      disabled={deleting}
      className={`${pill} text-red-400 hover:text-red-400`}
    >
      {deleting ? "Removing…" : "Remove"}
    </button>
  ) : undefined;

  const recordFacts = (
    <>
      Created {created.toLocaleString()}
      {doc.completedAt
        ? ` · completed ${new Date(doc.completedAt).toLocaleString()}`
        : ""}
      {doc.expiresAt ? ` · expires ${new Date(doc.expiresAt).toLocaleString()}` : ""}
      {doc.template.isExternal && (
        <span
          className={`mt-1 block ${doc.lastEmailError ? "text-red-400" : "text-muted"}`}
        >
          {doc.lastEmailSentAt
            ? `Accepted by email provider ${new Date(doc.lastEmailSentAt).toLocaleString()}${
                doc.lastEmailRecipient ? `, to ${doc.lastEmailRecipient}` : ""
              }.`
            : doc.lastEmailError
              ? doc.lastEmailError
              : "No email receipt recorded."}
        </span>
      )}
      <span className="mt-1 block font-mono text-[10px] break-all text-muted/60">
        {doc.id}
      </span>
    </>
  );

  const summaryLine = [
    invoiceNumber ? doc.template.name : null,
    doc.recipientName ? `Prepared for ${doc.recipientName}` : null,
    doc.recipientEmail,
  ]
    .filter(Boolean)
    .join(" · ");

  return (
    <>
      <AdminPaperHeader
        title={headline}
        meta={documentStateSentence(doc)}
        summary={summaryLine || undefined}
        action={
          primaryLabel && !isEditing ? (
            doc.status === "COMPLETED" && linkLive ? (
              <Link href={publicPathForStatus(doc)} className={primaryAction}>
                {primaryLabel}
              </Link>
            ) : (
              <button
                type="button"
                onClick={linkLive ? copyLink : shareDocument}
                disabled={sharing}
                className={`${primaryAction} disabled:opacity-50`}
              >
                {primaryLabel}
              </button>
            )
          ) : undefined
        }
      />

      {/*
        Two rows' worth of controls on one line, told apart by weight.
        Everything here used to be an identical bordered pill, so getting back
        to the list looked exactly as consequential as emailing a client. Where
        you came from is a trail of plain links; what you can do to this
        document keeps the pill.
      */}
      {!isEditing && (
        <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2">
          <nav
            aria-label="Breadcrumb"
            className="flex min-w-0 flex-wrap items-center gap-2 text-[13px] text-muted"
          >
            <Link href="/app/documents" className={crumb}>
              All documents
            </Link>
            {doc.project ? (
              <>
                <span aria-hidden="true" className="text-muted/50">
                  /
                </span>
                <Link
                  href={`/app/production/projects/${doc.project.id}`}
                  className={`${crumb} truncate`}
                >
                  {doc.project.title}
                </Link>
              </>
            ) : null}
          </nav>

          <div className="flex flex-wrap items-center gap-1.5">
            {linkLive && doc.status !== "COMPLETED" && (
              <Link
                href={publicPathForStatus(doc)}
                className={pill}
                title="Public URL: works on any device, no login required"
              >
                Open link ↗
              </Link>
            )}
            {doc.status === "COMPLETED" && linkLive && (
              <button type="button" onClick={copyLink} className={pill}>
                {copied ? "Copied" : "Copy record link"}
              </button>
            )}
            {["DRAFT", "SENT"].includes(doc.status) && !qboLockedClientInvoice && (
              <button type="button" onClick={startEditing} className={pill}>
                Edit
              </button>
            )}
            {linkLive && canEmailPublicDocument(doc) && doc.status !== "DRAFT" && (
              <button
                type="button"
                onClick={shareDocument}
                disabled={sharing}
                className={pill}
              >
                {sharing ? "Marking sent…" : "Mark sent again"}
              </button>
            )}
          </div>
        </div>
      )}

      {/*
        What KIND of document this is, which is not part of the document. It
        held the first band inside the card, so an invoice opened on the line
        "Project invoice issued to the client." instead of on who owes what.
        Demoted to a note above the paper. The public page keeps it prominent,
        correctly: a recipient outside the workspace has no other context.
      */}
      {!isEditing && doc.template.description ? (
        <p className="border-l-2 border-card-border py-0.5 pl-3 text-[13px] leading-relaxed text-muted">
          {doc.template.description}
        </p>
      ) : null}

      {(shareMessage || shareError) && (
        <p
          className={`border-l-2 py-1.5 pl-3 text-sm ${
            shareError ? "border-red-400 text-red-400" : "border-steel text-chrome"
          }`}
        >
          {shareError || shareMessage}
        </p>
      )}

      {/* The document itself, on the same card the rest of the workspace uses. */}
      <article className="border border-card-border">
        {isClientInvoiceDocument && !isEditing && (
          <div className="flex flex-wrap items-start justify-between gap-x-8 gap-y-4 border-b border-card-border px-4 py-4">
            <div className="min-w-0">
              <p className={colLabel}>Billed to</p>
              <p className="mt-1.5 text-sm text-steel">{doc.recipientName || "---"}</p>
              {doc.recipientEmail ? (
                <p className="text-sm text-chrome">{doc.recipientEmail}</p>
              ) : null}
            </div>
            {invoiceAmount !== null && (
              <div className="text-left sm:text-right">
                <p className={colLabel}>Amount due</p>
                <p className="mt-1 font-[family-name:var(--font-heading)] text-2xl tabular-nums text-steel">
                  {formatDollars(invoiceAmount)}
                </p>
                {invoiceDueDate ? (
                  <p className="mt-0.5 text-[11px] text-muted">Due {invoiceDueDate}</p>
                ) : null}
              </div>
            )}
          </div>
        )}

        {isEditing && (
          <div className="border-b border-card-border px-4 py-4">
            <p className={colLabel}>Recipient</p>
            <div className="mt-3 grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label
                  htmlFor="document-detail-name"
                  className="mb-1 block text-[10px] uppercase tracking-widest text-muted"
                >
                  Name
                </label>
                <input
                  id="document-detail-name"
                  type="text"
                  value={editRecipientName}
                  onChange={(e) => setEditRecipientName(e.target.value)}
                  className="w-full border border-card-border px-3 py-2 text-sm text-steel focus:border-steel focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60"
                />
              </div>
              <div>
                <label
                  htmlFor="document-detail-email"
                  className="mb-1 block text-[10px] uppercase tracking-widest text-muted"
                >
                  Email
                </label>
                <input
                  id="document-detail-email"
                  type="email"
                  value={editRecipientEmail}
                  onChange={(e) => setEditRecipientEmail(e.target.value)}
                  className="w-full border border-card-border px-3 py-2 text-sm text-steel focus:border-steel focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60"
                />
              </div>
            </div>
          </div>
        )}

        {renderedSections.map(({ key, title, sectionFields }) => {
          return (
            <section key={key} className="border-b border-card-border last:border-b-0">
              {renderedSections.length > 1 && (
                <h2 className={`${colLabel} border-b border-card-border/60 px-4 py-2.5`}>
                  {title}
                </h2>
              )}
              <dl
                className={
                  isEditing ? undefined : "grid gap-x-10 gap-y-5 px-4 py-4 sm:grid-cols-2"
                }
              >
                {sectionFields.map((field) => (
                  <div
                    key={field.name}
                    className={
                      isEditing
                        ? field.type === "lineItems"
                          ? "border-b border-card-border/50 px-4 py-3 last:border-b-0"
                          : "flex flex-col gap-1 border-b border-card-border/50 px-4 py-2.5 last:border-b-0 sm:flex-row sm:items-baseline sm:gap-4"
                        : field.type === "lineItems"
                          ? "min-w-0 sm:col-span-2"
                          : "min-w-0"
                    }
                  >
                    <dt
                      className={`${colLabel} ${
                        isEditing && field.type !== "lineItems"
                          ? "sm:w-32 sm:shrink-0"
                          : "mb-1.5 block"
                      }`}
                    >
                      {field.label}
                    </dt>
                    <dd className={isEditing ? "min-w-0 flex-1" : "min-w-0"}>
                      {isEditing ? (
                        field.personSearchable && field.type === "text" ? (
                          <ProjectPersonSearchField
                            id={`doc-edit-${field.name}`}
                            label=""
                            labelClassName="sr-only"
                            value={String(editFormData[field.name] ?? "")}
                            onChange={(v) =>
                              setEditFormData((prev) => ({ ...prev, [field.name]: v }))
                            }
                            onSelect={(person) =>
                              setEditFormData((prev) => ({
                                ...prev,
                                [field.name]: person.displayName,
                              }))
                            }
                            inputClassName="w-full border border-card-border px-3 py-2 text-sm text-steel focus:border-steel focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60"
                          />
                        ) : field.type === "textarea" ? (
                          <textarea
                            value={String(editFormData[field.name] ?? "")}
                            onChange={(e) =>
                              setEditFormData((prev) => ({
                                ...prev,
                                [field.name]: e.target.value,
                              }))
                            }
                            rows={3}
                            className="w-full resize-y border border-card-border px-3 py-2 text-sm text-steel focus:border-steel focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60"
                          />
                        ) : field.type === "select" ? (
                          <select
                            value={String(editFormData[field.name] ?? "")}
                            onChange={(e) =>
                              setEditFormData((prev) => ({
                                ...prev,
                                [field.name]: e.target.value,
                              }))
                            }
                            className="w-full cursor-pointer appearance-none border border-card-border px-3 py-2 text-sm text-steel focus:border-steel focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60"
                          >
                            <option value="">---</option>
                            {field.options?.map((opt) => (
                              <option key={opt.value} value={opt.value}>
                                {opt.label}
                              </option>
                            ))}
                          </select>
                        ) : field.type === "checkbox" ? (
                          <label className="flex cursor-pointer items-center gap-2">
                            <input
                              type="checkbox"
                              checked={!!editFormData[field.name]}
                              onChange={(e) =>
                                setEditFormData((prev) => ({
                                  ...prev,
                                  [field.name]: e.target.checked,
                                }))
                              }
                              className="h-4 w-4 accent-steel"
                            />
                            <span className="text-sm text-steel">Yes</span>
                          </label>
                        ) : (
                          <input
                            type={field.type === "number" ? "number" : field.type === "date" ? "date" : field.type === "email" ? "email" : "text"}
                            value={String(editFormData[field.name] ?? "")}
                            onChange={(e) =>
                              setEditFormData((prev) => ({
                                ...prev,
                                [field.name]: field.type === "number" ? (e.target.value ? Number(e.target.value) : "") : e.target.value,
                              }))
                            }
                            className="w-full border border-card-border px-3 py-2 text-sm text-steel focus:border-steel focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60"
                          />
                        )
                      ) : field.type === "lineItems" ? (
                        <LineItemsReadOnly
                          value={doc.formData[field.name]}
                          showTotal={!isClientInvoiceDocument}
                        />
                      ) : (
                        <p className="text-sm leading-relaxed text-steel">
                          {formatFieldValue(doc.formData[field.name])}
                        </p>
                      )}
                    </dd>
                  </div>
                ))}
              </dl>
            </section>
          );
        })}

        {isClientInvoiceDocument && !isEditing && invoiceAmount !== null && (
          <div className="flex flex-wrap items-baseline justify-between gap-x-8 gap-y-1 bg-steel px-4 py-3 text-[#fffaf2]">
            <p className="font-[family-name:var(--font-heading)] text-[10px] uppercase tracking-widest opacity-80">
              Total due
            </p>
            <p className="font-[family-name:var(--font-heading)] text-lg tabular-nums">
              {formatDollars(invoiceAmount)}
            </p>
          </div>
        )}

        {isEditing && (
          <div className="flex items-center gap-4 border-t border-card-border px-4 py-4">
            <button
              type="button"
              onClick={handleSaveEdit}
              disabled={saving}
              className={`${primaryAction} disabled:opacity-50`}
            >
              {saving ? "Saving…" : "Save changes"}
            </button>
            <button type="button" onClick={cancelEditing} className={pill}>
              Cancel
            </button>
          </div>
        )}

        {!isEditing && doc.signature && (
          <div className="border-t border-card-border px-4 py-4">
            <p className={`${colLabel} mb-1.5 block`}>Signed</p>
            <div className="min-w-0">
              <p className="text-sm text-steel">{doc.signature.signerName}</p>
              <p className="mt-0.5 text-[11px] text-muted">
                Agreed {new Date(doc.signature.agreedAt).toLocaleString()} · IP{" "}
                {doc.signature.signerIP}
              </p>
              <p className="mt-0.5 font-mono text-[10px] break-all text-muted/70">
                {doc.signature.userAgent}
              </p>
            </div>
          </div>
        )}

        {!isEditing && signatureExpected && (
          <div className="border-t border-card-border px-4 py-4">
            <p className={`${colLabel} mb-1.5 block`}>Signature</p>
            <div className="mt-4 flex flex-wrap gap-x-8 gap-y-6">
              <div className="min-w-[12rem] flex-1">
                <div className="border-b border-steel/60" />
                <p className="mt-1.5 text-[10px] uppercase tracking-widest text-muted">
                  {doc.recipientName || "Recipient"}
                </p>
              </div>
              <div className="min-w-[8rem]">
                <div className="border-b border-steel/60" />
                <p className="mt-1.5 text-[10px] uppercase tracking-widest text-muted">Date</p>
              </div>
            </div>
            <p className="mt-4 text-[11px] text-muted">
              Signed by the recipient on the public link. {documentStateSentence(doc)}.
            </p>
          </div>
        )}

        {!isEditing &&
          doc.template.requiresSignature &&
          !doc.signature &&
          doc.status === "COMPLETED" && (
            <div className="border-t border-card-border px-4 py-4">
              <p className={`${colLabel} mb-1.5 block`}>Signature</p>
              <p className="min-w-0 text-sm text-chrome">
                Marked complete in the workspace
                {doc.completedAt
                  ? ` on ${new Date(doc.completedAt).toLocaleDateString(undefined, {
                      month: "long",
                      day: "numeric",
                      year: "numeric",
                    })}`
                  : ""}
                , not signed on the public link.
              </p>
            </div>
          )}
      </article>

      {/*
        Everything true of the workspace's handling of the document rather than
        of the document. One label column, one fact, one action, aligned the way
        the Projects table aligns its columns.
      */}
      {!isEditing && hasWorkspaceRows && (
        <div className="border border-card-border">
          {isClientInvoiceDocument && (
            <ClientInvoiceLifecyclePanel
              documentId={doc.id}
              docStatus={doc.status}
              initialStatus={doc.invoiceLedgerStatus}
              onChanged={refreshDocument}
            />
          )}

          {isClientInvoiceDocument && (
            <RecordRow
              label="QuickBooks"
              action={
                hasLinkedClientQbInvoice ? (
                  <a
                    href={`https://app.qbo.intuit.com/app/invoice?txnId=${doc.qbInvoiceId}`}
                    target="_blank"
                    rel="noreferrer"
                    className={pill}
                  >
                    Open ↗
                  </a>
                ) : (
                  <button
                    type="button"
                    onClick={syncClientInvoiceDocumentToQuickBooks}
                    disabled={syncingQb}
                    className={pill}
                  >
                    {syncingQb ? "Syncing…" : "Mirror"}
                  </button>
                )
              }
            >
              {hasLinkedClientQbInvoice
                ? `Mirrored as invoice ${doc.qbInvoiceId}`
                : doc.qbInvoiceSyncError
                  ? "Sync needs attention"
                  : "Not mirrored. This document stays the source of truth."}
              {(qbMessage || qbError || doc.qbInvoiceSyncError) && (
                <span
                  className={`mt-1 block text-[11px] ${qbError || doc.qbInvoiceSyncError ? "text-red-400" : "text-green-400"}`}
                >
                  {qbError || qbMessage || doc.qbInvoiceSyncError}
                </span>
              )}
            </RecordRow>
          )}

          {doc.crewInvoice && (
            <RecordRow
              label="Crew bill"
              action={
                doc.crewInvoice.status === "RETURNED" ? (
                  <button
                    type="button"
                    onClick={handleMarkPaid}
                    disabled={markingPaid}
                    className={pill}
                  >
                    {markingPaid ? "Updating…" : "Mark paid"}
                  </button>
                ) : undefined
              }
            >
              {doc.crewInvoice.crewMember.name}
              {doc.crewInvoice.crewMember.role ? ` · ${doc.crewInvoice.crewMember.role}` : ""}
              {" · "}
              {invoiceStatusLabel(doc.crewInvoice.status, doc.status, doc.lastEmailSentAt)}
              {doc.crewInvoice.paidAt
                ? ` · paid ${new Date(doc.crewInvoice.paidAt).toLocaleDateString()}`
                : ""}
            </RecordRow>
          )}

          {doc.crewInvoice && (
            <RecordRow
              label="QuickBooks"
              action={
                <button
                  type="button"
                  onClick={syncCrewInvoiceToQuickBooks}
                  disabled={syncingQb}
                  className={pill}
                >
                  {syncingQb ? "Syncing…" : doc.crewInvoice.qbBillId ? "Re-sync" : "Mirror"}
                </button>
              }
            >
              {doc.crewInvoice.qbBillId
                ? `Mirrored as bill ${doc.crewInvoice.qbBillId}`
                : doc.crewInvoice.qbSyncError
                  ? "QuickBooks sync needs attention"
                  : "Not mirrored. Mirroring records the bill; it does not pay it."}
              {(qbMessage || qbError || doc.crewInvoice.qbSyncError) && (
                <span
                  className={`mt-1 block text-[11px] ${qbError || doc.crewInvoice.qbSyncError ? "text-red-400" : "text-green-400"}`}
                >
                  {qbError || qbMessage || doc.crewInvoice.qbSyncError}
                </span>
              )}
            </RecordRow>
          )}

          <RecordRow label="Record" action={removeRecordControl}>
            {recordFacts}
          </RecordRow>
        </div>
      )}

      {!isEditing && !hasWorkspaceRows && (
        <div className="flex flex-col gap-2 border-t border-card-border pt-3 text-[11px] leading-relaxed text-muted sm:flex-row sm:items-baseline sm:justify-between">
          <div className="min-w-0">{recordFacts}</div>
          {removeRecordControl}
        </div>
      )}
      {ConfirmDialogEl}
    </>
  );
}
