/**
 * Copying an estimate.
 *
 * This lived inside app/api/estimates/[id]/duplicate/route.ts, where the only
 * way to exercise it was to stand up a session cookie and call the route. It is
 * a library now for one reason: the defect it used to have was a data defect,
 * and a data defect deserves a test against a real database.
 *
 * THE DEFECT. The create pinned `contactId`, `opportunityId` and `projectId` to
 * null. Duplicate is what a producer reaches for when a client asks for a
 * second version of the same job, the one moment they are MOST sure the copy
 * is for the same client, and it silently dropped who the estimate was for,
 * which opportunity it belonged to, and which project it fed. The producer
 * re-picked three ids by hand on every copy, and any one of them picked wrong
 * sent one client's numbers to another client.
 *
 * WHAT IS DELIBERATELY NOT COPIED:
 *  - `estimateNumber`: allocated fresh under the shared advisory lock.
 *  - `status`: always DRAFT. A copy of an ACCEPTED estimate is not accepted.
 *  - `validUntil`: a promise with a date on it. Re-offering the original's
 *    expiry on a fresh draft would be a claim nobody made.
 *  - client-facing tokens, `clientRespondedAt`, `clientMessage`: they belong to
 *    the conversation the source had, not to the copy.
 *  - `briefId`: the copy is a producer's manual variant, not a second
 *    scope-engine generation of the same brief.
 */
import { assertRelationTenantOrThrow } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { recomputeEstimateTotalsAndSyncScenario } from "@/lib/estimate-utils";
import { generateEstimateNumberInTx } from "@/lib/estimate-number";

/** Every field of the source the copy is allowed to read. */
export interface DuplicableEstimate {
  id: string;
  tenantId: string;
  clientId: string;
  contactId: string | null;
  opportunityId: string | null;
  projectId: string | null;
  title: string;
  shootDays: number | null;
  shootStartDate: Date | null;
  shootEndDate: Date | null;
  notes: string | null;
  clientNotes: string | null;
  viewMode: "DETAILED" | "SUMMARY";
  currency: string;
}

/**
 * The identity the copy inherits, as a pure function of the source.
 *
 * Separated from the write so the "what carries over" decision can be asserted
 * directly, without a database and without an HTTP request. Every field named
 * here is one a producer would otherwise re-enter.
 */
export function buildDuplicateEstimateData(
  source: DuplicableEstimate,
  estimateNumber: string,
) {
  return {
    // The copy stays in the source's tenant.
    tenantId: source.tenantId,
    // PE seam: clientId is a required PE extra (Client-FK Migration B).
    clientId: source.clientId,
    estimateNumber,
    // One "(Copy)", however many times a copy is copied.
    title: `${source.title.replace(/( \(Copy\))+$/, "")} (Copy)`,
    status: "DRAFT" as const,
    contactId: source.contactId,
    opportunityId: source.opportunityId,
    projectId: source.projectId,
    shootDays: source.shootDays,
    shootStartDate: source.shootStartDate,
    shootEndDate: source.shootEndDate,
    validUntil: null,
    notes: source.notes,
    clientNotes: source.clientNotes,
    // What the client sees (Detailed or Summary) and the money unit are part
    // of the estimate, so the copy keeps them rather than falling to defaults.
    viewMode: source.viewMode,
    currency: source.currency,
    // Recomputed from the copied lines below; never trusted from the source.
    totalCents: 0,
  };
}

type CreatedEstimate = NonNullable<
  Awaited<ReturnType<typeof loadCreatedEstimate>>
>;

function loadCreatedEstimate(id: string) {
  return prisma.estimate.findFirst({
    where: { id },
    include: { lineItems: { orderBy: { sortOrder: "asc" } } },
  });
}

export type DuplicateEstimateResult =
  | { ok: true; estimate: CreatedEstimate; sourceNumber: string | null }
  | { ok: false; reason: "not_found" };

/**
 * Copy `sourceId` within the caller's tenant.
 *
 * Runs inside the caller's tenant scope: `prisma` is the scoped client, so the
 * `findFirst` cannot reach another tenant's estimate and the create is stamped
 * for this one.
 */
export async function duplicateEstimate(
  sourceId: string,
): Promise<DuplicateEstimateResult> {
  const source = await prisma.estimate.findFirst({
    where: { id: sourceId },
    include: { lineItems: { orderBy: { sortOrder: "asc" } } },
  });
  if (!source) return { ok: false, reason: "not_found" };

  // The three ids below are relation FKs heading for a Prisma `data:` payload,
  // which the scoping extension does not inspect (check:tenancy H5). They come
  // off a row this tenant owns, so they should already be this tenant's; the
  // check makes "should" into "is", and costs three indexed lookups on a hand
  // action. A source carrying a foreign FK (only reachable through a past
  // injection) throws here instead of minting a second row that carries it.
  const contactId = await assertRelationTenantOrThrow(
    prisma.contact,
    source.contactId,
    "Contact",
  );
  const opportunityId = await assertRelationTenantOrThrow(
    prisma.opportunity,
    source.opportunityId,
    "Opportunity",
  );
  const projectId = await assertRelationTenantOrThrow(
    prisma.project,
    source.projectId,
    "Project",
  );

  const created = await prisma.$transaction(async (tx) => {
    const estimateNumber = await generateEstimateNumberInTx(tx, source.tenantId);

    const estimate = await tx.estimate.create({
      data: {
        ...buildDuplicateEstimateData(
          { ...source, contactId, opportunityId, projectId },
          estimateNumber,
        ),
      },
    });

    if (source.lineItems.length > 0) {
      await tx.estimateLineItem.createMany({
        data: source.lineItems.map((li) => ({
          tenantId: source.tenantId,
          estimateId: estimate.id,
          catalogItemId: li.catalogItemId,
          name: li.name,
          category: li.category,
          department: li.department,
          rateType: li.rateType,
          // PE seam: money columns are integer cents / basis points; a
          // DB-to-DB copy carries them across unchanged. Nothing is recomputed
          // from a dollar value here, so there is no rounding boundary to get
          // wrong (lib/estimate-line-math.ts owns the one that exists).
          unitRateCents: li.unitRateCents,
          quantity: li.quantity,
          days: li.days,
          lineTotalCents: li.lineTotalCents,
          sortOrder: li.sortOrder,
          notes: li.notes,
          baseRateCents: li.baseRateCents,
          markupBps: li.markupBps,
          isOwnerLabor: li.isOwnerLabor,
          // Dropping this silently took sales tax off every copied line.
          taxable: li.taxable,
        })),
      });
      await recomputeEstimateTotalsAndSyncScenario(tx, estimate.id);
    }

    return estimate;
  });

  // Re-read after the transaction so the caller sees the recomputed total and
  // the copied lines, not the pre-recompute create result.
  const full = await loadCreatedEstimate(created.id);
  if (!full) return { ok: false, reason: "not_found" };

  return { ok: true, estimate: full, sourceNumber: source.estimateNumber };
}
