import Link from "next/link";
import { prisma } from "@/lib/prisma";
import { redirect } from "next/navigation";
import { runPageInTenantScope } from "@/lib/page-tenant";
import { formatCents } from "@/lib/money";
import ResolveAlertButton from "./ResolveAlertButton";

export const metadata = { title: "QuickBooks mismatches · Production Engine" };

export const dynamic = "force-dynamic";

const DRIFT_LABELS: Record<string, string> = {
  total: "Total mismatch",
  number: "Invoice number mismatch",
  total_amt: "Total mismatch",
  line_count: "Line count mismatch",
  sales_term: "Missing sales term",
  missing_in_qb: "Missing in QuickBooks",
  sync_failed: "Sync failed",
};

const MONEY_DRIFT_KINDS = new Set(["total"]);

function formatDriftValue(driftKind: string, raw: string | null): string {
  if (raw === null) return "(none)";
  if (!MONEY_DRIFT_KINDS.has(driftKind)) return raw;
  const cents = Number(raw);
  return Number.isSafeInteger(cents) ? formatCents(cents) : raw;
}

/** QuickBooks minus the tenant invoice, in dollars. */
function driftDifference(
  driftKind: string,
  localValue: string | null,
  qbValue: string | null,
): string | null {
  if (!MONEY_DRIFT_KINDS.has(driftKind)) return null;
  const local = Number(localValue);
  const qb = Number(qbValue);
  if (!Number.isSafeInteger(local) || !Number.isSafeInteger(qb)) return null;
  const delta = qb - local;
  if (delta === 0) return null;
  return `${delta > 0 ? "+" : ""}${formatCents(delta)}`;
}

