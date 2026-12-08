/**
 * The developer documentation at /developers: one list that the sidebar, the
 * index page, the sitemap and /llms.txt all read, so a page cannot be added
 * to one and forgotten in the others.
 *
 * Kept free of server imports: app/sitemap.ts and lib/llms-txt.ts load it.
 *
 * The REST API pages (REST_DOC_PAGES) ship with the code but are listed in
 * the sidebar, the sitemap and /llms.txt only while the API is switched on
 * (API_V1_ENABLED), so nothing advertises routes that answer 404.
 */
import { apiV1Enabled } from "@/lib/api-v1/flag";

export type DeveloperDocPage = {
  /** "" is the overview at /developers. */
  slug: string;
  /** Sidebar and heading text. */
  title: string;
  /** One sentence for the index row and the page's meta description. */
  description: string;
};

export const DEVELOPER_DOC_PAGES: readonly DeveloperDocPage[] = [
  {
    slug: "",
    title: "Overview",
    description:
      "What you can build on Production Engine today: an MCP server for AI assistants, OAuth sign-in, workspace API tokens and signed webhooks.",
  },
  {
    slug: "quickstart",
    title: "Quickstart",
    description:
      "Connect Claude, ChatGPT or Claude Code to a Production Engine workspace and make your first MCP call.",
  },
  {
    slug: "authentication",
    title: "Authentication",
    description:
      "Workspace API tokens, OAuth 2.1 with PKCE and dynamic client registration, scopes, token lifetimes and refresh rotation.",
  },
  {
    slug: "mcp",
    title: "MCP server",
    description:
      "The Model Context Protocol server at /api/mcp: transport, methods and every tool with its input schema, an example call and the result shape.",
  },
  {
    slug: "webhooks",
    title: "Webhooks",
    description:
      "Signed JSON events for paid invoices, accepted estimates, projects, deliverables, review notes, shoot days, sent call sheets and bank alerts, with verification code and the retry schedule.",
  },
  {
    slug: "endpoints",
    title: "HTTP endpoints",
    description:
      "Every public endpoint a developer calls: the MCP server, OAuth discovery, client registration and the token endpoint.",
  },
  {
    slug: "errors",
    title: "Errors and limits",
    description:
      "JSON-RPC error codes, tool errors, OAuth errors, HTTP statuses, request size caps and the rate limits on the OAuth endpoints.",
  },
  {
    slug: "support",
    title: "Support",
    description: "How to reach the Production Engine team about an integration.",
  },
];

/** The REST API at /api/v1. Listed only while the API is on. */
export const REST_DOC_PAGES: readonly DeveloperDocPage[] = [
  {
    slug: "rest",
    title: "REST API",
    description:
      "Read a workspace's projects, shoot days, deliverables, clients, contacts, locations, crew and media drives, and write projects, deliverables, cuts, review notes and external links, over HTTPS with a scoped API token.",
  },
  {
    slug: "rest/authentication",
    title: "Tokens and scopes",
    description: "Making a token with scopes and an expiry, sending it, what each scope opens, and the plan and rate limits a token runs under.",
  },
  {
    slug: "rest/endpoints",
    title: "Endpoint reference",
    description: "Every REST endpoint with its scope, parameters, body fields, response fields and an example request.",
  },
  {
    slug: "rest/pagination",
    title: "Pagination and filters",
    description: "Cursor pagination, page size, the status and updated_since filters, and the empty list.",
  },
  {
    slug: "rest/dates",
    title: "Dates and time zones",
    description: "Which values are calendar dates in the workspace's time zone, which are UTC dates, and which are UTC instants.",
  },
  {
    slug: "rest/errors",
    title: "REST errors",
    description: "The one error shape, every error code with its HTTP status, request ids, and safe retries with Idempotency-Key.",
  },
];

/** The pages the sidebar, sitemap and /llms.txt list right now. */
export function publishedDocPages(): readonly DeveloperDocPage[] {
  return apiV1Enabled() ? [...DEVELOPER_DOC_PAGES, ...REST_DOC_PAGES] : DEVELOPER_DOC_PAGES;
}

export function developerDocPath(slug: string): string {
  return slug ? `/developers/${slug}` : "/developers";
}

export function developerDocPage(slug: string): DeveloperDocPage {
  const page = [...DEVELOPER_DOC_PAGES, ...REST_DOC_PAGES].find((candidate) => candidate.slug === slug);
  if (!page) throw new Error(`No developer doc page with slug "${slug}"`);
  return page;
}
