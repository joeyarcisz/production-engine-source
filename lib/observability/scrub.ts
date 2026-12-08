/**
 * The outbound allowlist for error-monitoring events.
 *
 * Sentry's own `sendDefaultPii: false` is a default, not a guarantee: it stops
 * the SDK ADDING an IP and a cookie header, but it does nothing about a
 * request body the framework attached, a query string in a breadcrumb, or a
 * client email quoted inside a Prisma error message. This module is the
 * guarantee. It runs as `beforeSend`/`beforeSendTransaction`, and it works by
 * REBUILDING the event from a fixed set of fields rather than by deleting the
 * bad ones, so a future SDK version that starts attaching a new field cannot
 * quietly widen what leaves the server.
 *
 * What survives is enumerated in `scrubEvent` below and asserted field by
 * field in tests/platform/observability-scrub.test.ts.
 *
 * Pure and dependency-free on purpose: no Sentry import, so the test suite can
 * prove the payload without the SDK installed or a DSN configured.
 */
import { REDACTED, redactText, redactUrl } from "./redact";

/**
 * The only request headers allowed out. Everything else is dropped, including
 * `cookie` (session credential), `authorization`, `x-forwarded-for` (personal
 * data under GDPR), and `referer` (leaks the previous URL's query string).
 */
const HEADER_ALLOWLIST = new Set(["content-type"]);

/** Stack frame keys that are safe. `vars` (captured locals) is not among them. */
const FRAME_ALLOWLIST = [
  "filename",
  "function",
  "module",
  "lineno",
  "colno",
  "abs_path",
  "in_app",
  "platform",
] as const;

/**
 * The event fields this module knows about. Structural and SDK-free on
 * purpose: Sentry's own `ErrorEvent` is assignable to it, so `scrubEvent` can
 * be handed straight to `beforeSend`, and a test can hand it a plain object
 * literal with no SDK installed. No index signature, because that is what
 * would stop the SDK's interfaces being assignable.
 */
export interface ScrubbableEvent {
  event_id?: string;
  timestamp?: number;
  platform?: string;
  level?: unknown;
  environment?: string;
  release?: string;
  server_name?: string;
  transaction?: string;
  message?: unknown;
  tags?: unknown;
  user?: unknown;
  request?: unknown;
  exception?: unknown;
  breadcrumbs?: unknown;
  contexts?: unknown;
  extra?: unknown;
  sdk?: unknown;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function pick<T extends Record<string, unknown>>(
  source: T,
  keys: readonly string[],
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const key of keys) {
    if (source[key] !== undefined) out[key] = source[key];
  }
  return out;
}

/** Message can be a string or Sentry's `{ message, params }` shape. */
function scrubMessage(message: unknown): unknown {
  if (typeof message === "string") return redactText(message);
  if (isRecord(message) && typeof message.message === "string") {
    // `params` holds the interpolated values, which is exactly the user data.
    return { message: redactText(message.message) };
  }
  return undefined;
}

function scrubRequest(request: unknown): Record<string, unknown> | undefined {
  if (!isRecord(request)) return undefined;

  const out: Record<string, unknown> = {};

  // URL keeps its path only. `data` (body), `query_string`, `cookies`, and
  // `env` (which carries REMOTE_ADDR) are never copied across.
  if (typeof request.url === "string") out.url = redactUrl(request.url);
  if (typeof request.method === "string") out.method = request.method;

  if (isRecord(request.headers)) {
    const headers: Record<string, string> = {};
    for (const [name, value] of Object.entries(request.headers)) {
      if (HEADER_ALLOWLIST.has(name.toLowerCase()) && typeof value === "string") {
        headers[name.toLowerCase()] = value;
      }
    }
    if (Object.keys(headers).length > 0) out.headers = headers;
  }

  return Object.keys(out).length > 0 ? out : undefined;
}

function scrubException(exception: unknown): Record<string, unknown> | undefined {
  if (!isRecord(exception) || !Array.isArray(exception.values)) return undefined;

  const values = exception.values.map((entry) => {
    if (!isRecord(entry)) return {};
    const out: Record<string, unknown> = {};
    if (typeof entry.type === "string") out.type = entry.type;
    if (typeof entry.value === "string") out.value = redactText(entry.value);
    if (typeof entry.mechanism === "object" && entry.mechanism !== null) {
      out.mechanism = pick(entry.mechanism as Record<string, unknown>, [
        "type",
        "handled",
      ]);
    }
    const stacktrace = entry.stacktrace;
    if (isRecord(stacktrace) && Array.isArray(stacktrace.frames)) {
      out.stacktrace = {
        frames: stacktrace.frames.map((frame) =>
          isRecord(frame) ? pick(frame, FRAME_ALLOWLIST) : {},
        ),
      };
    }
    return out;
  });

  return { values };
}

