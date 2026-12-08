import type { ProjectStatus, VendorPaymentState } from "@prisma/client";
import type { prisma } from "@/lib/prisma";

/**
 * The on-set page's "Waiting on you" list: vendor invoices that still need a
 * payment decision, across a tenant's active projects, soonest due first.
 *
 * Pulled out of app/app/on-set/page.tsx so it can be exercised directly
 * against a real database (tests/platform/on-set.test.ts) rather than only
 * through a rendered page. Takes `tenantId` explicitly and filters every
 * query on it, the same defense-in-depth other tenant-scoped lib functions
 * keep (e.g. lib/receipt-actualization.ts's syncReceiptActualization):
 * correct even if called outside a `withTenant` scope, and directly testable
 * against two tenants without one leaking into the other's count.
 */

/**
 * The jobs On set works against: every open one, from prep through wrap.
 * `ACTIVE` is the original status; the rest are the lifecycle a project
 * moves through (lib/production-types.ts). Complete, closed and archived
 * jobs are done.
 */
export const ON_SET_PROJECT_STATUSES: ProjectStatus[] = ["ACTIVE", "pre_production", "production", "post_production", "wrap"];

/**
 * The job On set opens on: the one asked for, else the one whose dates hold
 * today (shooting today beats prepping), else the first (most recently
 * touched).
 */
export function pickOnSetProject<P extends { id: string; status: ProjectStatus; startDate: Date | null; endDate: Date | null }>(
  projects: P[],
  requestedId: string | undefined,
  now: Date = new Date(),
): P | null {
  if (projects.length === 0) return null;
  const requested = requestedId ? projects.find((p) => p.id === requestedId) : undefined;
  if (requested) return requested;
  const today = now.toISOString().slice(0, 10);
  const holdsToday = (p: P) =>
    Boolean(p.startDate) &&
    p.startDate!.toISOString().slice(0, 10) <= today &&
    (p.endDate ?? p.startDate)!.toISOString().slice(0, 10) >= today;
  return (
    projects.find((p) => holdsToday(p) && p.status === "production") ??
    projects.find(holdsToday) ??
    projects.find((p) => p.status === "production") ??
    projects[0]
  );
}

export interface WaitingOnYouInvoice {
  id: string;
  vendorName: string;
  amountCents: number;
  dueDate: Date | null;
  state: VendorPaymentState;
  projectId: string;
  projectName: string;
}

export interface WaitingOnYouResult {
  /** Every matching invoice across the tenant, not capped. */
  count: number;
  /** The window actually shown, soonest due first, at most `cap` rows. */
  invoices: WaitingOnYouInvoice[];
}

const DEFAULT_CAP = 20;

/**
 * A client shaped like the app's own scoped Prisma client, narrowed to the
 * one delegate this reads. The scoped client (`lib/prisma.ts`'s `prisma`)
 * and an unscoped test client have different extension types that are
 * otherwise not assignable to each other; narrowing to just `vendorInvoice`,
 * the same move lib/vendor-invoice-actualization.ts makes for its own
 * transaction client, is what lets either be passed here.
 */
type VendorInvoiceClient = Pick<typeof prisma, "vendorInvoice">;

export async function getWaitingOnYouInvoices(
  client: VendorInvoiceClient,
  tenantId: string,
  cap: number = DEFAULT_CAP,
): Promise<WaitingOnYouResult> {
  // Excludes: `paid` and `voided` invoices (nothing left to decide), any
  // invoice on a soft-deleted or finished project, and, by the explicit
  // `tenantId` on every leg of the where, any invoice outside this tenant.
  const where = {
    tenantId,
    purchaseOrder: {
      project: { tenantId, deletedAt: null, status: { in: ON_SET_PROJECT_STATUSES } },
    },
    paymentStatuses: {
      some: { tenantId, state: { notIn: ["paid", "voided"] as VendorPaymentState[] } },
    },
  };

  const [count, rows] = await Promise.all([
    client.vendorInvoice.count({ where }),
    client.vendorInvoice.findMany({
      where,
      select: {
        id: true,
        amountCents: true,
        dueDate: true,
        vendor: { select: { name: true } },
        paymentStatuses: {
          orderBy: { updatedAt: "desc" },
          take: 1,
          select: { state: true },
        },
        purchaseOrder: {
          select: { project: { select: { id: true, name: true } } },
        },
      },
      // Soonest due date first, i.e. the most urgent decision at the top.
      // Nulls (no due date on file) sort last: an invoice with no date is
      // not more pressing than one that is actually overdue.
      orderBy: [{ dueDate: { sort: "asc", nulls: "last" } }],
      take: cap,
    }),
  ]);

  return {
    count,
    invoices: rows.map((row) => ({
      id: row.id,
      vendorName: row.vendor.name,
      amountCents: row.amountCents,
      dueDate: row.dueDate,
      state: row.paymentStatuses[0]?.state ?? "pending",
      projectId: row.purchaseOrder.project?.id ?? "",
      projectName: row.purchaseOrder.project?.name ?? "Unknown project",
    })),
  };
}
