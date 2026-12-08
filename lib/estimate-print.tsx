/**
 * Shared print/preview rendering for an Estimate.
 *
 * Used by:
 *  - app/app/estimates/[id]/preview/page.tsx (producer's Print Estimate view)
 *  - app/estimate/[token]/print/page.tsx     (client-facing printable copy)
 *
 * Both routes do the same Prisma fetch (ESTIMATE_PRINT_INCLUDE) and then render
 * <EstimatePrintBody />. Follows the shape lib/call-sheet-print.tsx
 * established, for the same reason: two hand-written renderers of one document
 * agree on the day they are written and drift on the day one of them changes,
 * and the producer finds out when the client's copy is missing a line.
 *
 * The producer's preview is therefore not an approximation of what the client
 * gets. It is the same component, reading the same columns, honouring the same
 * Estimate.viewMode, so a SUMMARY estimate hides its line detail in the
 * preview exactly as it does for the client.
 */

import type { Prisma } from "@prisma/client";
import {
  PrintDocShell,
  PrintTitle,
  PrintMetaGrid,
  PrintSection,
  PrintTh,
  PrintTd,
  PrintDisclaimer,
} from "@/components/shared/PrintDocShell";
import { CATEGORY_ORDER, CATEGORY_LABELS } from "@/lib/catalog-constants";
import { formatAdminDate } from "@/lib/dates";
import { formatLineItemRateExpression } from "@/lib/estimate-portal";
import { formatEstimateShootWindow } from "@/lib/estimate-shoot-window";
import { formatCents } from "@/lib/money";
import { stripScenarioLabel } from "@/lib/scenario-options";
import { getWorkspaceBrand, type WorkspaceBrand } from "@/lib/tenant-branding";
import { withTenant } from "@/lib/tenant-context";
import { prisma } from "@/lib/prisma";

import { toPublicClientNotes, toPublicEstimateTitle } from "@/lib/estimate-portal";
// ─────────────────────────────────────────────────────────────
// Prisma include shape (shared so both routes fetch consistently)
// ─────────────────────────────────────────────────────────────

export const ESTIMATE_PRINT_INCLUDE = {
  // isDefault marks the reserved "Unassigned" client every estimate is created
  // on before a real one is known (lib/crm.ts). It is an internal bucket, so
  // the printed copy has to be able to tell it from a client's actual name.
  client: { select: { name: true, isDefault: true } },
  contact: { select: { name: true, company: true } },
  lineItems: {
    // Same deterministic order as every other estimate read. sortOrder alone
    // returns ties in an arbitrary order, so a printed copy could list rows in
    // a different order than the builder showed.
    orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
  },
} satisfies Prisma.EstimateInclude;

export type EstimateForPrint = Prisma.EstimateGetPayload<{
  include: typeof ESTIMATE_PRINT_INCLUDE;
}>;

// ─────────────────────────────────────────────────────────────
// Rendering
// ─────────────────────────────────────────────────────────────

type PrintLine = EstimateForPrint["lineItems"][number];

/**
 * Group rows into the sections they print under, in the same fixed order the
 * builder shows. Reusing CATEGORY_ORDER is what keeps the printed document and
 * the screen the producer built it on in the same sequence.
 */
function sectionsOf(lineItems: readonly PrintLine[]) {
  return CATEGORY_ORDER.map((category) => ({
    category,
    label: CATEGORY_LABELS[category] || (category as string),
    items: foldFeeSection(
      category,
      lineItems.filter((li) => li.category === category),
    ),
  })).filter((section) => section.items.length > 0);
}

/**
 * The production-fee section (base fee, contingency, any other percent line)
 * prints as one "Production fee" row equal to its subtotal, matching the
 * client portal, so a client never reads "Contingency" or the fee math.
 */
function foldFeeSection(
  category: string,
  items: PrintLine[],
): PrintLine[] {
  if (category !== "PRODUCTION_FEE" || items.length === 0) return items;
  return [
    {
      ...items[0],
      name: "Production fee",
      department: null,
      taxable: items.some((li) => li.taxable),
      lineTotalCents: subtotalCents(items),
    },
  ];
}

function subtotalCents(items: readonly PrintLine[]): number {
  return items.reduce((sum, li) => sum + li.lineTotalCents, 0);
}

