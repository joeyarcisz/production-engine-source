/**
 * Every /api/v1 route, in one table. It is the single source for:
 *
 *  - the scopes each route enforces (lib/api-v1/route.ts reads them here, so
 *    a route file cannot pick its own);
 *  - the OpenAPI document at /api/v1/openapi.json;
 *  - the reference pages under /developers/rest;
 *  - the tests: scopes, isolation and leaks walk this list, and the docs
 *    drift test checks it against the route files on disk.
 *
 * Paths use `{id}`; the route file lives at the same path with `[id]`.
 */
import type { z } from "zod";
import { V1_SCOPES, type V1Scope } from "@/lib/api-v1/scopes";
import {
  clientListSchema,
  deletedLinkSchema,
  deliverableCreateBody,
  deliverableSchema,
  deliverableUpdateBody,
  deliverableVersionSchema,
  externalLinkSchema,
  linkCreateBody,
  linkUpdateBody,
  noteCreateBody,
  projectCreateBody,
  projectSchema,
  projectUpdateBody,
  reviewNoteSchema,
  versionCreateBody,
  clientSchema,
  contactListSchema,
  contactSchema,
  crewMemberListSchema,
  deliverableDetailSchema,
  deliverableListQuery,
  deliverableListSchema,
  deliverableVersionListSchema,
  externalLinkListSchema,
  listQuery,
  listSinceQuery,
  locationListSchema,
  mediaDriveListSchema,
  meSchema,
  noQuery,
  projectDetailSchema,
  projectListQuery,
  projectListSchema,
  reviewNoteListSchema,
  shootDayDetailSchema,
  shootDayListSchema,
  deletedWebhookEndpointSchema,
  webhookEndpointCreateBody,
  webhookEndpointCreatedSchema,
  webhookEndpointListSchema,
  webhookEndpointSchema,
  webhookEndpointUpdateBody,
  webhookTestResultSchema,
} from "@/lib/api-v1/schemas";

export type V1RouteGroup = "workspace" | "projects" | "schedule" | "deliverables" | "contacts" | "crew" | "locations" | "media" | "webhooks";

export type V1Method = "GET" | "POST" | "PATCH" | "DELETE";

export type V1RouteDefinition = {
  method: V1Method;
  path: string;
  group: V1RouteGroup;
  summary: string;
  description: string;
  /** Every scope the route needs. Empty with `anyScope` means "any v1 scope". */
  scopes: V1Scope[];
  /** For /me: the token must hold at least one scope, whichever it is. */
  anyScope?: boolean;
  /** A scope that adds part of the response without being required. */
  optionalScopes?: { scope: V1Scope; adds: string }[];
  /** No token, no scopes, no rate limit (only openapi.json). */
  public?: boolean;
  /** Runs with writes allowed and counts against the write burst (Phase B). Reads run write-locked. */
  write?: boolean;
  query: z.ZodObject;
  /** The strict JSON body a write accepts. A PATCH must change at least one field. */
  body?: z.ZodObject;
  /** The success status, 200 unless a create answers 201. */
  status?: 200 | 201;
  /** Absent only for the OpenAPI document itself. */
  response?: z.ZodType;
  /** A paged list: `data` plus `next_cursor`. */
  list?: boolean;
};

