import { redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { runPageInTenantScope } from "@/lib/page-tenant";
import CashPositionSnapshot from "@/components/admin/finance/CashPositionSnapshot";
import { getLatestQboSnapshots } from "@/lib/qbo-snapshots";
import type { BalanceSheetComputed } from "@/lib/quickbooks-read";
import {
  AttentionQueue,
  FinanceOSPage,
  type AttentionItem,
} from "@/components/admin/finance/FinancialOS";

export const metadata = { title: "Cash flow · Production Engine" };

function daysSince(iso: string): number {
  return Math.floor(
    (Date.now() - new Date(iso).getTime()) / (24 * 60 * 60 * 1000),
  );
}

// Cash on hand is read straight from the tenant's QuickBooks balance-sheet
// snapshot or a real manual bank-balance record. Projection theater does not render.
async function CashFlowPage() {
  const latestPosition = await prisma.cashPosition.findFirst({
    orderBy: { recordedAt: "desc" },
    select: {
      id: true,
      balanceCents: true,
      source: true,
      recordedAt: true,
      notes: true,
    },
  });

  const qboSnapshots = await getLatestQboSnapshots(["balance_sheet"]);
  const qboBalanceSheet = qboSnapshots.balance_sheet?.computed as
    BalanceSheetComputed | undefined;

  const positionAge = latestPosition
    ? daysSince(latestPosition.recordedAt.toISOString())
    : null;

  const attention: AttentionItem[] = [];
  if (!latestPosition && !qboBalanceSheet) {
    attention.push({
      title: "No cash balance yet",
      detail:
        "Connect QuickBooks or record a bank balance to see real cash on hand.",
      tone: "watch",
      // Same reason as the setup row on /app/financials: this named the fix
      // without linking to it, and the connect button is not on the settings
      // page a producer would guess.
      href: "/app/system/integrations",
    });
  } else if (!qboBalanceSheet && positionAge != null && positionAge > 7) {
    attention.push({
      title: `Bank balance is ${positionAge} days old`,
      detail:
        "Update it, or it will be replaced by the QuickBooks figure once that syncs.",
      tone: "watch",
    });
  }

  return (
    <FinanceOSPage active="treasury" title="Cash">
      <CashPositionSnapshot
        latest={
          latestPosition
            ? {
                balanceCents: latestPosition.balanceCents,
                source: latestPosition.source,
                recordedAt: latestPosition.recordedAt.toISOString(),
                notes: latestPosition.notes,
              }
            : null
        }
        qboLatest={
          qboBalanceSheet && qboSnapshots.balance_sheet
            ? {
                cashOnHandCents: qboBalanceSheet.cashOnHandCents,
                bankAccountCount: qboBalanceSheet.bankAccounts.length,
                fetchedAt: qboSnapshots.balance_sheet.fetchedAt,
                staleAfter: qboSnapshots.balance_sheet.staleAfter,
              }
            : null
        }
      />

      <AttentionQueue
        title="Needs attention"
        items={attention}
        emptyTitle="Review the recorded balance."
        emptyDetail="Check the balance source and timestamp above before relying on the recorded amount."
      />
    </FinanceOSPage>
  );
}

export default async function CashFlowPageScoped() {
  const rendered = await runPageInTenantScope(CashFlowPage);
  if (rendered === null) redirect("/sign-in");
  return rendered;
}
