"use client";

import type { DocumentStatus } from "@prisma/client";
import { useState, useMemo, type ReactNode } from "react";
import Link from "next/link";
import { AdminPaperHeader, AdminPaperPage } from "@/components/admin/AdminPaper";
import CrewInvoiceAddButton from "@/components/admin/CrewInvoiceAddButton";
import type { SerializedCrewInvoice } from "@/app/app/crew-invoices/page";
import { formatAdminDate } from "@/lib/dates";
import {
  EXAMPLE_ROW_LABEL,
  countSyntheticRows,
  isSyntheticMoneyProject,
} from "@/lib/example-project";
import { quickBooksCrewPaymentMethodLabel } from "@/lib/quickbooks-payment-methods";
import { useJevSearch } from "@/lib/search/use-jev-search";

interface CrewInvoiceListProps {
  invoices: SerializedCrewInvoice[];
  /** Whether this member may create a crew-invoice document. */
  canCreate: boolean;
  /** Whether this member may open the projects list for the roster path. */
  canOpenProjects: boolean;
  /** Bank payments that look like crew bills (components/admin/finance/CrewBillBankSuggestions). */
  bankSuggestions?: ReactNode;
}

const INVOICE_STATUSES = ["SENT", "RETURNED", "PAID"] as const;
type InvoiceStatus = (typeof INVOICE_STATUSES)[number];

const INVOICE_STATUS_COLORS: Record<InvoiceStatus, string> = {
  SENT: "bg-blue-900/50 text-blue-300",
  RETURNED: "bg-yellow-900/50 text-yellow-300",
  PAID: "bg-green-900/50 text-green-300",
};

const DOC_STATUS_COLORS: Record<DocumentStatus, string> = {
  DRAFT: "text-muted",
  SENT: "text-[#2f6b7a]",
  VIEWED: "text-[#8a6228]",
  COMPLETED: "text-green-400",
  EXPIRED: "text-red-400",
  CANCELLED: "text-red-400",
};

function invoiceStatusLabel(status: string, lastEmailSentAt?: string | null): string {
  if (status === "SENT") return lastEmailSentAt ? "Emailed" : "Ready";
  if (status === "RETURNED") return "Returned";
  if (status === "PAID") return "Paid";
  return status;
}

function documentStatusLabel(status: string, lastEmailSentAt?: string | null): string {
  if (status === "DRAFT") return "Created";
  if (status === "SENT") return lastEmailSentAt ? "Emailed" : "Ready";
  if (status === "VIEWED") return "Viewed";
  if (status === "COMPLETED") return "Completed";
  if (status === "EXPIRED") return "Expired";
  if (status === "CANCELLED") return "Cancelled";
  return status;
}

function formatDate(iso: string): string {
  return formatAdminDate(iso);
}

function formatCurrency(value: unknown): string {
  if (value === null || value === undefined || value === "") return "--";
  const num = typeof value === "number" ? value : parseFloat(String(value));
  if (isNaN(num)) return "--";
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  }).format(num);
}

