import {
  createHash,
  randomBytes,
  timingSafeEqual,
} from "node:crypto";
import type { OAuthIntegrationProvider } from "@/lib/integrations/catalog";

export const OAUTH_STATE_COOKIE_PREFIX = "pe_integration_oauth_state_";
export const OAUTH_PKCE_COOKIE_PREFIX = "pe_integration_oauth_pkce_";
export const OAUTH_TENANT_COOKIE_PREFIX = "pe_integration_oauth_tenant_";
export const OAUTH_COOKIE_PATH = "/api/admin/integrations/mcp";
export const OAUTH_COOKIE_MAX_AGE_SECONDS = 10 * 60;
export const OAUTH_RETURN_COOKIE_PREFIX = "pe_integration_oauth_return_";

/**
 * Where a connect started from a working page sends the user back to.
 *
 * Only a same-origin path inside the app is accepted: it must start with
 * "/app/" (or be "/app"), carry no scheme, no host, no backslash, no control
 * character and no encoded slash, and must still resolve to that same path
 * against a throwaway origin. Anything else is dropped and the callback falls
 * back to the Integrations page, which is where it always went.
 */
export function safeReturnTo(value: string | null | undefined): string | null {
  if (typeof value !== "string") return null;
  const candidate = value.trim();
  if (!candidate || candidate.length > 512) return null;
  if (!/^\/app(?:[/?#]|$)/.test(candidate)) return null;
  if (/[\\\u0000-\u001f\u007f]/.test(candidate)) return null;
  if (candidate.startsWith("//") || /%2f|%5c/i.test(candidate)) return null;
  try {
    const base = "https://return-to.invalid";
    const resolved = new URL(candidate, base);
    if (resolved.origin !== base) return null;
    const rebuilt = `${resolved.pathname}${resolved.search}${resolved.hash}`;
    if (!/^\/app(?:[/?#]|$)/.test(rebuilt)) return null;
    return rebuilt;
  } catch {
    return null;
  }
}

export function parseOAuthScopes(scope: string | undefined): string[] {
  return Array.from(new Set((scope ?? "").split(/\s+/).filter(Boolean))).sort();
}

export function createOAuthState(): string {
  return randomBytes(32).toString("base64url");
}

export function validateOAuthState(
  expectedFromCookie: string | undefined,
  fromQuery: string | null,
): boolean {
  if (!expectedFromCookie || !fromQuery) return false;
  const expected = Buffer.from(expectedFromCookie);
  const received = Buffer.from(fromQuery);
  return (
    expected.length === received.length && timingSafeEqual(expected, received)
  );
}

export function createPkceVerifier(): string {
  return randomBytes(32).toString("base64url");
}

export function createPkceChallenge(verifier: string): string {
  return createHash("sha256").update(verifier).digest("base64url");
}

export function buildAuthorizeSearchParams({
  provider,
  clientId,
  redirectUri,
  state,
  codeChallenge,
}: {
  provider: OAuthIntegrationProvider;
  clientId: string;
  redirectUri: string;
  state: string;
  codeChallenge?: string;
}): URLSearchParams {
  const params = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri,
    response_type: "code",
    scope: provider.scopes.join(" "),
    state,
    ...(provider.extraAuthParams ?? {}),
  });
  if (provider.pkce) {
    if (!codeChallenge) {
      throw new Error(`${provider.name} sign-in requires a PKCE challenge`);
    }
    params.set("code_challenge", codeChallenge);
    params.set("code_challenge_method", provider.pkce);
  }
  return params;
}

function applyClientAuthentication({
  provider,
  clientId,
  clientSecret,
  headers,
  body,
}: {
  provider: OAuthIntegrationProvider;
  clientId: string;
  clientSecret: string;
  headers: Record<string, string>;
  body: URLSearchParams;
}) {
  if (provider.tokenAuthMethod === "client_secret_basic") {
    headers.Authorization = `Basic ${Buffer.from(
      `${clientId}:${clientSecret}`,
    ).toString("base64")}`;
    return;
  }
  body.set("client_id", clientId);
  body.set("client_secret", clientSecret);
}

export function buildTokenExchangeRequest({
  provider,
  clientId,
  clientSecret,
  code,
  redirectUri,
  codeVerifier,
}: {
  provider: OAuthIntegrationProvider;
  clientId: string;
  clientSecret: string;
  code: string;
  redirectUri: string;
  codeVerifier?: string;
}): {
  url: string;
  headers: Record<string, string>;
  body: URLSearchParams;
} {
  const body = new URLSearchParams({
    grant_type: "authorization_code",
    code,
    redirect_uri: redirectUri,
  });
  const headers: Record<string, string> = {
    "Content-Type": "application/x-www-form-urlencoded",
  };
  if (provider.pkce) {
    if (!codeVerifier) {
      throw new Error(`${provider.name} sign-in requires a PKCE verifier`);
    }
    body.set("code_verifier", codeVerifier);
  }
  applyClientAuthentication({
    provider,
    clientId,
    clientSecret,
    headers,
    body,
  });
  return { url: provider.tokenUrl, headers, body };
}

export function buildTokenRefreshRequest({
  provider,
  clientId,
  clientSecret,
  refreshToken,
}: {
  provider: OAuthIntegrationProvider;
  clientId: string;
  clientSecret: string;
  refreshToken: string;
}): {
  url: string;
  headers: Record<string, string>;
  body: URLSearchParams;
} {
  const body = new URLSearchParams({
    grant_type: "refresh_token",
    refresh_token: refreshToken,
  });
  const headers: Record<string, string> = {
    "Content-Type": "application/x-www-form-urlencoded",
  };
  applyClientAuthentication({
    provider,
    clientId,
    clientSecret,
    headers,
    body,
  });
  return { url: provider.tokenUrl, headers, body };
}
