/**
 * Production Engine's OAuth 2.1 authorization server, so the Claude app (and
 * other MCP clients) can connect to the MCP server at /api/mcp by signing in
 * and clicking Allow, instead of pasting a workspace API token.
 *
 * The flow, as the MCP authorization spec lays it out:
 *  1. The client calls /api/mcp with no token and gets a 401 naming the
 *     protected-resource metadata (RFC 9728), which names this server.
 *  2. It reads /.well-known/oauth-authorization-server (RFC 8414) and
 *     registers itself at /api/oauth/register (RFC 7591). Registration grants
 *     nothing; it records a name and redirect URIs on known hosts.
 *  3. It sends the person to /oauth/authorize with PKCE (S256 only). They sign
 *     in if needed, see which workspace Claude will read, and click Allow.
 *     That writes an OAuthGrant holding a one-time code.
 *  4. The client trades the code at /api/oauth/token for a short access token
 *     and a rotating refresh token.
 *
 * Only SHA-256 hashes of codes and tokens are stored. The tenant is resolved
 * FROM the grant row (lib/public-tokens.ts), and every use re-checks that the
 * approving member is still an active owner or admin, exactly like a
 * workspace API token (lib/api-tokens.ts), so removing someone or lowering
 * their role cuts off their connections at once. Access is read-only.
 */

import { createHash, randomBytes } from "node:crypto";
import { prisma } from "@/lib/prisma";
import { withTenant } from "@/lib/tenant-context";
import { resolveOAuthGrantHash, resolveConsumedOAuthRefreshToken, type ResolvedOAuthGrant } from "@/lib/public-tokens";
import { holdsWorkspaceAdmin } from "@/lib/section-permissions";
import { getBillingAppUrl } from "@/lib/billing/stripe";
import { isWritable } from "@/lib/billing/enforcement";
import { PLAN_SUBJECT_SELECT, planAllows, planFeatureMessage } from "@/lib/billing/plan-features";
import type { ApiTokenPrincipal } from "@/lib/api-tokens";

import { CHATGPT_ACCESS, CHATGPT_REDIRECT_URI } from "@/lib/mcp/chatgpt";

export { CHATGPT_ACCESS, CHATGPT_CLIENT_ID, CHATGPT_REDIRECT_URI as CHATGPT_CALLBACK } from "@/lib/mcp/chatgpt";

export const OAUTH_SCOPE = "read";
/**
 * Lets the app start AI estimates in the workspace (lib/mcp/estimator-tools.ts).
 * A grant without it keeps the read-only tool set, so a connection approved
 * before this scope existed never gains a write tool it wasn't shown.
 */
export const ESTIMATE_SCOPE = "estimate";
export const SUPPORTED_SCOPES = [OAUTH_SCOPE, ESTIMATE_SCOPE] as const;

/** A granted scope string ("read estimate") as a set. */
export function grantedScopes(scope: string): Set<string> {
  return new Set(scope.split(/\s+/).filter(Boolean));
}

/**
 * The requested scope, normalized: read is always included, anything outside
 * SUPPORTED_SCOPES is refused, and an absent scope means read alone.
 */
function normalizeRequestedScope(scope: string | null): string | null {
  if (!scope) return OAUTH_SCOPE;
  const requested = grantedScopes(scope);
  for (const value of requested) {
    if (!(SUPPORTED_SCOPES as readonly string[]).includes(value)) return null;
  }
  return SUPPORTED_SCOPES.filter((value) => value === OAUTH_SCOPE || requested.has(value)).join(" ");
}
export const ACCESS_TOKEN_PREFIX = "peo_";
const REFRESH_TOKEN_PREFIX = "peor_";
const CLIENT_ID_PREFIX = "pec_";
const CODE_TTL_MS = 10 * 60 * 1000;
const ACCESS_TTL_MS = 60 * 60 * 1000;
const REFRESH_TTL_MS = 90 * 24 * 60 * 60 * 1000;
const TOUCH_INTERVAL_MS = 5 * 60 * 1000;
const CLIENT_NAME_MAX = 100;
const REDIRECT_URIS_MAX = 10;
const REDIRECT_URI_MAX_LENGTH = 2000;

