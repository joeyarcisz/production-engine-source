import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import {
  hasOAuthClientCredentials,
  loadOAuthClientCredentials,
  oauthRedirectUri,
} from "@/lib/integrations/catalog";
import {
  buildAuthorizeSearchParams,
  createOAuthState,
  createPkceChallenge,
  createPkceVerifier,
  OAUTH_COOKIE_MAX_AGE_SECONDS,
  OAUTH_COOKIE_PATH,
  OAUTH_PKCE_COOKIE_PREFIX,
  OAUTH_RETURN_COOKIE_PREFIX,
  OAUTH_STATE_COOKIE_PREFIX,
  OAUTH_TENANT_COOKIE_PREFIX,
  safeReturnTo,
} from "@/lib/integrations/oauth";
import { resolveOAuthFlowProvider } from "@/lib/integrations/google-signin";
import { withTenantRoute } from "@/lib/route-tenant";
import { requireSystemAdmin } from "@/lib/system-access";

type Context = { params: Promise<{ id: string }> };

function integrationsUrl(request: Request, id: string, result: string): URL {
  const url = new URL("/app/system/integrations", request.url);
  url.searchParams.set("integration", id);
  url.searchParams.set("result", result);
  return url;
}

async function GETInner(request: Request, { params }: Context) {
  const auth = await requireSystemAdmin();
  if (auth instanceof NextResponse) return auth;
  const { id } = await params;
  const provider = resolveOAuthFlowProvider(id);
  if (!provider) {
    return NextResponse.redirect(integrationsUrl(request, id, "not-found"));
  }
  // Checked before the try, not inside it. A deployment with no OAuth client
  // for this provider fails the same way on every attempt, and the catch below
  // reports its failures as temporary, which this one is not.
  if (!hasOAuthClientCredentials(provider)) {
    return NextResponse.redirect(
      integrationsUrl(request, provider.id, "unconfigured"),
    );
  }
  try {
    const { clientId } = loadOAuthClientCredentials(provider);
    const state = createOAuthState();
    const verifier = provider.pkce ? createPkceVerifier() : null;
    const params = buildAuthorizeSearchParams({
      provider,
      clientId,
      redirectUri: oauthRedirectUri(provider, request.url),
      state,
      codeChallenge: verifier ? createPkceChallenge(verifier) : undefined,
    });
    const cookieStore = await cookies();
    const secure = new URL(request.url).protocol === "https:";
    cookieStore.set(`${OAUTH_STATE_COOKIE_PREFIX}${provider.id}`, state, {
      httpOnly: true,
      secure,
      sameSite: "lax",
      path: OAUTH_COOKIE_PATH,
      maxAge: OAUTH_COOKIE_MAX_AGE_SECONDS,
    });
    cookieStore.set(
      `${OAUTH_TENANT_COOKIE_PREFIX}${provider.id}`,
      auth.tenantId,
      {
        httpOnly: true,
        secure,
        sameSite: "lax",
        path: OAUTH_COOKIE_PATH,
        maxAge: OAUTH_COOKIE_MAX_AGE_SECONDS,
      },
    );
    // Set or cleared on every start, so an earlier abandoned connect cannot
    // send this one somewhere else.
    const returnTo = safeReturnTo(
      new URL(request.url).searchParams.get("returnTo"),
    );
    cookieStore.set(`${OAUTH_RETURN_COOKIE_PREFIX}${provider.id}`, returnTo ?? "", {
      httpOnly: true,
      secure,
      sameSite: "lax",
      path: OAUTH_COOKIE_PATH,
      maxAge: returnTo ? OAUTH_COOKIE_MAX_AGE_SECONDS : 0,
    });
    if (verifier) {
      cookieStore.set(`${OAUTH_PKCE_COOKIE_PREFIX}${provider.id}`, verifier, {
        httpOnly: true,
        secure,
        sameSite: "lax",
        path: OAUTH_COOKIE_PATH,
        maxAge: OAUTH_COOKIE_MAX_AGE_SECONDS,
      });
    }
    return NextResponse.redirect(`${provider.authUrl}?${params.toString()}`);
  } catch {
    return NextResponse.redirect(
      integrationsUrl(request, provider.id, "unavailable"),
    );
  }
}

export const GET = withTenantRoute(GETInner);
