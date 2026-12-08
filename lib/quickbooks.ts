import crypto from "node:crypto";
import type { QuickBooksConnection } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { requireTenant } from "@/lib/tenant-context";
import { PlanFeatureError, tenantPlanAllows } from "@/lib/billing/plan-features";

const AUTH_URL = "https://appcenter.intuit.com/connect/oauth2";
const TOKEN_URL = "https://oauth.platform.intuit.com/oauth2/v1/tokens/bearer";
const REVOKE_URL = "https://developer.api.intuit.com/v2/oauth2/tokens/revoke";
// Intuit serves sandbox companies from a separate API host; OAuth endpoints are
// shared. Set QUICKBOOKS_ENVIRONMENT=sandbox (with sandbox app keys) to test
// against a sandbox company instead of real books.
export function quickBooksApiBase(environment: string | undefined): string {
  return environment?.trim().toLowerCase() === "sandbox"
    ? "https://sandbox-quickbooks.api.intuit.com/v3/company"
    : "https://quickbooks.api.intuit.com/v3/company";
}
export const QB_API_BASE = quickBooksApiBase(process.env.QUICKBOOKS_ENVIRONMENT);

function required(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) throw new Error(`${name} is not configured`);
  return value;
}

/** Whether an operator has given this deployment a QuickBooks app to sign in to. */
export function quickBooksConfigured(): boolean {
  return Boolean(
    process.env.QUICKBOOKS_CLIENT_ID?.trim() &&
      process.env.QUICKBOOKS_CLIENT_SECRET?.trim() &&
      process.env.QUICKBOOKS_ENCRYPTION_KEY?.trim(),
  );
}

export function productionOrigin(): string {
  const explicit = process.env.PRODUCTION_ENGINE_ORIGIN ?? process.env.NEXT_PUBLIC_SITE_URL;
  if (explicit) return new URL(explicit).origin;
  if (process.env.VERCEL_PROJECT_PRODUCTION_URL) return `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`;
  return "https://production-engine.com";
}

export function quickBooksRedirectUri(): string {
  return `${productionOrigin()}/api/admin/quickbooks/callback`;
}

function encryptionKey(): Buffer {
  return crypto.createHash("sha256").update(required("QUICKBOOKS_ENCRYPTION_KEY"), "utf8").digest();
}

export function encryptQuickBooksSecret(value: string): string {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", encryptionKey(), iv);
  const encrypted = Buffer.concat([cipher.update(value, "utf8"), cipher.final()]);
  return ["v1", iv.toString("base64url"), cipher.getAuthTag().toString("base64url"), encrypted.toString("base64url")].join(".");
}

export function decryptQuickBooksSecret(value: string): string {
  const [version, iv, tag, encrypted] = value.split(".");
  if (version !== "v1" || !iv || !tag || !encrypted) throw new Error("Invalid encrypted QuickBooks secret");
  const decipher = crypto.createDecipheriv("aes-256-gcm", encryptionKey(), Buffer.from(iv, "base64url"));
  decipher.setAuthTag(Buffer.from(tag, "base64url"));
  return Buffer.concat([decipher.update(Buffer.from(encrypted, "base64url")), decipher.final()]).toString("utf8");
}

type OAuthState = { tenantId: string; userId: string; nonce: string; exp: number };

export function peekQuickBooksOAuthTenant(state: string): string | null {
  try {
    const encoded = state.split(".")[0];
    const payload = JSON.parse(Buffer.from(encoded, "base64url").toString("utf8")) as Partial<OAuthState>;
    return typeof payload.tenantId === "string" && /^[A-Za-z0-9_-]+$/.test(payload.tenantId) ? payload.tenantId : null;
  } catch { return null; }
}

export function createQuickBooksOAuthState(tenantId: string, userId: string, now = Date.now()): { state: string; hash: string; expiresAt: Date } {
  const payload: OAuthState = { tenantId, userId, nonce: crypto.randomBytes(24).toString("base64url"), exp: now + 10 * 60_000 };
  const encoded = Buffer.from(JSON.stringify(payload)).toString("base64url");
  const signature = crypto.createHmac("sha256", encryptionKey()).update(encoded).digest("base64url");
  const state = `${encoded}.${signature}`;
  return { state, hash: crypto.createHash("sha256").update(state).digest("hex"), expiresAt: new Date(payload.exp) };
}

