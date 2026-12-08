import { computeAP } from "@/lib/ap-aging";
import { prisma } from "@/lib/prisma";
import {
  exampleLeftOutDetail,
  EXCLUDE_EXAMPLE_PROJECT_WHERE,
  isSyntheticMoneyProject,
  ONLY_EXAMPLE_PROJECT_WHERE,
  withExampleTag,
} from "@/lib/example-project";
import type { Prisma } from "@prisma/client";
import { redirect } from "next/navigation";
import { runPageInTenantScope } from "@/lib/page-tenant";
import ListPager, { clampPage, pageCount } from "@/components/admin/ListPager";
export const metadata = { title: "Bills · Production Engine" };

import {
  AttentionQueue,
  FinanceOSPage,
  OperatingRows,
  TimelineStream,
  formatCents,
  type AttentionItem,
  type OperatingRow,
  type TimelineGroup,
} from "@/components/admin/finance/FinancialOS";

const MS_PER_DAY = 24 * 60 * 60 * 1000;

/**
 * This page is a control read, not the list of record: the full, paged and
 * filterable PO list lives at /app/vendors/purchase-orders. It shows the most
 * recent authorizations and, when there are more, says so and links there
 * rather than stopping silently.
 */
const OPEN_PO_ROWS = 12;

/**
 * Rows per page for the two lists this page is the list of record for.
 *
 * Both used to be a flat `take` with no `skip` and no total: the commitment
 * stream read 16 rows and then threw half of them away in two eight-row
 * slices, and the payout list rendered the first 10 of however many unpaid
 * bills AP found. Nothing on the page said so and no other queue filters
 * commitments by due date or bills by payee, so row 11 was unreachable.
 */
const DUE_ROWS = 16;
const PAYOUT_ROWS = 10;

/** Window the "due soon" attention line and the timeline's first group cover. */
const DUE_SOON_DAYS = 14;

/**
 * The date window the due-soon read asks for, loose by a day on each side so
 * `daysUntil` below still decides. A function rather than two inline
 * expressions because the render path may not call an impure one directly.
 *
 * The read has to carry the window itself. The shape this replaced was
 * `orderBy: dueDate asc, take: N` followed by a 0-14 day filter, so a backlog
 * of already-overdue commitments consumed the take before the window was ever
 * reached and "due within 14 days" stayed silent forever.
 */
function dueSoonBounds(): { gte: Date; lte: Date } {
  const nowMs = Date.now();
  return {
    gte: new Date(nowMs - MS_PER_DAY),
    lte: new Date(nowMs + 15 * MS_PER_DAY),
  };
}

function daysUntil(date: Date | null): number | null {
  if (!date) return null;
  return Math.ceil((date.getTime() - Date.now()) / MS_PER_DAY);
}

/** Billed past the approved amount: the queue's "over budget" claim. */
function isOverApproved(po: {
  amountCents: number;
  invoices: ReadonlyArray<{ amountCents: number }>;
}): boolean {
  const invoiced = po.invoices.reduce((sum, invoice) => sum + invoice.amountCents, 0);
  return invoiced > po.amountCents;
}

/** Falls due today or within DUE_SOON_DAYS: the queue's "due soon" claim. */
function isDueSoon(entry: { dueDate: Date | null }): boolean {
  const days = daysUntil(entry.dueDate);
  return days != null && days >= 0 && days <= DUE_SOON_DAYS;
}

