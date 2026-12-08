import { NextResponse } from "next/server";
import { prisma } from "./prisma";

/**
 * A wrapped DPR is a historical record. Every capture surface that hangs off a
 * report has to refuse a write once the day is closed, or the record keeps
 * moving after the producer was told it stopped.
 *
 * The finance case is the sharp one. `POST /api/shoot/hot-costs` mirrors a
 * CommitmentLedgerEntry onto the project budget, and `lib/dpr-actualization.ts`
 * materializes approved hot costs exactly once, during wrap. A hot cost written
 * after wrap lands on the budget and never reaches that pass, so the Budget tab
 * and the actualization ledger disagree with no signal that they should.
 *
 * The report-scoped child routes (`setups`, `meal-events`, `company-moves`)
 * already load the parent report for its projectId and guard inline. This helper
 * is for the three project-scoped routes that take an optional `dprId` and had
 * no reason to read the parent at all.
 *
 * An absent `dprId` is intentional, not an oversight: hot costs and set issues
 * are logged with no report attached from `/shoot/hot-costs` and `/shoot/issues`.
 * There is no parent to lock, so those pass through.
 *
 * Ported from GLM Admin `lib/dpr-lock.ts` (donor commit 763c40de,
 * "fix(shoot): make wrap actually close the daily production report").
 *
 * PE seam: `dprId` is a client-supplied relation FK, so this is also the
 * tenant pre-check for it. The donor let an unresolvable `dprId` fall through
 * to the foreign key; here a bare-id lookup that misses inside the caller's
 * tenant is a cross-tenant FK injection attempt and gets 404, matching
 * `assertProjectTenant` in `lib/admin-auth.ts`. Scoped bare-id lookups use
 * `findFirst` with an explicit `tenantId`, never `findUnique`.
 */
export async function assertDprWritable(
  dprId: string | null | undefined,
  callerTenantId: string | null | undefined,
  projectId?: string | null,
): Promise<NextResponse | null> {
  if (!dprId) return null;

  if (!callerTenantId) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  const dpr = await prisma.dailyProductionReport.findFirst({
    where: { id: dprId, tenantId: callerTenantId },
    select: { status: true, projectId: true },
  });

  // 404 (not 403) so we do not confirm the report exists to a foreign tenant.
  if (!dpr) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  // The three project-scoped routes take `projectId` and `dprId` as separate
  // fields, so a request can name a report that belongs to a different project
  // in the same workspace. Nothing downstream noticed: the row was written with
  // the body's projectId and the other project's dprId, so a hot cost showed up
  // on one project's budget and on another project's daily report. The report
  // is already loaded here, so the check is a comparison, not a second query.
  if (projectId && dpr.projectId !== projectId) {
    return NextResponse.json(
      {
        error:
          "That daily production report belongs to another project. " +
          "Pick a report on this project.",
      },
      { status: 409 },
    );
  }

  if (dpr.status !== "wrapped") return null;

  // Same status code and wording as the three report-scoped child routes, so a
  // producer who trips it reads one sentence no matter which form they pressed.
  return NextResponse.json(
    { error: "Cannot modify a wrapped DPR" },
    { status: 409 },
  );
}
