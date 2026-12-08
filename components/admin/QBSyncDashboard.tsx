"use client";

import { useState, useMemo } from "react";
import { toast } from "sonner";
import { relativeTime } from "@/lib/dates";
import {
  ApiMessageError,
  readApiError,
  displayErrorMessage,
} from "@/lib/safe-error";

interface SyncLogEntry {
  id: string;
  entityType: string;
  entityId: string;
  action: string;
  syncType: string;
  success: boolean;
  qbId: string | null;
  error: string | null;
  createdAt: string;
}

interface SyncStats {
  recentErrors: number;
}

interface QBSyncDashboardProps {
  stats: SyncStats;
  recentLogs: SyncLogEntry[];
}


const ENTITY_TYPE_OPTIONS = [
  { value: "all", label: "All Types" },
  { value: "customer", label: "Customer" },
  { value: "item", label: "Item" },
  { value: "invoice", label: "Invoice" },
  { value: "payment_check", label: "Payment Check" },
  { value: "crew_bill", label: "Crew Bill" },
  { value: "crew_vendor", label: "Crew Vendor" },
  { value: "qbo_snapshot", label: "Snapshot" },
];

const SYNC_TYPE_OPTIONS = [
  { value: "all", label: "All" },
  { value: "write", label: "Write" },
  { value: "read", label: "Read" },
];