async function ProcurementPage({
  searchParams,
}: {
  searchParams: Promise<{ duePage?: string; payPage?: string }>;
}) {
  const sp = await searchParams;

  // The row lists keep every row, the guided example included, so a producer
  // walking that example can still reach these bills. Only the COUNTED claims
  // (the attention queue) read sold work (lib/example-project.ts).
  const openPoWhere: Prisma.PurchaseOrderWhereInput = {
    status: { in: ["issued", "partially_invoiced"] },
  };

  const commitmentWhere: Prisma.CommitmentLedgerEntryWhereInput = {
    voidedAt: null,
    dueDate: { not: null },
    lifecycleStage: { in: ["committed", "invoiced"] },
  };

  const soldPoWhere: Prisma.PurchaseOrderWhereInput = {
    ...openPoWhere,
    project: EXCLUDE_EXAMPLE_PROJECT_WHERE,
  };

  const soldCommitmentWhere: Prisma.CommitmentLedgerEntryWhereInput = {
    ...commitmentWhere,
    project: EXCLUDE_EXAMPLE_PROJECT_WHERE,
  };

  // The same two counted claims over the example jobs alone. They never enter
  // the queue; an empty queue uses them to say what it left out, because
  // "nothing falls due in the next 14 days" over a list of example bills due
  // next week reads as a page that cannot count.
  const examplePoWhere: Prisma.PurchaseOrderWhereInput = {
    ...openPoWhere,
    project: ONLY_EXAMPLE_PROJECT_WHERE,
  };
  const exampleCommitmentWhere: Prisma.CommitmentLedgerEntryWhereInput = {
    ...commitmentWhere,
    project: ONLY_EXAMPLE_PROJECT_WHERE,
  };

  const [
    ap,
    openPurchaseOrders,
    openPoCount,
    commitmentCount,
    allOpenPurchaseOrders,
    dueSoonEntries,
    exampleOpenPurchaseOrders,
    exampleDueSoonEntries,
  ] = await Promise.all([
    computeAP(),
    prisma.purchaseOrder.findMany({
      where: openPoWhere,
      orderBy: { issuedAt: "desc" },
      take: OPEN_PO_ROWS,
      select: {
        id: true,
        number: true,
        status: true,
        amountCents: true,
        issuedAt: true,
        project: { select: { id: true, name: true } },
        commitment: {
          select: {
            description: true,
            vendor: { select: { name: true } },
          },
        },
        // Only the invoiced total and the invoice count are read here, so
        // the invoice number, due date, and payment state stay behind.
        invoices: { select: { amountCents: true } },
      },
    }),
    prisma.purchaseOrder.count({ where: openPoWhere }),
    prisma.commitmentLedgerEntry.count({ where: commitmentWhere }),
    // Over-authorization, counted over EVERY open purchase order rather than
    // the page the list renders. Reading the alarm off the rendered page is
    // how a workspace with an off-page open PO could be over the approved
    // amount and never be told.
    prisma.purchaseOrder.findMany({
      where: soldPoWhere,
      select: {
        id: true,
        amountCents: true,
        project: { select: { id: true, isExample: true } },
        invoices: { select: { amountCents: true } },
      },
    }),
    // Same rule for the other counted claim: the whole table, not the page,
    // so paging the stream cannot make "3 bills due within 14 days" read 0
    // on page 2.
    prisma.commitmentLedgerEntry.findMany({
      where: {
        ...soldCommitmentWhere,
        dueDate: dueSoonBounds(),
      },
      select: {
        id: true,
        dueDate: true,
        project: { select: { id: true, isExample: true } },
      },
    }),
    prisma.purchaseOrder.findMany({
      where: examplePoWhere,
      select: { amountCents: true, invoices: { select: { amountCents: true } } },
    }),
    prisma.commitmentLedgerEntry.findMany({
      where: { ...exampleCommitmentWhere, dueDate: dueSoonBounds() },
      select: { dueDate: true },
    }),
  ]);

  const duePages = pageCount(commitmentCount, DUE_ROWS);
  const duePage = clampPage(sp.duePage, duePages);

  const commitmentEvents = await prisma.commitmentLedgerEntry.findMany({
    where: commitmentWhere,
    // The id tiebreaker keeps paging stable when several bills share a due date.
    orderBy: [{ dueDate: "asc" }, { id: "asc" }],
    skip: (duePage - 1) * DUE_ROWS,
    take: DUE_ROWS,
    select: {
      id: true,
      projectId: true,
      label: true,
      amountCents: true,
      dueDate: true,
      lifecycleStage: true,
      sourceType: true,
      project: { select: { id: true, name: true } },
    },
  });

  const vendorRows = ap.rows.filter((row) => row.kind === "vendor");
  // The `where` above already dropped the fixture; the row-side check stays
  // for the reason lib/backlog-ar.ts keeps its own, and because the rule on
  // this page is written that way everywhere else.
  const overCommittedCount = allOpenPurchaseOrders.filter(
    (po) => !isSyntheticMoneyProject(po.project) && isOverApproved(po),
  ).length;
  const dueSoonCount = dueSoonEntries.filter(
    (event) => !isSyntheticMoneyProject(event.project) && isDueSoon(event),
  ).length;
  const exampleLeftOut = exampleLeftOutDetail([
    {
      count: exampleOpenPurchaseOrders.filter(isOverApproved).length,
      one: "bill over its approved amount",
      many: "bills over their approved amount",
    },
    {
      count: exampleDueSoonEntries.filter(isDueSoon).length,
      one: `bill due within ${DUE_SOON_DAYS} days`,
      many: `bills due within ${DUE_SOON_DAYS} days`,
    },
  ]);
  const dueSoon = commitmentEvents.filter((event) => {
    const days = daysUntil(event.dueDate);
    return days != null && days >= 0 && days <= 14;
  });

  const attention: AttentionItem[] = [];
  if (ap.buckets[3].count > 0) {
    attention.push({
      title: `${ap.buckets[3].count} bill${ap.buckets[3].count === 1 ? "" : "s"} over 90 days late`,
      detail: `${formatCents(ap.buckets[3].totalCents)} is badly overdue.`,
      tone: "danger",
      meta: "Overdue",
    });
  }
  if (overCommittedCount > 0) {
    attention.push({
      title: `${overCommittedCount} bill${overCommittedCount === 1 ? "" : "s"} over the approved amount`,
      detail: "Check the approved spend before paying more.",
      tone: "danger",
      meta: "Over budget",
    });
  }
  if (dueSoonCount > 0) {
    attention.push({
      title: `${dueSoonCount} bill${dueSoonCount === 1 ? "" : "s"} due within 14 days`,
      detail: "Line these up against cash before spending climbs.",
      tone: "watch",
      meta: "Due soon",
    });
  }
  if (vendorRows.length > 0) {
    attention.push({
      title: `${formatCents(ap.totalUnpaidVendor)} owed to vendors`,
      detail: "Bills waiting to be paid.",
      tone: "watch",
      meta: "Vendors",
    });
  }

  const commitmentTimeline: TimelineGroup[] = [
    {
      label: "Due soon",
      // No inner slice: the page window above is the only cap, so every row
      // this page fetched is rendered and the pager accounts for the rest.
      items: dueSoon.map((event) => {
        const days = daysUntil(event.dueDate);
        return {
          label: days === 0 ? "Today" : days === 1 ? "Tomorrow" : `${days}d`,
          title: event.label,
          detail: withExampleTag(
            `${event.project.name} / ${event.lifecycleStage.replace(/_/g, " ")} / ${event.sourceType.replace(/_/g, " ")}`,
            event.project,
          ),
          amount: formatCents(event.amountCents),
          tone:
            days != null && days <= 3
              ? ("danger" as const)
              : ("watch" as const),
          href: `/app/production/projects/${event.projectId}?tab=budget&panel=build`,
        };
      }),
    },
    {
      label: "Coming up later",
      items: commitmentEvents
        .filter((event) => !dueSoon.some((soon) => soon.id === event.id))
        .map((event) => ({
          label: event.dueDate?.toISOString().slice(5, 10) ?? "No date",
          title: event.label,
          detail: withExampleTag(
            `${event.project.name} / ${event.lifecycleStage.replace(/_/g, " ")} / ${event.sourceType.replace(/_/g, " ")}`,
            event.project,
          ),
          amount: formatCents(event.amountCents),
          tone: "neutral" as const,
          href: `/app/production/projects/${event.projectId}?tab=budget&panel=build`,
        })),
    },
  ];

  const poRows: OperatingRow[] = openPurchaseOrders.map((po) => {
    const invoiced = po.invoices.reduce(
      (sum, invoice) => sum + invoice.amountCents,
      0,
    );
    const remaining = po.amountCents - invoiced;
    const isOver = remaining < 0;
    const hasInvoices = po.invoices.length > 0;
    return {
      title: `${po.number} / ${po.commitment.vendor.name}`,
      detail: `${po.project.name} / ${po.commitment.description} / issued ${po.issuedAt.toISOString().slice(0, 10)}`,
      state: isOver ? "Over budget" : hasInvoices ? "Billed" : "Approved",
      value: isOver
        ? `+${formatCents(Math.abs(remaining))}`
        : formatCents(remaining),
      tone: isOver
        ? ("danger" as const)
        : hasInvoices
          ? ("watch" as const)
          : ("neutral" as const),
      // The PO record is where a producer logs the next invoice or cancels the
      // authorization. The project budget tab only shows the number again.
      href: `/app/vendors/purchase-orders/${po.id}`,
      meta: withExampleTag(po.status.replace(/_/g, " "), po.project),
    };
  });

  if (openPoCount > poRows.length) {
    const rest = openPoCount - poRows.length;
    poRows.push({
      title: `${rest} more approved purchase order${rest === 1 ? "" : "s"}`,
      detail:
        "Open the full list to filter, page through, and log invoices against them.",
      state: "See all",
      tone: "neutral" as const,
      href: "/app/vendors/purchase-orders",
    });
  }

  // computeAP() already reads every unpaid vendor and crew bill, so this list
  // pages in memory off the report it was given rather than a second query.
  const payPages = pageCount(ap.rows.length, PAYOUT_ROWS);
  const payPage = clampPage(sp.payPage, payPages);

  const payoutRows: OperatingRow[] = ap.rows
    .slice((payPage - 1) * PAYOUT_ROWS, payPage * PAYOUT_ROWS)
    .map((row) => ({
      title: row.vendorOrCrewName ?? row.number,
      detail: `${row.projectTitle ?? "No project"} / ${row.kind} invoice ${row.number} / due ${row.dueDate ?? "not set"}`,
      state:
        row.daysPastDue > 0
          ? "Overdue"
          : row.status === "approved"
            ? "Ready to pay"
            : row.status === "pending"
              ? "Awaiting approval"
              : "In progress",
      // An unreadable amount renders as itself, never as $0.00: a bill nobody
      // can price is a problem to chase, not a bill for nothing.
      value: row.amountResolved
        ? formatCents(row.amountCents)
        : "Amount unreadable",
      tone: !row.amountResolved
        ? "danger"
        : row.daysPastDue > 90
          ? "danger"
          : row.daysPastDue > 0
            ? "watch"
            : "neutral",
      meta: row.daysPastDue > 0 ? `+${row.daysPastDue}d` : row.status,
    }));

  // Same split as crew pay: a workspace with no purchase order, no dated
  // commitment and no open bill has never bought anything, which is a different
  // sentence from "you are square with every vendor".
  const noSpendHistory =
    openPurchaseOrders.length === 0 &&
    commitmentEvents.length === 0 &&
    ap.rows.length === 0;

  return (
    <FinanceOSPage active="procurement" title="Bills">
      <AttentionQueue
        title="Needs attention"
        items={attention}
        emptyTitle={
          noSpendHistory
            ? "No vendor spending yet."
            : exampleLeftOut
              ? "None of your bills need attention right now."
              : "No bills need attention right now."
        }
        emptyDetail={
          noSpendHistory
            ? "Commit to a vendor on a project budget and approve the purchase order. From then on this page watches that spend for you."
            : exampleLeftOut
              ? `None of your own bills are over 90 days late, billed past the approved amount or due in the next ${DUE_SOON_DAYS} days. ${exampleLeftOut}`
              : "Nothing is over 90 days late, nothing is billed past its approved amount, and nothing large falls due in the next 14 days."
        }
      />

      <TimelineStream
        title="Bills coming due"
        groups={commitmentTimeline}
        emptyTitle={
          noSpendHistory
            ? "No bills to line up yet."
            : "No bills with due dates yet."
        }
        emptyDetail={
          noSpendHistory
            ? "Once vendor commitments carry a due date, they queue up here in the order the money leaves, so you can check them against cash."
            : "Your open bills have no due date on them. Add one to a vendor commitment or purchase order and it will queue up here."
        }
      />

      {duePages > 1 ? (
        <div className="mx-auto max-w-3xl">
          <ListPager
            basePath="/app/financials/procurement"
            params={{ payPage: payPage > 1 ? String(payPage) : undefined }}
            page={duePage}
            totalPages={duePages}
            total={commitmentCount}
            pageSize={DUE_ROWS}
            pageParam="duePage"
          />
        </div>
      ) : null}

      <OperatingRows
        title="Approved spending"
        rows={poRows}
        emptyTitle={
          noSpendHistory
            ? "Nothing is approved to spend yet."
            : "No open purchase orders."
        }
        emptyDetail={
          noSpendHistory
            ? "Approve a vendor commitment on a project budget. The purchase order shows here with how much of it is still unbilled."
            : "Every approved purchase order has been fully invoiced or closed."
        }
      />

      <OperatingRows
        title="Who you need to pay"
        rows={payoutRows}
        emptyTitle={
          noSpendHistory
            ? "No vendor or crew bills yet."
            : "No unpaid vendor or crew bills."
        }
        emptyDetail={
          noSpendHistory
            ? "A bill lands here when a vendor or a crew member invoices you against approved spending."
            : "Nobody is waiting on payment right now."
        }
      />

      {payPages > 1 ? (
        <div className="mx-auto max-w-3xl">
          <ListPager
            basePath="/app/financials/procurement"
            params={{ duePage: duePage > 1 ? String(duePage) : undefined }}
            page={payPage}
            totalPages={payPages}
            total={ap.rows.length}
            pageSize={PAYOUT_ROWS}
            pageParam="payPage"
          />
        </div>
      ) : null}
    </FinanceOSPage>
  );
}

export default async function ProcurementPageScoped(props: {
  searchParams: Promise<{ duePage?: string; payPage?: string }>;
}) {
  const rendered = await runPageInTenantScope(() => ProcurementPage(props));
  if (rendered === null) redirect("/sign-in");
  return rendered;
}