const ROUTES = {
  getMe: {
    method: "GET",
    path: "/api/v1/me",
    group: "workspace",
    summary: "The workspace and token",
    description: "The workspace this token belongs to, its time zone, and the token's own scopes and expiry. A cheap way to check a token works.",
    scopes: [],
    anyScope: true,
    query: noQuery,
    response: meSchema,
  },
  listProjects: {
    method: "GET",
    path: "/api/v1/projects",
    group: "projects",
    summary: "List projects",
    description: "The workspace's projects, newest first. Deleted projects are never listed.",
    scopes: ["projects:read"],
    query: projectListQuery,
    response: projectListSchema,
    list: true,
  },
  getProject: {
    method: "GET",
    path: "/api/v1/projects/{id}",
    group: "projects",
    summary: "Get a project",
    description: "One project, with up to 100 of its external links.",
    scopes: ["projects:read"],
    query: noQuery,
    response: projectDetailSchema,
  },
  listProjectLinks: {
    method: "GET",
    path: "/api/v1/projects/{id}/links",
    group: "projects",
    summary: "List a project's external links",
    description: "Pointers from the project, or one of its deliverables, to assets in other systems.",
    scopes: ["projects:read"],
    query: listQuery,
    response: externalLinkListSchema,
    list: true,
  },
  createProject: {
    method: "POST",
    path: "/api/v1/projects",
    group: "projects",
    summary: "Create a project",
    description:
      "Creates a project the way the app's New project form does: it gets its board, counts against the plan's active projects, and lands on the Unassigned client unless client_id names one. Logged in the project's activity as api:<token name>.",
    scopes: ["projects:write"],
    write: true,
    query: noQuery,
    body: projectCreateBody,
    response: projectSchema,
    status: 201,
  },
  updateProject: {
    method: "PATCH",
    path: "/api/v1/projects/{id}",
    group: "projects",
    summary: "Update a project",
    description:
      "Changes the fields sent and leaves the rest. A phase move is logged with the same guidance the app records. A project closed through Wrap answers 409 project_closed.",
    scopes: ["projects:write"],
    write: true,
    query: noQuery,
    body: projectUpdateBody,
    response: projectSchema,
  },
  createProjectLink: {
    method: "POST",
    path: "/api/v1/projects/{id}/links",
    group: "projects",
    summary: "Create an external link",
    description:
      "Points the project, or one of its deliverables, at an asset in your system. One link per provider and external_id on a project: a second answers 409 link_exists with the first one's id. The link shows on the project's Production Book.",
    scopes: ["links:write"],
    write: true,
    query: noQuery,
    body: linkCreateBody,
    response: externalLinkSchema,
    status: 201,
  },
  updateLink: {
    method: "PATCH",
    path: "/api/v1/links/{id}",
    group: "projects",
    summary: "Update an external link",
    description:
      "Changes a link's url, label, metadata or deliverable. provider and external_id are fixed once made. Only the token that created the link can change it.",
    scopes: ["links:write"],
    write: true,
    query: noQuery,
    body: linkUpdateBody,
    response: externalLinkSchema,
  },
  deleteLink: {
    method: "DELETE",
    path: "/api/v1/links/{id}",
    group: "projects",
    summary: "Delete an external link",
    description: "Removes a link. Only the token that created the link can delete it.",
    scopes: ["links:write"],
    write: true,
    query: noQuery,
    response: deletedLinkSchema,
  },
  listShootDays: {
    method: "GET",
    path: "/api/v1/projects/{id}/shoot-days",
    group: "schedule",
    summary: "List a project's shoot days",
    description: "Each shoot day with its date, call and wrap times, location, hold status and call sheet status.",
    scopes: ["schedule:read"],
    query: listSinceQuery,
    response: shootDayListSchema,
    list: true,
  },
  getShootDay: {
    method: "GET",
    path: "/api/v1/shoot-days/{id}",
    group: "schedule",
    summary: "Get a shoot day",
    description: "One shoot day. With crew:read it also lists the crew calls on its call sheet.",
    scopes: ["schedule:read"],
    optionalScopes: [{ scope: "crew:read", adds: "crew_calls" }],
    query: noQuery,
    response: shootDayDetailSchema,
  },
  listDeliverables: {
    method: "GET",
    path: "/api/v1/projects/{id}/deliverables",
    group: "deliverables",
    summary: "List a project's deliverables",
    description: "The project's deliverables with status and due date.",
    scopes: ["deliverables:read"],
    query: deliverableListQuery,
    response: deliverableListSchema,
    list: true,
  },
  getDeliverable: {
    method: "GET",
    path: "/api/v1/deliverables/{id}",
    group: "deliverables",
    summary: "Get a deliverable",
    description: "One deliverable, with a summary of its latest version and how many client-visible notes on it are still open.",
    scopes: ["deliverables:read"],
    query: noQuery,
    response: deliverableDetailSchema,
  },
  listDeliverableVersions: {
    method: "GET",
    path: "/api/v1/deliverables/{id}/versions",
    group: "deliverables",
    summary: "List a deliverable's versions",
    description: "Every cut posted for review. An uploaded file's storage address is never returned; a link version returns its URL.",
    scopes: ["deliverables:read"],
    query: listQuery,
    response: deliverableVersionListSchema,
    list: true,
  },
  createDeliverable: {
    method: "POST",
    path: "/api/v1/projects/{id}/deliverables",
    group: "deliverables",
    summary: "Create a deliverable",
    description: "Adds a deliverable to the end of the project's list, as the app does.",
    scopes: ["deliverables:write"],
    write: true,
    query: noQuery,
    body: deliverableCreateBody,
    response: deliverableSchema,
    status: 201,
  },
  updateDeliverable: {
    method: "PATCH",
    path: "/api/v1/deliverables/{id}",
    group: "deliverables",
    summary: "Update a deliverable",
    description:
      "Changes the fields sent. A status you set is kept as sent; adding a version is what moves a deliverable back to IN_REVIEW.",
    scopes: ["deliverables:write"],
    write: true,
    query: noQuery,
    body: deliverableUpdateBody,
    response: deliverableSchema,
  },
  createDeliverableVersion: {
    method: "POST",
    path: "/api/v1/deliverables/{id}/versions",
    group: "deliverables",
    summary: "Add a link version",
    description:
      "Posts a cut that lives on another site (Vimeo, YouTube or another https page) as the deliverable's next version, through the same code as the review room's Add a link. Open notes carry forward and the deliverable moves to IN_REVIEW.",
    scopes: ["deliverables:write"],
    write: true,
    query: noQuery,
    body: versionCreateBody,
    response: deliverableVersionSchema,
    status: 201,
  },
  listVersionNotes: {
    method: "GET",
    path: "/api/v1/versions/{id}/notes",
    group: "deliverables",
    summary: "List a version's review notes",
    description: "Review notes and replies on one version. Internal team notes are never returned.",
    scopes: ["deliverables:read"],
    query: listQuery,
    response: reviewNoteListSchema,
    list: true,
  },
  createVersionNote: {
    method: "POST",
    path: "/api/v1/versions/{id}/notes",
    group: "deliverables",
    summary: "Add a review note",
    description:
      "Adds a client-visible review note, or a reply to one, on a version. Notes written through the API are never internal.",
    scopes: ["deliverables:write"],
    write: true,
    query: noQuery,
    body: noteCreateBody,
    response: reviewNoteSchema,
    status: 201,
  },
  listClients: {
    method: "GET",
    path: "/api/v1/clients",
    group: "contacts",
    summary: "List clients",
    description: "The workspace's clients, including its reserved Unassigned client.",
    scopes: ["contacts:read"],
    query: listSinceQuery,
    response: clientListSchema,
    list: true,
  },
  getClient: {
    method: "GET",
    path: "/api/v1/clients/{id}",
    group: "contacts",
    summary: "Get a client",
    description: "One client.",
    scopes: ["contacts:read"],
    query: noQuery,
    response: clientSchema,
  },
  listContacts: {
    method: "GET",
    path: "/api/v1/contacts",
    group: "contacts",
    summary: "List contacts",
    description: "Client contacts with name, company, email, phone, role and stage. Deleted contacts are never listed.",
    scopes: ["contacts:read"],
    query: listSinceQuery,
    response: contactListSchema,
    list: true,
  },
  getContact: {
    method: "GET",
    path: "/api/v1/contacts/{id}",
    group: "contacts",
    summary: "Get a contact",
    description: "One client contact.",
    scopes: ["contacts:read"],
    query: noQuery,
    response: contactSchema,
  },
  listProjectLocations: {
    method: "GET",
    path: "/api/v1/projects/{id}/locations",
    group: "locations",
    summary: "List a project's locations",
    description: "The locations attached to a project, with address and status. Never the location's contact person or rate.",
    scopes: ["locations:read"],
    query: listQuery,
    response: locationListSchema,
    list: true,
  },
  listProjectCrew: {
    method: "GET",
    path: "/api/v1/projects/{id}/crew",
    group: "crew",
    summary: "List a project's crew",
    description: "Name, role and booking status only. Never rates, start paperwork or contact details.",
    scopes: ["crew:read"],
    query: listQuery,
    response: crewMemberListSchema,
    list: true,
  },
  listProjectMediaDrives: {
    method: "GET",
    path: "/api/v1/projects/{id}/media-drives",
    group: "media",
    summary: "List a project's media drives",
    description: "Camera and backup drives logged on the project, with the shoot day they came from.",
    scopes: ["media:read"],
    query: listQuery,
    response: mediaDriveListSchema,
    list: true,
  },
  listWebhookEndpoints: {
    method: "GET",
    path: "/api/v1/webhook-endpoints",
    group: "webhooks",
    summary: "List your webhook endpoints",
    description:
      "The webhook endpoints this token created, newest first. Endpoints made in Production Engine's settings, or by another token, are never listed.",
    scopes: ["webhooks:manage"],
    query: listQuery,
    response: webhookEndpointListSchema,
    list: true,
  },
  createWebhookEndpoint: {
    method: "POST",
    path: "/api/v1/webhook-endpoints",
    group: "webhooks",
    summary: "Create a webhook endpoint",
    description:
      "Registers an https URL to receive signed deliveries for the events chosen. Only the seven REST events can be subscribed; money events and the other app-only events answer 422. Each event also needs the read scope for its record (projects:read for project_updated, deliverables:read for the deliverable and review note events, schedule:read for the shoot day events), or it answers 403 insufficient_scope. The response carries the whsec_ signing secret this once: store it now. A replay of the same Idempotency-Key returns the endpoint without it.",
    scopes: ["webhooks:manage"],
    write: true,
    query: noQuery,
    body: webhookEndpointCreateBody,
    response: webhookEndpointCreatedSchema,
    status: 201,
  },
  getWebhookEndpoint: {
    method: "GET",
    path: "/api/v1/webhook-endpoints/{id}",
    group: "webhooks",
    summary: "Get a webhook endpoint",
    description: "One endpoint this token created. Any other endpoint answers 404.",
    scopes: ["webhooks:manage"],
    query: noQuery,
    response: webhookEndpointSchema,
  },
  updateWebhookEndpoint: {
    method: "PATCH",
    path: "/api/v1/webhook-endpoints/{id}",
    group: "webhooks",
    summary: "Update a webhook endpoint",
    description:
      "Pauses or resumes the endpoint (enabled), or changes its name, url or events. Resuming clears failing_since. The signing secret stays the same. Only the token that created the endpoint can change it.",
    scopes: ["webhooks:manage"],
    write: true,
    query: noQuery,
    body: webhookEndpointUpdateBody,
    response: webhookEndpointSchema,
  },
  deleteWebhookEndpoint: {
    method: "DELETE",
    path: "/api/v1/webhook-endpoints/{id}",
    group: "webhooks",
    summary: "Delete a webhook endpoint",
    description: "Removes the endpoint and its queued deliveries. Only the token that created it can delete it.",
    scopes: ["webhooks:manage"],
    write: true,
    query: noQuery,
    response: deletedWebhookEndpointSchema,
  },
  testWebhookEndpoint: {
    method: "POST",
    path: "/api/v1/webhook-endpoints/{id}/test",
    group: "webhooks",
    summary: "Send a test delivery",
    description:
      "Posts a signed event named test, with an empty data object, to the endpoint now, outside the retry queue, and reports what your server answered. A receiver that fails is still a 200 here, with delivered false.",
    scopes: ["webhooks:manage"],
    write: true,
    query: noQuery,
    response: webhookTestResultSchema,
  },
  getOpenApi: {
    method: "GET",
    path: "/api/v1/openapi.json",
    group: "workspace",
    summary: "OpenAPI description",
    description: "This API as an OpenAPI 3.1 document, built from the same definitions as the routes. Public: no token needed.",
    scopes: [],
    public: true,
    query: noQuery,
  },
} satisfies Record<string, V1RouteDefinition>;