/**
 * Where a registered client may send people back to over https: Claude's one
 * callback, https://claude.ai/api/mcp/auth_callback, or the same path on its
 * sibling claude.com. The path is pinned so no other page on those hosts can
 * receive a code. Cursor / Grok Bot uses several callbacks on cursor.com and
 * cursor.sh (apex and subdomains) plus the cursor:// desktop scheme; those
 * hosts are exact-matched, but the path is not pinned because Cursor has
 * shipped more than one. Loopback over http is allowed on any port (RFC 8252),
 * which is how Claude Code and other desktop clients catch the redirect.
 * Anything else is refused at registration, so a stranger cannot register a
 * client that sends a code to their own site. Add a host here to support
 * another client.
 */
const ALLOWED_HTTPS_REDIRECT_HOSTS = new Set(["claude.ai", "claude.com"]);
const CLAUDE_CALLBACK_PATH = "/api/mcp/auth_callback";
/** Apex hosts whose exact name or a subdomain may receive a Cursor / Grok Bot code. */
const CURSOR_HTTPS_REDIRECT_ROOTS = ["cursor.com", "cursor.sh"] as const;
const LOOPBACK_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);
const REDIRECT_URI_REFUSED =
  "Production Engine only sends people back to ChatGPT, Claude (claude.ai, claude.com), Grok Bot/Cursor (cursor.com, cursor.sh, or the cursor:// app), or to a loopback address on this computer."; // pragma: allowlist secret

/** Exact host match for a root or one of its subdomains. Not a suffix of another domain. */
function isExactHostOrSubdomain(hostname: string, root: string): boolean {
  return hostname === root || hostname.endsWith(`.${root}`);
}

function isCursorHttpsHost(hostname: string): boolean {
  return CURSOR_HTTPS_REDIRECT_ROOTS.some((root) => isExactHostOrSubdomain(hostname, root));
}

/**
 * Connected assistants are part of the paid service. The workspace's plan has
 * to be in good standing, the same test the app applies before any write
 * (lib/billing/enforcement.ts isWritable: active, trialing, or past due in
 * its grace window). A suspended or canceled workspace keeps reading in the
 * app itself, but cannot connect an assistant or keep one connected.
 */
export const PLAN_INACTIVE_MESSAGE =
  "This workspace's plan is not active. Choose a plan in Settings under Plan & Billing, then connect again.";

/** A plan in good standing that does not include the connector (lib/billing/plan-features.ts). */
export const CONNECTOR_PLAN_MESSAGE = planFeatureMessage("connector");


export class OAuthError extends Error {
  constructor(
    readonly error: string,
    readonly description: string,
    readonly status = 400,
  ) {
    super(description);
  }
}

export function sha256Hex(value: string): string {
  return createHash("sha256").update(value, "utf8").digest("hex");
}

function mint(prefix = ""): string {
  return `${prefix}${randomBytes(32).toString("base64url")}`;
}

/**
 * The public origin this server issues from, e.g. https://production-engine.com.
 * Same resolution as billing redirects (NEXT_PUBLIC_APP_URL, then Vercel's
 * production URL), never the request's Host header.
 */
export function oauthIssuer(): string {
  return new URL(getBillingAppUrl()).origin;
}

/** The protected resource every token is minted for: the MCP server. */
/** The address a person pastes into Claude's "Add custom connector" box. */
export function connectorAddress(): string {
  return mcpResourceUrl();
}

export function mcpResourceUrl(): string {
  return `${oauthIssuer()}/api/mcp`;
}

/** The portable OpenAI package has a separate, production-only audience. */
export function openaiMcpResourceUrl(): string {
  return `${mcpResourceUrl()}/openai`;
}

/** A client may send the resource with a trailing slash; it names the same server. */
function canonicalMcpResource(value: string): string | null {
  const resource = value.replace(/\/+$/, "");
  return resource === mcpResourceUrl() || resource === openaiMcpResourceUrl() ? resource : null;
}

/** RFC 9728 location for the MCP server's protected-resource metadata. */
export function protectedResourceMetadataUrl(openai = false): string {
  return `${oauthIssuer()}/.well-known/oauth-protected-resource/api/mcp${openai ? "/openai" : ""}`;
}

