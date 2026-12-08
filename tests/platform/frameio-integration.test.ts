import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import {
  getOAuthIntegrationProvider,
  hasOAuthClientCredentials,
} from "../../lib/integrations/catalog";
import {
  buildAuthorizeSearchParams,
  buildTokenExchangeRequest,
  buildTokenRefreshRequest,
} from "../../lib/integrations/oauth";
import {
  classifyAdobeAuthorizeError,
  probeFrameioAccount,
} from "../../lib/integrations/frameio";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const read = (file: string) => readFileSync(path.join(ROOT, file), "utf8");

test("Frame.io signs in through Adobe IMS as a web app with a refresh token", () => {
  const frameio = getOAuthIntegrationProvider("frameio");
  assert.ok(frameio);
  assert.equal(frameio.authUrl, "https://ims-na1.adobelogin.com/ims/authorize/v2");
  assert.equal(frameio.tokenUrl, "https://ims-na1.adobelogin.com/ims/token/v3");
  assert.equal(frameio.apiBaseUrl, "https://api.frame.io/v4");
  assert.deepEqual(
    [...frameio.scopes],
    ["openid", "profile", "offline_access", "additional_info.roles"],
  );
  assert.equal(frameio.clientIdEnv, "FRAMEIO_OAUTH_CLIENT_ID");
  assert.equal(frameio.clientSecretEnv, "FRAMEIO_OAUTH_CLIENT_SECRET");
  assert.equal(frameio.tokenAuthMethod, "client_secret_basic");
  assert.equal(frameio.pkce, "S256");
});

test("Frame.io is not available without both server credentials", () => {
  const frameio = getOAuthIntegrationProvider("frameio")!;
  const id = process.env.FRAMEIO_OAUTH_CLIENT_ID;
  const secret = process.env.FRAMEIO_OAUTH_CLIENT_SECRET;
  try {
    delete process.env.FRAMEIO_OAUTH_CLIENT_ID;
    delete process.env.FRAMEIO_OAUTH_CLIENT_SECRET;
    assert.equal(hasOAuthClientCredentials(frameio), false);
    process.env.FRAMEIO_OAUTH_CLIENT_ID = "id";
    assert.equal(hasOAuthClientCredentials(frameio), false);
    process.env.FRAMEIO_OAUTH_CLIENT_SECRET = "secret";
    assert.equal(hasOAuthClientCredentials(frameio), true);
  } finally {
    if (id === undefined) delete process.env.FRAMEIO_OAUTH_CLIENT_ID;
    else process.env.FRAMEIO_OAUTH_CLIENT_ID = id;
    if (secret === undefined) delete process.env.FRAMEIO_OAUTH_CLIENT_SECRET;
    else process.env.FRAMEIO_OAUTH_CLIENT_SECRET = secret;
  }
});

test("Frame.io authorize, exchange, and refresh requests match Adobe IMS", () => {
  const frameio = getOAuthIntegrationProvider("frameio")!;
  const authorize = buildAuthorizeSearchParams({
    provider: frameio,
    clientId: "client",
    redirectUri:
      "https://production-engine.com/api/admin/integrations/mcp/frameio/oauth/callback",
    state: "state",
    codeChallenge: "challenge",
  });
  assert.equal(
    authorize.get("scope"),
    "openid profile offline_access additional_info.roles",
  );
  assert.equal(authorize.get("code_challenge_method"), "S256");

  const basic = `Basic ${Buffer.from("client:secret").toString("base64")}`;
  const exchange = buildTokenExchangeRequest({
    provider: frameio,
    clientId: "client",
    clientSecret: "secret",
    code: "code",
    redirectUri: "https://example.com/cb",
    codeVerifier: "verifier",
  });
  assert.equal(exchange.headers.Authorization, basic);
  assert.equal(exchange.body.get("client_secret"), null);
  assert.equal(exchange.body.get("code_verifier"), "verifier");

  const refresh = buildTokenRefreshRequest({
    provider: frameio,
    clientId: "client",
    clientSecret: "secret",
    refreshToken: "refresh",
  });
  assert.equal(refresh.url, "https://ims-na1.adobelogin.com/ims/token/v3");
  assert.equal(refresh.headers.Authorization, basic);
  assert.equal(refresh.body.get("grant_type"), "refresh_token");
  assert.equal(refresh.body.get("refresh_token"), "refresh");
});

