import { NextResponse } from "next/server";
import { requireAdminUser } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { createQuickBooksOAuthState, generateAuthUrl } from "@/lib/quickbooks";
import { withTenantRoute } from "@/lib/route-tenant";
import { planFeatureMessage, tenantPlanAllows } from "@/lib/billing/plan-features";

async function POSTInner() {
  const auth = await requireAdminUser({ adminOnly: true });
  if (auth instanceof NextResponse) return auth;
  if (!(await tenantPlanAllows("quickbooks", auth.tenantId))) {
    return NextResponse.json({ error: planFeatureMessage("quickbooks") }, { status: 402 });
  }
  try {
    const oauth = createQuickBooksOAuthState(auth.tenantId, auth.id);
    await prisma.quickBooksConnection.upsert({
      where: { tenantId: auth.tenantId },
      create: { tenantId: auth.tenantId, oauthStateHash: oauth.hash, oauthStateExpiresAt: oauth.expiresAt },
      update: { oauthStateHash: oauth.hash, oauthStateExpiresAt: oauth.expiresAt },
    });
    return NextResponse.json({ authUrl: generateAuthUrl(oauth.state) });
  } catch {
    return NextResponse.json(
      {
        error:
          "QuickBooks is not set up in Production Engine yet, so it cannot be connected.",
      },
      { status: 503 },
    );
  }
}
export const POST = withTenantRoute(POSTInner);
