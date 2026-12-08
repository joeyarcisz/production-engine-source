import { prisma } from "@/lib/prisma";
import { headers } from "next/headers";

interface RateLimitConfig {
  action: string;
  windowMs: number;
  maxRequests: number;
}

export const RATE_LIMITS = {
  discovery: { action: "discovery", windowMs: 15 * 60 * 1000, maxRequests: 5 },
  crewProfile: { action: "crew_profile", windowMs: 15 * 60 * 1000, maxRequests: 5 },
  scopeLead: { action: "scope_lead", windowMs: 15 * 60 * 1000, maxRequests: 5 },
  blogSubscribe: { action: "blog_subscribe", windowMs: 15 * 60 * 1000, maxRequests: 3 },
  screenshot: { action: "screenshot", windowMs: 60 * 60 * 1000, maxRequests: 10 },
  emailSend: { action: "email_send", windowMs: 15 * 60 * 1000, maxRequests: 20 },
  estimatePortalRespond: { action: "estimate_portal_respond", windowMs: 15 * 60 * 1000, maxRequests: 5 },
  wickedThumbScopeReply: { action: "wicked_thumb_scope_reply", windowMs: 15 * 60 * 1000, maxRequests: 10 },
  bulkEmail: { action: "bulk_email", windowMs: 60 * 60 * 1000, maxRequests: 5 },
  aiEstimatePublic: { action: "ai_estimate_public", windowMs: 15 * 60 * 1000, maxRequests: 10 },
  scopeEstimateGuest: { action: "scope_estimate_guest", windowMs: 60 * 60 * 1000, maxRequests: 2 },
  signature: { action: "signature", windowMs: 15 * 60 * 1000, maxRequests: 10 },
  // OAuth for the MCP server (lib/oauth/server.ts). Registration is one call
  // per connection attempt, per IP, and generous because Claude registers
  // from shared servers. The token endpoint is keyed per client (one client
  // per connection), which needs a code exchange and an hourly refresh.
  oauthRegister: { action: "oauth_register", windowMs: 60 * 60 * 1000, maxRequests: 300 },
  oauthToken: { action: "oauth_token", windowMs: 15 * 60 * 1000, maxRequests: 30 },
  // The MCP server itself (app/api/mcp), keyed per connection (an API token or
  // an OAuth grant), never per IP: Claude and ChatGPT call from shared servers,
  // so an IP bucket would make every customer share one quota. A busy chat
  // makes a few dozen calls a minute; a loop or a leaked token is cut off.
  mcp: { action: "mcp", windowMs: 60 * 1000, maxRequests: 120 },
  // Estimates started from an assistant, per workspace. Each one runs the AI
  // estimator, so this caps what a runaway chat or a leaked token can spend.
  mcpEstimate: { action: "mcp_estimate", windowMs: 60 * 60 * 1000, maxRequests: 10 },
  forgotPassword: { action: "forgot_password", windowMs: 15 * 60 * 1000, maxRequests: 5 },
  // Submitting the new password is its own bucket. Sharing forgot_password
  // meant a mistyped confirmation spent the budget for asking for a link, and
  // a small office on one IP could lock each other out of resets. The token is
  // 256 bits, so 10 tries per 15 minutes cannot walk it.
  setPassword: { action: "set_password", windowMs: 15 * 60 * 1000, maxRequests: 10 },
  signup: { action: "signup", windowMs: 60 * 60 * 1000, maxRequests: 5 },
  // Self-serve signup, keyed on the EMAIL rather than the IP (see
  // rateLimitGuardForKey): one address may only start a few workspaces a day
  // no matter how many networks the attempts come from.
  signupEmail: { action: "signup_email", windowMs: 24 * 60 * 60 * 1000, maxRequests: 3 },
  // Verification-link submissions, per IP. Generous enough for a real customer
  // retrying, tight enough that the token space cannot be walked.
  signupVerify: { action: "signup_verify", windowMs: 60 * 60 * 1000, maxRequests: 20 },
  publicDocLookup: { action: "public_doc_lookup", windowMs: 60 * 1000, maxRequests: 30 },
  // Private calendar feed, polled by calendar apps. Apple polls a few times an
  // hour per device and Google fetches from shared servers, so this is looser
  // than a human-facing link while still far below a token-space walk.
  calendarFeed: { action: "calendar_feed", windowMs: 60 * 1000, maxRequests: 120 },
  w9Upload: { action: "w9_upload", windowMs: 60 * 60 * 1000, maxRequests: 10 },
  timecardSignoff: { action: "timecard_signoff", windowMs: 60 * 60 * 1000, maxRequests: 60 },
  crewStartPacket: { action: "crew_start_packet", windowMs: 60 * 60 * 1000, maxRequests: 60 },
  visualSearch: { action: "visual_search", windowMs: 60 * 1000, maxRequests: 30 },
  visualSearchByImage: {
    action: "visual_search_by_image",
    windowMs: 60 * 1000,
    maxRequests: 10,
  },
  cinematographyChat: {
    action: "cinematography_chat",
    windowMs: 60 * 1000,
    maxRequests: 15,
  },
  estimatorChat: { action: "estimator_chat", windowMs: 60 * 1000, maxRequests: 15 },
  estimatorLead: { action: "estimator_lead", windowMs: 15 * 60 * 1000, maxRequests: 5 },
  // Gate-0 growth limits. estimatorDaily counts chat REQUESTS, not finished
  // estimates; guided mode spends several requests per estimate, so 24/day
  // approximates the "three free estimates a day" policy (DECISIONS #6).
  estimatorDaily: { action: "estimator_daily", windowMs: 24 * 60 * 60 * 1000, maxRequests: 24 },
  estimatorShareCreate: { action: "estimator_share_create", windowMs: 24 * 60 * 60 * 1000, maxRequests: 10 },
  estimatorEmailShare: { action: "estimator_email_share", windowMs: 24 * 60 * 60 * 1000, maxRequests: 5 },
  requestAccess: { action: "request_access", windowMs: 60 * 60 * 1000, maxRequests: 5 },
  // The REST API at /api/v1, keyed per token (lib/api-v1/route.ts): every
  // request counts against the minute, and writes also against a 10-second
  // burst so a retry loop cannot flood a workspace with records.
  apiV1: { action: "api_v1", windowMs: 60 * 1000, maxRequests: 120 },
  apiV1Write: { action: "api_v1_write", windowMs: 10 * 1000, maxRequests: 20 },
} as const satisfies Record<string, RateLimitConfig>;