export type V1RouteId = keyof typeof ROUTES;

export type V1Route = V1RouteDefinition & { id: V1RouteId };

export const V1_ROUTES: readonly V1Route[] = (Object.entries(ROUTES) as [V1RouteId, V1RouteDefinition][]).map(
  ([id, route]) => ({ id, ...route }),
);

/** The parsed query parameters a route's handler receives. */
export type V1Query<Id extends V1RouteId> = z.output<(typeof ROUTES)[Id]["query"]>;

/** The parsed body a write route's handler receives; undefined for a read. */
export type V1Body<Id extends V1RouteId> = (typeof ROUTES)[Id] extends { body: infer B extends z.ZodType } ? z.output<B> : undefined;

export function v1Route(id: V1RouteId): V1Route {
  const route = V1_ROUTES.find((candidate) => candidate.id === id);
  if (!route) throw new Error(`No /api/v1 route ${id}`);
  return route;
}

/** The route file that serves a registry path: `{id}` becomes `[id]`. */
export function routeFilePath(routePath: string): string {
  return `app${routePath.replace(/\{(\w+)\}/g, "[$1]")}/route.ts`;
}

/** The registry route for a concrete request path, with its path parameters. */
export function matchV1Route(method: string, urlPath: string): { entry: V1Route; params: Record<string, string> } | null {
  for (const entry of V1_ROUTES) {
    if (entry.method !== method) continue;
    const names: string[] = [];
    const pattern = entry.path.replace(/[.]/g, "\\.").replace(/\{(\w+)\}/g, (_match, name: string) => {
      names.push(name);
      return "([^/]+)";
    });
    const found = new RegExp(`^${pattern}$`).exec(urlPath);
    if (!found) continue;
    return { entry, params: Object.fromEntries(names.map((name, i) => [name, decodeURIComponent(found[i + 1]!)])) };
  }
  return null;
}

/** Scopes that at least one route uses: what the token form offers today. */
export function offeredScopes(): V1Scope[] {
  const used = new Set<V1Scope>();
  for (const route of V1_ROUTES) {
    for (const scope of route.scopes) used.add(scope);
    for (const extra of route.optionalScopes ?? []) used.add(extra.scope);
  }
  return V1_SCOPES.filter((scope) => used.has(scope));
}
