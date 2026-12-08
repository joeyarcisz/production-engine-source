/**
 * Sign in with Saturation pieces that need no database: the authorize URL
 * carries PKCE and the MCP resource, the token exchange sends the verifier,
 * and a refused grant reads as an expired sign-in.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";

import {
  exchangeSaturationCode,
  saturationAuthorizeUrl,
  saturationRedirectUri,
  SATURATION_API_RESOURCE,
} from "../../lib/saturation/oauth";
import { SaturationError } from "../../lib/saturation/client";

test("the authorize URL is a PKCE S256 request for Saturation's REST API resource", () => {
  const redirectUri = saturationRedirectUri("https://production-engine.com/api/admin/integrations/saturation/oauth/start");
  assert.equal(redirectUri, "https://production-engine.com/api/admin/integrations/saturation/oauth/callback");
  const url = new URL(saturationAuthorizeUrl({ clientId: "client_pe", redirectUri, state: "st", verifier: "ver" }));
  assert.equal(url.origin + url.pathname, "https://connect.saturation.io/oauth2/authorize");
  assert.equal(url.searchParams.get("code_challenge"), createHash("sha256").update("ver").digest("base64url"));
  assert.equal(url.searchParams.get("code_challenge_method"), "S256");
  assert.equal(url.searchParams.get("resource"), "https://next-api.saturation.io/v1");
  assert.equal(SATURATION_API_RESOURCE, "https://next-api.saturation.io/v1");
  assert.equal(url.searchParams.get("scope"), "openid profile email offline_access");
  assert.equal(url.searchParams.get("state"), "st");
});

test("the code exchange sends the verifier and maps an expired grant to a 401", async () => {
  let form = new URLSearchParams();
  const ok = (async (_input: unknown, init?: RequestInit) => {
    form = new URLSearchParams(String(init?.body));
    return new Response(JSON.stringify({ access_token: "a", refresh_token: "r", expires_in: 60 }), { status: 200 });
  }) as typeof fetch;
  const tokens = await exchangeSaturationCode({ code: "c", verifier: "v", clientId: "client_pe", redirectUri: "https://x/cb" }, ok);
  assert.equal(tokens.accessToken, "a");
  assert.equal(tokens.refreshToken, "r");
  assert.equal(form.get("code_verifier"), "v");
  assert.equal(form.get("grant_type"), "authorization_code");
  assert.equal(form.get("resource"), "https://next-api.saturation.io/v1");

  const expired = (async () => new Response(JSON.stringify({ error: "invalid_grant" }), { status: 400 })) as typeof fetch;
  await assert.rejects(
    exchangeSaturationCode({ code: "c", verifier: "v", clientId: "client_pe", redirectUri: "https://x/cb" }, expired),
    (error: unknown) => error instanceof SaturationError && error.status === 401,
  );
});
