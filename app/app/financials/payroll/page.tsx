import { computeAP } from "@/lib/ap-aging";
import { payrollStatusHeadline } from "@/lib/admin-empty-state";
import { prisma } from "@/lib/prisma";
import {
  EXAMPLE_ROW_LABEL,
  EXCLUDE_EXAMPLE_PROJECT_WHERE,
  exampleLeftOutDetail,
  isSyntheticMoneyProject,
  ONLY_EXAMPLE_PROJECT_WHERE,
  withExampleTag,
} from "@/lib/example-project";
import { redirect } from "next/navigation";
import { runPageInTenantScope } from "@/lib/page-tenant";
import { timecardProgressByProject, type TimecardProgress } from "@/lib/timecard-signoff";
import {
  AttentionQueue,
  FinanceOSPage,
  OperatingRows,
  StatusNarrative,
  TimelineStream,
  formatCents,
  type AttentionItem,
  type OperatingRow,
  type TimelineGroup,
} from "@/components/admin/finance/FinancialOS";

export const metadata = { title: "Crew pay · Production Engine" };

function stateLabel(state: string): string {
  switch (state) {
    case "open":
      return "Awaiting timecards";
    case "timecards_final":
      return "Ready for payroll";
    case "payroll_issued":
      return "Payroll issued";
    case "closed":
      return "Closed";
    default:
      return state.replace(/_/g, " ");
  }
}

/**
 * Where a job's logged timecards stand, for a closeout still waiting on them.
 * Null when the job has no cards in PE (its hours may live elsewhere).
 */
function timecardNote(progress: TimecardProgress | undefined): string | null {
  if (!progress) return null;
  const parts = [`${progress.approved} of ${progress.total} timecard${progress.total === 1 ? "" : "s"} approved`];
  if (progress.flagged > 0) parts.push(`${progress.flagged} flagged by crew`);
  return parts.join(", ");
}

/** How many open closeouts the list renders. The counts read all of them. */
const CLOSEOUT_WINDOW = 20;

