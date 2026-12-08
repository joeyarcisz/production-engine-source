"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { actionAvailability } from "@/lib/invoice-actions";
import BillingActionButton from "./BillingActionButton";
import BudgetSplitInvoice from "./BudgetSplitInvoice";

// Only the fields this card reads. Deliberately NOT importing ProjectFinancials
// from lib/project-financials: that module imports prisma at top level, and any
// import from it (even type-only, which Turbopack does not reliably elide in
// dev) drags the server-only DB stack (pg, next/headers, async_hooks) into the
// client bundle and breaks the page. actionAvailability (from the client-safe
// lib/invoice-actions) stays the single source of truth for availability; we
// reach its parameter type without naming the coupled module.
type FinancialsParam = Parameters<typeof actionAvailability>[1];

/**
 * Client-safe cents -> "$1,425.00". Mirrors formatCents in
 * lib/project-financials, intentionally duplicated here: this is a client
 * component, and lib/project-financials imports prisma at module top, so a
 * value import of formatCents would pull the server-only DB stack (pg,
 * next/headers, async_hooks) into the client bundle. The ProjectFinancials
 * type is erased at build time, so the type-only import above is safe.
 */
function formatDollars(cents: number): string {
  const dollars = cents / 100;
  const sign = dollars < 0 ? "-" : "";
  const abs = Math.abs(dollars);
  return `${sign}$${abs.toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

/**
 * Project-scoped "bill the client" surface. Reads the canonical financials
 * snapshot and renders ONLY the billing actions that are actually available
 * right now (deposit at the start, final balance once there is a remaining
 * balance), each one-click and pre-priced. It never renders disabled rows or
 * future-phase copy (NO-DASHBOARD-THEATER Rules 1, 3, 6).
 *
 * `showManualEntry` adds a prominent link to the existing manual invoice flow
 * (custom / mid-production / progress billing). It is true where this card is
 * the only invoice entry (the Wrap cockpit) and false where a manual entry
 * already exists on the surface (the Budget toolbar's "Invoice Client" link),
 * so the card never duplicates a destination.
 *
 * When there is nothing to bill and no manual entry to host, the card renders
 * nothing at all rather than an empty shell.
 */

interface SuggestedAction {
  kind: string;
  action?: "deposit" | "remaining_balance";
  label: string;
  amountCents: number;
  percentage?: number;
}

interface FinancialsLite {
  approvedRevenueCents: number;
  invoicedRevenueCents: number;
  remainingToBillCents: number;
}

interface FinancialsResponse {
  financials: FinancialsLite;
  suggestedAction: SuggestedAction | null;
}

interface SmartRow {
  action: "deposit" | "remaining_balance";
  label: string;
  amountCents: number;
  percentage?: number;
  suggested: boolean;
}

export default function BillingActionsCard({
  projectId,
  showManualEntry = true,
}: {
  projectId: string;
  showManualEntry?: boolean;
}) {
  const [data, setData] = useState<FinancialsResponse | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const r = await fetch(
          `/api/production/projects/${projectId}/financials`,
          { cache: "no-store" },
        );
        if (!active) return;
        if (!r.ok) {
          setError(true);
          setLoaded(true);
          return;
        }
        const d = (await r.json()) as FinancialsResponse;
        if (!active) return;
        setData(d);
        setError(false);
        setLoaded(true);
      } catch {
        if (active) {
          setError(true);
          setLoaded(true);
        }
      }
    })();
    return () => {
      active = false;
    };
  }, [projectId, reloadKey]);

  const financials = data?.financials ?? null;
  const suggested = data?.suggestedAction ?? null;

  const rows: SmartRow[] = [];
  if (financials) {
    const fin = financials as unknown as FinancialsParam;
    if (actionAvailability("deposit", fin).available) {
      rows.push({
        action: "deposit",
        label: "Send deposit invoice (50%)",
        amountCents: Math.round(financials.approvedRevenueCents / 2),
        percentage: 50,
        suggested: suggested?.action === "deposit",
      });
    }
    if (actionAvailability("remaining_balance", fin).available) {
      rows.push({
        action: "remaining_balance",
        label:
          financials.invoicedRevenueCents === 0
            ? "Send full balance invoice"
            : "Send final balance invoice",
        amountCents: financials.remainingToBillCents,
        suggested: suggested?.action === "remaining_balance",
      });
    }
  }

  // Avoid a layout flash before the snapshot loads.
  if (!loaded) return null;

  // The financials fetch failed: surface it with a retry instead of silently
  // hiding the pre-priced one-click actions from the person best able to retry.
  if (error) {
    return (
      <div className="dashboard-card">
        <div className="dashboard-card-body flex flex-wrap items-center gap-3">
          <span className="text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)]">
            Could not load billing actions.
          </span>
          <button
            type="button"
            onClick={() => setReloadKey((k) => k + 1)}
            className="text-[10px] uppercase tracking-widest border border-steel/60 text-white px-3 py-1.5 rounded hover:border-steel hover:bg-white/5 transition-colors font-[family-name:var(--font-heading)]"
          >
            Retry
          </button>
          {showManualEntry && (
            <Link
              href={`/app/documents/new?template=client-invoice&projectId=${projectId}`}
              className="text-[10px] uppercase tracking-widest text-muted hover:text-white transition-colors font-[family-name:var(--font-heading)]"
            >
              New invoice
            </Link>
          )}
        </div>
      </div>
    );
  }

  // Nothing to bill and nowhere to host a manual entry: render nothing.
  if (rows.length === 0 && !showManualEntry) return null;

  return (
    <div className="dashboard-card">
      <div className="dashboard-card-body space-y-3">
        <h3 className="text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)]">
          Bill the client
        </h3>
        {rows.length > 0 && (
          <div className="flex flex-wrap gap-2">
            {rows.map((row) => (
              <BillingActionButton
                key={row.action}
                projectId={projectId}
                action={row.action}
                percentage={row.percentage}
                primary={row.suggested}
                label={`${row.label} · ${formatDollars(row.amountCents)}`}
              />
            ))}
          </div>
        )}
        {/* Bill a selection of the budget's own lines, which is the only way
            to put labor and gear on separate invoices. Collapsed until asked
            for, and it fetches the budget only once opened. */}
        {financials && (
          <BudgetSplitInvoice
            projectId={projectId}
            approvedRevenueCents={financials.approvedRevenueCents}
            invoicedRevenueCents={financials.invoicedRevenueCents}
          />
        )}
        {showManualEntry && (
          <Link
            href={`/app/documents/new?template=client-invoice&projectId=${projectId}`}
            className="inline-block text-[10px] uppercase tracking-widest border border-steel/60 text-white px-3 py-2 rounded hover:border-steel hover:bg-white/5 transition-colors font-[family-name:var(--font-heading)]"
          >
            New invoice (custom / progress)
          </Link>
        )}
      </div>
    </div>
  );
}
