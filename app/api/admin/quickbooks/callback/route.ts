import { NextResponse } from "next/server";
import { getSession, tenantContextFromSession } from "@/lib/app-auth";
import { prisma } from "@/lib/prisma";
import { withTenant } from "@/lib/tenant-context";
import {
  encryptQuickBooksSecret,
  exchangeCodeForTokens,
  peekQuickBooksOAuthTenant,
  productionOrigin,
  QB_API_BASE,
  verifyQuickBooksOAuthState,
} from "@/lib/quickbooks";

const redirect = (query: string) => {
  const success = query === "qb=connected";
  return NextResponse.redirect(
    new URL(
      success
        ? "/app/system/integrations?connected=quickbooks"
        : `/app/system/integrations?integration=quickbooks&result=failed&${query}`,
      productionOrigin(),
    ),
  );
};

export async function GET(request: Request) {
  const url = new URL(request.url);
  const code = url.searchParams.get("code");
  const realmId = url.searchParams.get("realmId");
  const state = url.searchParams.get("state");
  if (!code || !realmId || !state)
    return redirect("qb=error&reason=missing_parameters");
  const tenantId = peekQuickBooksOAuthTenant(state);
  if (!tenantId) return redirect("qb=error&reason=invalid_state");
  // The browser finishing the connection must be the one that started it. The
  // state is signed and stored per workspace, but on its own it is a bearer
  // value: an admin could start a connection and send the Intuit link to
  // someone else, whose approval would then attach THEIR QuickBooks company to
  // the admin's workspace. Intuit's redirect is a top-level navigation, so the
  // SameSite=Lax session cookie arrives with it; it is checked below against
  // the user and workspace the state names, before the state is claimed and
  // before the code is exchanged.
  const signedIn = await tenantContextFromSession(await getSession());
  return withTenant({ tenantId, writable: true }, async () => {
    const connection = await prisma.quickBooksConnection.findFirst({
      where: { tenantId },
    });
    if (
      !connection?.oauthStateHash ||
      !connection.oauthStateExpiresAt ||
      connection.oauthStateExpiresAt < new Date()
    )
      return redirect("qb=error&reason=expired_state");
    const verified = verifyQuickBooksOAuthState(
      state,
      connection.oauthStateHash,
    );
    if (!verified || verified.tenantId !== tenantId)
      return redirect("qb=error&reason=invalid_state");
    if (
      !signedIn ||
      signedIn.tenantId !== tenantId ||
      signedIn.userId !== verified.userId
    )
      return redirect("qb=error&reason=session_mismatch");
    // Re-read authorization after state verification: a user may have been demoted
    // after initiating OAuth. Never exchange the provider code in that case.
    const membership = await prisma.membership.findFirst({
      where: { tenantId, clerkUserId: verified.userId, status: "ACTIVE" },
      select: { id: true, role: true },
    });
    if (!membership || !["OWNER", "ADMIN"].includes(membership.role))
      return redirect("qb=error&reason=forbidden_user");
    // Claim the state before touching the code. A browser can deliver the same
    // callback twice; Intuit treats a reused authorization code as a replay and
    // revokes every token it issued from it, which leaves a "connected" row
    // whose tokens all return 401.
    const claimed = await prisma.quickBooksConnection.updateMany({
      where: { tenantId, oauthStateHash: connection.oauthStateHash },
      data: { oauthStateHash: null, oauthStateExpiresAt: null },
    });
    if (claimed.count !== 1)
      return NextResponse.redirect(
        new URL("/app/system/integrations", productionOrigin()),
      );
    try {
      const tokens = await exchangeCodeForTokens(code);
      let companyName: string | null = null;
      try {
        const response = await fetch(
          `${QB_API_BASE}/${encodeURIComponent(realmId)}/companyinfo/${encodeURIComponent(realmId)}`,
          {
            headers: {
              Authorization: `Bearer ${tokens.access_token}`,
              Accept: "application/json",
            },
          },
        );
        if (response.ok)
          companyName =
            (await response.json())?.CompanyInfo?.CompanyName ?? null;
      } catch {
        /* optional label only */
      }
      await prisma.quickBooksConnection.update({
        where: { tenantId },
        data: {
          realmId,
          companyName,
          connected: true,
          disconnectReason: null,
          accessTokenEncrypted: encryptQuickBooksSecret(tokens.access_token),
          refreshTokenEncrypted: encryptQuickBooksSecret(tokens.refresh_token),
          accessTokenExpiresAt: new Date(Date.now() + tokens.expires_in * 1000),
          refreshTokenExpiresAt: new Date(
            Date.now() + tokens.x_refresh_token_expires_in * 1000,
          ),
          oauthStateHash: null,
          oauthStateExpiresAt: null,
        },
      });
      return redirect("qb=connected");
    } catch {
      return redirect("qb=error&reason=token_exchange_failed");
    }
  });
}

export const runtime = "nodejs";
