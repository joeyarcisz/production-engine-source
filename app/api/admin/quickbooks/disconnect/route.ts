import { NextResponse } from "next/server";
import { requireAdminUser } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { decryptQuickBooksSecret, getQuickBooksConnection, revokeToken } from "@/lib/quickbooks";
import { deleteQuickBooksReadData } from "@/lib/quickbooks-read-sync";
import { withTenantRoute } from "@/lib/route-tenant";
async function POSTInner() {
  const auth = await requireAdminUser({ adminOnly: true });
  if (auth instanceof NextResponse) return auth;
  const c = await getQuickBooksConnection();
  if (!c) return NextResponse.json({ error: "Connection not found" }, { status: 404 });
  if (c.refreshTokenEncrypted) {
    try {
      await revokeToken(decryptQuickBooksSecret(c.refreshTokenEncrypted));
    } catch {
      /* local disconnect still wins */
    }
  }
  // Clearing tokens and deleting the QuickBooks-sourced data PE copied in
  // happen together: a failure must never leave tokens cleared with the
  // data still present, or the data gone with the connection looking live.
  const deleted = await prisma.$transaction(async (tx) => {
    await tx.quickBooksConnection.update({
      where: { tenantId: auth.tenantId },
      data: {
        connected: false,
        realmId: null,
        companyName: null,
        accessTokenEncrypted: null,
        refreshTokenEncrypted: null,
        accessTokenExpiresAt: null,
        refreshTokenExpiresAt: null,
        oauthStateHash: null,
        oauthStateExpiresAt: null,
      },
    });
    return deleteQuickBooksReadData(tx, auth.tenantId);
  });
  return NextResponse.json({ success: true, deleted });
}
export const POST = withTenantRoute(POSTInner);
