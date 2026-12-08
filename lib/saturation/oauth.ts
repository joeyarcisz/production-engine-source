/**
 * Sign in with Saturation.
 *
 * Saturation's authorization server, connect.saturation.io, accepts dynamic
 * client registration and public clients with PKCE, so
 * Production Engine needs no client secret and no env configuration: it
 * registers itself for the redirect URI it is running on, sends the admin to
 * Saturation's own login, and keeps the access and refresh tokens encrypted in
 * TenantIntegration. Nobody pastes a token.
 *
 * The token is requested for the REST API resource, exactly as Saturation's
 * own CLI does (Saturation-IO/saturation-cli, src/commands/auth.rs:
 * API_RESOURCE and scope), so lib/saturation/client.ts can use it. A token
 * minted for the MCP resource is a different audience. Endpoints are pinned
 * from https://connect.saturation.io metadata (read 2026-09-23).
 */

import { createPkceChallenge } from "@/lib/integrations/oauth";
import { SATURATION_API_BASE, SaturationError } from "@/lib/saturation/client";

/** The OAuth resource the token is issued for: Saturation's REST API. */
export const SATURATION_API_RESOURCE = SATURATION_API_BASE;
const AUTH_BASE = "https://connect.saturation.io/oauth2";
export const SATURATION_AUTHORIZE_URL = `${AUTH_BASE}/authorize`;
const TOKEN_URL = `${AUTH_BASE}/token`;
const REGISTER_URL = `${AUTH_BASE}/register`;
const SCOPE = "openid profile email offline_access";
const TIMEOUT_MS = 15_000;

export const SATURATION_OAUTH_COOKIE_PATH = "/api/admin/integrations/saturation/oauth";
export const SATURATION_OAUTH_COOKIE = "pe_saturation_oauth";

type FetchLike = typeof fetch;

export function saturationRedirectUri(requestUrl: string): string {
  return new URL(`${SATURATION_OAUTH_COOKIE_PATH}/callback`, requestUrl).toString();
}

/** One registration per redirect URI per server instance is plenty. */
const registered = new Map<string, string>();

export async function registerSaturationClient(
  redirectUri: string,
  fetchImpl: FetchLike = fetch,
): Promise<string> {
  const cached = registered.get(redirectUri);
  if (cached) return cached;
  let res: Response;
  try {
    res = await fetchImpl(REGISTER_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({
        client_name: "Production Engine",
        redirect_uris: [redirectUri],
        grant_types: ["authorization_code", "refresh_token"],
        response_types: ["code"],
        token_endpoint_auth_method: "none",
      }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch {
    throw new SaturationError("Saturation did not respond. Try again in a minute.", 502);
  }
  const body = (await res.json().catch(() => ({}))) as { client_id?: string };
  if (!res.ok || !body.client_id) {
    throw new SaturationError("Saturation would not start a sign-in. Try again in a minute.", 502);
  }
  registered.set(redirectUri, body.client_id);
  return body.client_id;
}

export function saturationAuthorizeUrl(input: {
  clientId: string;
  redirectUri: string;
  state: string;
  verifier: string;
}): string {
  const params = new URLSearchParams({
    response_type: "code",
    client_id: input.clientId,
    redirect_uri: input.redirectUri,
    scope: SCOPE,
    state: input.state,
    code_challenge: createPkceChallenge(input.verifier),
    code_challenge_method: "S256",
    resource: SATURATION_API_RESOURCE,
  });
  return `${SATURATION_AUTHORIZE_URL}?${params.toString()}`;
}

export type SaturationTokens = {
  accessToken: string;
  refreshToken: string | null;
  expiresAt: Date;
};

async function tokenRequest(body: URLSearchParams, fetchImpl: FetchLike): Promise<SaturationTokens> {
  let res: Response;
  try {
    res = await fetchImpl(TOKEN_URL, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
      body: body.toString(),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch {
    throw new SaturationError("Saturation did not respond. Try again in a minute.", 502);
  }
  const token = (await res.json().catch(() => ({}))) as {
    access_token?: string;
    refresh_token?: string;
    expires_in?: number;
    error?: string;
  };
  if (!res.ok || !token.access_token) {
    const expired = token.error === "invalid_grant";
    throw new SaturationError(
      expired
        ? "The Saturation sign-in has expired. Sign in with Saturation again."
        : "Saturation did not accept the sign-in. Try again.",
      expired ? 401 : 502,
    );
  }
  return {
    accessToken: token.access_token,
    refreshToken: token.refresh_token ?? null,
    expiresAt: new Date(Date.now() + (token.expires_in ?? 3600) * 1000),
  };
}

export function exchangeSaturationCode(
  input: { code: string; verifier: string; clientId: string; redirectUri: string },
  fetchImpl: FetchLike = fetch,
) {
  return tokenRequest(
    new URLSearchParams({
      grant_type: "authorization_code",
      code: input.code,
      code_verifier: input.verifier,
      client_id: input.clientId,
      redirect_uri: input.redirectUri,
      resource: SATURATION_API_RESOURCE,
    }),
    fetchImpl,
  );
}

export function refreshSaturationToken(
  input: { refreshToken: string; clientId: string },
  fetchImpl: FetchLike = fetch,
) {
  return tokenRequest(
    new URLSearchParams({
      grant_type: "refresh_token",
      refresh_token: input.refreshToken,
      client_id: input.clientId,
      resource: SATURATION_API_RESOURCE,
    }),
    fetchImpl,
  );
}
