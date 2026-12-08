import { Events } from "./analytics-events";

// Fixed event names only. New instrumentation must opt in here before delivery.
const EVENTS = new Set<string>([
  ...Object.values(Events), "$pageview", "$pageleave", "$identify", "$groupidentify",
  "browser_error", "llm_generation", "api_mutation", "jev_gate_outcome",
  "referral_credited", "demo_booking_confirmed", "estimator_run", "estimate_shared",
  "estimate_emailed", "workspace_estimate_created", "checkout_completed",
  "subscription_active", "signup_requested", "signup_verified",
  "growth_landing_view", "growth_cta_click", "access_request_handoff",
  "estimator_handoff", "demo_request_handoff", "trial_signup_handoff",
  "payment_handoff", "signup_form_result",
  "email_sent", "email_delivered", "email_delivery_delayed", "email_bounced",
  "email_complained", "email_opened", "email_clicked",
]);
const NUMERIC_METRICS = [
  "scenarioCount", "estimateLineItemCount", "lineItemCount", "toolCount",
  "latencyMs", "duration_ms", "tokensIn", "tokensOut", "inputTokens", "outputTokens",
  "onboardingVersion", "onboardingPercent", "inputLength", "itemCount", "dripStep",
  "trialDays", "status", "errorCount", "stepCount", "estimateCount",
] as const;

/** What app/signup/SignupForm.tsx reports for a submit. */
const SIGNUP_FORM_OUTCOMES = new Set(["accepted", "rejected", "network_error"]);
/**
 * The field names lib/signup/policy.ts can reject (SignupValidationError).
 * Listed here rather than imported so the browser bundle never pulls in the
 * server-side signup rules. A test keeps the two lists in step.
 */
export const SIGNUP_FORM_FIELDS: ReadonlySet<string> = new Set([
  "email", "companyName", "password", "homeMarket", "ianaTimezone", "companyWebsite",
]);

/** Native User and Tenant primary keys are Prisma cuid() values. */
export function nativeAnalyticsId(value: unknown): string | undefined {
  return typeof value === "string" && /^c[a-z0-9]{24}$/.test(value) ? value : undefined;
}

/** SDK anonymous IDs are UUIDs; unknown identities never become person data. */
export function analyticsDistinctId(value: unknown): string {
  return nativeAnalyticsId(value) ?? (
    typeof value === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value)
      ? value : "anonymous"
  );
}

export function analyticsPageBucket(value: unknown): string {
  if (typeof value !== "string") return "other";
  try {
    const path = new URL(value, "https://production-engine.com").pathname;
    if (path === "/app" || path.startsWith("/app/")) return "app";
    if (path === "/platform" || path.startsWith("/platform/")) return "platform";
    if (["/", "/pricing", "/estimator", "/demo", "/signup", "/sign-in", "/request-access"].includes(path)) return path;
  } catch { /* Unknown URLs carry no analytics dimension. */ }
  return "other";
}

/** Rebuild, never redact: nested and unknown properties cannot pass through. */
export function sanitizeAnalyticsEvent(event: string, properties: Record<string, unknown>) {
  if (!EVENTS.has(event)) return null;
  const safe: Record<string, unknown> = {};
  for (const key of NUMERIC_METRICS) {
    const value = properties[key];
    if (typeof value === "number" && Number.isFinite(value) && value >= 0) safe[key] = value;
  }
  const tenant = nativeAnalyticsId(properties.tenant_id ?? properties.tenantId);
  if (tenant) {
    safe.tenant_id = tenant;
    safe.$groups = { tenant };
  }
  if (event === "signup_form_result") {
    // Fixed names only, never what the person typed: which outcome, and which
    // field the server rejected. Without the field, a signup that failed twice
    // cannot say why.
    if (typeof properties.outcome === "string" && SIGNUP_FORM_OUTCOMES.has(properties.outcome)) {
      safe.outcome = properties.outcome;
    }
    if (typeof properties.field === "string" && SIGNUP_FORM_FIELDS.has(properties.field)) {
      safe.field = properties.field;
    }
  }
  if (event === "$pageview" || event === "$pageleave" || event === "growth_landing_view") {
    safe.page_bucket = typeof properties.page_bucket === "string" && ["app", "platform", "/", "/pricing", "/estimator", "/demo", "/signup", "/sign-in", "/request-access", "other"].includes(properties.page_bucket)
      ? properties.page_bucket : analyticsPageBucket(properties.$current_url ?? properties.page_path);
  }
  return { event, properties: safe };
}
