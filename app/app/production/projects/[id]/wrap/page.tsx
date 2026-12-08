import { prisma } from "@/lib/prisma";
import { getWrapProject, isWrapReadOnly } from "@/lib/wrap-access";
import ClosedProjectBanner from "@/components/wrap/ClosedProjectBanner";
import { notFound } from "next/navigation";
import Link from "next/link";
import WrapCockpitSummary from "@/components/admin/wrap/WrapCockpitSummary";
import BillingReadinessPanel from "@/components/admin/wrap/BillingReadinessPanel";
import CloseProjectButton from "@/components/admin/wrap/CloseProjectButton";
import CrewPaymentPanel from "@/components/admin/wrap/CrewPaymentPanel";
import { countCrewDaysWorked } from "@/lib/crew-payment-cost";
import ExternalPaymentPanel from "@/components/admin/wrap/ExternalPaymentPanel";
import { listExternalPayments } from "@/lib/external-payment";
import ProjectMoneyCard from "@/components/admin/ProjectMoneyCard";
import BillingActionsCard from "@/components/admin/billing/BillingActionsCard";
import { AdminPaperPage } from "@/components/admin/AdminPaper";
import WrapCardSpendCard from "@/components/admin/wrap/WrapCardSpendCard";
import { loadWrapCardSpend, wrapCardSpendItems } from "@/lib/wrap-card-spend";
import { requireTenant } from "@/lib/tenant-context";
import { logError } from "@/lib/logger";

export const metadata = { title: "Project wrap · Production Engine" };

