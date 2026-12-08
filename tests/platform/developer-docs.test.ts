/**
 * The developer docs at /developers name MCP tools, scopes, token prefixes and
 * webhook events. Each of those is read here from the code that defines it,
 * so the docs fail the build instead of drifting.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";

import { buildMcpTools } from "../../lib/mcp/tools";
import { CHATGPT_TOOL_NAMES } from "../../lib/mcp/chatgpt";
import { MCP_TOOL_DOCS, MCP_TOOL_GROUPS } from "../../lib/developer-docs/mcp-tool-docs";
import { DEVELOPER_DOC_PAGES, REST_DOC_PAGES, developerDocPath, publishedDocPages } from "../../lib/developer-docs/pages";
import { V1_ROUTES, matchV1Route, routeFilePath } from "../../lib/api-v1/registry";
import { buildOpenApiDocument } from "../../lib/api-v1/openapi";
import { restEndpointDocs } from "../../lib/developer-docs/rest";
import { REST_REQUEST_EXAMPLES, REST_RESPONSE_EXAMPLES, WEBHOOK_DATA_EXAMPLES } from "../../lib/developer-docs/rest-examples";
import { API_SUBSCRIBABLE_EVENTS, WEBHOOK_EVENTS } from "../../lib/webhook-events";
import { V1_WEBHOOK_PAYLOADS } from "../../lib/api-v1/webhook-payloads";
import { buildSitemap } from "../../app/sitemap";
import { buildLlmsTxt } from "../../lib/llms-txt";

const principal = (access: string) => ({
  tokenId: "t",
  tenantId: "tenant",
  tenantName: "Example Studio",
  userId: "user",
  email: "producer@example.com",
  role: "OWNER",
  access,
});

const liveTools = buildMcpTools(principal("read estimate"));
const liveNames = new Set(liveTools.map((tool) => tool.name));

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = path.join(dir, name);
    return statSync(full).isDirectory() ? walk(full) : [full];
  });
}

const DOC_FILES = [...walk("app/developers"), ...walk("lib/developer-docs")].filter((file) => /\.(tsx?|css)$/.test(file));
const DOC_SOURCE = DOC_FILES.map((file) => readFileSync(file, "utf8")).join("\n");
// The REST pages name snake_case response fields (start_date, get_...) that
// are not MCP tools, so the tool-name check reads only the other pages.
const isRestDoc = (file: string) => file.startsWith(path.join("app/developers/rest")) || /lib\/developer-docs\/rest/.test(file);
const MCP_DOC_SOURCE = DOC_FILES.filter((file) => !isRestDoc(file)).map((file) => readFileSync(file, "utf8")).join("\n");

test("every tool the docs describe exists in buildMcpTools, and every live tool is documented", () => {
  const documented = MCP_TOOL_DOCS.map((doc) => doc.name);
  assert.equal(new Set(documented).size, documented.length, "a tool is documented twice");
  for (const name of documented) assert.ok(liveNames.has(name), `the docs describe ${name}, which buildMcpTools does not offer`);
  for (const name of liveNames) assert.ok(documented.includes(name), `${name} is live but missing from the developer docs`);
});

test("every example argument is a property of the tool's input schema, and required ones are given", () => {
  for (const doc of MCP_TOOL_DOCS) {
    const tool = liveTools.find((candidate) => candidate.name === doc.name)!;
    const properties = Object.keys(tool.inputSchema.properties);
    for (const key of Object.keys(doc.exampleArgs)) {
      assert.ok(properties.includes(key), `${doc.name} example passes ${key}, which its schema does not have`);
    }
    for (const key of tool.inputSchema.required ?? []) {
      assert.ok(key in doc.exampleArgs, `${doc.name} example leaves out required ${key}`);
    }
  }
});

test("tool names quoted anywhere in the docs are real tools", () => {
  // Snake_case names in <code> or backticks that look like tools.
  const quoted = [...MCP_DOC_SOURCE.matchAll(/(?:`|<code>)([a-z]+(?:_[a-z]+)+)(?:`|<\/code>)/g)].map((match) => match[1]);
  assert.ok(quoted.includes("start_estimate"), "the pattern no longer finds tool names in the docs");
  const toolish = quoted.filter((name) => /^(get|list|start)_|_(status|brief|health|day|snapshot)$/.test(name));
  for (const name of toolish) assert.ok(liveNames.has(name), `the docs name ${name}, which is not a tool`);
});

test("the documented ChatGPT tools are the allowlist, and estimates are gated", () => {
  assert.ok([...CHATGPT_TOOL_NAMES].every((name) => liveNames.has(name)));
  const readOnly = new Set(buildMcpTools(principal("read")).map((tool) => tool.name));
  assert.ok(!readOnly.has("start_estimate") && !readOnly.has("get_estimate"));
  const estimates = MCP_TOOL_GROUPS.find((group) => group.id === "estimates")!;
  assert.deepEqual(estimates.tools.map((tool) => tool.name).sort(), ["get_estimate", "start_estimate"]);
});

test("webhook events on the docs page are exactly the events the code sends", () => {
  const page = readFileSync("app/developers/webhooks/page.tsx", "utf8");
  for (const event of WEBHOOK_EVENTS) assert.ok(page.includes(`"${event}"`), `${event} is missing from the webhooks page`);
  const named = [...page.matchAll(/event: "([a-z_]+)"/g)].map((match) => match[1]);
  for (const event of named) assert.ok((WEBHOOK_EVENTS as readonly string[]).includes(event), `the webhooks page documents ${event}, which is not an event`);
});

test("placeholder tokens use the real prefixes, and the docs hold no em dash", () => {
  assert.doesNotMatch(DOC_SOURCE, /\u2014/);
  for (const token of DOC_SOURCE.match(/\b(pe|peo|peor|pec|whsec)_[A-Za-z0-9_-]{20,}/g) ?? []) {
    assert.match(token, /^(pe_|peo_|peor_|pec_|whsec_)(example|EXAMPLE)/i, `${token} does not look like a placeholder`);
  }
});

test("every docs page is in the sitemap and /llms.txt, and has a route", () => {
  const sitemap = buildSitemap().map((entry) => new URL(entry.url).pathname);
  const llms = buildLlmsTxt();
  for (const page of DEVELOPER_DOC_PAGES) {
    const route = developerDocPath(page.slug);
    assert.ok(sitemap.includes(route), `${route} is missing from the sitemap`);
    assert.ok(llms.includes(route), `${route} is missing from /llms.txt`);
    const file = page.slug ? `app/developers/${page.slug}/page.tsx` : "app/developers/page.tsx";
    assert.ok(statSync(file).isFile(), `${file} is missing`);
  }
});

test("the discovery documents on the docs page are what production serves", async () => {
  const saved = process.env.NEXT_PUBLIC_APP_URL;
  process.env.NEXT_PUBLIC_APP_URL = "https://production-engine.com";
  try {
    const { authorizationServerMetadata, protectedResourceMetadata } = await import("../../lib/oauth/server");
    const { AUTHORIZATION_SERVER_METADATA, PROTECTED_RESOURCE_METADATA } = await import("../../lib/developer-docs/discovery");
    assert.deepEqual(AUTHORIZATION_SERVER_METADATA, authorizationServerMetadata());
    assert.deepEqual(PROTECTED_RESOURCE_METADATA, protectedResourceMetadata());
  } finally {
    if (saved === undefined) delete process.env.NEXT_PUBLIC_APP_URL;
    else process.env.NEXT_PUBLIC_APP_URL = saved;
  }
});

/* ------------------------------------------------------------------ */
/* REST API v1: the registry is the single source for routes and docs. */
/* These run whether or not API_V1_ENABLED is set.                     */
/* ------------------------------------------------------------------ */

