import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { runPageInTenantScope } from "@/lib/page-tenant";
import { AdminPaperPage } from "@/components/admin/AdminPaper";
import VendorCommitmentStatusChip from "@/components/admin/VendorCommitmentStatusChip";
import PurchaseOrderStatusChip from "@/components/admin/PurchaseOrderStatusChip";
import CommitmentActions from "@/components/vendors/CommitmentActions";
import IssuePurchaseOrderForm from "@/components/vendors/IssuePurchaseOrderForm";
import {
  Crumb,
  EmptyStrip,
  Fact,
  FactList,
  Panel,
  QuietLink,
  RecordHeader,
  formatDay,
  formatMoney,
} from "@/components/vendors/ProcurementKit";

export const metadata = { title: "Vendor commitment · Production Engine" };

export const dynamic = "force-dynamic";

/**
 * The commitment record: who is booked, for how much, and how much of that a PO
 * has actually authorized. The gap between "Agreed" and "Authorized by PO" is
 * the number this page exists to show, because an unauthorized booking is a
 * cost the project has taken on with nothing capping what the vendor can bill.
 *
 * The finished state is the donor's `fulfilled`.
 */
async function VendorCommitmentRecord({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;

  // findFirst carries the tenant rewrite for PROJECT_CHILD models; findUnique
  // does not.
  const commitment = await prisma.vendorCommitment.findFirst({
    where: { id },
    include: {
      vendor: { select: { id: true, name: true, category: true } },
      project: { select: { id: true, name: true } },
      vendorQuote: { select: { id: true, quoteNumber: true, subtotalCents: true } },
      purchaseOrders: {
        orderBy: { issuedAt: "desc" },
        include: { invoices: { select: { id: true, amountCents: true } } },
      },
    },
  });
  if (!commitment) notFound();

  const agreed = commitment.rateCents === null ? null : commitment.rateCents / 100;
  const livePos = commitment.purchaseOrders.filter((po) => po.status !== "cancelled");
  const authorized = livePos.reduce((sum, po) => sum + po.amountCents, 0) / 100;
  const canIssuePo = commitment.status !== "cancelled" && commitment.status !== "fulfilled";
  const open = commitment.status === "booked" || commitment.status === "active";

  return (
    <AdminPaperPage width="standard">
      <Crumb href="/app/vendors/commitments">Commitments</Crumb>

      <RecordHeader
        eyebrow="Vendor commitment"
        title={commitment.vendor.name}
        status={<VendorCommitmentStatusChip status={commitment.status} />}
        summary={commitment.description}
      />

      <FactList>
        <Fact
          label="Project"
          value={
            <Link
              href={`/app/production/projects/${commitment.project.id}?tab=budget&panel=build`}
              className="text-steel underline-offset-4 hover:text-white hover:underline"
            >
              {commitment.project.name}
            </Link>
          }
        />
        <Fact label="Agreed" value={formatMoney(agreed) ?? "Not set"} />
        <Fact label="Start" value={formatDay(commitment.startDate) ?? "Not set"} />
        <Fact label="End" value={formatDay(commitment.endDate) ?? "Not set"} />
        <Fact label="Authorized by PO" value={formatMoney(authorized) ?? "$0.00"} />
        <Fact
          label="From quote"
          value={
            commitment.vendorQuote ? (
              <Link
                href={`/app/vendors/quotes/${commitment.vendorQuote.id}`}
                className="text-steel underline-offset-4 hover:text-white hover:underline"
              >
                {commitment.vendorQuote.quoteNumber || "Open the quote"}
              </Link>
            ) : (
              "Booked directly"
            )
          }
        />
      </FactList>

      <Panel title="Purchase orders">
        {commitment.purchaseOrders.length === 0 ? (
          <EmptyStrip>No PO issued yet, so nothing caps what this vendor can invoice.</EmptyStrip>
        ) : (
          <div className="divide-y divide-card-border/25 border-y border-card-border/35">
            {commitment.purchaseOrders.map((po) => {
              const invoiced =
                po.invoices.reduce((sum, invoice) => sum + invoice.amountCents, 0) / 100;
              return (
                <Link
                  key={po.id}
                  href={`/app/vendors/purchase-orders/${po.id}`}
                  className="grid grid-cols-[minmax(0,1fr)_120px_110px] items-center gap-3 py-3 transition-colors hover:bg-white/[0.02]"
                >
                  <span className="min-w-0">
                    <span className="block truncate text-sm text-steel">{po.number}</span>
                    <span className="block text-[11px] text-muted">
                      Issued {formatDay(po.issuedAt)} / invoiced {formatMoney(invoiced)}
                    </span>
                  </span>
                  <PurchaseOrderStatusChip status={po.status} />
                  <span className="text-right text-sm text-steel tabular-nums">
                    {formatMoney(po.amountCents / 100)}
                  </span>
                </Link>
              );
            })}
          </div>
        )}
      </Panel>

      {canIssuePo && (
        <Panel title={commitment.purchaseOrders.length === 0 ? "Issue a PO" : "Issue another PO"}>
          {/*
            The shared form picks a commitment from a list. Here the commitment
            is already decided, so it is handed exactly one and the picker
            collapses to it rather than a second form being invented for the
            single-record case. The suggested amount is dropped once a PO exists,
            because the agreed rate is no longer the number left to authorize.
          */}
          {commitment.purchaseOrders.length === 0 ? (
            <IssuePurchaseOrderForm
              commitments={[
                {
                  id: commitment.id,
                  vendorName: commitment.vendor.name,
                  projectName: commitment.project.name,
                  description: commitment.description,
                  rateDollars: agreed,
                },
              ]}
            />
          ) : (
            <details>
              <summary className="cursor-pointer list-none text-[10px] uppercase tracking-widest text-muted transition-colors hover:text-steel font-[family-name:var(--font-heading)]">
                Add PO coverage
              </summary>
              <div className="mt-4">
                <IssuePurchaseOrderForm
                  commitments={[
                    {
                      id: commitment.id,
                      vendorName: commitment.vendor.name,
                      projectName: commitment.project.name,
                      description: commitment.description,
                      rateDollars: null,
                    },
                  ]}
                />
              </div>
            </details>
          )}
        </Panel>
      )}

      {commitment.notes && (
        <Panel title="Notes">
          <p className="text-sm leading-relaxed text-chrome">{commitment.notes}</p>
        </Panel>
      )}

      {open && (
        <Panel
          title="Status"
          action={<QuietLink href={`/app/vendors/${commitment.vendor.id}`}>Vendor record</QuietLink>}
        >
          <CommitmentActions commitmentId={commitment.id} status={commitment.status} />
        </Panel>
      )}
    </AdminPaperPage>
  );
}

export default async function Scoped(...args: Parameters<typeof VendorCommitmentRecord>) {
  const rendered = await runPageInTenantScope(() => VendorCommitmentRecord(...args));
  if (rendered === null) redirect("/sign-in");
  return rendered;
}