export function verifyQuickBooksOAuthState(state: string, expectedHash: string, now = Date.now()): OAuthState | null {
  const [encoded, signature] = state.split(".");
  if (!encoded || !signature) return null;
  const actualHash = crypto.createHash("sha256").update(state).digest("hex");
  if (!safeEqual(actualHash, expectedHash)) return null;
  const expectedSignature = crypto.createHmac("sha256", encryptionKey()).update(encoded).digest("base64url");
  if (!safeEqual(signature, expectedSignature)) return null;
  try {
    const payload = JSON.parse(Buffer.from(encoded, "base64url").toString("utf8")) as OAuthState;
    return payload.tenantId && payload.userId && payload.nonce && payload.exp >= now ? payload : null;
  } catch { return null; }
}

function safeEqual(a: string, b: string): boolean {
  const aa = Buffer.from(a); const bb = Buffer.from(b);
  return aa.length === bb.length && crypto.timingSafeEqual(aa, bb);
}

export function generateAuthUrl(state: string): string {
  const params = new URLSearchParams({ client_id: required("QUICKBOOKS_CLIENT_ID"), redirect_uri: quickBooksRedirectUri(), response_type: "code", scope: "com.intuit.quickbooks.accounting", state });
  return `${AUTH_URL}?${params}`;
}

export async function exchangeCodeForTokens(code: string) {
  return tokenRequest(new URLSearchParams({ grant_type: "authorization_code", code, redirect_uri: quickBooksRedirectUri() }));
}

/**
 * A failed call to Intuit's token endpoint. Carries only what support needs to
 * trace it: the HTTP status, Intuit's `error` code (for example invalid_grant)
 * and the intuit_tid header. Never a request or response body, because both
 * can hold a token.
 */
export class QuickBooksTokenError extends Error {
  readonly status: number;
  readonly intuitError: string | null;
  readonly intuitTid: string | null;
  constructor(status: number, intuitError: string | null, intuitTid: string | null) {
    super(`QuickBooks token request failed (status ${status}${intuitError ? `, ${intuitError}` : ""}${intuitTid ? `, intuit_tid ${intuitTid}` : ""})`);
    this.name = "QuickBooksTokenError";
    this.status = status;
    this.intuitError = intuitError;
    this.intuitTid = intuitTid;
  }
}

/** Why a connection was dropped because Intuit refused its authorization. */
export const QB_DISCONNECT_REFRESH_REVOKED = "refresh_token_invalid";
export const QB_DISCONNECT_UNAUTHORIZED = "api_unauthorized";

// Only a short lowercase code survives into the error, so nothing Intuit
// echoes back can carry a token into a message or a log line.
const INTUIT_ERROR_CODE = /^[a-z_]{1,64}$/;
const INTUIT_TID = /^[A-Za-z0-9-]{1,128}$/;

function intuitTid(response: Response): string | null {
  const tid = response.headers.get("intuit_tid");
  return tid && INTUIT_TID.test(tid) ? tid : null;
}

