import { createHash } from "node:crypto";
import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import {
  fetchIntegrationAccountLabel,
  markIntegrationNotGranted,
  upsertOAuthIntegration,
} from "@/lib/integrations/connection";
import {
  getOAuthIntegrationProvider,
  loadOAuthClientCredentials,
  oauthRedirectUri,
} from "@/lib/integrations/catalog";
import {
  buildTokenExchangeRequest,
  OAUTH_COOKIE_PATH,
  OAUTH_PKCE_COOKIE_PREFIX,
  OAUTH_RETURN_COOKIE_PREFIX,
  OAUTH_STATE_COOKIE_PREFIX,
  OAUTH_TENANT_COOKIE_PREFIX,
  parseOAuthScopes,
  safeReturnTo,
  validateOAuthState,
} from "@/lib/integrations/oauth";
import {
  classifyAdobeAuthorizeError,
  probeFrameioAccount,
} from "@/lib/integrations/frameio";
import {
  GOOGLE_SIGN_IN_ID,
  googleGrantOutcome,
  resolveOAuthFlowProvider,
} from "@/lib/integrations/google-signin";
import { logError } from "@/lib/logger";
import { prisma } from "@/lib/prisma";
import { withTenantRoute } from "@/lib/route-tenant";
import { requireSystemAdmin } from "@/lib/system-access";

type Context = { params: Promise<{ id: string }> };

interface TokenResponse {
  access_token?: string;
  refresh_token?: string;
  expires_in?: number;
  scope?: string;
}

function integrationsUrl(request: Request, id: string, result: string): URL {
  const url = new URL("/app/system/integrations", request.url);
  url.searchParams.set("integration", id);
  url.searchParams.set("result", result);
  return url;
}

function clearOAuthCookies(
  cookieStore: Awaited<ReturnType<typeof cookies>>,
  id: string,
) {
  for (const name of [
    `${OAUTH_STATE_COOKIE_PREFIX}${id}`,
    `${OAUTH_PKCE_COOKIE_PREFIX}${id}`,
    `${OAUTH_TENANT_COOKIE_PREFIX}${id}`,
    `${OAUTH_RETURN_COOKIE_PREFIX}${id}`,
  ]) {
    cookieStore.set(name, "", { path: OAUTH_COOKIE_PATH, maxAge: 0 });
  }
}