/**
 * The rate expression a client reads next to a line.
 *
 * PE seam (C2): the columns are integer cents, and `unitRateCents` carries
 * basis points on PERCENT_OF_* lines and cents-per-mile x 100 on PER_MILE
 * lines. Divide by 100 exactly once, here, which lands on the mixed-unit shape
 * lib/estimate-portal expects. This is the same helper the client portal uses,
 * so the printed arithmetic and the on-screen arithmetic cannot disagree.
 */
function rateExpression(li: PrintLine): string {
  // Percent-of-budget math ("20% of $26,300") is how the producer prices, not
  // something the client reads; the amount column carries the dollars.
  if (li.rateType.startsWith("PERCENT_OF_")) return "";
  return formatLineItemRateExpression({
    rateType: li.rateType,
    unitRate: li.unitRateCents / 100,
    quantity: li.quantity,
    days: li.days,
    lineTotal: li.lineTotalCents / 100,
  });
}

function DetailedLines({ items }: { items: readonly PrintLine[] }) {
  return (
    // Fixed layout with set Rate and Amount widths, so those columns sit at
    // the same place in every section instead of each table sizing its own.
    <table className="w-full table-fixed text-xs sm:text-sm">
      <colgroup>
        <col />
        <col className="w-44" />
        <col className="w-28" />
      </colgroup>
      <thead>
        <tr className="border-b border-gray-300">
          <PrintTh>Item</PrintTh>
          <PrintTh className="text-right">Rate</PrintTh>
          <PrintTh className="text-right">Amount</PrintTh>
        </tr>
      </thead>
      <tbody>
        {items.map((li) => {
          const expression = rateExpression(li);
          return (
            <tr key={li.id} className="border-t border-gray-200">
              <PrintTd>
                <span className="text-black">{li.name}</span>
                {li.department ? (
                  <span className="block text-[10px] text-gray-600">
                    {li.department}
                  </span>
                ) : null}
                {li.taxable ? (
                  <span className="block text-[10px] text-gray-600">
                    Taxable
                  </span>
                ) : null}
              </PrintTd>
              {/* An expression that cannot be made to close against the stored
                  total prints as nothing rather than as arithmetic a client
                  could read as a claim. The amount is always authoritative. */}
              <PrintTd className="text-right whitespace-nowrap text-gray-700">
                {expression}
              </PrintTd>
              <PrintTd className="text-right whitespace-nowrap font-medium text-black">
                {formatCents(li.lineTotalCents)}
              </PrintTd>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

async function EstimatePrintBodyInner({
  estimate,
  brand,
  sentWithFrom,
}: {
  estimate: EstimateForPrint;
  brand?: WorkspaceBrand;
  sentWithFrom?: string | null;
}) {
  const [resolvedBrand, config] = await Promise.all([
    brand ? Promise.resolve(brand) : getWorkspaceBrand(),
    prisma.tenantConfig.findFirst({ select: { salesTaxBps: true } }),
  ]);
  const sections = sectionsOf(estimate.lineItems);
  const isSummary = estimate.viewMode === "SUMMARY";
  /*
   * Every estimate carries a client because Estimate.clientId is required, and
   * one created before a client is known adopts the tenant's reserved
   * "Unassigned" bucket (ensureUnassignedClient in lib/crm.ts). That is a
   * placeholder for a missing value, so printing its name told the client
   * "Client: Unassigned" on their own estimate.
   *
   * Null instead, which is how every other cell here reports a value it does
   * not have. PrintMetaGrid drops falsy cells, so the row disappears rather
   * than naming the bucket.
   */
  const clientName =
    estimate.contact?.company ??
    (estimate.client?.isDefault ? null : estimate.client?.name) ??
    null;
  const preTaxCents = estimate.totalCents;
  const taxableSubtotalCents = estimate.lineItems.reduce(
    (sum, line) => sum + (line.taxable ? line.lineTotalCents : 0),
    0,
  );
  const salesTaxBps = config?.salesTaxBps ?? 0;
  const taxCents = Math.round((taxableSubtotalCents * salesTaxBps) / 10_000);
  const totalWithTaxCents = preTaxCents + taxCents;

  return (
    <PrintDocShell
      brand={{
        companyName: resolvedBrand.companyName,
        logoUrl: resolvedBrand.logoUrl,
        accentColor: resolvedBrand.accentColor,
        email: resolvedBrand.email,
      }}
      clientName={clientName}
      sentWithFrom={sentWithFrom}
    >
      <PrintTitle title={stripScenarioLabel(toPublicEstimateTitle(estimate.title))} />

      <PrintMetaGrid
        cells={[
          { label: "Estimate", value: estimate.estimateNumber ?? null },
          // Who it is for, then when: status is the producer's bookkeeping and
          // "Draft" on the client's own copy read as unfinished.
          {
            label: "Prepared For",
            value:
              [clientName, estimate.contact?.name].filter(Boolean).join(", ") ||
              null,
          },
          { label: "Date", value: formatAdminDate(new Date()) },
          {
            label: "Shoot Dates",
            value: formatEstimateShootWindow(
              estimate.shootStartDate,
              estimate.shootEndDate,
            ),
          },
          {
            label: "Shoot Days",
            value:
              estimate.shootDays != null ? String(estimate.shootDays) : null,
          },
          {
            label: "Valid Until",
            // formatAdminDate, not toISOString().slice(0, 10): the second
            // renders the UTC calendar day, so a date that is Dec 31 locally
            // prints as Jan 1.
            value: estimate.validUntil
              ? formatAdminDate(estimate.validUntil)
              : null,
          },
        ]}
      />

      {sections.length === 0 ? (
        <PrintSection title="Estimate">
          <p className="text-xs text-gray-600">
            This estimate has no line items yet.
          </p>
        </PrintSection>
      ) : (
        sections.map((section) => (
          <PrintSection key={section.category} title={section.label}>
            {/* SUMMARY is the client-facing view mode: section totals only, no
                line detail. The producer's preview honours it too, because the
                point of a preview is to show what the client will receive. */}
            {isSummary ? (
              <div className="flex items-baseline justify-between px-2 py-1.5 text-xs sm:text-sm">
                {/* Section total only, as the portal's Summary shows it. */}
                <span className="text-gray-700">Subtotal</span>
                <span className="font-medium text-black">
                  {formatCents(subtotalCents(section.items))}
                </span>
              </div>
            ) : (
              <>
                <DetailedLines items={section.items} />
                <div className="flex items-baseline justify-between border-t border-gray-300 px-2 py-1.5 text-xs">
                  <span className="font-heading uppercase tracking-[0.06em] text-[10px] font-semibold text-gray-700">
                    {section.label} Subtotal
                  </span>
                  <span className="font-medium text-black">
                    {formatCents(subtotalCents(section.items))}
                  </span>
                </div>
              </>
            )}
          </PrintSection>
        ))
      )}

      <section className="mt-5 border-t-2 border-black pt-3">
        <dl className="ml-auto max-w-sm space-y-1 text-xs sm:text-sm">
          {/* No tax, no tax rows: "Estimated sales tax (0.00%) $0.00" is noise. */}
          {taxCents > 0 ? (
            <>
              <div className="flex items-baseline justify-between gap-6">
                <dt className="text-gray-700">Pre-tax estimate</dt>
                <dd className="font-medium text-black">{formatCents(preTaxCents)}</dd>
              </div>
              <div className="flex items-baseline justify-between gap-6">
                <dt className="text-gray-700">
                  Estimated sales tax ({(salesTaxBps / 100).toFixed(2)}%)
                </dt>
                <dd className="font-medium text-black">{formatCents(taxCents)}</dd>
              </div>
            </>
          ) : null}
          <div className="flex items-baseline justify-between gap-6 border-t border-gray-300 pt-2">
            <dt className="font-heading uppercase tracking-[0.1em] text-sm font-bold text-black">
              Estimated total
            </dt>
            <dd className="text-xl font-bold text-black">
              {formatCents(totalWithTaxCents)}
            </dd>
          </div>
        </dl>
      </section>

      {estimate.clientNotes ? (
        <PrintSection title="Notes">
          <p className="whitespace-pre-wrap px-2 py-1 text-xs text-black sm:text-sm">
            {toPublicClientNotes(estimate.clientNotes)}
          </p>
        </PrintSection>
      ) : null}

      {estimate.validUntil ? (
        <PrintDisclaimer>
          Pricing on this estimate is held until{" "}
          {formatAdminDate(estimate.validUntil)}.
        </PrintDisclaimer>
      ) : null}
    </PrintDocShell>
  );
}

/**
 * PE seam: this component performs its own reads (the workspace brand), and a
 * Server Component's body can be deferred past the caller's scope. Re-enter
 * the estimate's own tenant so those reads stay inside it, matching
 * CallSheetPrintBody.
 */
export async function EstimatePrintBody(props: {
  estimate: EstimateForPrint;
  brand?: WorkspaceBrand;
  sentWithFrom?: string | null;
}) {
  return withTenant({ tenantId: props.estimate.tenantId }, () =>
    EstimatePrintBodyInner(props),
  );
}
