/**
 * The wrapper every /api/v1 route runs through. In order:
 *
 *  1. A request id (`req_` plus random characters) for the x-request-id
 *     header and every error body.
 *  2. The kill switch: unless API_V1_ENABLED is "1", every route is a 404.
 *     Public routes (only openapi.json) then skip steps 3 to 6.
 *  3. The Bearer token. Only a `pe_` workspace token is a v1 credential; it
 *     is resolved by resolveApiTokenForV1, which shares every lookup and
 *     holder check with the MCP server's authenticateApiToken. Anything else,
 *     an MCP OAuth token included, is a 401.
 *  4. The plan: a workspace that fails isWritable gets 402 plan_inactive, for
 *     reads and writes alike.
 *  5. Scopes from the registry, or 403 insufficient_scope naming the scope.
 *  6. The per-token rate limit, or 429 with Retry-After.
 *  7. Query parameters against the route's strict schema, or 422. A write
 *     route's JSON body against its strict body schema, or 422.
 *  8. For a POST with `Idempotency-Key`: claim the key, or replay the stored
 *     response, or 409 (lib/api-v1/idempotency.ts).
 *  9. The handler, inside the token's tenant scope. A read route runs with
 *     writes locked (the Prisma extension refuses any mutation).
 * 10. For a claimed key: store the response, or free the key if it failed.
 *
 * The tenant comes only from the token row (FR-002). Handlers return a plain
 * object, sent as JSON with Cache-Control: no-store and the route's status.
 *
 * A write's service can throw ServiceError (lib/services/common.ts); it is
 * mapped here onto the v1 error codes, so no route builds its own.
 */
import { randomBytes } from "node:crypto";
import { NextResponse } from "next/server";
import type { z } from "zod";
import { resolveApiTokenForV1, looksLikeApiToken, type ApiV1TokenResolution } from "@/lib/api-tokens";
import { isWritable } from "@/lib/billing/enforcement";
import { planAllows, planFeatureMessage } from "@/lib/billing/plan-features";
import { RATE_LIMITS, rateLimitGuardForKey } from "@/lib/rate-limit";
import { getTenantTimeZone } from "@/lib/tenant-timezone";
import { withTenant } from "@/lib/tenant-context";
import { logError } from "@/lib/logger";
import { ApiV1Error, errorResponse, invalidBody, invalidParameter, notFound, projectClosed } from "@/lib/api-v1/errors";
import { apiV1Enabled } from "@/lib/api-v1/flag";
import {
  claimIdempotencyKey,
  completeIdempotencyKey,
  parseIdempotencyKey,
  releaseIdempotencyKey,
  requestHash,
} from "@/lib/api-v1/idempotency";
import { v1Route, type V1Body, type V1Query, type V1Route, type V1RouteId } from "@/lib/api-v1/registry";
import type { V1Scope } from "@/lib/api-v1/scopes";
import { ServiceError, apiActor, type WriteActor } from "@/lib/services/common";
import { PlanLimitError } from "@/lib/billing/plan-tiers";
import { ProjectContactNotFoundError } from "@/lib/project-contact-entry";

export const API_V1_PLAN_INACTIVE_MESSAGE =
  "This workspace's plan is not active, so its API is paused. An owner can choose a plan in Settings under Plan & Billing.";


export function newApiRequestId(): string {
  return `req_${randomBytes(12).toString("base64url").replace(/[-_]/g, "x")}`;
}

export type ApiV1Context<Id extends V1RouteId> = {
  request: Request;
  params: Record<string, string>;
  query: V1Query<Id>;
  /** The parsed JSON body of a write route; undefined on a read. */
  body: V1Body<Id>;
  requestId: string;
  /** Null only on a public route. */
  token: ApiV1TokenResolution | null;
  /** The workspace zone shoot-day dates are read in. */
  timeZone: string;
  hasScope: (scope: V1Scope) => boolean;
  /** Who a write is logged as (FR-011): `api:<token name>`. Null only on a public route. */
  actor: WriteActor | null;
};

type RouteContext = { params?: Promise<Record<string, string | string[]>> };

function bearerToken(request: Request): string {
  const header = request.headers.get("authorization") ?? "";
  return header.toLowerCase().startsWith("bearer ") ? header.slice(7).trim() : "";
}

function parseQuery(route: V1Route, url: URL): unknown {
  const raw: Record<string, string> = {};
  for (const [key, value] of url.searchParams) {
    if (key in raw) throw invalidParameter(key, `${key} was given more than once.`);
    raw[key] = value;
  }
  const parsed = (route.query as z.ZodObject).safeParse(raw);
  if (parsed.success) return parsed.data;
  const issue = parsed.error.issues[0]!;
  if (issue.code === "unrecognized_keys") {
    const key = issue.keys[0]!;
    throw invalidParameter(key, `${key} is not a parameter of ${route.method} ${route.path}.`);
  }
  const param = String(issue.path[0] ?? "");
  const message = issue.code === "invalid_value" ? `${param} must be one of: ${(issue.values as unknown[]).join(", ")}.` : issue.message;
  throw invalidParameter(param, message);
}