export function protectedResourceMetadata(openai = false) {
  return {
    resource: openai ? openaiMcpResourceUrl() : mcpResourceUrl(),
    authorization_servers: [oauthIssuer()],
    scopes_supported: openai ? [OAUTH_SCOPE] : [...SUPPORTED_SCOPES],
    bearer_methods_supported: ["header"],
    resource_name: "Production Engine",
  };
}

export function authorizationServerMetadata() {
  const issuer = oauthIssuer();
  return {
    issuer,
    authorization_endpoint: `${issuer}/oauth/authorize`,
    token_endpoint: `${issuer}/api/oauth/token`,
    registration_endpoint: `${issuer}/api/oauth/register`,
    scopes_supported: [...SUPPORTED_SCOPES],
    response_types_supported: ["code"],
    response_modes_supported: ["query"],
    grant_types_supported: ["authorization_code", "refresh_token"],
    code_challenge_methods_supported: ["S256"],
    token_endpoint_auth_methods_supported: ["none"],
    authorization_response_iss_parameter_supported: true,
  };
}

export function isAllowedRedirectUri(value: string): boolean {
  if (typeof value !== "string" || value.length > REDIRECT_URI_MAX_LENGTH) return false;
  if (value === CHATGPT_REDIRECT_URI) return true;
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return false;
  }
  if (url.hash || url.username || url.password) return false;
  if (url.hostname.endsWith(".")) return false;
  if (url.protocol === "https:") {
    if (ALLOWED_HTTPS_REDIRECT_HOSTS.has(url.hostname) && !url.port && !url.search && url.pathname === CLAUDE_CALLBACK_PATH) {
      return true;
    }
    return isCursorHttpsHost(url.hostname) && !url.port && !url.search;
  }
  if (url.protocol === "http:") return LOOPBACK_HOSTS.has(url.hostname);
  // Cursor's desktop MCP client still registers this custom-scheme callback.
  if (url.protocol === "cursor:") return Boolean(url.hostname) && !url.port;
  return false;
}

// ---------------------------------------------------------------------------
// Registration (RFC 7591)
// ---------------------------------------------------------------------------

export async function registerClient(body: unknown) {
  const input = (body && typeof body === "object" ? body : {}) as Record<string, unknown>;
  const redirectUris = input.redirect_uris;
  if (!Array.isArray(redirectUris) || redirectUris.length === 0) {
    throw new OAuthError("invalid_redirect_uri", "redirect_uris must list at least one URI.");
  }
  if (redirectUris.length > REDIRECT_URIS_MAX) {
    throw new OAuthError("invalid_redirect_uri", `redirect_uris may list at most ${REDIRECT_URIS_MAX} URIs.`);
  }
  for (const uri of redirectUris) {
    if (typeof uri !== "string" || !isAllowedRedirectUri(uri)) {
      throw new OAuthError("invalid_redirect_uri", REDIRECT_URI_REFUSED);
    }
  }
  const grantTypes = input.grant_types;
  if (
    grantTypes !== undefined &&
    (!Array.isArray(grantTypes) ||
      grantTypes.some((type) => type !== "authorization_code" && type !== "refresh_token"))
  ) {
    throw new OAuthError("invalid_client_metadata", "Only authorization_code and refresh_token are supported.");
  }
  const rawName = typeof input.client_name === "string" ? input.client_name.trim() : "";
  const clientName = (rawName || "An AI assistant").slice(0, CLIENT_NAME_MAX);

  const client = await prisma.oAuthClient.create({
    data: {
      id: mint(CLIENT_ID_PREFIX).slice(0, CLIENT_ID_PREFIX.length + 24),
      clientName,
      redirectUris: redirectUris as string[],
    },
  });
  return {
    client_id: client.id,
    client_id_issued_at: Math.floor(client.createdAt.getTime() / 1000),
    client_name: client.clientName,
    redirect_uris: client.redirectUris,
    grant_types: ["authorization_code", "refresh_token"],
    response_types: ["code"],
    // Public client: PKCE proves the caller, so no secret is issued.
    token_endpoint_auth_method: "none",
    scope: SUPPORTED_SCOPES.join(" "),
  };
}

// ---------------------------------------------------------------------------
// Authorization request
// ---------------------------------------------------------------------------

export type AuthorizeRequest = {
  clientId: string;
  clientName: string;
  redirectUri: string;
  state: string | null;
  codeChallenge: string;
  resource: string;
  /** Normalized granted scope, always including read: "read" or "read estimate". */
  scope: string;
};

