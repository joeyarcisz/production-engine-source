/**
 * What a vendor was actually paid, and when.
 *
 * The vendor page carries a "Pricing Memory" panel whose own empty state
 * promises the producer that "every invoice logged against them adds the amount
 * and the date here, so the next quote can be checked against real history
 * instead of a guess."
 *
 * It was reading `VendorInvoice` directly, with no filter on whether the
 * invoice had ever been paid. Three separate untruths came out of that:
 *
 *   1. A disputed invoice, a voided invoice, and an invoice sitting untouched
 *      at `pending` all appeared as prices this workspace had paid. The one
 *      number a producer is most likely to have refused is the one most likely
 *      to be the highest, and it sat at the top of the list.
 *   2. The date beside each amount was `invoiceDate`, which is when the vendor
 *      billed. The field it filled is named `paidAt` and reads as a payment
 *      date.
 *   3. Every row was stamped with the vendor's CURRENT category, whatever the
 *      work had actually been.
 *
 * `PreferredRateHistory` already existed for exactly this, tenant-scoped and in
 * integer cents, indexed on (tenantId, vendorId, category) and (tenantId,
 * paidAt). Nothing had ever written a row to it. So the table stayed empty and
 * the panel filled itself from the nearest thing that looked similar.
 *
 * A rate is recorded at the one moment PE knows it is true: the payment status
 * transition into `paid`. Nowhere else.
 */
import type { Prisma } from "@prisma/client";
import { prisma } from "./prisma";
import { assertRelationTenantOrThrow } from "./admin-auth";
import { requireTenant } from "./tenant-context";

type RateClient = Pick<typeof prisma, "preferredRateHistory">;

export interface PreferredRateView {
  id: string;
  category: string;
  rateCents: number;
  currency: string;
  unitLabel: string | null;
  paidAt: Date;
}

/**
 * The category a rate is filed under.
 *
 * `Vendor.category` is a free-text column, `Vendor.vendorCategory` is the
 * relation, and either can be absent. The write and the read have to agree or
 * the panel silently loses rows, so both sides call this rather than each
 * spelling out its own coalesce.
 */
export function vendorRateCategory(vendor: {
  category?: string | null;
  vendorCategory?: { name: string } | null;
}): string {
  return vendor.category ?? vendor.vendorCategory?.name ?? "Uncategorized";
}

export interface RecordPaidRateInput {
  vendorId: string;
  category: string;
  rateCents: number;
  currency: string;
  unitLabel?: string | null;
  paidAt: Date;
  sourceInvoiceId: string;
}

/**
 * Records one paid rate, once.
 *
 * `paid` is a terminal state, and `canTransitionVendorPayment` deliberately
 * allows `from === to`, so a double-submitted "mark paid" runs the whole
 * transition again. The commitment ledger survives that because it upserts on a
 * natural key; a plain create here would not, and two rows for one invoice
 * would push real history out of a five-row list. The unique on
 * (tenantId, sourceInvoiceId) is what makes the replay harmless, and the upsert
 * is how it is spelled: the invoice is the identity of the payment.
 */
export async function recordPaidRate(
  input: RecordPaidRateInput,
  client: RateClient = prisma,
) {
  const { tenantId } = requireTenant();
  // The scoping extension stamps tenantId on the row it writes; it does not
  // check that the FK inside the payload points at this workspace. A rate
  // attached to a neighbouring workspace's vendor would be readable back
  // through any include on Vendor. Guarded here rather than at the call site
  // because a second caller cannot forget it. Throwing inside the payment
  // transaction rolls the transition back too, which is the right answer: a
  // payment to a vendor this workspace does not have is not a payment.
  await assertRelationTenantOrThrow(prisma.vendor, input.vendorId, "Vendor");
  const data = {
    tenantId,
    vendorId: input.vendorId,
    category: input.category,
    rateCents: input.rateCents,
    currency: input.currency,
    unitLabel: input.unitLabel ?? null,
    paidAt: input.paidAt,
    sourceInvoiceId: input.sourceInvoiceId,
  } satisfies Prisma.PreferredRateHistoryUncheckedCreateInput;
  return client.preferredRateHistory.upsert({
    where: {
      tenantId_sourceInvoiceId: { tenantId, sourceInvoiceId: input.sourceInvoiceId },
    },
    create: data,
    update: data,
  });
}

/**
 * The most recent rates paid to one vendor.
 *
 * Filtered by vendor and not by category. Each row stores the category it was
 * paid under, and a vendor's category can be edited afterwards, so narrowing to
 * the vendor's category as it stands today would hide payments that genuinely
 * happened the moment somebody renames a category. The caller passes its
 * `category` so the list can mark the rows that came from other work; it is a
 * label, never a filter.
 */
export async function getPreferredRates(input: {
  vendorId: string;
  category: string;
  limit: number;
}): Promise<PreferredRateView[]> {
  const rows = await prisma.preferredRateHistory.findMany({
    where: { vendorId: input.vendorId },
    orderBy: [{ paidAt: "desc" }, { createdAt: "desc" }],
    take: input.limit,
    select: {
      id: true,
      category: true,
      rateCents: true,
      currency: true,
      unitLabel: true,
      paidAt: true,
    },
  });
  return rows;
}
