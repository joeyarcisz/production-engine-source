"use client";

import type { CrewBookingStatus } from "@prisma/client";
import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { EmptyState } from "@/components/app/EmptyState";

type CrewPaymentRow = {
  id: string;
  crewMemberId: string | null;
  name: string;
  role: string;
  bookingStatus: string | null;
  dayRate?: number | null;
  kitFee?: number | null;
  /** From call sheets; omitted where the page does not load rates either. */
  daysWorked?: number;
};

const STATUS_LABELS: Record<CrewBookingStatus, string> = {
  suggested: "Suggested",
  held: "Held",
  booked: "Booked",
  paid: "Paid",
  cancelled: "Cancelled",
};

function formatMoney(value: number) {
  return `$${value.toLocaleString()}`;
}

// Days times (day rate + kit fee): the same figure the ledger records when
// the row is marked paid (lib/crew-payment-cost.ts).
function rowTotal(row: CrewPaymentRow) {
  return (row.daysWorked ?? 1) * ((row.dayRate ?? 0) + (row.kitFee ?? 0));
}

function statusLabel(status: string | null) {
  if (!status) return "Not set yet";
  return STATUS_LABELS[status as CrewBookingStatus] ?? status;
}

export default function CrewPaymentPanel({
  projectId,
  crew,
}: {
  projectId: string;
  crew: CrewPaymentRow[];
}) {
  const router = useRouter();
  const [rows, setRows] = useState(crew);
  const [savingId, setSavingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const paidCount = rows.filter((row) => row.bookingStatus === "paid").length;
  const openRows = rows.filter(
    (row) => row.bookingStatus !== "paid" && row.bookingStatus !== "cancelled",
  );
  const listedTotal = rows.reduce((sum, row) => sum + rowTotal(row), 0);
  const paidTotal = rows
    .filter((row) => row.bookingStatus === "paid")
    .reduce((sum, row) => sum + rowTotal(row), 0);

  async function recordPaid(crewId: string) {
    const row = rows.find((item) => item.id === crewId);
    const ok = window.confirm(
      `Mark ${row?.name ?? "this crew member"} paid? This only records a payment already made; it does not send money.`,
    );
    if (!ok) return;

    setSavingId(crewId);
    setError(null);
    const previous = rows;
    setRows((current) =>
      current.map((row) =>
        row.id === crewId ? { ...row, bookingStatus: "paid" } : row,
      ),
    );

    try {
      const response = await fetch(
        `/api/production/projects/${projectId}/crew/${crewId}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          credentials: "include",
          body: JSON.stringify({ bookingStatus: "paid" }),
        },
      );
      if (!response.ok) throw new Error("Could not record crew payment");
      router.refresh();
    } catch {
      setRows(previous);
      setError(
        "Could not record that crew payment. Try the Crew tab or payroll closeout.",
      );
    } finally {
      setSavingId(null);
    }
  }

  return (
    <section className="border border-card-border rounded-md bg-card p-4">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="font-[family-name:var(--font-heading)] text-[10px] uppercase tracking-widest text-muted">
            Crew payments
          </p>
          <h2 className="mt-1 font-[family-name:var(--font-heading)] text-lg uppercase tracking-widest text-steel">
            Pay and close out hired crew
          </h2>
          <p className="mt-1 max-w-2xl text-sm text-muted">
            Track hired crew from booked to paid, then finish the payroll
            closeout.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link
            href={`/app/production/projects/${projectId}?tab=documents`}
            className="border border-card-border px-3 py-2 text-[10px] uppercase tracking-widest text-steel transition-colors hover:border-steel hover:bg-white/5 font-[family-name:var(--font-heading)]"
          >
            Project documents
          </Link>
          <Link
            href={`/app/production/projects/${projectId}?tab=crew`}
            className="border border-card-border px-3 py-2 text-[10px] uppercase tracking-widest text-steel transition-colors hover:border-steel hover:bg-white/5 font-[family-name:var(--font-heading)]"
          >
            Crew roster
          </Link>
          <Link
            href={`/app/production/projects/${projectId}/wrap/closeouts`}
            className="border border-steel bg-steel px-3 py-2 text-[10px] uppercase tracking-widest text-black transition-colors hover:bg-white font-[family-name:var(--font-heading)]"
          >
            Payroll closeout
          </Link>
        </div>
      </div>

      <div className="mt-4 grid grid-cols-2 gap-3 md:grid-cols-4">
        <Metric label="Crew rows" value={String(rows.length)} />
        <Metric label="Still open" value={String(openRows.length)} />
        <Metric label="Recorded paid" value={String(paidCount)} />
        <Metric
          label="Listed rates"
          value={`${formatMoney(paidTotal)} / ${formatMoney(listedTotal)}`}
        />
      </div>

      <div className="mt-4 border border-card-border/70">
        {rows.length === 0 ? (
          <div className="p-4">
            <EmptyState
              title="No crew has been added to this project yet."
              detail="One row appears here for every crew booking on the project, and each row is where you mark that person paid at wrap. Book crew on the project's Crew tab and they show up here with their day rate and kit fee."
            />
          </div>
        ) : (
          <div className="divide-y divide-card-border/50">
            {rows.map((row) => {
              const isPaid = row.bookingStatus === "paid";
              const isCancelled = row.bookingStatus === "cancelled";
              return (
                <div
                  key={row.id}
                  className="grid gap-3 p-3 md:grid-cols-[minmax(0,1fr)_120px_100px_auto] md:items-center"
                >
                  <div className="min-w-0">
                    <p className="truncate text-sm text-white">{row.name}</p>
                    <p className="mt-1 truncate text-xs text-muted">
                      {row.role}
                    </p>
                  </div>
                  <p className="text-xs uppercase tracking-widest text-muted font-[family-name:var(--font-heading)]">
                    {statusLabel(row.bookingStatus)}
                  </p>
                  <p className="text-sm text-steel md:text-right">
                    {formatMoney(rowTotal(row))}
                    {(row.daysWorked ?? 1) > 1 ? (
                      <span className="mt-0.5 block text-[10px] text-muted">
                        {row.daysWorked} days from call sheets
                      </span>
                    ) : null}
                  </p>
                  <div className="flex flex-wrap gap-2 md:justify-end">
                    {/* projectCrewId names this row. See the note on the
                        matching pair in the project Crew tab. */}
                    <Link
                      href={`/app/documents/new?template=crew-deal-memo&projectId=${projectId}&projectCrewId=${row.id}&crewMemberId=${row.crewMemberId ?? ""}`}
                      className="border border-card-border px-3 py-2 text-[10px] uppercase tracking-widest text-steel transition-colors hover:border-steel hover:bg-white/5 font-[family-name:var(--font-heading)]"
                    >
                      Crew memo
                    </Link>
                    <Link
                      href={`/app/documents/new?template=crew-invoice&projectId=${projectId}&projectCrewId=${row.id}&crewMemberId=${row.crewMemberId ?? ""}`}
                      className="border border-card-border px-3 py-2 text-[10px] uppercase tracking-widest text-steel transition-colors hover:border-steel hover:bg-white/5 font-[family-name:var(--font-heading)]"
                    >
                      Invoice
                    </Link>
                    {isPaid || isCancelled ? (
                      <span className="border border-transparent px-3 py-2 text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)]">
                        {isPaid ? "Paid recorded" : "No payment"}
                      </span>
                    ) : (
                      <button
                        type="button"
                        onClick={() => recordPaid(row.id)}
                        disabled={savingId === row.id}
                        className="border border-card-border px-3 py-2 text-[10px] uppercase tracking-widest text-steel transition-colors hover:border-steel hover:bg-white/5 disabled:opacity-50 font-[family-name:var(--font-heading)]"
                      >
                        {savingId === row.id ? "Saving" : "Mark paid"}
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
      {error ? <p className="mt-3 text-xs text-red-300">{error}</p> : null}
    </section>
  );
}

function Metric({ label, value }: { label: string; value: string }) {
  return (
    <div className="border border-card-border/70 bg-black/30 p-3">
      <p className="text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)]">
        {label}
      </p>
      <p className="mt-1 text-sm text-white">{value}</p>
    </div>
  );
}