async function tokenRequest(body: URLSearchParams) {
  const basic = Buffer.from(`${required("QUICKBOOKS_CLIENT_ID")}:${required("QUICKBOOKS_CLIENT_SECRET")}`).toString("base64");
  const response = await fetch(TOKEN_URL, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json", Authorization: `Basic ${basic}` }, body });
  const data = await response.json().catch(() => ({}));
  if (!response.ok || typeof data?.access_token !== "string") {
    const code = typeof data?.error === "string" && INTUIT_ERROR_CODE.test(data.error) ? data.error : null;
    const error = new QuickBooksTokenError(response.status, code, intuitTid(response));
    console.error("[quickbooks] token request failed", { status: error.status, error: error.intuitError, intuit_tid: error.intuitTid });
    throw error;
  }
  return data as { access_token: string; refresh_token: string; expires_in: number; x_refresh_token_expires_in: number };
}

export async function getQuickBooksConnection(): Promise<QuickBooksConnection | null> {
  return prisma.quickBooksConnection.findFirst({ where: { tenantId: requireTenant().tenantId } });
}

/**
 * Drop a connection Intuit no longer honors. The stored tokens are useless, so
 * they are cleared, and the reason is kept so the Integrations page can ask
 * for a reconnect instead of showing a plain "not connected".
 */
export async function markQuickBooksNeedsReconnect(tenantId: string, reason: string): Promise<void> {
  await prisma.quickBooksConnection.updateMany({
    where: { tenantId },
    data: { connected: false, accessTokenEncrypted: null, refreshTokenEncrypted: null, accessTokenExpiresAt: null, refreshTokenExpiresAt: null, disconnectReason: reason },
  });
}

/**
 * Refresh the access token. invalid_grant means the refresh token is expired
 * or revoked, which no retry fixes, so the connection is dropped with a
 * reason. Anything else (a 5xx, a network error) is transient and leaves the
 * connection as it is.
 */
export async function refreshAccessToken(connection: QuickBooksConnection): Promise<boolean> {
  if (!connection.refreshTokenEncrypted) return false;
  let data: Awaited<ReturnType<typeof tokenRequest>>;
  try {
    data = await tokenRequest(new URLSearchParams({ grant_type: "refresh_token", refresh_token: decryptQuickBooksSecret(connection.refreshTokenEncrypted) }));
  } catch (error) {
    if (error instanceof QuickBooksTokenError && error.intuitError === "invalid_grant") {
      await markQuickBooksNeedsReconnect(connection.tenantId, QB_DISCONNECT_REFRESH_REVOKED).catch(() => undefined);
    }
    return false;
  }
  try {
    await prisma.quickBooksConnection.update({ where: { tenantId: connection.tenantId }, data: { accessTokenEncrypted: encryptQuickBooksSecret(data.access_token), refreshTokenEncrypted: encryptQuickBooksSecret(data.refresh_token), accessTokenExpiresAt: new Date(Date.now() + data.expires_in * 1000), refreshTokenExpiresAt: new Date(Date.now() + data.x_refresh_token_expires_in * 1000), connected: true, disconnectReason: null } });
    return true;
  } catch { return false; }
}

/**
 * The connection's credentials, or null when there is nothing to call with. A
 * workspace whose plan does not include QuickBooks (lib/billing/plan-features.ts)
 * reads as not connected here, so every sync, push and cron stops the way it
 * already does for a dropped connection, and the stored link waits for an
 * upgrade instead of being deleted.
 */
export async function getQuickBooksClient() {
  if (!(await tenantPlanAllows("quickbooks", requireTenant().tenantId))) return null;
  let connection = await getQuickBooksConnection();
  if (!connection?.connected || !connection.realmId) return null;
  if (!connection.accessTokenEncrypted || (connection.accessTokenExpiresAt && connection.accessTokenExpiresAt <= new Date())) {
    if (!(await refreshAccessToken(connection))) return null;
    connection = await getQuickBooksConnection();
  }
  if (!connection?.accessTokenEncrypted || !connection.realmId) return null;
  return { realmId: connection.realmId, accessToken: decryptQuickBooksSecret(connection.accessTokenEncrypted) };
}

function logFailedApiResponse(response: Response, path: string) {
  if (response.ok) return;
  // Status, path and intuit_tid only. The body can echo request data, and
  // intuit_tid is the key Intuit support asks for.
  console.error("[quickbooks] API request failed", { status: response.status, path: path.split("?")[0], intuit_tid: intuitTid(response) });
}

/**
 * Call the QuickBooks API. A 401 gets one forced token refresh and one retry.
 * A second 401 means Intuit no longer honors this connection, so it is marked
 * as needing a reconnect.
 */
export async function qbRequest(path: string, options: RequestInit = {}): Promise<Response> {
  const client = await getQuickBooksClient();
  if (!client) {
    // Say which it is: a saved connection the plan has paused is not a dropped one.
    if (!(await tenantPlanAllows("quickbooks", requireTenant().tenantId))) throw new PlanFeatureError("quickbooks");
    throw new Error("QuickBooks is not connected for this workspace");
  }
  const send = (accessToken: string) =>
    fetch(`${QB_API_BASE}/${encodeURIComponent(client.realmId)}${path}`, { ...options, headers: { Accept: "application/json", Authorization: `Bearer ${accessToken}`, ...options.headers } });
  const first = await send(client.accessToken);
  logFailedApiResponse(first, path);
  if (first.status !== 401) return first;

  const connection = await getQuickBooksConnection();
  if (!connection?.connected || !(await refreshAccessToken(connection))) return first;
  const refreshed = await getQuickBooksConnection();
  if (!refreshed?.accessTokenEncrypted) return first;
  const retry = await send(decryptQuickBooksSecret(refreshed.accessTokenEncrypted));
  logFailedApiResponse(retry, path);
  if (retry.status === 401) await markQuickBooksNeedsReconnect(refreshed.tenantId, QB_DISCONNECT_UNAUTHORIZED);
  return retry;
}

export async function revokeToken(token: string): Promise<Response> {
  const basic = Buffer.from(`${required("QUICKBOOKS_CLIENT_ID")}:${required("QUICKBOOKS_CLIENT_SECRET")}`).toString("base64");
  return fetch(REVOKE_URL, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded", Authorization: `Basic ${basic}` }, body: new URLSearchParams({ token }) });
}
