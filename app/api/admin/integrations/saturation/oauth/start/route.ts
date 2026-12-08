import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { createOAuthState, createPkceVerifier } from "@/lib/integrations/oauth";
import { logError } from "@/lib/logger";
import { withTenantRoute } from "@/lib/route-tenant";
import {
  registerSaturationClient,
  saturationAuthorizeUrl,
  saturationRedirectUri,
  SATURATION_OAUTH_COOKIE,
  SATURATION_OAUTH_COOKIE_PATH,
} from "@/lib/saturation/oauth";
import { requireSystemAdmin } from "@/lib/system-access";

/** Sends the admin to Saturation's own sign-in page. */
async function GETInner(request: Request) {
  const auth = await requireSystemAdmin();
  if (auth instanceof NextResponse) return auth;
  const redirectUri = saturationRedirectUri(request.url);
  try {
    const clientId = await registerSaturationClient(redirectUri);
    const state = createOAuthState();
    const verifier = createPkceVerifier();
    const cookieStore = await cookies();
    // One httpOnly cookie carries the whole pending sign-in, bound to the
    // workspace that started it, and lives ten minutes.
    cookieStore.set(
      SATURATION_OAUTH_COOKIE,
      JSON.stringify({ state, verifier, clientId, tenantId: auth.tenantId }),
      {
        httpOnly: true,
        secure: new URL(request.url).protocol === "https:",
        sameSite: "lax",
        path: SATURATION_OAUTH_COOKIE_PATH,
        maxAge: 10 * 60,
      },
    );
    return NextResponse.redirect(saturationAuthorizeUrl({ clientId, redirectUri, state, verifier }));
  } catch (error) {
    logError({ route: "GET /api/admin/integrations/saturation/oauth/start" }, error);
    const back = new URL("/app/system/integrations", request.url);
    back.searchParams.set("saturation", "unavailable");
    return NextResponse.redirect(back);
  }
}

export const GET = withTenantRoute(GETInner);