export type AuthorizeValidation = { ok: true; request: AuthorizeRequest } | { ok: false; message: string };

const CODE_CHALLENGE_RE = /^[A-Za-z0-9_-]{43}$/;

function param(source: URLSearchParams | Record<string, unknown>, key: string): string | null {
  const value = source instanceof URLSearchParams ? source.get(key) : source[key];
  if (Array.isArray(value)) return null;
  return typeof value === "string" && value.length > 0 ? value : null;
}

/**
 * Checks an authorization request. Every failure is shown on our own page
 * rather than redirected, so a bad or forged request never sends anyone, or
 * any error, to a URI we have not verified.
 */
export async function validateAuthorizeRequest(
  source: URLSearchParams | Record<string, unknown>,
): Promise<AuthorizeValidation> {
  const entries = source instanceof URLSearchParams ? [...source.keys()] : Object.keys(source);
  if (new Set(entries).size !== entries.length || Object.values(source).some(Array.isArray)) {
    return { ok: false, message: "The request repeats a parameter. Start the connection again." };
  }
  const clientId = param(source, "client_id");
  if (!clientId) return { ok: false, message: "The request did not say which app is asking." };
  const client = await prisma.oAuthClient.findUnique({ where: { id: clientId } });
  if (!client) return { ok: false, message: "That app is not registered with Production Engine. Start the connection again from the app." };

  const redirectUri = param(source, "redirect_uri");
  if (!redirectUri || !client.redirectUris.includes(redirectUri) || !isAllowedRedirectUri(redirectUri)) {
    return { ok: false, message: "The app asked to return to an address it did not register." };
  }
  if (param(source, "response_type") !== "code") {
    return { ok: false, message: "The app sent an unsupported request type." };
  }
  const codeChallenge = param(source, "code_challenge");
  if (!codeChallenge || !CODE_CHALLENGE_RE.test(codeChallenge) || param(source, "code_challenge_method") !== "S256") {
    return { ok: false, message: "The app did not send the security check Production Engine requires (PKCE S256)." };
  }
  const requested = param(source, "resource");
  const resource = requested ? canonicalMcpResource(requested) : mcpResourceUrl();
  if (!resource) {
    return { ok: false, message: "The app asked for access to something other than Production Engine's assistant connection." };
  }
  const state = param(source, "state");
  const scope = param(source, "scope");
  const normalizedScope = normalizeRequestedScope(scope);
  if (!normalizedScope) return { ok: false, message: "The app asked for a kind of access Production Engine doesn't offer." };
  const isChatGPT = redirectUri === CHATGPT_REDIRECT_URI;
  const productionOnly = isChatGPT || resource === openaiMcpResourceUrl();
  if (productionOnly && (!state || requested !== resource || !scope)) {
    return { ok: false, message: "This connection must request read access to this server with a state value." };
  }
  if (state && state.length > 1000) return { ok: false, message: "The request is too long." };

  return {
    ok: true,
    request: { clientId, clientName: client.clientName, redirectUri, state, codeChallenge, resource,
      // OpenAI package and legacy ChatGPT connections are read-only, even
      // if the app asks for every scope the metadata lists.
      scope: productionOnly ? OAUTH_SCOPE : normalizedScope,
    },
  };
}

function redirectWith(request: Pick<AuthorizeRequest, "redirectUri" | "state">, params: Record<string, string>): string {
  const url = new URL(request.redirectUri);
  for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value);
  if (request.state) url.searchParams.set("state", request.state);
  url.searchParams.set("iss", oauthIssuer());
  return url.toString();
}

/**
 * Records the approval as a grant holding a one-time code and returns where
 * to send the browser. Runs inside the approving member's tenant scope.
 */
