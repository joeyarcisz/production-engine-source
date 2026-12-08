/**
 * Pure formatting helpers for the People domain. No Prisma, no imports
 * from server-only modules, safe to import from client components.
 *
 * The original implementations lived in lib/people/detail-loader.ts
 * (server-only because that file also touches Prisma). Phase 3 moved
 * them here so StandingRateSection can be a client component without
 * dragging the pg adapter into the client bundle.
 */

export function formatCents(cents: number | null | undefined): string {
  if (cents == null) return "-";
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    maximumFractionDigits: 0,
  }).format(cents / 100);
}

/** Format an ISO date for compact display. */
export function formatShortDate(iso: string | null): string {
  if (!iso) return "-";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "-";
  return d.toLocaleDateString("en-US", {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
}
