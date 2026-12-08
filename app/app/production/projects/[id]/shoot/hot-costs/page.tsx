import { prisma } from "@/lib/prisma";
import { getReadableProject } from "@/lib/project-utils";
import { OPEN_OR_CLOSED_PROJECT_WHERE } from "@/lib/project-phase";
import { isWrapReadOnly } from "@/lib/wrap-access";
import { notFound } from "next/navigation";
import type { HotCostCategory } from "@prisma/client";
import { formatAdminDateIso } from "@/lib/dates";
import HotCostApproveButton from "@/components/admin/shoot/HotCostApproveButton";
import HotCostNotSameButton from "@/components/admin/shoot/HotCostNotSameButton";
import HotCostCrewBillPicker from "@/components/admin/shoot/HotCostCrewBillPicker";
import { LABOR_HOT_COST_CATEGORIES } from "@/lib/hot-cost-match";
import HotCostSnapshots, {
  type HotCostSnapshotRow,
} from "@/components/admin/shoot/HotCostSnapshots";
import { AdminPaperPage } from "@/components/admin/AdminPaper";
import { EmptyState } from "@/components/app/EmptyState";

export const metadata = { title: "Hot costs · Production Engine" };

// c.amount / totalOnPage are DOLLARS (amountCents / 100). toLocaleString
// dropped the trailing cent, so $1,247.50 rendered as "$1,247.5".
function money(value: number): string {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
  }).format(value);
}

const CATEGORY_LABELS: Record<HotCostCategory, string> = {
  overtime: "Overtime",
  meal_penalty: "Meal penalty",
  extra_day_player: "Extra day player",
  extra_gear: "Extra gear",
  weather_related: "Weather related",
  safety_related: "Safety related",
  creative_add: "Creative add",
  other: "Other",
};