export async function approveAuthorization(input: {
  tenantId: string;
  userId: string;
  request: AuthorizeRequest;
  now?: Date;
}): Promise<string> {
  const now = input.now ?? new Date();
  const code = mint();
  await withTenant({ tenantId: input.tenantId, userId: input.userId }, async () => {
    if (!(await activeAdmin({ userId: input.userId }))) {
      throw invalidGrant("Only a current workspace owner or admin can approve a connection.");
    }
    const tenant = await prisma.tenant.findUnique({ where: { id: input.tenantId }, select: PLAN_SUBJECT_SELECT });
    if (!tenant || !isWritable(tenant.status)) throw invalidGrant(PLAN_INACTIVE_MESSAGE);
    if (!planAllows("connector", tenant)) throw invalidGrant(CONNECTOR_PLAN_MESSAGE);
    return prisma.oAuthGrant.create({
      data: {
        tenantId: input.tenantId,
        oauthClientId: input.request.clientId,
        userId: input.userId,
        redirectUri: input.request.redirectUri,
        resource: input.request.resource,
        scope: input.request.scope,
        codeHash: sha256Hex(code),
        codeChallenge: input.request.codeChallenge,
        codeExpiresAt: new Date(now.getTime() + CODE_TTL_MS),
      },
    });
  });
  return redirectWith(input.request, { code });
}

export function denyRedirect(request: AuthorizeRequest): string {
  return redirectWith(request, {
    error: "access_denied",
    error_description: "The person declined to connect Production Engine.",
  });
}

// ---------------------------------------------------------------------------
// Token endpoint
// ---------------------------------------------------------------------------

export type TokenResponse = {
  access_token: string;
  token_type: "Bearer";
  expires_in: number;
  refresh_token: string;
  scope: string;
};

function pkceMatches(verifier: string, challenge: string): boolean {
  if (!/^[A-Za-z0-9._~-]{43,128}$/.test(verifier)) return false;
  return createHash("sha256").update(verifier, "ascii").digest("base64url") === challenge;
}

/** The approving member, if they may still act for the workspace. */
async function activeAdmin(grant: Pick<ResolvedOAuthGrant, "userId">) {
  const membership = await prisma.membership.findFirst({
    where: { clerkUserId: grant.userId, status: "ACTIVE" },
    select: { role: true, email: true },
  });
  return membership && holdsWorkspaceAdmin(membership.role) ? membership : null;
}

function freshTokens(now: Date) {
  const accessToken = mint(ACCESS_TOKEN_PREFIX);
  const refreshToken = mint(REFRESH_TOKEN_PREFIX);
  return {
    accessToken,
    refreshToken,
    data: {
      accessTokenHash: sha256Hex(accessToken),
      accessExpiresAt: new Date(now.getTime() + ACCESS_TTL_MS),
      refreshTokenHash: sha256Hex(refreshToken),
      refreshExpiresAt: new Date(now.getTime() + REFRESH_TTL_MS),
    },
  };
}

function tokenResponse(accessToken: string, refreshToken: string, scope: string): TokenResponse {
  return {
    access_token: accessToken,
    token_type: "Bearer",
    expires_in: ACCESS_TTL_MS / 1000,
    refresh_token: refreshToken,
    scope,
  };
}

const invalidGrant = (description: string) => new OAuthError("invalid_grant", description);

function validateGrantResource(grant: Pick<ResolvedOAuthGrant, "resource" | "redirectUri">, resource?: string | null) {
  if (canonicalMcpResource(grant.resource) !== grant.resource ||
      (resource && canonicalMcpResource(resource) !== grant.resource) ||
      ((grant.redirectUri === CHATGPT_REDIRECT_URI || grant.resource === openaiMcpResourceUrl()) && resource !== grant.resource)) {
    throw invalidGrant("The token was issued for another resource.");
  }
}

async function revokeReusedGrant(id: string, reason: string, now: Date) {
  await prisma.oAuthGrant.updateMany({ where: { id, revokedAt: null }, data: { revokedAt: now, revokedBy: reason } });
}