function issueMessage(issue: z.core.$ZodIssue, param: string): string {
  if (issue.code === "invalid_value") return `${param} must be one of: ${(issue.values as unknown[]).join(", ")}.`;
  if (issue.code === "invalid_type" && issue.input === undefined) return `${param} is required.`;
  return param && !issue.message.includes(param) ? `${param}: ${issue.message}` : issue.message;
}

/** A write route's JSON body, parsed against its strict schema. */
async function parseBody(route: V1Route, request: Request): Promise<{ raw: unknown; parsed: unknown }> {
  if (!route.body) return { raw: undefined, parsed: undefined };
  const text = await request.text();
  let raw: unknown;
  try {
    raw = text ? JSON.parse(text) : undefined;
  } catch {
    throw invalidBody("The request body is not valid JSON. Send a JSON object with Content-Type: application/json.");
  }
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    throw invalidBody("Send the request body as a JSON object.");
  }
  if (route.method === "PATCH" && Object.keys(raw).length === 0) {
    throw invalidBody("A PATCH needs at least one field to change.");
  }
  const parsed = route.body.safeParse(raw);
  if (parsed.success) return { raw, parsed: parsed.data };
  const issue = parsed.error.issues[0]!;
  if (issue.code === "unrecognized_keys") {
    const key = issue.keys[0]!;
    throw invalidParameter(key, `${key} is not a field ${route.method} ${route.path} accepts.`);
  }
  const param = String(issue.path[0] ?? "");
  throw invalidParameter(param, issueMessage(issue, param));
}

/** A service's refusal as a v1 error. */
function fromServiceError(error: ServiceError): ApiV1Error {
  switch (error.code) {
    case "not_found":
      return error.param
        ? new ApiV1Error("not_found", "not_found", 404, `No record with that ${error.param} in this workspace.`, error.param)
        : notFound();
    case "project_closed":
      return projectClosed();
    case "conflict":
      return new ApiV1Error("conflict", "conflict", 409, error.message, error.param);
    case "invalid":
      return invalidParameter(error.param ?? "", error.message);
    case "link_exists":
      return new ApiV1Error("conflict", "link_exists", 409, error.message, error.param);
    case "not_link_owner":
      return new ApiV1Error("permission", "not_link_owner", 403, error.message);
    case "insufficient_scope":
      return new ApiV1Error("permission", "insufficient_scope", 403, error.message, error.param);
  }
}

function missingScope(route: V1Route, held: readonly V1Scope[]): ApiV1Error | null {
  if (route.anyScope && held.length === 0) {
    return new ApiV1Error(
      "permission",
      "insufficient_scope",
      403,
      "This token holds no API scopes. An owner or admin makes a token with scopes in Settings under Integrations.",
    );
  }
  const missing = route.scopes.find((scope) => !held.includes(scope));
  if (!missing) return null;
  return new ApiV1Error("permission", "insufficient_scope", 403, `This route needs the ${missing} scope, which this token does not hold.`, missing);
}

async function rateLimited(route: V1Route, tokenId: string): Promise<ApiV1Error | null> {
  const key = `api_v1:${tokenId}`;
  const checks = route.write ? [RATE_LIMITS.apiV1, RATE_LIMITS.apiV1Write] : [RATE_LIMITS.apiV1];
  for (const config of checks) {
    const guard = await rateLimitGuardForKey(key, config);
    if (guard.blocked) {
      const retryAfter = guard.response.headers.get("Retry-After") ?? String(Math.ceil(config.windowMs / 1000));
      return new ApiV1Error(
        "rate_limit",
        "rate_limited",
        429,
        `Too many requests for this token: the limit is ${config.maxRequests} per ${config.windowMs / 1000} seconds. Retry after ${retryAfter} seconds.`,
        undefined,
        { "Retry-After": retryAfter },
      );
    }
  }
  return null;
}

/**
 * Wraps one route handler. The route's scopes, public flag and query schema
 * come from the registry entry `id`, never from the route file.
 */
