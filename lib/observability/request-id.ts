/**
 * Correlation-id primitives, with zero imports.
 *
 * Kept apart from request-context.ts because proxy.ts mints the id and proxy.ts
 * runs on the Edge runtime. This module touches no Node built-ins, so the edge
 * bundle never pulls in `node:async_hooks`.
 */

/**
 * Inbound and outbound header carrying the correlation id. Outbound is the
 * point: someone who hits a 500 can read the id off the response and the
 * owner can find the exact request in the logs and in the monitoring event.
 */
export const REQUEST_ID_HEADER = "x-request-id";

/** A fresh correlation id. `crypto.randomUUID` exists on Node and Edge alike. */
export function newRequestId(): string {
  return crypto.randomUUID();
}

/**
 * Accepts an inbound `x-request-id` only when it is a plain, bounded token.
 * A client-supplied header lands in log lines, so it must not be able to
 * inject newlines, smuggle JSON, or grow without limit.
 */
export function normalizeRequestId(value: string | null | undefined): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (trimmed.length === 0 || trimmed.length > 64) return null;
  return /^[A-Za-z0-9._-]+$/.test(trimmed) ? trimmed : null;
}

/**
 * Reads the id off a plain header bag, the shape Next hands to
 * `onRequestError`. That hook does NOT always run inside the request's
 * AsyncLocalStorage scope: a page that fails before it reaches a tenant seam
 * never entered one, and measured on 2026-07-31 every failure on
 * /app/system/status-probe logged a freshly minted id while the response
 * carried the proxy's. Same header, same value, no scope required.
 */
export function requestIdFromHeaders(
  headers: Record<string, string | string[] | undefined> | undefined | null,
): string | null {
  const raw = headers?.[REQUEST_ID_HEADER];
  return normalizeRequestId(Array.isArray(raw) ? raw[0] : raw);
}
