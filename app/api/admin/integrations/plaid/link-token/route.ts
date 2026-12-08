import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { withTenantRoute } from "@/lib/route-tenant";
import { requireSystemAdmin } from "@/lib/system-access";
import { zodMessage } from "@/lib/zod-message";
import { assertBankConnectionAvailable, createLinkToken, decryptAccessToken, plaidErrorResponse } from "@/lib/plaid";
import { assertTenantPlanAllows } from "@/lib/billing/plan-features";

// An itemId opens Link in update mode, to sign in to a bank connection again.
const schema = z.object({ itemId: z.string().trim().min(1).max(200).optional() }).nullable();

/** A short-lived Plaid Link token for Connect bank, or for Reconnect when an itemId is sent. */
async function POSTInner(request: Request) {
  const auth = await requireSystemAdmin();
  if (auth instanceof NextResponse) return auth;
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: zodMessage(parsed.error) }, { status: 400 });
  try {
    // Plaid bills for every connected bank, so Link opens only on a plan that has paid for one.
    // connectPlaidItem checks again before a bank is actually connected.
    await assertTenantPlanAllows("bankFeed", auth.tenantId);
    const tenant = await prisma.tenant.findUnique({ where: { id: auth.tenantId }, select: { id: true, name: true } });
    let accessToken: string | undefined;
    if (parsed.data?.itemId) {
      const item = await prisma.plaidItem.findFirst({
        where: { itemId: parsed.data.itemId },
        select: { accessTokenEncrypted: true },
      });
      if (!item) return NextResponse.json({ error: "Bank connection not found" }, { status: 404 });
      accessToken = decryptAccessToken(item.accessTokenEncrypted);
    } else {
      // A new bank, not a sign-in again: refuse before Link opens when the plan's banks are all connected.
      await assertBankConnectionAvailable(auth.tenantId);
    }
    const linkToken = await createLinkToken(tenant ?? { id: auth.tenantId }, { id: auth.id }, { accessToken });
    return NextResponse.json({ linkToken });
  } catch (error) {
    return plaidErrorResponse(error, "POST /api/admin/integrations/plaid/link-token", "The bank connection could not be started");
  }
}

export const POST = withTenantRoute(POSTInner);
export const runtime = "nodejs";
