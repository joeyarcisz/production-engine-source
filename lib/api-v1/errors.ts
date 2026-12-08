/**
 * The one error shape of the REST API at /api/v1 (spec FR-008):
 *
 *   { "error": { "type", "code", "message", "param"? }, "request_id" }
 *
 * `type` is the broad class a client branches on; `code` is the specific
 * reason; `param` names the query parameter, field or scope at fault.
 */
import { NextResponse } from "next/server";

export const API_V1_ERROR_TYPES = [
  "invalid_request",
  "authentication",
  "permission",
  "not_found",
  "conflict",
  "rate_limit",
  "plan",
  "server",
] as const;

export type ApiV1ErrorType = (typeof API_V1_ERROR_TYPES)[number];

export class ApiV1Error extends Error {
  constructor(
    readonly type: ApiV1ErrorType,
    readonly code: string,
    readonly status: number,
    message: string,
    readonly param?: string,
    readonly headers: Record<string, string> = {},
  ) {
    super(message);
    this.name = "ApiV1Error";
  }
}

/**
 * Every error code v1 answers today, with its HTTP status and type. The docs
 * page renders this table, so a new code cannot ship undocumented.
 */
export const API_V1_ERROR_CODES = [
  { code: "invalid_parameter", status: 422, type: "invalid_request", meaning: "A query parameter or body field is unknown or has a bad value. `param` names it." },
  { code: "invalid_body", status: 422, type: "invalid_request", meaning: "The request body is not a JSON object, or a PATCH changes nothing." },
  { code: "invalid_idempotency_key", status: 422, type: "invalid_request", meaning: "The `Idempotency-Key` header is empty, longer than 255 characters, or has spaces or non-ASCII characters." },
  { code: "missing_token", status: 401, type: "authentication", meaning: "No `Authorization: Bearer` header was sent." },
  { code: "invalid_token", status: 401, type: "authentication", meaning: "The token is unknown, revoked or expired, or the admin who made it is no longer an active owner or admin." },
  { code: "plan_inactive", status: 402, type: "plan", meaning: "The workspace's plan is not active. Reads and writes both stop until an owner chooses a plan." },
  { code: "plan_required", status: 402, type: "plan", meaning: "The workspace's plan does not include the API, which comes with the Production Engine plan. An owner can choose it in Settings." },
  { code: "insufficient_scope", status: 403, type: "permission", meaning: "The token does not hold a scope this route needs. `param` names the scope." },
  { code: "plan_limit", status: 403, type: "plan", meaning: "The workspace's plan does not allow another active project. An owner can change the plan in Settings." },
  { code: "not_link_owner", status: 403, type: "permission", meaning: "Only the token that created an external link can change or delete it. Links made in the app, or by another token, are read-only to you." },
  { code: "not_found", status: 404, type: "not_found", meaning: "No such record in this workspace. Another workspace's ids, deleted records and unknown ids all answer this way." },
  { code: "project_closed", status: 409, type: "conflict", meaning: "The project was closed through Wrap. Nothing on it can change until someone reopens it in Production Engine." },
  { code: "link_exists", status: 409, type: "conflict", meaning: "The project already has a link with this provider and external_id. The message names the existing link's id." },
  { code: "idempotency_mismatch", status: 409, type: "conflict", meaning: "This `Idempotency-Key` was already used for a different request. Use a new key for a new request." },
  { code: "idempotency_in_progress", status: 409, type: "conflict", meaning: "A request with this `Idempotency-Key` is still running. Retry after it finishes." },
  { code: "rate_limited", status: 429, type: "rate_limit", meaning: "Too many requests for this token. Wait the number of seconds in `Retry-After`." },
  { code: "internal_error", status: 500, type: "server", meaning: "Something failed on our side. Quote the `request_id` when you contact support." },
] as const satisfies readonly { code: string; status: number; type: ApiV1ErrorType; meaning: string }[];

export function notFound(what = "record"): ApiV1Error {
  return new ApiV1Error("not_found", "not_found", 404, `No ${what} with that id in this workspace.`);
}

export function invalidParameter(param: string, message: string): ApiV1Error {
  return new ApiV1Error("invalid_request", "invalid_parameter", 422, message, param);
}

export function invalidBody(message: string): ApiV1Error {
  return new ApiV1Error("invalid_request", "invalid_body", 422, message);
}

export function projectClosed(): ApiV1Error {
  return new ApiV1Error(
    "conflict",
    "project_closed",
    409,
    "This project is closed. Reopen it in Production Engine before changing it or anything on it.",
  );
}

export function errorBody(error: ApiV1Error, requestId: string) {
  return {
    error: {
      type: error.type,
      code: error.code,
      message: error.message,
      ...(error.param ? { param: error.param } : {}),
    },
    request_id: requestId,
  };
}

export function errorResponse(error: ApiV1Error, requestId: string): NextResponse {
  return NextResponse.json(errorBody(error, requestId), {
    status: error.status,
    headers: { ...error.headers, "Cache-Control": "no-store", "x-request-id": requestId },
  });
}