async function QbReconcilePage() {
  const [open, recentResolved] = await Promise.all([
    prisma.qbReconcileAlert.findMany({
      where: { resolvedAt: null },
      orderBy: { detectedAt: "desc" },
    }),
    prisma.qbReconcileAlert.findMany({
      where: { resolvedAt: { not: null } },
      orderBy: { resolvedAt: "desc" },
      take: 10,
    }),
  ]);
  const invoiceIds = [...open, ...recentResolved]
    .map((alert) => alert.clientInvoiceId)
    .filter((value): value is string => Boolean(value));
  const invoices = await prisma.clientInvoice.findMany({
    where: { id: { in: invoiceIds } },
    select: {
      id: true,
      project: { select: { id: true, name: true } },
    },
  });
  const invoicesById = new Map(
    invoices.map((invoice) => [invoice.id, invoice]),
  );

  return (
    <div className="money-paper">
      <div className="mx-auto max-w-4xl space-y-5 px-4 py-8 sm:px-6 lg:py-10">
        <header className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="font-[family-name:var(--font-heading)] text-[10px] uppercase tracking-widest text-muted">
              Financials / QuickBooks
            </p>
            <h1 className="mt-1 font-[family-name:var(--font-heading)] text-2xl uppercase tracking-widest text-steel">
              QuickBooks mismatches
            </h1>
            <p className="mt-2 max-w-2xl text-xs leading-relaxed text-muted">
              Production Engine reports the difference between its own
              invoice and QuickBooks. It never rewrites either side. Fix the
              figure in QuickBooks or in the Production Engine invoice,
              whichever is wrong. Resolving an alert only clears the
              notification; if the mismatch remains, the next sync raises it again.
            </p>
          </div>
        </header>

        <section className="mx-auto max-w-3xl border-t border-card-border pt-4">
          <h2 className="font-[family-name:var(--font-heading)] text-xs uppercase tracking-widest text-white">
            Open ({open.length})
          </h2>
          {open.length === 0 ? (
            <div className="mt-4 border-y border-card-border py-3">
              <p className="text-sm text-steel">No open mismatches.</p>
              <p className="mt-1 text-xs leading-relaxed text-muted">
                A mismatch is recorded when a client invoice you exported to
                QuickBooks stops matching the copy held there, on total or on
                invoice number. That check runs as part of a QuickBooks sync, so
                an empty list means nothing has been flagged, not that every
                invoice has been compared. Use Sync QuickBooks on the Money page
                to check the exported invoices again.
              </p>
            </div>
          ) : (
            <ul className="mt-4 grid gap-3">
              {open.map((alert) => (
                <li key={alert.id}>
                  <article className="border border-card-border bg-black/20 p-4 text-sm text-white/75 sm:p-5">
                    <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                      <div className="min-w-0 space-y-1">
                        <p className="font-[family-name:var(--font-heading)] text-xs uppercase tracking-widest text-amber-300">
                          {DRIFT_LABELS[alert.driftKind] ?? alert.driftKind}
                        </p>
                        <p className="text-sm text-white">
                          {invoicesById.get(alert.clientInvoiceId ?? "")
                            ?.project.name ?? "(no project)"}{" "}
                          / QB invoice {alert.qbInvoiceId}
                        </p>
                        {alert.localValue !== null || alert.qbValue !== null ? (
                          <p className="text-xs text-steel">
                            Local:{" "}
                            <span className="text-white">
                              {formatDriftValue(
                                alert.driftKind,
                                alert.localValue,
                              )}
                            </span>
                            {" / "}
                            QB:{" "}
                            <span className="text-white">
                              {formatDriftValue(alert.driftKind, alert.qbValue)}
                            </span>
                            {(() => {
                              const delta = driftDifference(
                                alert.driftKind,
                                alert.localValue,
                                alert.qbValue,
                              );
                              return delta ? (
                                <>
                                  {" / "}
                                  QuickBooks is{" "}
                                  <span className="text-amber-300">
                                    {delta}
                                  </span>
                                </>
                              ) : null;
                            })()}
                          </p>
                        ) : null}
                        <p className="text-[10px] uppercase tracking-widest text-muted">
                          Detected{" "}
                          {alert.detectedAt
                            .toISOString()
                            .slice(0, 16)
                            .replace("T", " ")}
                        </p>
                      </div>
                      <div className="flex shrink-0 flex-col items-end gap-2">
                        {invoicesById.has(alert.clientInvoiceId ?? "") ? (
                          <Link
                            href={`/app/production/projects/${invoicesById.get(alert.clientInvoiceId ?? "")!.project.id}/invoicing`}
                            className="text-[10px] uppercase tracking-widest text-steel hover:text-white"
                          >
                            Open document
                          </Link>
                        ) : null}
                        <ResolveAlertButton alertId={alert.id} />
                      </div>
                    </div>
                  </article>
                </li>
              ))}
            </ul>
          )}
        </section>

        {recentResolved.length > 0 ? (
          <section className="mx-auto max-w-3xl border-t border-card-border pt-4">
            <h2 className="font-[family-name:var(--font-heading)] text-xs uppercase tracking-widest text-muted">
              Recently resolved
            </h2>
            <ul className="mt-4 grid gap-2">
              {recentResolved.map((alert) => (
                <li key={alert.id}>
                  <article className="border border-card-border bg-black/20 p-3 text-xs text-muted">
                    <span className="text-steel">
                      {DRIFT_LABELS[alert.driftKind] ?? alert.driftKind}
                    </span>
                    {" / "}
                    {invoicesById.get(alert.clientInvoiceId ?? "")?.project
                      .name ?? "(no project)"}{" "}
                    / QB invoice {alert.qbInvoiceId}
                    {" / "}
                    resolved by {alert.resolvedByUserId ?? "system"}{" "}
                    {alert.resolvedAt
                      ? alert.resolvedAt.toISOString().slice(0, 10)
                      : ""}
                  </article>
                </li>
              ))}
            </ul>
          </section>
        ) : null}
      </div>
    </div>
  );
}

export default async function QbReconcilePageScoped() {
  const rendered = await runPageInTenantScope(QbReconcilePage);
  if (rendered === null) redirect("/sign-in");
  return rendered;
}
