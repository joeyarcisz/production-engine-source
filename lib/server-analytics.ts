/**
 * Server analytics seam (GLM Admin clone). Talks to PostHog Cloud's HTTP
 * capture API directly via fetch, no SDK dependency. With no key configured
 * every export below is a silent no-op, so unconfigured deployments behave
 * exactly like before this file was implemented.
 */
import { randomUUID } from "node:crypto";
import { postCapture } from "./analytics-capture";
import { getTenant } from "./tenant-context";

/**
 * The workspace facts every event should carry, read from the ambient tenant
 * scope.
 *
 * `lib/analytics-client.ts` calls `posthog.register()` on sign-in, so every
 * browser event carries tenant_id/tenant_slug/tenant_name/tenant_status/
 * plan_tier/user_role/product/surface as super properties. Nothing registers
 * anything for this module: it posts to the capture API directly.
 *
 * Server events were not entirely anonymous before this. A caller that passed
 * a tenantId got `$groups`, so group analytics worked. What they lacked was
 * the flat properties, and that is the half that most queries actually use:
 * observed 2026-09-04 in project 593355, `signup_verified`,
 * `onboarding_step_completed` and `api_mutation` all returned
 * `tenant_slug: None`, so anything filtering on a tenant property could
 * neither attribute them to a customer nor exclude GLM's own verification
 * tenants from them.
 *
 * Everything here is best-effort. Outside a tenant scope (public routes, the
 * estimator, scripts) there is no context and only product/surface are
 * stamped, which is the honest answer rather than a guess.
 */
function workspaceSuperProperties(): Record<string, unknown> {
  const props: Record<string, unknown> = {
    product: "production-engine",
    surface: "server",
  };
  let ctx;
  try {
    ctx = getTenant();
  } catch {
    return props;
  }
  if (!ctx) return props;
  if (ctx.tenantId) props.tenant_id = ctx.tenantId;
  if (ctx.tenantSlug) props.tenant_slug = ctx.tenantSlug;
  if (ctx.tenantName) props.tenant_name = ctx.tenantName;
  if (ctx.tenantStatus) props.tenant_status = ctx.tenantStatus;
  if (ctx.planTier) props.plan_tier = ctx.planTier;
  if (ctx.role) props.user_role = ctx.role;
  return props;
}

/**
 * Fire-and-forget capture. The delivery itself lives in the tenant-free
 * lib/analytics-capture.ts; this adds the ambient workspace facts first, so an
 * explicit caller property of the same name still wins.
 */
function capture(
  event: string,
  distinctId: string,
  properties: Record<string, unknown>,
): void {
  postCapture(event, distinctId, { ...workspaceSuperProperties(), ...properties });
}

/** Donor parity: returns the client or null. PE talks to PostHog over plain
 * fetch instead of a stateful SDK client, so there is nothing to hand back;
 * callers already null-check this, and a stateful client is not worth a
 * serverless cold-start cost. */
export function getServerPostHogClient(): null {
  return null;
}

export interface TrackOptions {
  distinctId: string;
  tenantId?: string;
  tenantName?: string;
  [key: string]: unknown;
}

export function trackServerEvent(
  event: string,
  options: TrackOptions,
  properties: Record<string, unknown> = {},
): void {
  const { distinctId, tenantId, tenantName, ...rest } = options;
  // Renamed to the property names the browser registers, so one workspace
  // reads the same whether the event came from a tab or a route handler.
  // Grouping is applied downstream in capture() from whichever tenant_id
  // survives, explicit or ambient.
  const explicit: Record<string, unknown> = {};
  if (typeof tenantId === "string" && tenantId) explicit.tenant_id = tenantId;
  if (typeof tenantName === "string" && tenantName)
    explicit.tenant_name = tenantName;
  capture(event, distinctId || "server", {
    ...rest,
    ...explicit,
    ...properties,
  });
}

/**
 * Collapse record ids out of an API path so one route is one value:
 * /api/projects/cm123abc.../call-sheets/42 becomes
 * /api/projects/:id/call-sheets/:id. cuids, uuids, integers and long opaque
 * tokens all count as ids.
 */
export function routePattern(pathname: string): string {
  return pathname
    .split("/")
    .map((segment) =>
      /^(c[a-z0-9]{20,}|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|\d+|[A-Za-z0-9_-]{32,})$/i.test(
        segment,
      )
        ? ":id"
        : segment,
    )
    .join("/");
}

export function identifyServerUser(
  distinctId: string,
  properties: Record<string, unknown> = {},
): void {
  capture("$identify", distinctId, { $set: properties });
}

export function trackServerEventSampled(
  event: string,
  options: TrackOptions,
  properties: Record<string, unknown> = {},
  sampleRate?: number,
): void {
  const rate = sampleRate ?? 1;
  if (Math.random() >= rate) return;
  trackServerEvent(event, options, properties);
}

export function createLlmTraceId(prefix: string = "pe"): string {
  return `${prefix}_${randomUUID()}`;
}

export interface TrackLlmGenerationOptions {
  traceId?: string;
  distinctId?: string;
  model?: string;
  input?: unknown;
  output?: unknown;
  latencyMs?: number;
  inputTokens?: number;
  outputTokens?: number;
  properties?: Record<string, unknown>;
  [key: string]: unknown;
}

export function trackLlmGeneration(options: TrackLlmGenerationOptions): void {
  capture("llm_generation", options.distinctId || "server", { ...options });
}