async function PayrollPage() {
  const [
    ap,
    closeouts,
    readyCount,
    issuedCount,
    openCloseoutCount,
    exampleReadyCount,
    exampleIssuedCount,
  ] = await Promise.all([
    computeAP(),
    prisma.payrollCloseout.findMany({
      where: { state: { not: "closed" } },
      orderBy: { updatedAt: "desc" },
      take: CLOSEOUT_WINDOW,
      select: {
        id: true,
        projectId: true,
        state: true,
        payrollVendorName: true,
        totalPaidCents: true,
        timecardsFinalizedAt: true,
        payrollIssuedAt: true,
        updatedAt: true,
        project: { select: { id: true, name: true, status: true, isExample: true } },
      },
    }),
    // The two counted claims below, over every open closeout rather than the
    // twenty the list renders. "3 payroll closeouts ready to issue" was a
    // count of what fitted in the window, so a workspace carrying more than
    // twenty open closeouts under-reported the work waiting on it. The guided
    // example's own closeout is fixture payroll, not a real job waiting on
    // money, so it is dropped here the same way procurement's counted claims
    // drop it (lib/example-project.ts). openCloseoutCount stays unfiltered:
    // it only checks the list below for its window, which keeps every row.
    prisma.payrollCloseout.count({
      where: { state: "timecards_final", project: EXCLUDE_EXAMPLE_PROJECT_WHERE },
    }),
    prisma.payrollCloseout.count({
      where: { state: "payroll_issued", project: EXCLUDE_EXAMPLE_PROJECT_WHERE },
    }),
    prisma.payrollCloseout.count({ where: { state: { not: "closed" } } }),
    // The same two counted claims over the example jobs alone. They never
    // enter the queue; an empty queue uses them to say what it left out,
    // because "no job is waiting to close out" over two example jobs ready
    // for payroll reads as a page that cannot count.
    prisma.payrollCloseout.count({
      where: { state: "timecards_final", project: ONLY_EXAMPLE_PROJECT_WHERE },
    }),
    prisma.payrollCloseout.count({
      where: { state: "payroll_issued", project: ONLY_EXAMPLE_PROJECT_WHERE },
    }),
  ]);

  const timecardProgress = await timecardProgressByProject(
    closeouts.filter((row) => row.state === "open").map((row) => row.projectId),
  );

  const crewRows = ap.rows.filter((row) => row.kind === "crew");
  const overdueCrew = crewRows.filter((row) => row.daysPastDue > 0);
  // Rendered lists, which show the window. The counts above are the claim.
  // Kept as the donor derives them (payroll-money-donor-parity.test.ts); the
  // headline below reads the counts instead, because these keep the examples.
  const readyCloseouts = closeouts.filter((row) => row.state === "timecards_final");
  const issuedCloseouts = closeouts.filter((row) => row.state === "payroll_issued");
  const windowed = openCloseoutCount > closeouts.length;

  const unreadableCrew = crewRows.filter((row) => !row.amountResolved);

  const attention: AttentionItem[] = [];
  // An amount the page cannot read is louder than one it can. It means a crew
  // invoice is owed money that is missing from the total, which is exactly how
  // payroll reported zero owed while crew went unpaid.
  if (unreadableCrew.length > 0) {
    attention.push({
      title: `${unreadableCrew.length} crew invoice${unreadableCrew.length === 1 ? "" : "s"} with an unreadable amount`,
      detail:
        "The amount on these invoices could not be read, so they are missing from the total owed. Open each one and re-enter Total Payment.",
      tone: "danger",
      meta: "Check now",
    });
  }
  if (overdueCrew.length > 0) {
    attention.push({
      title: `${overdueCrew.length} crew payout${overdueCrew.length === 1 ? "" : "s"} overdue`,
      detail: `${formatCents(overdueCrew.reduce((sum, row) => sum + row.amountCents, 0))} needs payroll sequencing or payment confirmation.`,
      tone: "danger",
      meta: "Crew trust",
    });
  }
  if (readyCount > 0) {
    attention.push({
      title: `${readyCount} payroll closeout${readyCount === 1 ? "" : "s"} ready to issue`,
      detail: "Timecards are final. Move payroll through release before wrap confidence drops.",
      tone: "watch",
      meta: "Ready",
    });
  }
  if (issuedCount > 0) {
    attention.push({
      title: `${issuedCount} paid job${issuedCount === 1 ? "" : "s"} ready to close out`,
      detail: "Confirm the crew was paid and close out the job.",
      tone: "neutral",
      meta: "Close out",
    });
  }
  if (crewRows.length > 0) {
    attention.push({
      title: `${formatCents(ap.totalUnpaidCrew)} owed to crew`,
      detail: "Crew waiting to be paid. Pay them before it drags.",
      tone: "watch",
      meta: "Crew pay",
    });
  }

  // "Empty because you are brand new" and "empty because you are square with
  // everyone" are different facts, and a single string for both lies to one of
  // them. Nothing extra is queried: if no closeout and no crew invoice exists,
  // this workspace has never run crew pay at all.
  const noCrewPayHistory = closeouts.length === 0 && crewRows.length === 0;
  // "Crew pay is on track" over an empty database is not a summary, it is an
  // unearned health claim: nothing has been checked because nothing exists. The
  // headline asserts health only when there is payroll history to assert it
  // about. The queue below still teaches the surface in that state.
  //
  // Unpaid crew is the headline condition, not overdue crew: crew invoices
  // carry no due date, so daysPastDue is always 0 and an "on track" headline
  // printed over outstanding crew pay is simply false.
  //
  // The headline is a counted claim, so it reads the producer's own jobs only,
  // the same as the queue under it. It used to count the rendered list, which
  // keeps the example jobs, so a new workspace read "Crew payments need
  // attention" directly above "No crew payments need attention right now".
  const ownCloseouts = closeouts.filter((row) => !isSyntheticMoneyProject(row.project));
  const statusHeadline = payrollStatusHeadline({
    unpaidCrewInvoices: crewRows.length,
    closeoutsReadyToIssue: readyCount,
    payrollRecords: ownCloseouts.length + crewRows.length,
  });
  const exampleLeftOut = exampleLeftOutDetail([
    {
      count: exampleReadyCount,
      one: "closeout ready for payroll",
      many: "closeouts ready for payroll",
    },
    {
      count: exampleIssuedCount,
      one: "paid job ready to close out",
      many: "paid jobs ready to close out",
    },
  ]);

  const payrollTimeline: TimelineGroup[] = [
    {
      label: "Closeouts",
      items: closeouts.slice(0, 8).map((closeout) => ({
        label: stateLabel(closeout.state),
        title: closeout.project.name,
        detail: withExampleTag(
          `${closeout.payrollVendorName ?? "Payroll"} / updated ${closeout.updatedAt.toISOString().slice(0, 10)}`,
          closeout.project,
        ),
        amount: closeout.totalPaidCents != null ? formatCents(closeout.totalPaidCents) : undefined,
        tone: closeout.state === "timecards_final" ? "watch" : closeout.state === "payroll_issued" ? "good" : "neutral",
        href: `/app/production/projects/${closeout.projectId}/wrap/closeouts`,
      })),
    },
    {
      label: "Crew invoices",
      items: crewRows.slice(0, 8).map((row) => ({
        label: row.daysPastDue > 0 ? `+${row.daysPastDue}d` : row.status,
        title: row.vendorOrCrewName ?? row.number,
        detail: `${row.projectTitle ?? "No project"} / invoice ${row.number}`,
        amount: row.amountResolved ? formatCents(row.amountCents) : "Amount unreadable",
        tone: row.daysPastDue > 0 || !row.amountResolved ? "danger" : "watch",
      })),
    },
  ];

  const closeoutRows: OperatingRow[] = closeouts.map((closeout) => {
    const dateNote = closeout.payrollIssuedAt
      ? `issued ${closeout.payrollIssuedAt.toISOString().slice(0, 10)}`
      : closeout.timecardsFinalizedAt
        ? `final ${closeout.timecardsFinalizedAt.toISOString().slice(0, 10)}`
        : null;
    return {
      title: closeout.project.name,
      detail: [
        `${closeout.payrollVendorName ?? "Payroll"} / project ${closeout.project.status.replace(/_/g, " ").toLowerCase()}`,
        closeout.state === "open" ? timecardNote(timecardProgress.get(closeout.projectId)) : null,
      ]
        .filter(Boolean)
        .join(" / "),
      state: stateLabel(closeout.state),
      value: closeout.totalPaidCents != null ? formatCents(closeout.totalPaidCents) : undefined,
      tone: closeout.state === "timecards_final" ? "watch" : closeout.state === "payroll_issued" ? "good" : "neutral",
      href: `/app/production/projects/${closeout.projectId}/wrap/closeouts`,
      // The row list keeps the guided example's own closeout; this list tags
      // it the same way procurement's poRows do, instead of dropping it.
      meta: dateNote
        ? withExampleTag(dateNote, closeout.project)
        : isSyntheticMoneyProject(closeout.project)
          ? EXAMPLE_ROW_LABEL
          : undefined,
    };
  });

  const crewPayoutRows: OperatingRow[] = crewRows.slice(0, 12).map((row) => ({
    title: row.vendorOrCrewName ?? row.number,
    detail: `${row.projectTitle ?? "No project"} / crew invoice ${row.number}`,
    state: !row.amountResolved
      ? "Amount unreadable"
      : row.daysPastDue > 0
        ? "Overdue"
        : row.status === "SENT"
          ? "Not paid yet"
          : "Returned",
    value: row.amountResolved ? formatCents(row.amountCents) : "Amount unreadable",
    tone: row.daysPastDue > 0 || !row.amountResolved ? "danger" : "watch",
    meta: row.daysPastDue > 0 ? `+${row.daysPastDue}d` : row.status,
  }));

  return (
    <FinanceOSPage active="payroll" title="Crew pay">
      {statusHeadline ? (
        <StatusNarrative label="Crew pay status" title={statusHeadline} />
      ) : null}

      <AttentionQueue
        title="Needs attention"
        items={attention}
        emptyTitle={
          noCrewPayHistory
            ? "No crew pay activity yet."
            : exampleLeftOut
              ? "None of your crew payments need attention right now."
              : "No crew payments need attention right now."
        }
        emptyDetail={
          noCrewPayHistory
            ? "Book crew on a project. Once that project wraps, its payroll closeout and every crew invoice on it arrive here."
            : exampleLeftOut
              ? `No job of yours is waiting to close out, and no crew invoice is unpaid. ${exampleLeftOut}`
              : "No job is waiting to close out, and no crew invoice is unpaid."
        }
      />

      <TimelineStream
        title="From wrap to paid"
        groups={payrollTimeline}
        emptyTitle={
          noCrewPayHistory
            ? "No project has reached wrap yet."
            : "Nothing waiting to pay out."
        }
        emptyDetail={
          noCrewPayHistory
            ? "This is the order crew money moves in: a project wraps, timecards go final, payroll issues, crew get paid. Each step lands here as it happens."
            : "Every wrapped project is closed out and every crew invoice on the books is paid."
        }
      />

      <OperatingRows
        title="Jobs ready to pay out"
        rows={closeoutRows}
        emptyTitle={
          noCrewPayHistory
            ? "No project has wrapped yet."
            : "No jobs ready to pay out."
        }
        emptyDetail={
          noCrewPayHistory
            ? "A project appears here once its timecards are final, which is the point you can run payroll on it."
            : "Nothing is waiting on timecards or on a payroll release."
        }
      />

      {windowed ? (
        <p className="text-xs text-muted">
          Showing the {closeouts.length} most recently updated of{" "}
          {openCloseoutCount} open closeouts. The counts above read all of them.
        </p>
      ) : null}

      <OperatingRows
        title="Crew waiting to be paid"
        rows={crewPayoutRows}
        emptyTitle={
          noCrewPayHistory ? "No crew invoices yet." : "No unpaid crew."
        }
        emptyDetail={
          noCrewPayHistory
            ? "Crew you have booked bill you here. Anything unpaid or overdue stays on this list until the money goes out."
            : "Every crew invoice on the books is paid."
        }
      />
    </FinanceOSPage>
  );
}

export default async function PayrollPageScoped() {
  const rendered = await runPageInTenantScope(PayrollPage);
  if (rendered === null) redirect("/sign-in");
  return rendered;
}
