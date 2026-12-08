import { prisma } from "./prisma";

export type BillingReadinessCategory =
  | "scope"
  | "commitments"
  | "delivery"
  | "payroll"
  | "paper"
  | "rights"
  | "actualization"
  | "crew";

export interface BillingReadinessCheck {
  name: string;
  category: BillingReadinessCategory;
  passed: boolean;
  blocking: boolean;
  details: string;
}

export interface BillingReadinessResult {
  projectId: string;
  ready: boolean;
  checks: BillingReadinessCheck[];
  blockingCount: number;
  warningCount: number;
  runAt: Date;
}

/**
 * Max age of an ActualizationSummary before it counts as stale (days).
 */
const ACTUALIZATION_STALE_DAYS = 14;

/**
 * Computes the KB-derived billing readiness guidance for a project.
 *
 * Checks (order matters for UI display):
 *   1. scope, all ChangeOrders in terminal states (no draft / submitted left)
 *   2. commitments, every non-cancelled VendorCommitment has VendorCloseout.state = closed
 *   3. delivery, every Deliverable has at least one delivered VersionVariant +
 *                     matching DeliveryReceipt, with no active ReleaseHolds
 *   4. payroll: PayrollCloseout.state = closed
 *   5. paper, no OpenIssue with status=open AND severity=high (needs attention)
 *                     (medium severity issues count as warnings)
 *   6. rights, no expired RightsWindow still referenced by an unreleased ReleaseHold
 *   7. actualization: ActualizationSummary exists AND computedAt < 14 days ago
 *                     (stale summary is a warning)
 *   8. crew, every ProjectCrew with a non-null bookingStatus is in
 *                     terminal state (paid or cancelled). Rows with NULL
 *                     bookingStatus are skipped, they predate the lifecycle
 *                     and aren't expected to flow through it.
 *
 * `ready` is informational and true when every high-attention check passes.
 */
export async function computeBillingReadiness(
  projectId: string,
): Promise<BillingReadinessResult> {
  const runAt = new Date();

  const checks: BillingReadinessCheck[] = [
    await scopeCheck(projectId),
    await commitmentsCheck(projectId),
    await deliveryCheck(projectId),
    await payrollCheck(projectId),
    await paperCheck(projectId),
    await rightsCheck(projectId, runAt),
    await actualizationCheck(projectId, runAt),
    await crewBookingCheck(projectId),
  ];

  const blockingFails = checks.filter((c) => c.blocking && !c.passed);
  const warningFails = checks.filter((c) => !c.blocking && !c.passed);
  const ready = blockingFails.length === 0;

  return {
    projectId,
    ready,
    checks,
    blockingCount: blockingFails.length,
    warningCount: warningFails.length,
    runAt,
  };
}

async function scopeCheck(projectId: string): Promise<BillingReadinessCheck> {
  const pending = await prisma.changeOrder.count({
    where: { projectId, status: { in: ["draft", "submitted"] } },
  });
  return {
    name: "Change orders resolved",
    category: "scope",
    passed: pending === 0,
    blocking: true,
    details:
      pending === 0
        ? "All change orders are in terminal states."
        : `${pending} change order${pending === 1 ? " is" : "s are"} still open.`,
  };
}

async function commitmentsCheck(
  projectId: string,
): Promise<BillingReadinessCheck> {
  const commitments = await prisma.vendorCommitment.findMany({
    where: {
      projectId,
      status: { not: "cancelled" },
    },
    select: {
      id: true,
      closeouts: {
        select: { state: true },
        take: 1,
        orderBy: { updatedAt: "desc" },
      },
    },
  });
  const notClosed = commitments.filter(
    (c) => c.closeouts[0]?.state !== "closed",
  );
  return {
    name: "Vendor closeouts complete",
    category: "commitments",
    passed: notClosed.length === 0,
    blocking: true,
    details:
      notClosed.length === 0
        ? `${commitments.length} vendor commitment${commitments.length === 1 ? " is" : "s are"} fully closed.`
        : `${notClosed.length} vendor commitment${notClosed.length === 1 ? "" : "s"} not yet closed (reopened counts as open).`,
  };
}

async function deliveryCheck(
  projectId: string,
): Promise<BillingReadinessCheck> {
  const deliverables = await prisma.deliverable.findMany({
    where: { projectId },
    select: {
      id: true,
      title: true,
      versionVariants: {
        select: {
          id: true,
          status: true,
          trafficPackages: {
            select: { deliveryReceipts: { select: { id: true } } },
          },
        },
      },
      releaseHolds: {
        where: { releasedAt: null },
        select: { id: true },
      },
    },
  });

  const failures: string[] = [];
  for (const deliverable of deliverables) {
    if (deliverable.releaseHolds.length > 0) {
      failures.push(`${deliverable.title}: active release hold`);
      continue;
    }
    const hasDelivered = deliverable.versionVariants.some(
      (variant) =>
        variant.status === "delivered" &&
        variant.trafficPackages.some(
          (trafficPackage) => trafficPackage.deliveryReceipts.length > 0,
        ),
    );
    if (!hasDelivered) {
      failures.push(`${deliverable.title}: no delivered version with receipt`);
    }
  }

  return {
    name: "Deliveries confirmed",
    category: "delivery",
    passed: failures.length === 0,
    blocking: true,
    details:
      failures.length === 0
        ? `All ${deliverables.length} deliverable${deliverables.length === 1 ? " has" : "s have"} a delivered version with receipt.`
        : failures.join("; "),
  };
}