export default function CrewInvoiceList({
  invoices,
  canCreate,
  canOpenProjects,
  bankSuggestions,
}: CrewInvoiceListProps) {
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<string>("all");

  const statusInvoices = useMemo(
    () => statusFilter === "all" ? invoices : invoices.filter((invoice) => invoice.status === statusFilter),
    [invoices, statusFilter],
  );
  const searchResults = useJevSearch(
    search,
    statusInvoices.map((invoice) => ({
      id: invoice.id,
      title: invoice.crewMember.name,
      description: invoice.crewMember.role,
    })),
  );
  const filtered = useMemo(() => {
    const q = search.toLowerCase();
    return searchResults.filter(
      statusInvoices,
      (invoice) => invoice.id,
      (invoice) =>
        !search.trim() ||
        invoice.crewMember.name.toLowerCase().includes(q) ||
        invoice.crewMember.role.toLowerCase().includes(q),
    );
  }, [search, searchResults, statusInvoices]);

  // The money surfaces count sold work only, so this header says how many of
  // its rows are real money instead of letting the row count imply they all
  // are. The example rows stay: reaching them is what they exist for.
  const exampleCount = useMemo(
    () => countSyntheticRows(invoices, (inv) => inv.document.project),
    [invoices],
  );
  const headerMeta =
    exampleCount > 0
      ? `${invoices.length - exampleCount} live, ${exampleCount} ${EXAMPLE_ROW_LABEL.toLowerCase()}`
      : `${invoices.length} total`;

  const inputClasses =
    "w-full bg-black/60 border border-card-border text-white text-sm px-4 py-3 focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60 focus:border-steel transition-colors placeholder:text-muted";

  return (
    <AdminPaperPage>
      <AdminPaperHeader
        title="Crew Invoices"
        meta={headerMeta}
        action={
          <CrewInvoiceAddButton
            canCreate={canCreate}
            canOpenProjects={canOpenProjects}
          />
        }
      />

      {bankSuggestions}

      <div className="dashboard-card">
        <div className="dashboard-card-header">
          <h2 className="text-xs uppercase tracking-widest text-white font-[family-name:var(--font-heading)]">
            All Crew Invoices
          </h2>
        </div>
        <div className="dashboard-card-body space-y-4">
          {/* Search */}
          <input aria-label="Search by name or role..."
            type="text"
            placeholder="Search by name or role..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className={`${inputClasses} max-w-xs`}
          />

          {/* Status filter pills */}
          <div className="flex flex-wrap gap-1.5">
            <button
              onClick={() => setStatusFilter("all")}
              className={`text-[10px] uppercase tracking-widest px-2.5 py-1 border rounded-sm transition-colors ${
                statusFilter === "all"
                  ? "border-steel bg-steel/10 text-steel"
                  : "border-card-border text-chrome hover:border-steel/50"
              }`}
            >
              All ({invoices.length})
            </button>
            {INVOICE_STATUSES.map((status) => {
              const count = invoices.filter((inv) => inv.status === status).length;
              return (
                <button
                  key={status}
                  onClick={() => setStatusFilter(status)}
                  className={`text-[10px] uppercase tracking-widest px-2.5 py-1 border rounded-sm transition-colors ${
                    statusFilter === status
                      ? "border-steel bg-steel/10 text-steel"
                      : "border-card-border text-chrome hover:border-steel/50"
                  }`}
                >
                  {invoiceStatusLabel(status)} ({count})
                </button>
              );
            })}
          </div>

          {/* Table */}
          <div className="border border-card-border overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-card-border">
                  <th scope="col" className="text-left px-4 py-3 text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)]">
                    Crew Member
                  </th>
                  <th scope="col" className="text-left px-4 py-3 text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)]">
                    Role
                  </th>
                  <th scope="col" className="text-left px-4 py-3 text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)]">
                    Amount
                  </th>
                  <th scope="col" className="text-left px-4 py-3 text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)]">
                    Invoice Status
                  </th>
                  <th scope="col" className="text-left px-4 py-3 text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)]">
                    Doc Status
                  </th>
                  <th scope="col" className="text-left px-4 py-3 text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)]">
                    Payment
                  </th>
                  <th scope="col" className="text-left px-4 py-3 text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)]">
                    Date
                  </th>
                </tr>
              </thead>
              <tbody>
                {filtered.length === 0 && (
                  <tr>
                    <td
                      colSpan={7}
                      className="px-4 py-8 text-center text-muted text-xs font-[family-name:var(--font-body)]"
                    >
                      No crew invoices found
                    </td>
                  </tr>
                )}
                {filtered.map((inv, idx) => {
                  const invoiceStatus = inv.status as InvoiceStatus;
                  const totalPayment = inv.document.formData.totalPayment;
                  const docStatus = inv.document.status;

                  return (
                    <tr
                      key={inv.id}
                      className={`border-b border-card-border transition-colors ${
                        idx % 2 === 1 ? "bg-navy/30" : ""
                      } ${inv.status === "RETURNED" ? "border-l-2 border-l-yellow-400" : ""}`}
                    >
                      <td className="px-4 py-3 font-[family-name:var(--font-body)]">
                        <Link
                          href={`/app/crew/${inv.crewMember.id}`}
                          className="text-steel hover:text-white transition-colors"
                        >
                          {inv.crewMember.name}
                        </Link>
                        {isSyntheticMoneyProject(
                          inv.document.project ?? { id: "", name: "" },
                        ) ? (
                          <span className="ml-2 align-middle border border-card-border px-1.5 py-0.5 text-[9px] uppercase tracking-widest text-muted">
                            {EXAMPLE_ROW_LABEL}
                          </span>
                        ) : null}
                      </td>
                      <td className="px-4 py-3 text-chrome font-[family-name:var(--font-body)]">
                        {inv.crewMember.role}
                      </td>
                      <td className="px-4 py-3 text-white font-[family-name:var(--font-body)]">
                        {formatCurrency(totalPayment)}
                      </td>
                      <td className="px-4 py-3">
                        <span
                          className={`text-[10px] uppercase tracking-widest px-2 py-0.5 rounded font-bold ${
                            INVOICE_STATUS_COLORS[invoiceStatus] || "bg-zinc-700 text-zinc-300"
                          }`}
                        >
                          {invoiceStatusLabel(invoiceStatus, inv.document.lastEmailSentAt)}
                        </span>
                      </td>
                      <td className="px-4 py-3">
                        <Link
                          href={`/app/documents/${inv.document.id}`}
                          className={`text-[10px] uppercase tracking-widest hover:underline ${
                            DOC_STATUS_COLORS[docStatus as DocumentStatus] || "text-chrome"
                          }`}
                        >
                          {documentStatusLabel(docStatus, inv.document.lastEmailSentAt)}
                        </Link>
                      </td>
                      <td className="px-4 py-3 text-chrome text-[11px] font-[family-name:var(--font-body)]">
                        {quickBooksCrewPaymentMethodLabel(inv.paymentMethod) ??
                          "Not stated"}
                      </td>
                      <td className="px-4 py-3 text-chrome font-[family-name:var(--font-body)]">
                        {formatDate(inv.createdAt)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <p className="text-muted text-[10px] uppercase tracking-widest font-[family-name:var(--font-heading)]">
            Showing {filtered.length} of {invoices.length} invoices
          </p>
        </div>
      </div>
    </AdminPaperPage>
  );
}