export async function exchangeAuthorizationCode(
  input: { code: string | null; clientId: string | null; redirectUri: string | null; codeVerifier: string | null; resource: string | null },
  now: Date = new Date(),
): Promise<TokenResponse> {
  if (!input.code || !input.clientId || !input.redirectUri || !input.codeVerifier) {
    throw new OAuthError("invalid_request", "code, client_id, redirect_uri and code_verifier are required.");
  }
  const grant = await resolveOAuthGrantHash("codeHash", sha256Hex(input.code));
  if (!grant || grant.clientId !== input.clientId || grant.redirectUri !== input.redirectUri) {
    throw invalidGrant("The authorization code is not valid.");
  }
  validateGrantResource(grant, input.resource);
  if (!pkceMatches(input.codeVerifier, grant.codeChallenge)) throw invalidGrant("The code verifier does not match.");

  return withTenant({ tenantId: grant.tenantId }, async () => {
    if (grant.codeUsedAt) {
      // A code presented twice may have been stolen: end the connection it made.
      await prisma.oAuthGrant.updateMany({
        where: { id: grant.grantId, revokedAt: null },
        data: { revokedAt: now, revokedBy: "oauth:code-reuse" },
      });
      throw invalidGrant("The authorization code was already used.");
    }
    if (grant.codeExpiresAt.getTime() <= now.getTime()) throw invalidGrant("The authorization code expired.");
    if (!(await activeAdmin(grant))) throw invalidGrant("The person who approved this is no longer a workspace owner or admin.");
    if (!isWritable(grant.tenantStatus)) throw invalidGrant(PLAN_INACTIVE_MESSAGE);
    if (!planAllows("connector", grant.tenantPlan)) throw invalidGrant(CONNECTOR_PLAN_MESSAGE);

    const tokens = freshTokens(now);
    const claimed = await prisma.oAuthGrant.updateMany({
      where: { id: grant.grantId, codeUsedAt: null, revokedAt: null },
      data: { codeUsedAt: now, ...tokens.data },
    });
    if (claimed.count !== 1) {
      await revokeReusedGrant(grant.grantId, "oauth:code-reuse", now);
      throw invalidGrant("The authorization code was already used.");
    }
    return tokenResponse(tokens.accessToken, tokens.refreshToken, grant.scope);
  });
}

export async function refreshAccessToken(
  input: { refreshToken: string | null; clientId: string | null; resource?: string | null },
  now: Date = new Date(),
): Promise<TokenResponse> {
  if (!input.refreshToken || !input.clientId) {
    throw new OAuthError("invalid_request", "refresh_token and client_id are required.");
  }
  const presentedHash = sha256Hex(input.refreshToken);
  const grant = await resolveOAuthGrantHash("refreshTokenHash", presentedHash);
  if (!grant) {
    // A refresh token that was already rotated away means two parties hold
    // copies of this connection's tokens. End it (OAuth 2.1 reuse detection).
    const replaced = await resolveConsumedOAuthRefreshToken(presentedHash)
      ?? await resolveOAuthGrantHash("previousRefreshTokenHash", presentedHash);
    if (replaced && replaced.clientId === input.clientId) {
      validateGrantResource(replaced, input.resource);
      await withTenant({ tenantId: replaced.tenantId }, () =>
        prisma.oAuthGrant.updateMany({
          where: { id: replaced.grantId, revokedAt: null },
          data: { revokedAt: now, revokedBy: "oauth:refresh-reuse" },
        }),
      );
      throw invalidGrant("The refresh token was already used, so this connection was ended. Connect Production Engine again.");
    }
    throw invalidGrant("The refresh token is not valid.");
  }
  if (grant.clientId !== input.clientId) throw invalidGrant("The refresh token is not valid.");
  validateGrantResource(grant, input.resource);
  if (!grant.refreshExpiresAt || grant.refreshExpiresAt.getTime() <= now.getTime()) {
    throw invalidGrant("The refresh token expired. Connect Production Engine again.");
  }

  return withTenant({ tenantId: grant.tenantId }, async () => {
    if (!(await activeAdmin(grant))) throw invalidGrant("The person who approved this is no longer a workspace owner or admin.");
    if (!isWritable(grant.tenantStatus)) throw invalidGrant(PLAN_INACTIVE_MESSAGE);
    if (!planAllows("connector", grant.tenantPlan)) throw invalidGrant(CONNECTOR_PLAN_MESSAGE);
    const tokens = freshTokens(now);
    // Rotation: only the refresh token presented can be swapped, once.
    const rotated = await prisma.$transaction(async (tx) => {
      const claimed = await tx.oAuthGrant.updateMany({
        where: { id: grant.grantId, refreshTokenHash: presentedHash, revokedAt: null },
        data: { ...tokens.data, previousRefreshTokenHash: presentedHash },
      });
      if (claimed.count !== 1) return false;
      // Also retain a prior hash written by an old deployment after migration.
      const consumed = new Set([presentedHash, grant.previousRefreshTokenHash].filter((hash): hash is string => !!hash));
      await tx.oAuthConsumedRefreshToken.createMany({
        data: [...consumed].map((tokenHash) => ({ tenantId: grant.tenantId, grantId: grant.grantId, tokenHash, consumedAt: now })),
        skipDuplicates: true,
      });
      return true;
    });
    if (!rotated) {
      // Commit revocation before throwing; an error inside the transaction rolls it back.
      await revokeReusedGrant(grant.grantId, "oauth:refresh-reuse", now);
      throw invalidGrant("The refresh token was already used.");
    }
    return tokenResponse(tokens.accessToken, tokens.refreshToken, grant.scope);
  });
}

