import { prisma } from "@/lib/prisma";
import { getWrapProject, isWrapReadOnly } from "@/lib/wrap-access";
import ClosedProjectBanner from "@/components/wrap/ClosedProjectBanner";
import { notFound } from "next/navigation";
import ArchiveReadinessPanel from "@/components/admin/wrap/ArchiveReadinessPanel";
import VendorCloseoutStateChip from "@/components/admin/wrap/VendorCloseoutStateChip";
import VendorCloseoutForm from "@/components/admin/wrap/VendorCloseoutForm";
import PayrollCloseoutStateChip from "@/components/admin/wrap/PayrollCloseoutStateChip";
import PayrollCloseoutForm from "@/components/admin/wrap/PayrollCloseoutForm";
import PayrollCloseoutActions from "@/components/admin/wrap/PayrollCloseoutActions";
import VendorCloseoutActions from "@/components/admin/wrap/VendorCloseoutActions";
import CrewPaymentPanel from "@/components/admin/wrap/CrewPaymentPanel";
import { countCrewDaysWorked } from "@/lib/crew-payment-cost";
import { AdminPaperPage } from "@/components/admin/AdminPaper";
import { EmptyState } from "@/components/app/EmptyState";
import { formatCentsOrPlaceholder } from "@/lib/money";
import { formatAdminDateIso } from "@/lib/dates";

export const metadata = { title: "Project closeouts · Production Engine" };

// Closeout *Cents columns are integer cents; divide exactly once, here.
function formatDollars(value: number | null | undefined): string {
  return formatCentsOrPlaceholder(value, "--");
}

// The workspace's calendar day, not the UTC one: payroll issued at 11 PM in
// Chicago reads as that day, not the next. runPageInTenantScope below stamps
// TenantConfig.ianaTimezone into the scope that formatAdminDateIso reads.
function formatDate(d: Date | null): string {
  if (!d) return "--";
  return formatAdminDateIso(d);
}

async function ProjectWrapCloseoutsPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;

  // getWrapProject, NOT getActiveProject: closing a project writes `deletedAt`,
  // and getActiveProject filters on `deletedAt: null`, so this page used to 404
  // the instant the producer pressed Close. Wrap has to survive its own
  // terminal action, because these records are the artifacts OF closing.
  const project = await getWrapProject(id);
  if (!project) notFound();
  const readOnly = isWrapReadOnly(project);

  const [vendorCommitments, payrollCloseout, projectCrewRows, callSheets] = await Promise.all([
    prisma.vendorCommitment.findMany({
      where: { projectId: id, status: { not: "cancelled" } },
      include: {
        vendor: { select: { name: true } },
        closeouts: true,
      },
      orderBy: { createdAt: "asc" },
    }),
    prisma.payrollCloseout.findFirst({
      where: { projectId: id },
      include: {
      },
    }),
    prisma.projectCrew.findMany({
      where: { projectId: id },
      orderBy: [{ bookingStatus: "asc" }, { createdAt: "asc" }],
      select: {
        id: true,
        crewMemberId: true,
        name: true,
        role: true,
        bookingStatus: true,
        dayRateCents: true,
        kitFeeCents: true,
      },
    }),
    // Same day count the wrap page and the crew invoice use, so a paid gaffer
    // reads the same $2,600 here as on the wrap page instead of $0.
    prisma.callSheet.findMany({
      where: { projectId: id },
      select: { shootDate: true, crewCalls: { select: { crewMemberId: true } } },
    }),
  ]);
  const sheetDays = callSheets.map((sheet) => ({
    shootDate: sheet.shootDate,
    crewMemberIds: sheet.crewCalls.map((call) => call.crewMemberId),
  }));
  const projectCrew = projectCrewRows.map((crew) => ({
    id: crew.id,
    crewMemberId: crew.crewMemberId,
    name: crew.name,
    role: crew.role,
    bookingStatus: crew.bookingStatus,
    dayRate: crew.dayRateCents === null ? null : crew.dayRateCents / 100,
    kitFee: crew.kitFeeCents === null ? null : crew.kitFeeCents / 100,
    daysWorked: countCrewDaysWorked(sheetDays, crew.crewMemberId),
  }));

  return (
    <AdminPaperPage width="wide">
      {readOnly && (
        <ClosedProjectBanner
          projectId={project.id}
          closedAt={(project.closedAt ?? project.deletedAt)?.toISOString() ?? null}
        />
      )}
      <header className="mb-6">
        <h1 className="font-[family-name:var(--font-heading)] text-2xl text-steel uppercase tracking-widest">
          Wrap: Closeouts
        </h1>
        <p className="text-xs text-muted mt-1">
          Vendor commitments close one at a time. Payroll closes once for the
          whole project.
        </p>
      </header>

      <ArchiveReadinessPanel projectId={project.id} />

      <div className="mb-10">
        <CrewPaymentPanel projectId={project.id} crew={projectCrew} />
      </div>

      <section className="mb-10">
        <h2 className="font-[family-name:var(--font-heading)] text-sm uppercase tracking-widest text-steel mb-3">
          Vendor closeouts
        </h2>
        {vendorCommitments.length === 0 ? (
          <EmptyState
            title="No vendor commitments on this project."
            detail="There is nothing to close out because nothing was committed. Approve a vendor commitment on the project's Budget tab and it becomes a purchase order you settle here at wrap, against what the vendor actually billed."
          />
        ) : (
          <div className="flex flex-col gap-4">
            {vendorCommitments.map((c) => {
              const closeout = c.closeouts[0];
              const vendorLabel = c.vendor.name;
              return (
              <div
                key={c.id}
                className="border border-card-border rounded-md p-4 bg-card"
              >
                <div className="flex flex-wrap items-start justify-between gap-3 mb-3">
                  <div>
                    <h3 className="font-[family-name:var(--font-heading)] text-sm uppercase tracking-widest text-steel">
                      {vendorLabel}
                    </h3>
                    <p className="text-xs text-muted mt-1">{c.description}</p>
                  </div>
                  {closeout ? (
                    <VendorCloseoutStateChip state={closeout.state} />
                  ) : (
                    <span className="text-[10px] uppercase tracking-widest text-muted">
                      Not started
                    </span>
                  )}
                </div>

                {closeout ? (
                  <>
                  <dl className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                    <div className="flex flex-col">
                      <dt className="text-[10px] uppercase tracking-widest text-muted">
                        Final invoice
                      </dt>
                      <dd className="text-steel">
                        {formatDollars(closeout.finalInvoiceCents)}
                      </dd>
                    </div>
                    <div className="flex flex-col">
                      <dt className="text-[10px] uppercase tracking-widest text-muted">
                        Expected vs actual
                      </dt>
                      <dd
                        className={
                          closeout.expectedVsActualCents &&
                          closeout.expectedVsActualCents > 0
                            ? "text-red-300"
                            : closeout.expectedVsActualCents &&
                                closeout.expectedVsActualCents < 0
                              ? "text-emerald-300"
                              : "text-steel"
                        }
                      >
                        {formatDollars(closeout.expectedVsActualCents)}
                      </dd>
                    </div>
                    <div className="flex flex-col">
                      <dt className="text-[10px] uppercase tracking-widest text-muted">
                        Closed at
                      </dt>
                      <dd className="text-steel">
                        {formatDate(closeout.closedAt)}
                      </dd>
                    </div>
                    <div className="flex flex-col">
                      <dt className="text-[10px] uppercase tracking-widest text-muted">
                        Closed by
                      </dt>
                      <dd className="text-steel">
                        {closeout.closedByUserId ? `User ${closeout.closedByUserId.slice(0, 8)}` : "--"}
                      </dd>
                    </div>
                  </dl>
                  <VendorCloseoutActions
                    closeoutId={closeout.id}
                    state={closeout.state}
                    finalInvoiceCents={closeout.finalInvoiceCents}
                    expectedVsActualCents={closeout.expectedVsActualCents}
                  />
                  </>
                ) : (
                  <VendorCloseoutForm
                    vendorCommitmentId={c.id}
                    vendorName={vendorLabel}
                  />
                )}
              </div>
              );
            })}
          </div>
        )}
      </section>

      <section>
        <h2 className="font-[family-name:var(--font-heading)] text-sm uppercase tracking-widest text-steel mb-3">
          Payroll closeout
        </h2>
        {payrollCloseout ? (
          <div className="border border-card-border rounded-md p-4 bg-card">
            <div className="flex flex-wrap items-start justify-between gap-3 mb-3">
              <div>
                <h3 className="font-[family-name:var(--font-heading)] text-sm uppercase tracking-widest text-steel">
                  {payrollCloseout.payrollVendorName ?? "Payroll"}
                </h3>
                <p className="text-xs text-muted mt-1">
                  Payroll moves from open, to timecards final, to payroll issued, to closed.
                </p>
              </div>
              <PayrollCloseoutStateChip state={payrollCloseout.state} />
            </div>
            <dl className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
              <div className="flex flex-col">
                <dt className="text-[10px] uppercase tracking-widest text-muted">
                  Total paid
                </dt>
                <dd className="text-steel">
                  {formatDollars(payrollCloseout.totalPaidCents)}
                </dd>
              </div>
              <div className="flex flex-col">
                <dt className="text-[10px] uppercase tracking-widest text-muted">
                  Timecards finalized
                </dt>
                <dd className="text-steel">
                  {formatDate(payrollCloseout.timecardsFinalizedAt)}
                </dd>
              </div>
              <div className="flex flex-col">
                <dt className="text-[10px] uppercase tracking-widest text-muted">
                  Payroll issued
                </dt>
                <dd className="text-steel">
                  {formatDate(payrollCloseout.payrollIssuedAt)}
                </dd>
              </div>
              <div className="flex flex-col">
                <dt className="text-[10px] uppercase tracking-widest text-muted">
                  Closed at
                </dt>
                <dd className="text-steel">
                  {formatDate(payrollCloseout.closedAt)}
                </dd>
              </div>
            </dl>
            {payrollCloseout.notes && (
              <p className="mt-3 text-xs text-chrome">{payrollCloseout.notes}</p>
            )}
            <PayrollCloseoutActions
              closeoutId={payrollCloseout.id}
              state={payrollCloseout.state}
              payrollVendorName={payrollCloseout.payrollVendorName}
              totalPaidCents={payrollCloseout.totalPaidCents}
              notes={payrollCloseout.notes}
            />
          </div>
        ) : (
          <PayrollCloseoutForm projectId={project.id} />
        )}
      </section>
    </AdminPaperPage>
  );
}

export default async function ProjectWrapCloseoutsPageScoped(
  ...args: Parameters<typeof ProjectWrapCloseoutsPage>
) {
  const { runPageInTenantScope } = await import("@/lib/page-tenant");
  const rendered = await runPageInTenantScope(() =>
    ProjectWrapCloseoutsPage(...args),
  );
  if (rendered === null) {
    const { redirect } = await import("next/navigation");
    redirect("/sign-in");
  }
  return rendered;
}