test("every v1 registry route has a route file, a docs entry and an OpenAPI operation", () => {
  const documented = new Set(restEndpointDocs().map((doc) => doc.anchor));
  const openapi = buildOpenApiDocument("https://production-engine.com") as { paths: Record<string, Record<string, unknown>> };
  for (const route of V1_ROUTES) {
    const file = routeFilePath(route.path);
    assert.ok(statSync(file).isFile(), `${file} is missing for ${route.id}`);
    assert.match(readFileSync(file, "utf8"), new RegExp(`apiV1Route\\("${route.id}"`), `${file} does not serve ${route.id}`);
    assert.ok(documented.has(route.id), `${route.id} is not on /developers/rest/endpoints`);
    const key = route.path.replace(/^\/api\/v1/, "");
    assert.ok(openapi.paths[key]?.[route.method.toLowerCase()], `${route.method} ${key} is missing from openapi.json`);
  }
  assert.equal(
    Object.values(openapi.paths).reduce((sum, ops) => sum + Object.keys(ops).length, 0),
    V1_ROUTES.length,
    "openapi.json describes exactly the registry routes",
  );
});

test("every /api/v1 path quoted in the docs is a registry route", () => {
  const quoted = new Set(DOC_SOURCE.match(/\/api\/v1(?:\/[a-z0-9{}._-]+)+/g) ?? []);
  for (const raw of quoted) {
    const concrete = raw.replace(/\{id\}/g, "x");
    const served = ["GET", "POST", "PATCH", "DELETE"].some((method) => matchV1Route(method, concrete));
    assert.ok(served, `the docs quote ${raw}, which no v1 route serves`);
  }
});