export default function QBSyncDashboard({
  stats,
  recentLogs,
}: QBSyncDashboardProps) {
  const [entityTypeFilter, setEntityTypeFilter] = useState("all");
  const [syncTypeFilter, setSyncTypeFilter] = useState("all");
  const [errorsOnly, setErrorsOnly] = useState(false);
  const [retryingIds, setRetryingIds] = useState<Set<string>>(new Set());
  const [driftStatus, setDriftStatus] = useState<
    "idle" | "loading" | "done" | "error"
  >("idle");
  const [driftResult, setDriftResult] = useState<string>("");
  const [clientPayStatus, setClientPayStatus] = useState<
    "idle" | "loading" | "done" | "error"
  >("idle");
  const [clientPayResult, setClientPayResult] = useState<string>("");
  const [clientPayHasMore, setClientPayHasMore] = useState(false);
  const [crewPayStatus, setCrewPayStatus] = useState<
    "idle" | "loading" | "done" | "error"
  >("idle");
  const [crewPayResult, setCrewPayResult] = useState<string>("");
  const [crewPayHasMore, setCrewPayHasMore] = useState(false);
  const [crewVendorStatus, setCrewVendorStatus] = useState<
    "idle" | "loading" | "done" | "error"
  >("idle");
  const [crewVendorResult, setCrewVendorResult] = useState<string>("");
  const [crewVendorHasMore, setCrewVendorHasMore] = useState(false);

  const filteredLogs = useMemo(() => {
    let result = recentLogs;
    if (entityTypeFilter !== "all") {
      result = result.filter((log) => log.entityType === entityTypeFilter);
    }
    if (syncTypeFilter !== "all") {
      result = result.filter((log) => log.syncType === syncTypeFilter);
    }
    if (errorsOnly) {
      result = result.filter((log) => !log.success);
    }
    return result;
  }, [recentLogs, entityTypeFilter, syncTypeFilter, errorsOnly]);

  async function handleRetry(log: SyncLogEntry) {
    setRetryingIds((prev) => new Set(prev).add(log.id));
    try {
      const res = await fetch("/api/admin/quickbooks/sync", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          entityType: log.entityType,
          entityId: log.entityId,
        }),
      });
      if (!res.ok) {
        throw new ApiMessageError(
          await readApiError(res, "Could not retry the sync. Try again."),
        );
      }
      window.location.reload();
    } catch (err) {
      // A successful retry reloads the page. A failed one used to just put
      // "Retry" back on the row, which is what the button looked like before
      // the click: the producer could not tell a second failure from a
      // mis-click, and the row is still unsynced either way.
      toast.error(displayErrorMessage(err, "Could not retry the sync. Try again."));
      setRetryingIds((prev) => {
        const next = new Set(prev);
        next.delete(log.id);
        return next;
      });
    }
  }

  /**
   * This was labelled "Refresh All Payments" and reported `updated` and
   * `hasMore`. The endpoint behind it reads every exported invoice back from
   * QuickBooks and compares its total and number, returning `{checked, alerts}`
   * and touching no payment at all. So the button claimed to move money it
   * never looked at, always said "updated 0", and threw away the count of
   * drift alerts it had just raised.
   */
  async function handleCheckExportedInvoices() {
    setDriftStatus("loading");
    setDriftResult("");
    try {
      const res = await fetch("/api/admin/quickbooks/sync/payments", {
        method: "POST",
      });
      if (!res.ok) {
        throw new ApiMessageError(
          await readApiError(res, "The check did not finish. Try again."),
        );
      }
      const data = await res.json();
      const checked = data.checked ?? 0;
      const alerts = data.alerts ?? 0;
      setDriftResult(
        `Checked ${checked} invoice${checked === 1 ? "" : "s"}, ${alerts} new mismatch${alerts === 1 ? "" : "es"}`,
      );
      setDriftStatus("done");
    } catch (err) {
      setDriftResult(
        displayErrorMessage(err, "The check did not finish. Try again."),
      );
      setDriftStatus("error");
    }
  }

  async function handleRefreshClientPayments() {
    setClientPayStatus("loading");
    setClientPayResult("");
    setClientPayHasMore(false);
    try {
      const res = await fetch("/api/admin/quickbooks/sync/client-payments", {
        method: "POST",
      });
      if (!res.ok) {
        throw new ApiMessageError(
          await readApiError(res, "Client payments could not be refreshed. Try again."),
        );
      }
      const data = await res.json();
      const checked = data.checked ?? 0;
      const updated = data.updated ?? 0;
      const errors = data.errors ?? 0;
      setClientPayResult(
        `Checked ${checked} invoice${checked === 1 ? "" : "s"}, ${updated} with new payments, ${errors} errors`,
      );
      setClientPayHasMore(!!data.hasMore);
      setClientPayStatus("done");
    } catch (err) {
      setClientPayResult(
        displayErrorMessage(err, "Client payments could not be refreshed. Try again."),
      );
      setClientPayStatus("error");
    }
  }

  async function handleRefreshCrewPayments() {
    setCrewPayStatus("loading");
    setCrewPayResult("");
    setCrewPayHasMore(false);
    try {
      const res = await fetch("/api/admin/quickbooks/sync/crew-payments", {
        method: "POST",
      });
      if (!res.ok) {
        throw new ApiMessageError(
          await readApiError(res, "Crew payments could not be refreshed. Try again."),
        );
      }
      const data = await res.json();
      const checked = data.checked ?? 0;
      const updated = data.updated ?? 0;
      const errors = data.errors ?? 0;
      setCrewPayResult(
        `Checked ${checked} crew bill${checked === 1 ? "" : "s"}, ${updated} marked paid, ${errors} errors`,
      );
      setCrewPayHasMore(!!data.hasMore);
      setCrewPayStatus("done");
    } catch (err) {
      setCrewPayResult(
        displayErrorMessage(err, "Crew payments could not be refreshed. Try again."),
      );
      setCrewPayStatus("error");
    }
  }

  async function handleBackfillCrewVendors() {
    setCrewVendorStatus("loading");
    setCrewVendorResult("");
    setCrewVendorHasMore(false);
    try {
      const res = await fetch("/api/admin/quickbooks/sync/crew-vendors", {
        method: "POST",
      });
      if (!res.ok) {
        throw new ApiMessageError(
          await readApiError(res, "The backfill did not complete. Try again."),
        );
      }
      const data = await res.json();
      const checked = data.checked ?? 0;
      const linked = data.linkedExisting ?? 0;
      const created = data.created ?? 0;
      const ambiguous = data.ambiguous ?? 0;
      const errors = data.errors ?? 0;
      setCrewVendorResult(
        `Checked ${checked}: ${linked} linked, ${created} created, ${ambiguous} ambiguous, ${errors} errors`,
      );
      setCrewVendorHasMore(!!data.hasMore);
      setCrewVendorStatus("done");
    } catch (err) {
      setCrewVendorResult(
        displayErrorMessage(err, "The backfill did not complete. Try again."),
      );
      setCrewVendorStatus("error");
    }
  }

  const labelClasses =
    "text-xs uppercase tracking-widest text-muted mb-1 font-[family-name:var(--font-heading)]";

  return (
    <div className="space-y-4">
      {/* Section 1: Sync Overview */}
      <div className="dashboard-card">
        <div className="dashboard-card-header">
          <h2 className="text-xs uppercase tracking-widest text-white font-[family-name:var(--font-heading)]">
            Sync Overview
          </h2>
        </div>
        <div className="dashboard-card-body">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
            <div>
              <p className={labelClasses}>Errors (24h)</p>
              <p
                className={`text-lg font-[family-name:var(--font-heading)] ${
                  stats.recentErrors > 0 ? "text-red-400" : "text-white"
                }`}
              >
                {stats.recentErrors}
              </p>
            </div>
          </div>
        </div>
      </div>

      {/* Section 2: Sync Activity */}
      <div className="dashboard-card">
        <div className="dashboard-card-header flex flex-wrap items-center justify-between gap-y-2">
          <h2 className="text-xs uppercase tracking-widest text-white font-[family-name:var(--font-heading)]">
            Sync Activity
          </h2>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
            {driftStatus === "done" && (
              <span className="text-[10px] uppercase tracking-widest text-green-400 font-[family-name:var(--font-heading)]">
                {driftResult}
              </span>
            )}
            {driftStatus === "error" && (
              <span className="text-[10px] uppercase tracking-widest text-red-400 font-[family-name:var(--font-heading)]">
                {driftResult}
              </span>
            )}
            {clientPayStatus === "done" && (
              <span className="text-[10px] uppercase tracking-widest text-green-400 font-[family-name:var(--font-heading)]">
                {clientPayResult}
              </span>
            )}
            {clientPayStatus === "error" && (
              <span className="text-[10px] uppercase tracking-widest text-red-400 font-[family-name:var(--font-heading)]">
                {clientPayResult}
              </span>
            )}
            {clientPayStatus === "done" && clientPayHasMore && (
              <button
                onClick={handleRefreshClientPayments}
                className="text-[10px] uppercase tracking-widest text-steel hover:text-white transition-colors font-[family-name:var(--font-heading)]"
              >
                More
              </button>
            )}
            {crewPayStatus === "done" && (
              <span className="text-[10px] uppercase tracking-widest text-green-400 font-[family-name:var(--font-heading)]">
                {crewPayResult}
              </span>
            )}
            {crewPayStatus === "error" && (
              <span className="text-[10px] uppercase tracking-widest text-red-400 font-[family-name:var(--font-heading)]">
                {crewPayResult}
              </span>
            )}
            {crewVendorStatus === "done" && (
              <span className="text-[10px] uppercase tracking-widest text-green-400 font-[family-name:var(--font-heading)]">
                {crewVendorResult}
              </span>
            )}
            {crewVendorStatus === "error" && (
              <span className="text-[10px] uppercase tracking-widest text-red-400 font-[family-name:var(--font-heading)]">
                {crewVendorResult}
              </span>
            )}
            {crewPayStatus === "done" && crewPayHasMore && (
              <button
                onClick={handleRefreshCrewPayments}
                className="text-[10px] uppercase tracking-widest text-steel hover:text-white transition-colors font-[family-name:var(--font-heading)]"
              >
                More
              </button>
            )}
            {crewVendorStatus === "done" && crewVendorHasMore && (
              <button
                onClick={handleBackfillCrewVendors}
                className="text-[10px] uppercase tracking-widest text-steel hover:text-white transition-colors font-[family-name:var(--font-heading)]"
              >
                More
              </button>
            )}
            <button
              onClick={handleRefreshClientPayments}
              disabled={clientPayStatus === "loading"}
              className="text-[10px] uppercase tracking-widest text-steel hover:text-white transition-colors font-[family-name:var(--font-heading)] disabled:opacity-50"
              title="Reads each exported invoice back from QuickBooks and files what the client paid there as a receipt here"
            >
              {clientPayStatus === "loading"
                ? "Refreshing..."
                : "Refresh Client Payments"}
            </button>
            <button
              onClick={handleRefreshCrewPayments}
              disabled={crewPayStatus === "loading"}
              className="text-[10px] uppercase tracking-widest text-steel hover:text-white transition-colors font-[family-name:var(--font-heading)] disabled:opacity-50"
              title="Reads each crew bill back from QuickBooks and marks the invoice paid here once the bill is settled"
            >
              {crewPayStatus === "loading"
                ? "Refreshing..."
                : "Refresh Crew Payments"}
            </button>
            <button
              onClick={handleBackfillCrewVendors}
              disabled={crewVendorStatus === "loading"}
              className="text-[10px] uppercase tracking-widest text-steel hover:text-white transition-colors font-[family-name:var(--font-heading)] disabled:opacity-50"
              title="Links crew members to QuickBooks vendors by email, then by name, creating one only when nothing matches"
            >
              {crewVendorStatus === "loading"
                ? "Backfilling..."
                : "Backfill Crew Vendors"}
            </button>
            <button
              onClick={handleCheckExportedInvoices}
              disabled={driftStatus === "loading"}
              className="text-[10px] uppercase tracking-widest text-steel hover:text-white transition-colors font-[family-name:var(--font-heading)] disabled:opacity-50"
              title="Reads every exported invoice back from QuickBooks and flags a different total or number"
            >
              {driftStatus === "loading"
                ? "Checking..."
                : "Check Exported Invoices"}
            </button>
          </div>
        </div>

        <div className="dashboard-card-body space-y-4">
          {/* Filters row */}
          <div className="flex flex-wrap items-center gap-3">
            <div className="relative">
              <select
                value={syncTypeFilter}
                onChange={(e) => setSyncTypeFilter(e.target.value)}
                className="bg-black/60 border border-card-border text-white text-xs px-3 py-2 focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60 focus:border-steel transition-colors appearance-none cursor-pointer font-[family-name:var(--font-heading)] pr-7"
                aria-label="Sync flow filter"
              >
                {SYNC_TYPE_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    Flow: {opt.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="relative">
              <select
                value={entityTypeFilter}
                onChange={(e) => setEntityTypeFilter(e.target.value)}
                className="bg-black/60 border border-card-border text-white text-xs px-3 py-2 focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60 focus:border-steel transition-colors appearance-none cursor-pointer font-[family-name:var(--font-heading)] pr-7"
              >
                {ENTITY_TYPE_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>

            <button
              onClick={() => setErrorsOnly((v) => !v)}
              className={`text-[10px] uppercase tracking-widest px-2.5 py-1 border rounded-sm transition-colors font-[family-name:var(--font-heading)] ${
                errorsOnly
                  ? "border-red-400/60 bg-red-400/10 text-red-400"
                  : "border-card-border text-chrome hover:border-steel/50"
              }`}
            >
              Errors Only
            </button>
          </div>

          {/* Table */}
          <div className="border border-card-border overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-card-border">
                  <th scope="col" className="text-left px-3 py-2 text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)]">
                    Time
                  </th>
                  <th scope="col" className="text-left px-3 py-2 text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)]">
                    Flow
                  </th>
                  <th scope="col" className="text-left px-3 py-2 text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)]">
                    Type
                  </th>
                  <th scope="col" className="text-left px-3 py-2 text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)]">
                    Action
                  </th>
                  <th scope="col" className="text-left px-3 py-2 text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)]">
                    Status
                  </th>
                  <th scope="col" className="text-left px-3 py-2 text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)]">
                    Details
                  </th>
                  <th scope="col" className="text-left px-3 py-2 text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)]">
                    &nbsp;
                  </th>
                </tr>
              </thead>
              <tbody>
                {filteredLogs.length === 0 ? (
                  <tr>
                    <td
                      colSpan={7}
                      className="px-3 py-6 text-center text-muted text-xs font-[family-name:var(--font-body)]"
                    >
                      No sync activity found.
                    </td>
                  </tr>
                ) : (
                  filteredLogs.map((log, idx) => (
                    <tr
                      key={log.id}
                      className={idx % 2 === 1 ? "bg-navy/30" : ""}
                    >
                      <td className="px-3 py-2 text-muted text-xs font-[family-name:var(--font-body)] whitespace-nowrap">
                        {relativeTime(log.createdAt)}
                      </td>
                      <td className="px-3 py-2">
                        <span
                          className={`text-[10px] uppercase tracking-widest px-2 py-0.5 border rounded-sm font-[family-name:var(--font-heading)] ${
                            log.syncType === "read"
                              ? "border-steel/40 bg-steel/5 text-steel"
                              : "border-card-border text-chrome"
                          }`}
                        >
                          {log.syncType === "read" ? "Read" : "Write"}
                        </span>
                      </td>
                      <td className="px-3 py-2 text-white text-xs font-[family-name:var(--font-body)] capitalize">
                        {log.entityType.replace(/_/g, " ")}
                      </td>
                      <td className="px-3 py-2 text-white text-xs font-[family-name:var(--font-body)] capitalize">
                        {log.action.replace("_", " ")}
                      </td>
                      <td className="px-3 py-2">
                        {log.success ? (
                          <span className="text-[10px] uppercase tracking-widest px-2 py-0.5 border rounded-sm border-green-400/30 bg-green-400/10 text-green-400 font-[family-name:var(--font-heading)]">
                            OK
                          </span>
                        ) : (
                          <span className="text-[10px] uppercase tracking-widest px-2 py-0.5 border rounded-sm border-red-400/30 bg-red-400/10 text-red-400 font-[family-name:var(--font-heading)]">
                            Failed
                          </span>
                        )}
                      </td>
                      <td className="px-3 py-2 max-w-xs">
                        {log.error ? (
                          <span
                            className="text-red-400 text-xs font-[family-name:var(--font-body)] truncate block"
                            title={log.error}
                          >
                            {log.error}
                          </span>
                        ) : log.qbId ? (
                          <span className="text-muted text-xs font-[family-name:var(--font-body)]">
                            QB: {log.qbId}
                          </span>
                        ) : (
                          <span className="text-muted text-xs"></span>
                        )}
                      </td>
                      <td className="px-3 py-2 whitespace-nowrap">
                        {!log.success && log.syncType !== "read" && (
                          <button
                            onClick={() => handleRetry(log)}
                            disabled={retryingIds.has(log.id)}
                            className="text-[10px] uppercase tracking-widest text-steel hover:text-white transition-colors font-[family-name:var(--font-heading)] disabled:opacity-50"
                          >
                            {retryingIds.has(log.id) ? "Retrying..." : "Retry"}
                          </button>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
}