test("Adobe organization refusals become an admin line, not a cancel", () => {
  assert.equal(classifyAdobeAuthorizeError(null, null), null);
  assert.equal(
    classifyAdobeAuthorizeError("access_denied", "User cancelled"),
    "cancelled",
  );
  assert.equal(
    classifyAdobeAuthorizeError(
      "access_denied",
      "Your organization policy does not allow third party applications",
    ),
    "admin-blocked",
  );
  assert.equal(
    classifyAdobeAuthorizeError("unauthorized_client", null),
    "admin-blocked",
  );
  assert.equal(
    classifyAdobeAuthorizeError("access_denied", "Not entitled to this service"),
    "not-entitled",
  );
});

function fakeFetch(routes: Record<string, { status: number; body: unknown }>) {
  const calls: string[] = [];
  const impl = (async (url: string | URL | Request) => {
    const key = String(url);
    calls.push(key);
    const route = routes[key];
    if (!route) throw new Error(`unexpected ${key}`);
    return new Response(JSON.stringify(route.body), { status: route.status });
  }) as typeof fetch;
  return { impl, calls };
}

test("connect reads the Frame.io person and accounts for the label and ids", async () => {
  const { impl } = fakeFetch({
    "https://api.frame.io/v4/me": {
      status: 200,
      body: { data: { id: "u1", name: "Joey", email: "joey@example.com" } },
    },
    "https://api.frame.io/v4/accounts": {
      status: 200,
      body: {
        data: [
          { id: "acc-1", display_name: "GLM" },
          { id: "acc-2", display_name: "Side" },
        ],
      },
    },
  });
  const probe = await probeFrameioAccount("token", impl);
  assert.deepEqual(probe, {
    ok: true,
    accountLabel: "GLM (joey@example.com)",
    accounts: [
      { id: "acc-1", name: "GLM" },
      { id: "acc-2", name: "Side" },
    ],
  });
});

test("a Frame.io 401 or 403 after a good Adobe token means not entitled", async () => {
  for (const status of [401, 403]) {
    const { impl, calls } = fakeFetch({
      "https://api.frame.io/v4/me": { status, body: { errors: [] } },
    });
    assert.deepEqual(await probeFrameioAccount("token", impl), {
      ok: false,
      result: "not-entitled",
    });
    assert.equal(calls.length, 1);
  }
});

test("the integrations page explains both Adobe admin cases in plain words", () => {
  const manager = read("components/system/IntegrationsManager.tsx");
  assert.match(manager, /"admin-blocked"/);
  assert.match(manager, /"not-entitled"/);
  assert.match(manager, /Your Adobe admin needs to allow Production Engine/);
  // Both lines once shipped with the integration name missing ("before  can").
  assert.match(manager, /before \$\{name\} can connect/);
  // Frame.io support confirmed a mismatched Adobe ID email is the usual 401.
  assert.match(manager, /same email as your \$\{name\} account/);
  assert.doesNotMatch(manager, /  (can connect|access for)/);
  const callback = read(
    "app/api/admin/integrations/mcp/[id]/oauth/callback/route.ts",
  );
  assert.match(callback, /probeFrameioAccount/);
  assert.match(callback, /frameioAccountIds/);
});

test("the custom server form no longer suggests a hand built Frame.io", () => {
  const card = read("components/admin/McpIntegrationsCard.tsx");
  assert.doesNotMatch(card, /Frame\.io \(custom\)/);
  assert.match(card, /id: "frameio"/);
});