async function WrapCockpit({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;

  // getWrapProject, NOT getActiveProject: closing a project writes `deletedAt`,
  // and getActiveProject filters on `deletedAt: null`, so this page used to 404
  // the instant the producer pressed Close. Wrap has to survive its own
  // terminal action, because the packet, the closeouts and the archive record
  // are the artifacts OF closing, and a late vendor invoice arrives after wrap.
  const project = await getWrapProject(id);
  if (!project) notFound();
  const readOnly = isWrapReadOnly(project);

  const [latestSnapshot, packetCount, projectCrew, externalPayments] =
    await Promise.all([
      prisma.billingReadinessSnapshot.findFirst({
        where: { projectId: id },
        orderBy: { runAt: "desc" },
        select: { id: true, ready: true, runAt: true },
      }),
      prisma.wrapPacket.count({ where: { projectId: id } }),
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
      listExternalPayments(id),
    ]);

  const serializedExternalPayments = externalPayments.map((payment) => ({
    ...payment,
    paidAt: payment.paidAt?.toISOString() ?? null,
    recordedAt: payment.recordedAt.toISOString(),
  }));

  // Same day count the ledger and the crew invoice use, so the panel's row
  // total is the number that Costs So Far will record.
  const callSheets = await prisma.callSheet.findMany({
    where: { projectId: id },
    select: { shootDate: true, crewCalls: { select: { crewMemberId: true } } },
  });
  const sheetDays = callSheets.map((sheet) => ({
    shootDate: sheet.shootDate,
    crewMemberIds: sheet.crewCalls.map((call) => call.crewMemberId),
  }));

  const serializedProjectCrew = projectCrew.map((crew) => ({
    id: crew.id,
    crewMemberId: crew.crewMemberId,
    name: crew.name,
    role: crew.role,
    bookingStatus: crew.bookingStatus,
    dayRate: crew.dayRateCents === null ? null : crew.dayRateCents / 100,
    kitFee: crew.kitFeeCents === null ? null : crew.kitFeeCents / 100,
    daysWorked: countCrewDaysWorked(sheetDays, crew.crewMemberId),
  }));

  // Card spend is bank data, so `financials` only, like On set's. A closed
  // job's check has nothing left to act on, so it is not read.
  const holdsFinancials = requireTenant().sections?.includes("financials") ?? false;
  let cardSpend: Awaited<ReturnType<typeof loadWrapCardSpend>> | null = null;
  if (holdsFinancials && !readOnly) {
    try {
      cardSpend = await loadWrapCardSpend(project.id);
    } catch (error) {
      // failure-honesty: logged, and the card is left off the page rather than claiming all clear.
      logError({ route: "wrap card spend", projectId: project.id }, error);
    }
  }
  const cardSpendItems = cardSpend ? wrapCardSpendItems(project.id, cardSpend) : [];

  const alreadyClosed = project.phase === "closed";
  const missingSnapshot = !latestSnapshot;
  const notReady = latestSnapshot !== null && !latestSnapshot.ready;
  const missingPacket = packetCount === 0;
  // These are advisory only. Closing is a destructive/archive action, so the
  // button still asks for confirmation, but readiness gaps do not lock it.
  const now = new Date();
  const isStale =
    latestSnapshot !== null &&
    now.getTime() - latestSnapshot.runAt.getTime() > 24 * 60 * 60 * 1000;

  const closeDisabled = alreadyClosed;

  let disabledReason: string | undefined;
  if (alreadyClosed) {
    disabledReason = "Project is already closed.";
  }

  return (
    <AdminPaperPage width="wide">
      {readOnly && (
        <ClosedProjectBanner
          projectId={project.id}
          closedAt={
            (project.closedAt ?? project.deletedAt)?.toISOString() ?? null
          }
        />
      )}
      <header className="mb-6">
        <h1 className="font-[family-name:var(--font-heading)] text-2xl text-steel uppercase tracking-widest">
          Wrap
        </h1>
        <p className="text-xs text-muted mt-1">
          Close out vendors and crew, get ready to bill, chase payment, archive, and note what you learned.
        </p>
      </header>

      <section className="mb-8">
        <WrapCockpitSummary projectId={project.id} />
      </section>

      <section className="mb-8">
        <ProjectMoneyCard projectId={project.id} />
      </section>

      {cardSpend ? (
        <div className="mb-8">
          <WrapCardSpendCard spend={cardSpend} items={cardSpendItems} />
        </div>
      ) : null}

      <section className="mb-8">
        {/* Closeouts are locked on a closed project, and so is billing it;
            the banner above says to reopen first. */}
        {!readOnly && <BillingActionsCard projectId={project.id} />}
      </section>

      {/*
        Rendered even when the project is closed, unlike every other write on
        this page. The money it records has already landed in the bank, and a
        closed job whose money page reads $0 collected is the exact state this
        panel exists to correct.
      */}
      <section className="mb-8">
        <ExternalPaymentPanel
          projectId={project.id}
          initialPayments={serializedExternalPayments}
        />
      </section>

      <section className="mb-8">
        <CrewPaymentPanel projectId={project.id} crew={serializedProjectCrew} />
      </section>

      <section className="mb-8">
        <BillingReadinessPanel projectId={project.id} />
      </section>

      <section className="mb-8">
        <h2 className="font-[family-name:var(--font-heading)] text-sm uppercase tracking-widest text-steel mb-3">
          Wrap sections
        </h2>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          <Link
            href={`/app/production/projects/${project.id}/wrap/issues`}
            className="border border-card-border rounded-md p-4 bg-card hover:bg-white/5 transition-colors"
          >
            <h3 className="font-[family-name:var(--font-heading)] text-sm uppercase tracking-widest text-steel">
              Issues
            </h3>
            <p className="text-xs text-muted mt-1">
              Open issues and resolutions for this project.
            </p>
          </Link>
          <Link
            href={`/app/production/projects/${project.id}/wrap/closeouts`}
            className="border border-card-border rounded-md p-4 bg-card hover:bg-white/5 transition-colors"
          >
            <h3 className="font-[family-name:var(--font-heading)] text-sm uppercase tracking-widest text-steel">
              Closeouts
            </h3>
            <p className="text-xs text-muted mt-1">
              Vendor and payroll closeouts.
            </p>
          </Link>
          <Link
            href={`/app/production/projects/${project.id}/wrap/collections`}
            className="border border-card-border rounded-md p-4 bg-card hover:bg-white/5 transition-colors"
          >
            <h3 className="font-[family-name:var(--font-heading)] text-sm uppercase tracking-widest text-steel">
              Chase Log
            </h3>
            <p className="text-xs text-muted mt-1">
              What the client still owes, and notes on chasing it.
            </p>
          </Link>
          <Link
            href={`/app/production/projects/${project.id}/wrap/archive`}
            className="border border-card-border rounded-md p-4 bg-card hover:bg-white/5 transition-colors"
          >
            <h3 className="font-[family-name:var(--font-heading)] text-sm uppercase tracking-widest text-steel">
              Archive
            </h3>
            <p className="text-xs text-muted mt-1">
              Archive locations and preserve-set coverage.
            </p>
          </Link>
          <Link
            href={`/app/production/projects/${project.id}/wrap/learning`}
            className="border border-card-border rounded-md p-4 bg-card hover:bg-white/5 transition-colors"
          >
            <h3 className="font-[family-name:var(--font-heading)] text-sm uppercase tracking-widest text-steel">
              Learning
            </h3>
            <p className="text-xs text-muted mt-1">
              What worked, what failed, what changes next time.
            </p>
          </Link>
          <Link
            href={`/app/production/projects/${project.id}/wrap/packet`}
            className="border border-card-border rounded-md p-4 bg-card hover:bg-white/5 transition-colors"
          >
            <h3 className="font-[family-name:var(--font-heading)] text-sm uppercase tracking-widest text-steel">
              Wrap packet
            </h3>
            <p className="text-xs text-muted mt-1">
              Latest compiled packet and regenerate.
            </p>
          </Link>
        </div>
      </section>

      {/*
        A closed project renders no close control: the banner above already
        carries the one action that applies, which is reopening. Leaving the
        button here would offer a transition the close endpoint answers with a
        409 ("Project is already closed").
      */}
      <section hidden={readOnly}>
        <h2 className="font-[family-name:var(--font-heading)] text-sm uppercase tracking-widest text-steel mb-3">
          Close project
        </h2>
        <CloseProjectButton
          projectId={project.id}
          disabled={closeDisabled}
          disabledReason={disabledReason}
          advisoryItems={[
            missingSnapshot
              ? "Nobody has checked whether it is ready to bill."
              : null,
            notReady
              ? "The ready-to-bill check still has items open."
              : null,
            isStale
              ? "The ready-to-bill check is more than a day old."
              : null,
            missingPacket ? "Wrap packet has not been compiled yet." : null,
            ...cardSpendItems.map((item) => item.text),
          ].filter((item): item is string => Boolean(item))}
        />
      </section>
    </AdminPaperPage>
  );
}

export default async function WrapCockpitScoped(
  ...args: Parameters<typeof WrapCockpit>
) {
  const { runPageInTenantScope } = await import("@/lib/page-tenant");
  const rendered = await runPageInTenantScope(() => WrapCockpit(...args));
  if (rendered === null) {
    const { redirect } = await import("next/navigation");
    redirect("/sign-in");
  }
  return rendered;
}
