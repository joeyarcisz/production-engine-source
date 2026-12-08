/**
 * The Founding 100: every workspace holding one of the founding spots, with
 * whether it has stretched its trial, whether a client has paid it yet, and
 * the referral loop: who brought it in, how many companies it brought, and
 * any referral month still waiting on the nightly pass that grants it.
 */
import Link from "next/link";
import { prisma } from "@/lib/prisma";
import { withTenant } from "@/lib/tenant-context";
import { EXCLUDING_BASELINE_TENANT } from "@/lib/pe-baseline";
import { requirePlatformOwner } from "@/lib/platform/guard";
import { FOUNDING_CAP, FOUNDING_START, clientHasPaidAnInvoice } from "@/lib/billing/founding";
import { foundingReferralPassEnabled, tallyReferrals } from "@/lib/billing/founding-referrals";
import { StatusBadge, fmtDateTime, th, td } from "../ui";

export const dynamic = "force-dynamic";

const EXTENDED_THRESHOLD_DAYS = 91;
const DAY_MS = 24 * 60 * 60 * 1000;

export default async function PlatformFoundersPage() {
  // Page-level owner gate: the layout also guards, but App Router can render
  // layout and page in parallel, so gate the cross-tenant reads here too.
  await requirePlatformOwner();

  const founders = await prisma.tenant.findMany({
    // Derived founders, plus workspaces that predate the offer and were granted
    // a spot (Tenant.foundingGrantedAt). Both take one of the 100.
    where: {
      ...EXCLUDING_BASELINE_TENANT,
      OR: [
        { trialEndsAt: { not: null }, createdAt: { gte: FOUNDING_START } },
        { foundingGrantedAt: { not: null } },
      ],
    },
    orderBy: { createdAt: "asc" },
    take: FOUNDING_CAP,
    select: {
      id: true,
      name: true,
      slug: true,
      status: true,
      planTier: true,
      createdAt: true,
      trialEndsAt: true,
      foundingGrantedAt: true,
      stripeSubscriptionId: true,
    },
  });

  // Referrals live on the SignupRequest a verified signup consumed: its
  // referrerSlug names the founder whose link it came through.
  const referred = await prisma.signupRequest.findMany({
    where: { referrerSlug: { not: null }, createdTenantId: { not: null } },
    select: { referrerSlug: true, createdTenantId: true, rewardSettledAt: true },
  });
  const referralsBySlug = tallyReferrals(referred);
  const viaByTenant = new Map<string, string>();
  for (const r of referred) viaByTenant.set(r.createdTenantId!, r.referrerSlug!);
  // A month still waiting is owed to a founder who already chose a plan (or
  // lost a race with the nightly sweep). The pass that grants it runs only
  // when FOUNDING_REFERRAL_PASS_ENABLED=1 (lib/billing/founding-referrals.ts).
  const waiting = [...referralsBySlug.values()].reduce((sum, r) => sum + r.waiting, 0);
  const them = waiting === 1 ? "it" : "them";

  const clientPaidByTenant = await Promise.all(
    founders.map((t) => withTenant({ tenantId: t.id, writable: false }, () => clientHasPaidAnInvoice())),
  );

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 20 }}>
      <h1 style={{ margin: 0, fontFamily: "var(--font-rajdhani)", fontSize: 26, letterSpacing: "0.02em" }}>
        Founding 100 <span style={{ color: "#bfb29a", fontWeight: 400 }}>({founders.length} of {FOUNDING_CAP} claimed)</span>
      </h1>

      {waiting > 0 ? (
        <p
          style={{
            margin: 0,
            border: "1px solid #d8cdbb",
            borderRadius: 10,
            background: "#fffaf2",
            padding: "12px 16px",
            fontSize: 14,
            color: "#2f2922",
          }}
        >
          <strong>{waiting === 1 ? "1 referral month is" : `${waiting} referral months are`} waiting.</strong>{" "}
          {foundingReferralPassEnabled()
            ? `The nightly trial-expiry run grants ${them}.`
            : `The nightly pass that grants ${them} is off until FOUNDING_REFERRAL_PASS_ENABLED=1 is set in production and redeployed.`}
        </p>
      ) : null}

      <div style={{ border: "1px solid #d8cdbb", borderRadius: 10, background: "#fffaf2", overflowX: "auto" }}>
        <table style={{ width: "100%", borderCollapse: "collapse", minWidth: 720 }}>
          <thead>
            <tr>
              <th style={th}>Company</th>
              <th style={th}>Status</th>
              <th style={th}>Claimed</th>
              <th style={th}>Free until</th>
              <th style={th}>Extended</th>
              <th style={th}>Referrals</th>
              <th style={th}>Client paid</th>
              <th style={th}>Subscribed</th>
            </tr>
          </thead>
          <tbody>
            {founders.length === 0 ? (
              <tr>
                <td style={{ ...td, color: "#746b5f" }} colSpan={8}>
                  No founders yet. They appear here when someone claims a spot on /pricing.
                </td>
              </tr>
            ) : (
              founders.map((t, i) => {
                const extended = t.trialEndsAt
                  ? t.trialEndsAt.getTime() - t.createdAt.getTime() > EXTENDED_THRESHOLD_DAYS * DAY_MS
                  : false;
                return (
                  <tr key={t.id}>
                    <td style={td}>
                      <Link href={`/platform/tenants/${t.id}`} style={{ color: "#2f2922", fontWeight: 600, textDecoration: "none" }}>
                        {t.name}
                      </Link>
                      <div style={{ color: "#746b5f", fontSize: 12 }}>
                        {t.slug}
                        {t.foundingGrantedAt ? " · granted" : ""}
                        {viaByTenant.has(t.id) ? ` · via ${viaByTenant.get(t.id)}` : ""}
                      </div>
                    </td>
                    <td style={td}><StatusBadge status={t.status} /></td>
                    <td style={{ ...td, color: "#746b5f", fontSize: 13 }}>{fmtDateTime(t.createdAt)}</td>
                    <td style={{ ...td, color: "#746b5f", fontSize: 13 }}>{t.trialEndsAt ? fmtDateTime(t.trialEndsAt) : ""}</td>
                    <td style={td}>{extended ? "Yes" : "No"}</td>
                    <td style={td}>
                      {referralsBySlug.get(t.slug)?.total ?? 0}
                      {referralsBySlug.get(t.slug)?.waiting
                        ? ` (${referralsBySlug.get(t.slug)?.waiting} waiting)`
                        : ""}
                    </td>
                    <td style={td}>{clientPaidByTenant[i] ? "Yes" : "No"}</td>
                    <td style={td}>{t.stripeSubscriptionId ? "Yes" : "No"}</td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