async function payrollCheck(projectId: string): Promise<BillingReadinessCheck> {
  const payroll = await prisma.payrollCloseout.findFirst({
    where: { projectId },
    select: { state: true },
  });
  const passed = payroll?.state === "closed";
  return {
    name: "Payroll closed",
    category: "payroll",
    passed,
    blocking: true,
    details: payroll
      ? passed
        ? "Payroll is closed."
        : `Payroll closeout is in \`${payroll.state}\` state; closing it will improve billing confidence.`
      : "Crew payroll has not been closed out on this job.",
  };
}

async function paperCheck(projectId: string): Promise<BillingReadinessCheck> {
  const highOpen = await prisma.openIssue.count({
    where: {
      projectId,
      status: "open",
      severity: "high",
    },
  });
  const mediumOpen = await prisma.openIssue.count({
    where: {
      projectId,
      status: "open",
      severity: "medium",
    },
  });
  const passed = highOpen === 0 && mediumOpen === 0;
  return {
    name: "Open issues resolved",
    category: "paper",
    passed,
    // high-severity issues need attention; medium issues are warnings only.
    blocking: highOpen > 0,
    details:
      highOpen > 0
        ? `${highOpen} high-severity open issue${highOpen === 1 ? "" : "s"} recommended before billing.`
        : mediumOpen > 0
          ? `${mediumOpen} medium-severity open issue${mediumOpen === 1 ? "" : "s"} outstanding (warning only).`
          : "No open issues.",
  };
}

async function rightsCheck(
  projectId: string,
  now: Date,
): Promise<BillingReadinessCheck> {
  const expired = await prisma.rightsWindow.findMany({
    where: { projectId, endsAt: { lt: now } },
    select: {
      deliverableId: true,
      deliverable: {
        select: {
          releaseHolds: {
            where: { releasedAt: null },
            select: { id: true },
          },
        },
      },
    },
  });
  const withActiveHold = expired.filter(
    (rights) => rights.deliverable.releaseHolds.length > 0,
  );

  return {
    name: "Rights clearances current",
    category: "rights",
    passed: withActiveHold.length === 0,
    blocking: true,
    details:
      withActiveHold.length === 0
        ? "No expired rights windows with active holds."
        : `${withActiveHold.length} expired rights window${withActiveHold.length === 1 ? "" : "s"} still on active hold.`,
  };
}

async function crewBookingCheck(
  projectId: string,
): Promise<BillingReadinessCheck> {
  // Only consider rows that have entered the lifecycle (bookingStatus is
  // non-null). Legacy rows (NULL) are out of scope, they predate the
  // tracking column and weren't routed through suggested→held→booked.
  const rows = await prisma.projectCrew.findMany({
    where: {
      projectId,
      bookingStatus: { not: null },
    },
    select: { id: true, name: true, role: true, bookingStatus: true },
  });

  if (rows.length === 0) {
    return {
      name: "Crew bookings closed",
      category: "crew",
      passed: true,
      blocking: false,
      details: "No crew rows in the booking lifecycle.",
    };
  }

  const open = rows.filter(
    (r) => r.bookingStatus !== "paid" && r.bookingStatus !== "cancelled",
  );

  return {
    name: "Crew bookings closed",
    category: "crew",
    passed: open.length === 0,
    blocking: true,
    details:
      open.length === 0
        ? `${rows.length} crew booking${rows.length === 1 ? "" : "s"} closed (paid or cancelled).`
        : `${open.length} crew row${open.length === 1 ? "" : "s"} still open: ${open
            .slice(0, 3)
            .map((r) => `${r.name} (${r.bookingStatus})`)
            .join(", ")}${open.length > 3 ? "…" : ""}.`,
  };
}

async function actualizationCheck(
  projectId: string,
  now: Date,
): Promise<BillingReadinessCheck> {
  const summary = await prisma.actualizationSummary.findFirst({
    where: { projectId },
    select: { computedAt: true },
  });

  if (!summary) {
    // Treated as warning for consistency with the stale case.
    // The billing-readiness check endpoint self-heals by calling
    // persistActualizationSummary before this runs, so "missing" should be
    // rare, it only appears if someone hits computeBillingReadiness from a
    // code path that bypasses the check endpoint.
    return {
      name: "Actuals summary",
      category: "actualization",
      passed: false,
      blocking: false,
      details: "Actuals have not been added up for this job yet.",
    };
  }

  const ageDays = (now.getTime() - summary.computedAt.getTime()) / 86_400_000;
  const stale = ageDays > ACTUALIZATION_STALE_DAYS;

  return {
    name: "Actuals summary",
    category: "actualization",
    passed: !stale,
    blocking: false, // stale summary is a warning
    details: stale
      ? `Last added up ${Math.floor(ageDays)} days ago, which is out of date after ${ACTUALIZATION_STALE_DAYS} days.`
      : `Last added up ${Math.floor(ageDays)} days ago.`,
  };
}
