/**
 * The scopes a workspace API token can hold for the REST API at /api/v1
 * (spec FR-003). Kept free of server imports so the token form in Settings
 * can render the same list the server enforces.
 *
 * A token made before v1 holds none: it keeps working on /api/mcp, which does
 * not read scopes, and answers 403 on every v1 route until an admin makes a
 * token with scopes.
 */

export const V1_SCOPES = [
  "projects:read",
  "projects:write",
  "schedule:read",
  "deliverables:read",
  "deliverables:write",
  "contacts:read",
  "crew:read",
  "locations:read",
  "media:read",
  "links:write",
  "webhooks:manage",
] as const;

export type V1Scope = (typeof V1_SCOPES)[number];

/** Plain words for each scope, for the token form and the docs. */
export const V1_SCOPE_DESCRIPTIONS: Record<V1Scope, string> = {
  "projects:read": "Read projects and their external links.",
  "projects:write": "Create and update projects.",
  "schedule:read": "Read shoot days, with call sheet status.",
  "deliverables:read": "Read deliverables, their versions and client-visible review notes.",
  "deliverables:write": "Create and update deliverables, add link versions and review notes.",
  "contacts:read": "Read clients and client contacts, including contact email and phone.",
  "crew:read": "Read project crew and shoot-day crew calls: name, role, booking status and call time only.",
  "locations:read": "Read a project's locations.",
  "media:read": "Read a project's media drives.",
  "links:write": "Create, update and delete external links.",
  "webhooks:manage": "Manage webhook endpoints created by this token, for events whose records the token can read.",
};

export function isV1Scope(value: unknown): value is V1Scope {
  return typeof value === "string" && (V1_SCOPES as readonly string[]).includes(value);
}