// ---------------------------------------------------------------------------
// Resource server: the MCP route's bearer check
// ---------------------------------------------------------------------------

export function looksLikeOAuthAccessToken(value: string): boolean {
  return value.startsWith(ACCESS_TOKEN_PREFIX) && value.length > ACCESS_TOKEN_PREFIX.length + 20;
}

/** Same principal shape as a workspace API token, so the MCP tools need no change. */
export async function authenticateOAuthAccessToken(
  token: string,
  now: Date = new Date(),
  resource: string = mcpResourceUrl(),
): Promise<ApiTokenPrincipal | null> {
  if (!looksLikeOAuthAccessToken(token)) return null;
  const grant = await resolveOAuthGrantHash("accessTokenHash", sha256Hex(token));
  if (!grant || !grant.accessExpiresAt || grant.accessExpiresAt.getTime() <= now.getTime()) return null;
  if (canonicalMcpResource(resource) !== resource || grant.resource !== resource) return null;
  if (!isWritable(grant.tenantStatus)) return null;
  if (!planAllows("connector", grant.tenantPlan)) return null;

  return withTenant({ tenantId: grant.tenantId }, async () => {
    const membership = await activeAdmin(grant);
    if (!membership) return null;
    if (!grant.lastUsedAt || now.getTime() - grant.lastUsedAt.getTime() > TOUCH_INTERVAL_MS) {
      await prisma.oAuthGrant
        .update({ where: { id: grant.grantId }, data: { lastUsedAt: now } })
        .catch(() => undefined);
    }
    return {
      tokenId: grant.grantId,
      tenantId: grant.tenantId,
      tenantName: grant.tenantName,
      userId: grant.userId,
      email: membership.email,
      role: membership.role,
      access: grant.redirectUri === CHATGPT_REDIRECT_URI || grant.resource === openaiMcpResourceUrl() ? CHATGPT_ACCESS : grant.scope,
    };
  });
}

// ---------------------------------------------------------------------------
// Company Settings > Integrations: connected apps
// ---------------------------------------------------------------------------

export type OAuthConnectionView = {
  id: string;
  clientName: string;
  connectedByEmail: string | null;
  createdAt: string;
  lastUsedAt: string | null;
};

/** Live connections in the current workspace. Runs in tenant scope. */
export async function listOAuthConnections(): Promise<OAuthConnectionView[]> {
  const rows = await prisma.oAuthGrant.findMany({
    where: { revokedAt: null, codeUsedAt: { not: null } },
    orderBy: { createdAt: "desc" },
    select: { id: true, userId: true, createdAt: true, lastUsedAt: true, client: { select: { clientName: true } } },
  });
  const members = await prisma.membership.findMany({
    where: { clerkUserId: { in: [...new Set(rows.map((row) => row.userId))] } },
    select: { clerkUserId: true, email: true },
  });
  const emailOf = new Map(members.map((member) => [member.clerkUserId, member.email]));
  return rows.map((row) => ({
    id: row.id,
    clientName: row.client.clientName,
    connectedByEmail: emailOf.get(row.userId) ?? null,
    createdAt: row.createdAt.toISOString(),
    lastUsedAt: row.lastUsedAt?.toISOString() ?? null,
  }));
}

/** Returns false when there was no live connection with that id in this workspace. */
export async function revokeOAuthConnection(id: string, revokedBy: string): Promise<boolean> {
  const result = await prisma.oAuthGrant.updateMany({
    where: { id, revokedAt: null },
    data: { revokedAt: new Date(), revokedBy },
  });
  return result.count > 0;
}
