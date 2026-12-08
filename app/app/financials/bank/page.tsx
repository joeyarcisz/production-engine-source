import { redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { resolvePageTenantContext } from "@/lib/page-tenant";
import { withTenant } from "@/lib/tenant-context";
import { holdsWorkspaceAdmin } from "@/lib/section-permissions";
import { isExampleProject } from "@/lib/example-project";
import { plaidConfigured } from "@/lib/plaid";
import {
  getBankAlertSettings,
  listMerchantRules,
  listUncodedSpend,
  loadBankCashPosition,
} from "@/lib/plaid-finance-db";
import { FinanceCardPage, QuietLink } from "@/components/admin/finance/FinanceCardLayout";
import BankCashOutlook from "@/components/admin/finance/BankCashOutlook";
import UncodedBankSpend from "@/components/admin/finance/UncodedBankSpend";
import BankRulesAndAlerts from "@/components/admin/finance/BankRulesAndAlerts";
import PlaidReconnectButton from "@/components/admin/finance/PlaidReconnectButton";

export const metadata = { title: "Bank · Production Engine" };
export const dynamic = "force-dynamic";

/**
 * The connected bank, read-only: cash and the 30/60/90-day outlook, bank
 * connections that need signing in again, the Uncoded bank spend inbox, and
 * (for admins) merchant rules and alert levels. Money never moves from here.
 */
async function BankPage({ isAdmin }: { isAdmin: boolean }) {
  const [position, spend, projects, rules, alerts] = await Promise.all([
    loadBankCashPosition(),
    listUncodedSpend(),
    prisma.project.findMany({
      where: { deletedAt: null, status: { notIn: ["ARCHIVED", "archived"] } },
      orderBy: { name: "asc" },
      select: { id: true, name: true },
    }),
    isAdmin ? listMerchantRules() : Promise.resolve([]),
    isAdmin ? getBankAlertSettings() : Promise.resolve(null),
  ]);

  return (
    <FinanceCardPage
      active="treasury"
      title="Bank"
      summary="What you have, where it is headed, and what still needs sorting. Read-only: nothing here moves money."
    >
      {!position.connected ? (
        <section className="mx-auto max-w-3xl border-y border-card-border py-3">
          <p className="text-sm text-steel">No bank is connected.</p>
          <p className="mt-1 text-xs text-muted">
            {plaidConfigured()
              ? "A workspace admin connects one under Company Settings, Integrations. Balances and transactions then land here."
              : "Bank feeds are not set up on this deployment yet."}
          </p>
          {isAdmin ? (
            <div className="mt-2">
              <QuietLink href="/app/system/integrations">Open Integrations</QuietLink>
            </div>
          ) : null}
        </section>
      ) : (
        <BankCashOutlook position={position} />
      )}

      {position.needsAttention.length > 0 ? (
        <section className="space-y-3 border border-card-border p-4">
          <h2 className="font-[family-name:var(--font-heading)] text-xs uppercase tracking-widest text-steel">
            Bank connections that need attention
          </h2>
          <ul className="divide-y divide-card-border">
            {position.needsAttention.map((item) => (
              <li key={item.itemId} className="flex flex-wrap items-start justify-between gap-3 py-3">
                <div className="min-w-0 text-sm">
                  <p className="text-steel">{item.institutionName ?? "Connected bank"}</p>
                  <p className="text-xs text-muted">
                    {item.status === "login_required"
                      ? "The bank wants you to sign in again before it sends new transactions."
                      : item.error ?? "The last sync failed."}
                  </p>
                </div>
                {isAdmin ? (
                  <PlaidReconnectButton itemId={item.itemId} institutionName={item.institutionName} />
                ) : (
                  <p className="text-xs text-muted">A workspace admin can reconnect it.</p>
                )}
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {position.connected ? (
        <UncodedBankSpend
          rows={spend.rows}
          total={spend.total}
          projects={projects.filter((p) => !isExampleProject(p.id))}
        />
      ) : null}

      {isAdmin && alerts ? (
        <BankRulesAndAlerts
          rules={rules}
          lowBalanceThresholdCents={alerts.lowBalanceThresholdCents}
          largeDepositThresholdCents={alerts.largeDepositThresholdCents}
        />
      ) : null}
    </FinanceCardPage>
  );
}

export default async function BankPageScoped() {
  const ctx = await resolvePageTenantContext();
  if (!ctx) redirect("/sign-in");
  const isAdmin = holdsWorkspaceAdmin(ctx.role);
  return withTenant(ctx, () => BankPage({ isAdmin }));
}