async function GETInner(request: Request, { params }: Context) {
  const auth = await requireSystemAdmin();
  if (auth instanceof NextResponse) return auth;
  const { id } = await params;
  const provider = resolveOAuthFlowProvider(id);
  if (!provider) {
    return NextResponse.redirect(integrationsUrl(request, id, "not-found"));
  }

  const requestUrl = new URL(request.url);
  const cookieStore = await cookies();
  const stateCookie = cookieStore.get(
    `${OAUTH_STATE_COOKIE_PREFIX}${provider.id}`,
  )?.value;
  const stateValid = validateOAuthState(
    stateCookie,
    requestUrl.searchParams.get("state"),
  );
  const tenantValid =
    cookieStore.get(`${OAUTH_TENANT_COOKIE_PREFIX}${provider.id}`)?.value ===
    auth.tenantId;
  const providerError = requestUrl.searchParams.get("error");
  if (providerError || !stateValid || !tenantValid) {
    clearOAuthCookies(cookieStore, provider.id);
    // Adobe reports an organization policy refusal on this same redirect.
    // That is the customer admin's to fix, so it is not called a cancel.
    const adobeResult =
      provider.id === "frameio"
        ? classifyAdobeAuthorizeError(
            providerError,
            requestUrl.searchParams.get("error_description"),
          )
        : null;
    return NextResponse.redirect(
      integrationsUrl(
        request,
        provider.id,
        adobeResult ?? (providerError ? "cancelled" : "expired"),
      ),
    );
  }

  const code = requestUrl.searchParams.get("code");
  if (!code) {
    clearOAuthCookies(cookieStore, provider.id);
    return NextResponse.redirect(
      integrationsUrl(request, provider.id, "failed"),
    );
  }

  // Claim the code before exchanging it. Safari has delivered this callback
  // twice 0.6s apart; Adobe and Intuit treat a reused code as a replay and
  // revoke the tokens from the first exchange, so the second copy must stop
  // here. It returns to Integrations, which shows whatever the first saved.
  try {
    await prisma.oAuthCodeClaim.create({
      data: {
        id: createHash("sha256").update(`${provider.id}:${code}`).digest("hex"),
        tenantId: auth.tenantId,
      },
    });
  } catch {
    return NextResponse.redirect(new URL("/app/system/integrations", request.url));
  }

  try {
    const client = loadOAuthClientCredentials(provider);
    const tokenRequest = buildTokenExchangeRequest({
      provider,
      clientId: client.clientId,
      clientSecret: client.clientSecret,
      code,
      redirectUri: oauthRedirectUri(provider, request.url),
      codeVerifier: cookieStore.get(
        `${OAUTH_PKCE_COOKIE_PREFIX}${provider.id}`,
      )?.value,
    });
    const tokenResponse = await fetch(tokenRequest.url, {
      method: "POST",
      headers: tokenRequest.headers,
      body: tokenRequest.body.toString(),
    });
    const token = (await tokenResponse
      .json()
      .catch(() => ({}))) as TokenResponse;
    if (!tokenResponse.ok || !token.access_token) {
      throw new Error(`${provider.name} token exchange failed`);
    }
    const grantedScopes = parseOAuthScopes(token.scope);
    const tokenExpiresAt =
      typeof token.expires_in === "number"
        ? new Date(Date.now() + token.expires_in * 1000)
        : null;
    if ((provider.id as string) === GOOGLE_SIGN_IN_ID) {
      const accountLabel = await fetchIntegrationAccountLabel(
        provider.id,
        token.access_token,
      ).catch(() => null);
      // Google returns the scopes it actually granted. A missing list is not
      // read as a full grant here: the customer can untick any of the three
      // on the consent screen, and a row that claims access it lacks fails
      // later, far from the reason.
      for (const grant of googleGrantOutcome(grantedScopes)) {
        const rowProvider = getOAuthIntegrationProvider(grant.providerId);
        if (!rowProvider) continue;
        if (grant.granted) {
          await upsertOAuthIntegration({
            tenantId: auth.tenantId,
            provider: rowProvider,
            accessToken: token.access_token,
            refreshToken: token.refresh_token,
            grantedScopes,
            tokenExpiresAt,
            accountLabel,
          });
        } else {
          await markIntegrationNotGranted({
            tenantId: auth.tenantId,
            provider: rowProvider,
            reason: grant.reason,
            accountLabel,
          });
        }
      }
    } else {
      let accountLabel: string | null;
      let extraMetadata: Record<string, unknown> | undefined;
      if (provider.id === "frameio") {
        // A valid Adobe token is not a working Frame.io connection. Read the
        // account first, and store nothing when Frame.io refuses it.
        const probe = await probeFrameioAccount(token.access_token);
        if (!probe.ok) {
          clearOAuthCookies(cookieStore, provider.id);
          return NextResponse.redirect(
            integrationsUrl(request, provider.id, probe.result),
          );
        }
        accountLabel = probe.accountLabel;
        extraMetadata = {
          frameioAccountIds: probe.accounts.map((account) => account.id),
          frameioAccounts: probe.accounts,
        };
      } else {
        accountLabel = await fetchIntegrationAccountLabel(
          provider.id,
          token.access_token,
        ).catch(() => null);
      }
      await upsertOAuthIntegration({
        tenantId: auth.tenantId,
        provider,
        accessToken: token.access_token,
        refreshToken: token.refresh_token,
        grantedScopes:
          grantedScopes.length > 0 ? grantedScopes : [...provider.scopes],
        tokenExpiresAt,
        accountLabel,
        extraMetadata,
      });
    }
    // Validated again here: the cookie is ours, but the check is cheap and
    // the redirect must never leave this origin or the app.
    const returnTo = safeReturnTo(
      cookieStore.get(`${OAUTH_RETURN_COOKIE_PREFIX}${provider.id}`)?.value,
    );
    clearOAuthCookies(cookieStore, provider.id);
    const success = new URL(returnTo ?? "/app/system/integrations", request.url);
    success.searchParams.set("connected", provider.id);
    return NextResponse.redirect(success);
  } catch (error) {
    clearOAuthCookies(cookieStore, provider.id);
    logError(
      { route: "GET integration OAuth callback", provider: provider.id },
      error,
    );
    return NextResponse.redirect(
      integrationsUrl(request, provider.id, "failed"),
    );
  }
}

export const GET = withTenantRoute(GETInner);
export const runtime = "nodejs";
