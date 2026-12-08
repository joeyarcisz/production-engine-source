import { createHash } from "node:crypto";
import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { validateOAuthState } from "@/lib/integrations/oauth";
import { logError } from "@/lib/logger";
import { prisma } from "@/lib/prisma";
import { withTenantRoute } from "@/lib/route-tenant";
import { saveSaturationSignIn } from "@/lib/saturation/import";
import {
  exchangeSaturationCode,
  saturationRedirectUri,
  SATURATION_OAUTH_COOKIE,
  SATURATION_OAUTH_COOKIE_PATH,
} from "@/lib/saturation/oauth";
import { requireSystemAdmin } from "@/lib/system-access";

type Pending = { state?: string; verifier?: string; clientId?: string; tenantId?: string };

function back(request: Request, result: string) {
  const url = new URL("/app/system/integrations", request.url);
  url.searchParams.set("saturation", result);
  return NextResponse.redirect(url);
}

/** Saturation sends the admin back here after they approve. */
async function GETInner(request: Request) {
  const auth = await requireSystemAdmin();
  if (auth instanceof NextResponse) return auth;
  const url = new URL(request.url);
  const cookieStore = await cookies();
  let pending: Pending = {};
  try {
    pending = JSON.parse(cookieStore.get(SATURATION_OAUTH_COOKIE)?.value ?? "{}") as Pending;
  } catch {
    pending = {};
  }
  cookieStore.set(SATURATION_OAUTH_COOKIE, "", { path: SATURATION_OAUTH_COOKIE_PATH, maxAge: 0 });

  if (url.searchParams.get("error")) return back(request, "cancelled");
  const code = url.searchParams.get("code");
  if (
    !code ||
    !pending.verifier ||
    !pending.clientId ||
    pending.tenantId !== auth.tenantId ||
    !validateOAuthState(pending.state, url.searchParams.get("state"))
  ) {
    return back(request, "expired");
  }

  // Safari has delivered OAuth callbacks twice; a replayed code can revoke the
  // first exchange, so the second copy stops here.
  try {
    await prisma.oAuthCodeClaim.create({
      data: {
        id: createHash("sha256").update(`saturation:${code}`).digest("hex"),
        tenantId: auth.tenantId,
      },
    });
  } catch {
    return NextResponse.redirect(new URL("/app/system/integrations", request.url));
  }

  try {
    const tokens = await exchangeSaturationCode({
      code,
      verifier: pending.verifier,
      clientId: pending.clientId,
      redirectUri: saturationRedirectUri(request.url),
    });
    await saveSaturationSignIn(tokens, pending.clientId);
    return back(request, "connected");
  } catch (error) {
    logError({ route: "GET /api/admin/integrations/saturation/oauth/callback" }, error);
    return back(request, "failed");
  }
}

export const GET = withTenantRoute(GETInner);