/**
 * How long a ledger row is kept. No limit on the shared ApiRateLimit ledger
 * may count over a longer window than this, or the cleanup in recordRateLimit
 * deletes rows the limit still needs. A test holds every RATE_LIMITS entry to it.
 */
export const RATE_LIMIT_LEDGER_RETENTION_MS = 24 * 60 * 60 * 1000;

/**
 * Resolve the client IP for a rate-limit bucket key.
 *
 * Vercel XFF normalization (source of truth for this deployment):
 *   - Vercel strips any client-supplied X-Forwarded-For and rewrites it to
 *     the verified client IP (the first comma-separated value), followed by
 *     intermediate proxy IPs. The FIRST value is therefore trustworthy on
 *     Vercel and cannot be spoofed by an attacker.
 *   - Vercel also populates `x-real-ip` with the same verified client IP on
 *     every request. We prefer `x-real-ip` because it has a single value
 *     (no parsing) and is harder to misuse if this code ever runs behind a
 *     proxy that handles XFF differently.
 *
 * Any non-Vercel deployment (self-hosted Node, Docker, custom load balancer)
 * MUST re-evaluate this resolver before shipping. The classic mistake is
 * trusting an attacker-controlled XFF first value when the runtime in front
 * does not normalize the header. If you move off Vercel, audit every caller
 * of this function (and the inline copies in the admin/portal login routes).
 */
export async function getClientIp(): Promise<string> {
  const headerStore = await headers();
  return (
    headerStore.get("x-real-ip") ||
    headerStore.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    "unknown"
  );
}

export async function checkRateLimit(
  ip: string,
  config: RateLimitConfig
): Promise<boolean> {
  const windowStart = new Date(Date.now() - config.windowMs);

  const count = await prisma.apiRateLimit.count({
    where: {
      ip,
      action: config.action,
      createdAt: { gte: windowStart },
    },
  });

  return count >= config.maxRequests;
}

export async function recordRateLimit(
  ip: string,
  action: string
): Promise<void> {
  await prisma.apiRateLimit.create({
    data: { ip, action },
  });

  // Probabilistic cleanup: ~1% of requests prune old entries. The cutoff must
  // cover the longest window any limit counts over. It used to be one hour,
  // which quietly turned every 24-hour limit (three signups a day per address,
  // the estimator's daily caps) into roughly an hourly one.
  if (Math.random() < 0.01) {
    const cutoff = new Date(Date.now() - RATE_LIMIT_LEDGER_RETENTION_MS);
    prisma.apiRateLimit
      .deleteMany({ where: { createdAt: { lt: cutoff } } })
      .catch(() => {});
  }
}

export async function rateLimitGuard(
  config: RateLimitConfig
): Promise<{ blocked: true; response: Response } | { blocked: false; ip: string }> {
  const ip = await getClientIp();
  const isLimited = await checkRateLimit(ip, config);

  if (isLimited) {
    const retryAfter = Math.ceil(config.windowMs / 1000);
    return {
      blocked: true,
      response: new Response(
        JSON.stringify({ error: "Too many requests. Please try again later." }),
        {
          status: 429,
          headers: {
            "Content-Type": "application/json",
            "Retry-After": String(retryAfter),
          },
        }
      ),
    };
  }

  await recordRateLimit(ip, config.action);
  return { blocked: false, ip };
}

/**
 * The same ledger, keyed on something other than the caller IP.
 *
 * Self-serve signup needs a per-EMAIL limit as well as a per-IP one: an IP
 * limit alone lets one address be pushed through from many networks, and an
 * email limit alone lets one network spray many addresses. The bucket key is
 * hashed by the caller so no raw address is stored in the rate-limit table.
 */
export async function rateLimitGuardForKey(
  key: string,
  config: RateLimitConfig,
): Promise<{ blocked: true; response: Response } | { blocked: false }> {
  const check = await rateLimitCheckForKey(key, config);
  if (check.blocked) return check;
  await recordRateLimit(key, config.action);
  return { blocked: false };
}

/**
 * The check half of rateLimitGuardForKey, recording nothing. For a caller that
 * only knows after judging the request whether it should count, such as
 * signup, where a submission rejected for a bad field sends no mail and must
 * not spend one of the address's tries. Pair it with recordRateLimit.
 */
export async function rateLimitCheckForKey(
  key: string,
  config: RateLimitConfig,
): Promise<{ blocked: true; response: Response } | { blocked: false }> {
  const isLimited = await checkRateLimit(key, config);
  if (isLimited) {
    const retryAfter = Math.ceil(config.windowMs / 1000);
    return {
      blocked: true,
      response: new Response(
        JSON.stringify({ error: "Too many requests. Please try again later." }),
        {
          status: 429,
          headers: {
            "Content-Type": "application/json",
            "Retry-After": String(retryAfter),
          },
        },
      ),
    };
  }
  return { blocked: false };
}