function scrubBreadcrumbs(breadcrumbs: unknown): unknown[] | undefined {
  if (!Array.isArray(breadcrumbs)) return undefined;

  const out = breadcrumbs.map((crumb) => {
    if (!isRecord(crumb)) return {};
    const scrubbed: Record<string, unknown> = pick(crumb, [
      "type",
      "category",
      "level",
      "timestamp",
    ]);
    if (typeof crumb.message === "string") {
      scrubbed.message = redactText(crumb.message);
    }
    // Breadcrumb data is where fetch/xhr URLs (with query strings) and console
    // arguments land. Only the request shape survives.
    if (isRecord(crumb.data)) {
      const data: Record<string, unknown> = {};
      if (typeof crumb.data.url === "string") data.url = redactUrl(crumb.data.url);
      if (typeof crumb.data.method === "string") data.method = crumb.data.method;
      if (typeof crumb.data.status_code === "number") {
        data.status_code = crumb.data.status_code;
      }
      if (Object.keys(data).length > 0) scrubbed.data = data;
    }
    return scrubbed;
  });

  return out;
}

/**
 * Contexts hold runtime metadata that is useful and impersonal. Allowlisted
 * per context because the risky fields differ: on the server `device` is the
 * container, but in a browser it is the visitor's machine, where a device name
 * and a screen resolution are fingerprinting material.
 */
const DEVICE_ALLOWLIST = ["arch", "family", "model", "memory_size", "processor_count"];

function scrubContexts(contexts: unknown): Record<string, unknown> | undefined {
  if (!isRecord(contexts)) return undefined;
  const out: Record<string, unknown> = {};

  for (const key of ["runtime", "os", "trace", "app"]) {
    const value = contexts[key];
    if (isRecord(value)) out[key] = { ...value };
  }
  if (isRecord(contexts.device)) {
    const device = pick(contexts.device, DEVICE_ALLOWLIST);
    if (Object.keys(device).length > 0) out.device = device;
  }
  // Response headers carry Set-Cookie. Only the status code is useful anyway.
  const response = contexts.response;
  if (isRecord(response) && typeof response.status_code === "number") {
    out.response = { status_code: response.status_code };
  }

  return Object.keys(out).length > 0 ? out : undefined;
}

/**
 * Tag keys whose values this codebase mints and whose contents are known not
 * to be secrets. They bypass the text redactor.
 *
 * This exists because the generic redactor was destroying the very fields the
 * event is navigated by. A correlation id is a UUID and a Next error digest is
 * a hex string, so both matched the high-entropy secret shapes and arrived as
 * "[redacted]", which made the event impossible to tie back to a log line or
 * to the reference printed on the user's error page. The payload dump in the
 * pull request is what caught it; tests/platform/observability-scrub.test.ts
 * keeps it caught.
 */
const SAFE_TAG_KEYS = new Set([
  "request_id",
  "digest",
  "tenant_id",
  "role",
  "route_type",
]);

/**
 * Tag KEYS are trusted because this codebase sets them. Values are redacted
 * unless the key is one whose contents are known safe, so a tag added later
 * with a token in it still cannot get out.
 */
function scrubTags(tags: unknown): Record<string, string> | undefined {
  if (!isRecord(tags)) return undefined;
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(tags)) {
    if (value === undefined || value === null) continue;
    const text = String(value);
    out[key] = SAFE_TAG_KEYS.has(key) ? text : redactText(text);
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

/**
 * Rebuilds an event from allowlisted fields.
 *
 * Deliberately absent, whatever the SDK put there:
 *   request.data          request bodies (estimates, contacts, rates)
 *   request.query_string  search params (client names, filters)
 *   request.cookies       the pe_session credential
 *   request.env           REMOTE_ADDR
 *   user.email/username/ip_address/geo
 *   extra                 unbounded, uncontrolled
 *   server_name           infrastructure hostname
 *   modules               dependency inventory
 *   frame.vars            captured local variables
 */
export function scrubEvent<T extends ScrubbableEvent>(
  event: T | null | undefined,
): T | null {
  if (!event) return null;

  const source = event as Record<string, unknown>;
  const out: Record<string, unknown> = pick(source, [
    "event_id",
    "timestamp",
    "platform",
    "level",
    "environment",
    "release",
    "transaction",
    "logger",
    "fingerprint",
    "sdk",
    "type",
  ]);

  // The transaction is a route name, but a Next route name can be a resolved
  // pathname, so it goes through the path redactor too.
  if (typeof out.transaction === "string" && out.transaction.startsWith("/")) {
    out.transaction = redactUrl(out.transaction);
  }

  const message = scrubMessage(event.message);
  if (message !== undefined) out.message = message;

  const tags = scrubTags(event.tags);
  if (tags) out.tags = tags;

  // The ONLY identity field allowed out is our own opaque user id. No email,
  // no username, no IP, no geo. Tenant identity travels as a tag (tenant_id),
  // never as a tenant name.
  if (isRecord(event.user) && typeof event.user.id === "string") {
    out.user = { id: event.user.id };
  }

  const request = scrubRequest(event.request);
  if (request) out.request = request;

  const exception = scrubException(event.exception);
  if (exception) out.exception = exception;

  const breadcrumbs = scrubBreadcrumbs(event.breadcrumbs);
  if (breadcrumbs) out.breadcrumbs = breadcrumbs;

  const contexts = scrubContexts(event.contexts);
  if (contexts) out.contexts = contexts;

  // Shape-preserving by construction: every key written above is a key the
  // input type already declares, so the cast narrows nothing the caller
  // cannot already rely on.
  return out as unknown as T;
}

export { REDACTED };
