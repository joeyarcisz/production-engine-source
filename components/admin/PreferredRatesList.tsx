import { EmptyState } from "@/components/app/EmptyState";
import { getPreferredRates } from "@/lib/preferred-rate";
import { formatCents } from "@/lib/money";
import { runPageInTenantScope } from "@/lib/page-tenant";

/**
 * What this vendor was actually paid.
 *
 * Every row here is a payment a producer marked paid, on the date it was marked.
 * lib/preferred-rate.ts says what this used to show instead and why that was
 * worth removing.
 */
export default async function PreferredRatesList({
  vendorId,
  category,
  limit = 3,
}: {
  vendorId: string;
  category: string;
  limit?: number;
}) {
  // Nested async server components render after the parent page wrapper has
  // returned, so this database read needs its own durable tenant scope.
  const rows = await runPageInTenantScope(() =>
    getPreferredRates({ vendorId, category, limit }),
  );
  if (!rows) return null;
  if (rows.length === 0) {
    return (
      <EmptyState
        title="No paid rates recorded."
        detail="Price history is built from what you actually paid this vendor, so an amount lands here the moment you mark their invoice paid. An invoice you have logged but not paid yet is not a rate, and a disputed one is not either, so neither appears until the money moves."
        action={{ label: "Open vendor invoices", href: "/app/vendors/invoices" }}
      />
    );
  }
  return (
    <ul className="space-y-1 text-xs">
      {rows.map((rate) => (
        <li key={rate.id} className="flex justify-between gap-3 text-chrome">
          <span>
            {formatCents(rate.rateCents, { currency: rate.currency })}
            {rate.unitLabel ? ` ${rate.unitLabel}` : ""}
            {/* The category the work was paid under, shown only when it is not
                the one this vendor carries today. A vendor gets recategorised
                and their real history stays readable rather than mislabelled. */}
            {rate.category !== category ? (
              <span className="text-muted"> · {rate.category}</span>
            ) : null}
          </span>
          <span className="text-muted">{rate.paidAt.toISOString().slice(0, 10)}</span>
        </li>
      ))}
    </ul>
  );
}