async function ProjectHotCostsList({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  // PE seam: donor Project.title is Project.name here (module 3).
  const project = await getReadableProject(id, {
    where: { id },
    select: { id: true, name: true, status: true, deletedAt: true },
  });
  if (!project) notFound();
  const readOnly = isWrapReadOnly(project);

  const hotCostRows = await prisma.hotCostEntry.findMany({
    where: { projectId: id, project: OPEN_OR_CLOSED_PROJECT_WHERE },
    include: {
      dpr: { select: { id: true, shootDate: true } },
    },
    orderBy: { occurredAt: "desc" },
    take: 100,
  });

  // PE seam (C2): cents -> donor-shape dollars exactly once at this boundary.
  const hotCosts = hotCostRows.map(({ amountCents, ...rest }) => ({
    ...rest,
    amount: amountCents / 100,
  }));

  const totalOnPage = hotCosts.reduce((sum, c) => sum + c.amount, 0);

  // A hot cost whose purchase is on the books as a receipt or a card charge
  // books nothing of its own (lib/hot-cost-settlement.ts); say which.
  const settlingReceiptIds = hotCostRows.map((c) => c.settledByReceiptId).filter((rid): rid is string => Boolean(rid));
  const settlingReceipts = settlingReceiptIds.length
    ? await prisma.reimbursableExpense.findMany({
        where: { id: { in: settlingReceiptIds } },
        select: { id: true, vendorName: true, description: true },
      })
    : [];
  const receiptName = new Map(settlingReceipts.map((r) => [r.id, r.vendorName || r.description]));
  const settledAs = (c: { settledByReceiptId: string | null; settledByTransactionId: string | null }): string | null => {
    if (c.settledByReceiptId) return `On the books as the ${receiptName.get(c.settledByReceiptId) ?? "matching"} receipt.`;
    if (c.settledByTransactionId) return "On the books as its card charge from the bank.";
    return null;
  };

  // Overtime, a meal penalty or an extra day player is paid on a crew bill.
  // Naming the bill takes it out of what is still owed once the bill is paid.
  const hasLaborHotCost = hotCostRows.some((c) => LABOR_HOT_COST_CATEGORIES.includes(c.category));
  const crewBills = hasLaborHotCost
    ? await prisma.crewInvoice.findMany({
        where: { document: { projectId: id } },
        select: { id: true, status: true, crewMember: { select: { name: true } } },
        orderBy: { createdAt: "desc" },
        take: 200,
      })
    : [];
  const crewBillById = new Map(crewBills.map((bill) => [bill.id, bill]));
  const crewBillOptions = crewBills.map((bill) => ({
    id: bill.id,
    label: `${bill.crewMember.name}, ${bill.status === "PAID" ? "paid" : bill.status === "RETURNED" ? "sent back" : "not paid yet"}`,
  }));
  const crewBillNote = (c: { category: HotCostCategory; paidOnCrewInvoiceId: string | null }): string | null => {
    if (!LABOR_HOT_COST_CATEGORIES.includes(c.category) || !c.paidOnCrewInvoiceId) return null;
    const bill = crewBillById.get(c.paidOnCrewInvoiceId);
    if (!bill) return null;
    return bill.status === "PAID"
      ? `Paid on ${bill.crewMember.name}'s crew bill.`
      : `On ${bill.crewMember.name}'s crew bill. Still owed until the bill is paid.`;
  };

  // The snapshot history that POST /api/finance/[id]/hot-cost-snapshots has
  // always been able to write and nothing could read back.
  const snapshotRows = await prisma.hotCostSnapshot.findMany({
    where: { projectId: id },
    orderBy: { capturedAt: "desc" },
    take: 50,
  });
  const capturedByIds = [
    ...new Set(
      snapshotRows
        .map((row) => row.capturedByUserId)
        .filter((userId): userId is string => Boolean(userId)),
    ),
  ];
  const capturers = capturedByIds.length
    ? await prisma.authUser.findMany({
        where: { id: { in: capturedByIds } },
        select: { id: true, name: true },
      })
    : [];
  const capturerById = new Map(capturers.map((user) => [user.id, user.name]));
  const snapshots: HotCostSnapshotRow[] = snapshotRows.map((row) => ({
    id: row.id,
    capturedAt: formatAdminDateIso(row.capturedAt),
    capturedBy: row.capturedByUserId
      ? capturerById.get(row.capturedByUserId) ?? null
      : null,
    estimateTotalCents: row.estimateTotalCents,
    committedTotalCents: row.committedTotalCents,
    actualTotalCents: row.actualTotalCents,
    forecastTotalCents: row.forecastTotalCents,
    varianceTotalCents: row.varianceTotalCents,
    notes: row.notes,
  }));

  return (
    <AdminPaperPage width="wide">
      <header className="mb-6">
        <h1 className="font-[family-name:var(--font-heading)] text-2xl text-steel uppercase tracking-widest">
          Shoot: Hot Costs
        </h1>
        <p className="text-xs text-muted mt-1">
          Unbudgeted charges logged during production for this project.
        </p>
      </header>

      {hotCosts.length === 0 ? (
        <EmptyState
          title="No hot costs logged yet."
          detail="A hot cost is money spent on the day that the budget did not carry: the extra grip, the reshoot parking, the replacement card. Nothing is entered on this page. Hot costs are logged on the day's DPR, and every one across the project collects here for you to approve."
          action={{
            label: "Shoot days",
            href: `/app/production/projects/${project.id}/shoot/dprs`,
          }}
        />
      ) : (
        <div className="border border-card-border rounded-md bg-card overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-chrome border-b border-card-border">
                <th scope="col" className="py-2 px-4">Category</th>
                <th scope="col" className="py-2">Department</th>
                <th scope="col" className="py-2">Label</th>
                <th scope="col" className="py-2">Amount</th>
                <th scope="col" className="py-2">Approved</th>
                <th scope="col" className="py-2 pr-4">Occurred</th>
              </tr>
            </thead>
            <tbody>
              {hotCosts.map((c) => (
                <tr key={c.id} className="border-b border-card-border hover:bg-white/5">
                  <td className="py-2 px-4">{CATEGORY_LABELS[c.category]}</td>
                  <td className="py-2 text-chrome">{c.department ?? ""}</td>
                  <td className="py-2 text-steel">
                    {c.label}
                    {settledAs(c) ? (
                      <span className="mt-0.5 block text-xs text-muted">
                        {settledAs(c)}{" "}
                        {!readOnly && <HotCostNotSameButton hotCostId={c.id} />}
                      </span>
                    ) : null}
                    {LABOR_HOT_COST_CATEGORIES.includes(c.category) &&
                    (crewBillOptions.length > 0 || crewBillNote(c)) ? (
                      <span className="mt-0.5 block text-xs text-muted">
                        {crewBillNote(c) ? <>{crewBillNote(c)} </> : null}
                        {!readOnly && crewBillOptions.length > 0 && (
                          <HotCostCrewBillPicker
                            hotCostId={c.id}
                            bills={crewBillOptions}
                            value={c.paidOnCrewInvoiceId}
                          />
                        )}
                      </span>
                    ) : null}
                  </td>
                  <td className="py-2 text-steel">{money(c.amount)}</td>
                  {/* The Approved cell carries the action while the cost is
                      pending, so the row keeps its six columns on a phone. A
                      row showing Approve is a row nobody has approved yet. */}
                  <td className="py-2">
                    {c.approved ? (
                      <span className="text-[10px] uppercase tracking-widest px-2 py-0.5 rounded bg-green-500/20 text-green-300 whitespace-nowrap">
                        Yes
                      </span>
                    ) : (
                      <HotCostApproveButton hotCostId={c.id} disabled={readOnly} />
                    )}
                  </td>
                  <td className="py-2 text-muted pr-4">
                    {formatAdminDateIso(c.occurredAt)}
                  </td>
                </tr>
              ))}
              <tr className="bg-white/5">
                <td className="py-2 px-4 text-[10px] uppercase tracking-widest text-muted" colSpan={3}>
                  Total on page
                </td>
                <td className="py-2 text-steel font-[family-name:var(--font-heading)]" colSpan={3}>
                  {money(totalOnPage)}
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      )}

      <HotCostSnapshots
        projectId={project.id}
        snapshots={snapshots}
        disabled={readOnly}
      />
    </AdminPaperPage>
  );
}

/** PE page seam: donor body runs verbatim inside the tenant scope. */
export default async function ProjectHotCostsListScoped(
  ...args: Parameters<typeof ProjectHotCostsList>
) {
  const { runPageInTenantScope } = await import("@/lib/page-tenant");
  const rendered = await runPageInTenantScope(() => ProjectHotCostsList(...args));
  if (rendered === null) {
    const { redirect } = await import("next/navigation");
    redirect("/sign-in");
  }
  return rendered;
}