test("every v1 route file is in the registry", () => {
  const files = walk("app/api/v1").filter((file) => file.endsWith("route.ts"));
  const registered = new Set(V1_ROUTES.map((route) => routeFilePath(route.path)));
  for (const file of files) assert.ok(registered.has(file), `${file} is not in lib/api-v1/registry.ts`);
});

test("every REST example response parses against its route's strict schema", () => {
  for (const route of V1_ROUTES) {
    if (!route.response) continue;
    const example = REST_RESPONSE_EXAMPLES[route.id as keyof typeof REST_RESPONSE_EXAMPLES];
    const parsed = route.response.safeParse(example);
    assert.ok(parsed.success, `the ${route.id} example does not match its schema: ${parsed.success ? "" : parsed.error.message}`);
  }
});

test("every REST example request body parses against its route's strict body schema", () => {
  const writes = V1_ROUTES.filter((route) => route.body);
  assert.ok(writes.length >= 8, "the registry lists the Phase B writes");
  for (const route of writes) {
    const example = REST_REQUEST_EXAMPLES[route.id];
    assert.ok(example, `${route.id} has no example request body`);
    const parsed = route.body!.safeParse(example);
    assert.ok(parsed.success, `the ${route.id} example body does not match its schema: ${parsed.success ? "" : parsed.error.message}`);
  }
});

test("the REST pages exist, and the sitemap and /llms.txt list them only while the API is on", () => {
  for (const page of REST_DOC_PAGES) {
    const file = `app/developers/${page.slug}/page.tsx`;
    assert.ok(statSync(file).isFile(), `${file} is missing`);
  }
  const saved = process.env.API_V1_ENABLED;
  try {
    for (const on of [false, true]) {
      if (on) process.env.API_V1_ENABLED = "1";
      else delete process.env.API_V1_ENABLED;
      const sitemap = buildSitemap().map((entry) => new URL(entry.url).pathname);
      const llms = buildLlmsTxt();
      assert.equal(publishedDocPages().length, DEVELOPER_DOC_PAGES.length + (on ? REST_DOC_PAGES.length : 0));
      for (const page of REST_DOC_PAGES) {
        const route = developerDocPath(page.slug);
        assert.equal(sitemap.includes(route), on, `${route} in the sitemap with the API ${on ? "on" : "off"}`);
        assert.equal(llms.includes(`${route}\n`) || llms.endsWith(route), on, `${route} in /llms.txt with the API ${on ? "on" : "off"}`);
      }
    }
  } finally {
    if (saved === undefined) delete process.env.API_V1_ENABLED;
    else process.env.API_V1_ENABLED = saved;
  }
});

test("every REST webhook event has a docs example that parses against its payload schema", () => {
  assert.deepEqual(Object.keys(WEBHOOK_DATA_EXAMPLES).sort(), [...API_SUBSCRIBABLE_EVENTS].sort());
  for (const event of API_SUBSCRIBABLE_EVENTS) {
    const parsed = V1_WEBHOOK_PAYLOADS[event].safeParse(WEBHOOK_DATA_EXAMPLES[event]);
    assert.ok(parsed.success, `${event} example: ${parsed.success ? "" : parsed.error.message}`);
  }
});
