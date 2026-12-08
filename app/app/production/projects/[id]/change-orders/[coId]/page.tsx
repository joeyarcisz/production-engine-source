import ChangeOrderStatusChip from "@/components/admin/ChangeOrderStatusChip";
import ChangeOrderTransitionButtons from "@/components/admin/ChangeOrderTransitionButtons";
import BillChangeOrderButton from "@/components/admin/BillChangeOrderButton";
import { changeOrderBillingState } from "@/lib/change-orders";
import { formatCents } from "@/lib/money";
import { runPageInTenantScope } from "@/lib/page-tenant";
import { prisma } from "@/lib/prisma";
import { notFound } from "next/navigation";
import { AdminPaperPage } from "@/components/admin/AdminPaper";
import { EmptyState } from "@/components/app/EmptyState";

export const metadata = { title: "Change order · Production Engine" };

export default async function ChangeOrderDetail({
  params,
}: {
  params: Promise<{ id: string; coId: string }>;
}) {
  const { id, coId } = await params;
  const data = await runPageInTenantScope(async () => {
    const [project, order] = await Promise.all([
      prisma.project.findFirst({
        where: { id, deletedAt: null },
        select: { id: true },
      }),
      prisma.changeOrder.findFirst({
        where: { id: coId, projectId: id },
        include: {
          scopeChanges: { orderBy: { createdAt: "asc" } },
          costExposures: { orderBy: { createdAt: "asc" } },
          invoicedClientInvoice: {
            select: {
              id: true,
              number: true,
              status: true,
              totalCents: true,
            },
          },
        },
      }),
    ]);
    return project && order ? order : null;
  });
  if (!data) notFound();

  const billing = changeOrderBillingState(data);
  const billingLabel =
    billing === "recovered"
      ? "Recovered"
      : billing === "attached"
        ? "Attached to invoice"
        : "Unbilled";
  const billingTone =
    billing === "recovered"
      ? "text-emerald-300"
      : billing === "attached"
        ? "text-amber-300"
        : "text-muted";
  const priced =
    data.clientPriceDeltaCents != null && data.clientPriceDeltaCents > 0;
  const canBill = data.status === "approved" && priced && billing === "unbilled";

  return (
    <AdminPaperPage width="standard">
      <header className="mb-6 flex items-start justify-between gap-4">
        <div>
          <p className="text-[10px] uppercase tracking-widest text-muted">
            Change order {data.number}
          </p>
          <h1 className="mt-1 font-[family-name:var(--font-heading)] text-2xl uppercase tracking-widest text-steel">
            {data.title}
          </h1>
          <div className="mt-2">
            <ChangeOrderStatusChip status={data.status} />
          </div>
        </div>
        <ChangeOrderTransitionButtons coId={data.id} status={data.status} />
      </header>

      <section className="mb-6 rounded-md border border-card-border bg-card p-4">
        <h2 className="mb-2 font-[family-name:var(--font-heading)] text-sm uppercase tracking-widest text-steel">
          Billing
        </h2>
        <p className="text-sm text-chrome">
          Client price:{" "}
          {data.clientPriceDeltaCents != null
            ? formatCents(data.clientPriceDeltaCents)
            : "not set"}
        </p>
        <p className={`mt-1 text-sm ${billingTone}`}>
          {billingLabel}
          {data.invoicedClientInvoice
            ? ` via ${data.invoicedClientInvoice.number} (${formatCents(data.invoicedClientInvoice.totalCents)}, ${data.invoicedClientInvoice.status})`
            : null}
        </p>
        {data.clientPriceDeltaCents == null && data.status === "draft" ? (
          <p className="mt-1 text-xs text-muted">
            No client price on this order, so approving it adds nothing to the
            project value and there is nothing to invoice. The price is set on
            the change-order form when the order is raised.
          </p>
        ) : null}
        {canBill ? (
          <div className="mt-3">
            <BillChangeOrderButton
              projectId={id}
              changeOrderId={data.id}
              label={`Bill change order ${formatCents(data.clientPriceDeltaCents as number)}`}
            />
          </div>
        ) : null}
      </section>

      {data.summary && (
        <section className="mb-6 rounded-md border border-card-border bg-card p-4">
          <h2 className="font-[family-name:var(--font-heading)] text-sm uppercase tracking-widest text-steel">
            Summary
          </h2>
          <p className="mt-2 whitespace-pre-wrap text-sm text-chrome">
            {data.summary}
          </p>
        </section>
      )}

      <section className="mb-6 rounded-md border border-card-border bg-card p-4">
        <h2 className="mb-3 font-[family-name:var(--font-heading)] text-sm uppercase tracking-widest text-steel">
          Scope changes
        </h2>
        {data.scopeChanges.length === 0 ? (
          <EmptyState
            title="No scope changes attached."
            detail="Scope lines are typed on the change-order form when the order is raised, one line per thing the client is now asking for, and they cannot be added to an order afterwards. This one went out with the rows left blank, so the summary above is the only record of what changed. Raise a fresh change order if the scope needs to be itemised."
          />
        ) : (
          <ul className="space-y-2">
            {data.scopeChanges.map((change) => (
              <li key={change.id} className="text-sm">
                {change.description}
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="rounded-md border border-card-border bg-card p-4">
        <h2 className="mb-3 font-[family-name:var(--font-heading)] text-sm uppercase tracking-widest text-steel">
          Cost exposure
        </h2>
        {data.costExposures.length === 0 ? (
          <EmptyState
            title="No cost exposures attached."
            detail="A cost exposure is the low and high dollar range one scope change puts at risk, and it is captured on the change-order form at the same time as the scope lines. Nothing was entered here, so this order carries no priced range and there is no figure to recover on an invoice."
          />
        ) : (
          <table className="w-full text-xs">
            <thead>
              <tr className="border-b border-card-border text-left text-chrome">
                <th scope="col" className="py-2">
                  Label
                </th>
                <th scope="col">Low</th>
                <th scope="col">High</th>
                <th scope="col">Currency</th>
              </tr>
            </thead>
            <tbody>
              {data.costExposures.map((exposure) => (
                <tr key={exposure.id} className="border-b border-card-border">
                  <td className="py-2">{exposure.label}</td>
                  <td>{formatCents(exposure.lowCents)}</td>
                  <td>{formatCents(exposure.highCents)}</td>
                  <td>{exposure.currency}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </AdminPaperPage>
  );
}
