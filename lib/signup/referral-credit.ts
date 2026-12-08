/**
 * Founding 100 referral follow-through: tell the founder their link earned a
 * month, and count it. Runs after the signup response (the verify route hands
 * it to after()), so it must never throw: the month is already committed, and
 * a failed courtesy email is logged, never retried.
 */
import { prisma } from "@/lib/prisma";
import { withTenant } from "@/lib/tenant-context";
import { SITE_URL } from "@/lib/seo";
import { formatEndDate } from "@/lib/billing/trial-expiry-sweep";
import { sendReferralCreditEmail } from "@/lib/billing/trial-expiry-notice";
import { trackServerEvent } from "@/lib/server-analytics";
import { logError } from "@/lib/logger";
import type { ReferralCredit } from "./service";

export async function notifyReferralCredit(
  credit: ReferralCredit,
  referredTenantId: string,
): Promise<void> {
  trackServerEvent(
    "referral_credited",
    { distinctId: "founding-referrals", tenantId: credit.tenantId, tenantName: credit.tenantName },
    { referredTenantId, freeUntil: credit.freeUntil.toISOString() },
  );
  try {
    // TenantConfig and Membership are [SCOPED]: read them in the founder's scope.
    const { owners, ianaTimezone } = await withTenant(
      { tenantId: credit.tenantId, writable: false },
      async () => {
        const [config, memberships] = await Promise.all([
          prisma.tenantConfig.findFirst({ select: { ianaTimezone: true } }),
          prisma.membership.findMany({
            where: { role: "OWNER", status: "ACTIVE" },
            select: { email: true },
          }),
        ]);
        return {
          owners: memberships.map((m) => m.email),
          ianaTimezone: config?.ianaTimezone ?? "UTC",
        };
      },
    );
    const sent = await sendReferralCreditEmail({
      workspaceName: credit.tenantName,
      endsOn: formatEndDate(credit.freeUntil, ianaTimezone),
      referralUrl: `${SITE_URL}/signup?ref=${encodeURIComponent(credit.tenantSlug)}`,
      recipients: owners,
    });
    if (sent === null || sent.error) {
      logError(
        { route: "POST /api/auth/signup/verify", step: "referral_credit_email", tenantId: credit.tenantId },
        new Error(
          sent === null
            ? "Referral credited but the workspace has no active OWNER to tell"
            : `Referral credit email could not be sent: ${sent.error}`,
        ),
      );
    }
  } catch (error) {
    logError({ route: "POST /api/auth/signup/verify", step: "referral_credit_email" }, error);
  }
}
