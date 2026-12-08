import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import {
  isAllowedOpenAiCompatibleBaseUrl,
  proxyPageAgentRequest,
} from "../../lib/page-agent-llm-proxy";
import { requirePlatformOwnerOrApi404WithDependencies } from "../../lib/platform/guard";

const read = (path: string) => readFileSync(path, "utf8");

test("Page Agent proxy preserves the donor route gates", () => {
  const route = read("app/api/admin/page-agent/llm/v1/chat/completions/route.ts");
  assert.match(route, /export const runtime = "nodejs"/);
  assert.match(route, /export const dynamic = "force-dynamic"/);
  assert.match(route, /requirePlatformOwnerOrApi404\(\)/);
  assert.match(route, /PAGE_AGENT_ENABLED !== "1"/);
  assert.match(route, /Page Agent is disabled/);
  assert.match(route, /Page Agent LLM proxy is not configured/);
  assert.match(route, /Page Agent LLM base URL is not allowed/);
  assert.match(route, /Invalid JSON body/);
});

test("Page Agent upstream allowlist accepts HTTPS and loopback HTTP only", () => {
  assert.equal(isAllowedOpenAiCompatibleBaseUrl("https://llm.example.test/v1"), true);
  assert.equal(isAllowedOpenAiCompatibleBaseUrl("http://localhost:11434/v1"), true);
  assert.equal(isAllowedOpenAiCompatibleBaseUrl("http://127.0.0.1:11434/v1"), true);
  assert.equal(isAllowedOpenAiCompatibleBaseUrl("http://[::1]:11434/v1"), true);
  assert.equal(isAllowedOpenAiCompatibleBaseUrl("http://llm.example.test/v1"), false);
  assert.equal(isAllowedOpenAiCompatibleBaseUrl("file:///tmp/model"), false);
  assert.equal(isAllowedOpenAiCompatibleBaseUrl("not a url"), false);
});

test("Page Agent proxy forces model, non-streaming, and provider compatibility", async () => {
  let capturedUrl = "";
  let capturedInit: RequestInit | undefined;
  const upstreamBytes = new TextEncoder().encode('{"id":"response-1"}');

  const response = await proxyPageAgentRequest({
    body: { model: "browser-model", stream: true, verbosity: "low", messages: [] },
    model: "server-model",
    baseURL: "https://llm.example.test/v1/",
    apiKey: "test-key",
    fetcher: async (input, init) => {
      capturedUrl = String(input);
      capturedInit = init;
      return new Response(upstreamBytes, {
        status: 202,
        statusText: "Accepted",
        headers: { "content-type": "application/x-ndjson" },
      });
    },
  });

  assert.equal(capturedUrl, "https://llm.example.test/v1/chat/completions");
  assert.equal(capturedInit?.method, "POST");
  assert.equal(capturedInit?.cache, "no-store");
  assert.equal(capturedInit?.redirect, "error");
  assert.deepEqual(capturedInit?.headers, {
    "content-type": "application/json",
    authorization: "Bearer test-key",
  });
  assert.deepEqual(JSON.parse(String(capturedInit?.body)), {
    model: "server-model",
    stream: false,
    verbosity: "medium",
    messages: [],
  });
  assert.equal(response.status, 202);
  assert.equal(response.statusText, "Accepted");
  assert.equal(response.headers.get("content-type"), "application/x-ndjson");
  assert.equal(response.headers.get("cache-control"), "no-store");
  assert.deepEqual(new Uint8Array(await response.arrayBuffer()), upstreamBytes);
});

test("platform API owner guard hides the surface from unauthorized callers", async () => {
  const denied = await requirePlatformOwnerOrApi404WithDependencies({
    loadSession: async () => null,
    loadCurrentContext: async () => ({ tenantId: "unused" }),
    ownerCheck: () => true,
  });
  assert.equal(typeof denied, "object");
  if (typeof denied === "string") assert.fail("expected hidden API denial");
  assert.equal(denied.status, 404);
  assert.deepEqual(await denied.json(), { error: "Not found" });

  const allowed = await requirePlatformOwnerOrApi404WithDependencies({
    loadSession: async () => ({ uid: "owner" } as never),
    loadCurrentContext: async () => ({ tenantId: "tenant_1" }),
    ownerCheck: (userId) => userId === "owner",
  });
  assert.equal(allowed, "owner");
});