export function apiV1Route<Id extends V1RouteId>(id: Id, handler: (ctx: ApiV1Context<Id>) => Promise<unknown>) {
  const route = v1Route(id);
  return async function apiV1Handler(request: Request, context?: RouteContext): Promise<Response> {
    const requestId = newApiRequestId();
    try {
      if (!apiV1Enabled()) {
        throw new ApiV1Error("not_found", "not_found", 404, "Not found.");
      }
      const rawParams = (await context?.params) ?? {};
      const params = Object.fromEntries(Object.entries(rawParams).map(([key, value]) => [key, Array.isArray(value) ? value.join("/") : value]));
      const url = new URL(request.url);

      if (route.public) {
        const query = parseQuery(route, url) as V1Query<Id>;
        const body = await handler({
          request,
          params,
          query,
          body: undefined as V1Body<Id>,
          requestId,
          token: null,
          timeZone: "UTC",
          hasScope: () => false,
          actor: null,
        });
        return json(body, requestId, 200);
      }

      const bearer = bearerToken(request);
      if (!bearer) {
        throw new ApiV1Error("authentication", "missing_token", 401, "Send a workspace API token as Authorization: Bearer <token>.", undefined, {
          "WWW-Authenticate": 'Bearer realm="production-engine"',
        });
      }
      const token = looksLikeApiToken(bearer) ? await resolveApiTokenForV1(bearer) : null;
      if (!token) {
        throw new ApiV1Error(
          "authentication",
          "invalid_token",
          401,
          "That token is not valid, expired, was revoked, or its owner is no longer a workspace owner or admin.",
          undefined,
          { "WWW-Authenticate": 'Bearer realm="production-engine", error="invalid_token"' },
        );
      }
      if (!isWritable(token.tenantStatus)) {
        throw new ApiV1Error("plan", "plan_inactive", 402, API_V1_PLAN_INACTIVE_MESSAGE);
      }
      if (!planAllows("connector", token.tenantPlan)) {
        throw new ApiV1Error("plan", "plan_required", 402, planFeatureMessage("connector"));
      }
      const denied = missingScope(route, token.scopes);
      if (denied) throw denied;
      const limited = await rateLimited(route, token.principal.tokenId);
      if (limited) throw limited;
      const query = parseQuery(route, url) as V1Query<Id>;
      const { raw, parsed } = await parseBody(route, request);
      const idempotencyKey = route.method === "POST" ? parseIdempotencyKey(request.headers.get("idempotency-key")) : null;

      const { principal } = token;
      const base = { tenantId: principal.tenantId, tenantName: principal.tenantName, userId: principal.userId, role: principal.role };
      const timeZone = await withTenant({ ...base, writable: false }, () => getTenantTimeZone());
      const status = route.status ?? 200;
      return await withTenant({ ...base, timezone: timeZone, writable: route.write === true }, async () => {
        // The claim commits on its own, before the write runs, so a
        // concurrent copy of this request sees it.
        const claim = idempotencyKey
          ? await claimIdempotencyKey({
              credentialId: principal.tokenId,
              key: idempotencyKey,
              hash: requestHash(route.method, url.pathname, raw),
            })
          : null;
        if (claim?.kind === "replay") {
          return json(claim.body, requestId, claim.status, { "Idempotent-Replayed": "true" });
        }
        let handled: { body: unknown };
        try {
          const body = await handler({
            request,
            params,
            query,
            body: parsed as V1Body<Id>,
            requestId,
            token,
            timeZone,
            hasScope: (scope) => token.scopes.includes(scope),
            actor: apiActor(token.tokenName, principal.tokenId),
          });
          handled = { body };
        } catch (error) {
          if (claim) {
            await releaseIdempotencyKey(claim.rowId).catch((releaseError) =>
              logError({ route: `${route.method} ${route.path} (idempotency release)`, requestId }, releaseError),
            );
          }
          throw error;
        }
        if (claim) {
          // The write already happened, so a failure to record the reply must
          // not release the key or fail the response: a retry would repeat the
          // write. The row stays in_progress and is retaken after 60 seconds.
          try {
            await completeIdempotencyKey(claim.rowId, status, handled.body);
          } catch (completeError) {
            logError({ route: `${route.method} ${route.path} (idempotency complete)`, requestId }, completeError);
          }
        }
        return json(handled.body, requestId, status);
      });
    } catch (error) {
      if (error instanceof ApiV1Error) return errorResponse(error, requestId);
      if (error instanceof ServiceError) return errorResponse(fromServiceError(error), requestId);
      if (error instanceof PlanLimitError) return errorResponse(new ApiV1Error("plan", "plan_limit", 403, error.message), requestId);
      if (error instanceof ProjectContactNotFoundError) {
        return errorResponse(new ApiV1Error("not_found", "not_found", 404, "No contact with that contact_id in this workspace.", "contact_id"), requestId);
      }
      logError({ route: `${route.method} ${route.path}`, requestId }, error);
      return errorResponse(
        new ApiV1Error("server", "internal_error", 500, `Something went wrong on our side. Quote ${requestId} if you contact support.`),
        requestId,
      );
    }
  };
}

function json(body: unknown, requestId: string, status: number, headers: Record<string, string> = {}): NextResponse {
  return NextResponse.json(body, { status, headers: { ...headers, "Cache-Control": "no-store", "x-request-id": requestId } });
}
