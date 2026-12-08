import assert from "node:assert/strict";
import test from "node:test";
import { sanitizeAnalyticsEvent } from "../../lib/analytics-content-policy";
import { postCapture } from "../../lib/analytics-capture";
import { productAnalyticsConfig } from "../../lib/analytics-client-config";

const MARKER = "SYNTHETIC_GOOGLE_CONTENT_627";
const TENANT = "cm00000000000000000000001";
const USER = "cm00000000000000000000002";
const content = {
  input: MARKER, output: { text: MARKER }, error: MARKER,
  email: `${MARKER}@example.test`, tenant_name: MARKER,
  $current_url: `https://production-engine.com/app/${MARKER}?q=${MARKER}`,
  $set: { name: MARKER }, $groups: { tenant: MARKER },
  latencyMs: 12, tokensIn: 4, tokensOut: Infinity, unknownNumber: 123, stepCount: 2, estimateCount: 3,
  tenant_id: TENANT,
};

test("server transport drops content, unknown events and forged grouping, preserving counts and native IDs", () => {
  const previous = { fetch: globalThis.fetch, env: process.env.VERCEL_ENV, key: process.env.POSTHOG_KEY };
  const sent: string[] = [];
  process.env.VERCEL_ENV = "production";
  process.env.POSTHOG_KEY = "synthetic-key";
  globalThis.fetch = (async (_url, init) => { sent.push(String(init?.body)); return new Response(null); }) as typeof fetch;
  try {
    postCapture("assistant_run_completed", USER, content);
    postCapture(MARKER, USER, content);
    postCapture("llm_generation", `${MARKER}@example.test`, content);
    assert.equal(sent.length, 2);
    assert.ok(sent.every((body) => !body.includes(MARKER)));
    const payload = JSON.parse(sent[0]);
    assert.equal(payload.distinct_id, USER);
    assert.equal(payload.properties.latencyMs, 12);
    assert.equal(payload.properties.tokensIn, 4);
    assert.equal(payload.properties.stepCount, 2);
    assert.equal(payload.properties.estimateCount, 3);
    assert.equal(payload.properties.tokensOut, undefined);
    assert.equal(payload.properties.unknownNumber, undefined);
    assert.deepEqual(payload.properties.$groups, { tenant: TENANT });
    assert.notEqual(JSON.parse(sent[1]).distinct_id, `${MARKER}@example.test`);
  } finally {
    globalThis.fetch = previous.fetch;
    if (previous.env === undefined) delete process.env.VERCEL_ENV; else process.env.VERCEL_ENV = previous.env;
    if (previous.key === undefined) delete process.env.POSTHOG_KEY; else process.env.POSTHOG_KEY = previous.key;
  }
});

test("final SDK boundary removes automatic URL, super properties and top-level profile content", () => {
  const before = productAnalyticsConfig().before_send;
  assert.equal(typeof before, "function");
  if (typeof before !== "function") return;
  const payload = before({ uuid: "00000000-0000-4000-8000-000000000000", event: "$pageview", properties: {
    ...content, distinct_id: USER, $device_id: MARKER, $initial_referrer: MARKER,
  }, $set: { name: MARKER }, $set_once: { email: MARKER } });
  assert.ok(payload);
  assert.doesNotMatch(JSON.stringify(payload), new RegExp(MARKER));
  assert.equal(payload.properties.latencyMs, 12);
  assert.equal(payload.properties.distinct_id, USER);
  assert.equal(payload.properties.page_bucket, "app");
  assert.equal(before({ uuid: "x", event: "$snapshot", properties: content }), null);
  assert.equal(before({ uuid: "x", event: MARKER, properties: content }), null);
  assert.equal(before({ uuid: MARKER, event: "$pageview", properties: content }), null);
  assert.equal(before({ event: "$pageview" } as Parameters<typeof before>[0]), null);
  const withoutProperties = before({ uuid: "00000000-0000-4000-8000-000000000000", event: "$pageview" } as Parameters<typeof before>[0]);
  assert.ok(withoutProperties);
  assert.equal(withoutProperties.properties?.distinct_id, "anonymous");
});

test("real SDK transport applies final policy after automatic and registered properties", async () => {
  // Isolate SDK timers and globals. Only the network transport is replaced.
  const { execFileSync } = await import("node:child_process");
  const result = execFileSync(process.execPath, ["--import", "tsx", "-e", `
    const { PostHog } = require('posthog-js');
    const { productAnalyticsConfig } = require('./lib/analytics-client-config.ts');
    const sent = [];
    const sdk = new PostHog();
    sdk._send_request = (request) => sent.push(request.data);
    process.env.NEXT_PUBLIC_POSTHOG_KEY = 'synthetic-key';
    sdk.init('synthetic-key', { ...productAnalyticsConfig(), persistence: 'memory',
      request_batching: false, capture_pageview: false, capture_pageleave: false,
      opt_out_useragent_filter: true });
    sdk.register({ tenant_id: '${TENANT}', email: '${MARKER}', nested: { output: '${MARKER}' },
      $current_url: 'https://production-engine.com/app/${MARKER}?q=${MARKER}' });
    sdk.identify('${USER}', { name: '${MARKER}', email: '${MARKER}' });
    sdk.capture('assistant_run_completed', { latencyMs: 19, output: '${MARKER}', errors: ['${MARKER}'] },
      { $set: { importedContact: '${MARKER}' }, $set_once: { title: '${MARKER}' } });
    sdk.capture('${MARKER}', { text: '${MARKER}' });
    sdk.capture('$pageview');
    console.log(JSON.stringify(sent));
    process.exit(0);
  `], { cwd: process.cwd(), encoding: "utf8", timeout: 10_000 });
  assert.ok(!result.includes(MARKER));
  const sent = JSON.parse(result);
  const usage = sent.find((event: { event: string }) => event.event === "assistant_run_completed");
  assert.ok(usage, "SDK must actually reach the intercepted transport");
  assert.equal(usage.properties.latencyMs, 19);
  assert.equal(usage.properties.distinct_id, USER);
  assert.deepEqual(usage.properties.$groups, { tenant: TENANT });
  assert.equal(usage.$set, undefined);
  assert.equal(usage.$set_once, undefined);
  assert.equal(sent.find((event: { event: string }) => event.event === "$pageview").properties.page_bucket, "app");
});


test("verified lifecycle events and numeric step/estimate counts survive the policy", () => {
  for (const event of ["email_sent", "email_delivered", "email_delivery_delayed", "email_bounced", "email_complained", "email_opened", "email_clicked"]) {
    const result = sanitizeAnalyticsEvent(event, { stepCount: 2, estimateCount: 3, email: MARKER });
    assert.deepEqual(result, { event, properties: { stepCount: 2, estimateCount: 3 } });
  }
});

test("page buckets reject nested objects and arrays even with an allowed string conversion", () => {
  for (const page_bucket of [{ toString: () => "app", output: MARKER }, ["app"], { value: "app", output: MARKER }]) {
    const result = sanitizeAnalyticsEvent("$pageview", { page_bucket });
    assert.equal(result?.properties.page_bucket, "other");
    assert.ok(!JSON.stringify(result).includes(MARKER));
  }
  assert.equal(sanitizeAnalyticsEvent("$pageview", { page_bucket: "app" })?.properties.page_bucket, "app");
});

test("a signup form result keeps its outcome and the rejected field name, and nothing typed", () => {
  const result = sanitizeAnalyticsEvent("signup_form_result", {
    outcome: "rejected", status: 400, field: "homeMarket", founding: true, email: MARKER,
  });
  assert.deepEqual(result, {
    event: "signup_form_result",
    properties: { status: 400, outcome: "rejected", field: "homeMarket" },
  });
  // A value outside the fixed lists is dropped, never passed through.
  const forged = sanitizeAnalyticsEvent("signup_form_result", { outcome: MARKER, field: MARKER, status: 400 });
  assert.deepEqual(forged?.properties, { status: 400 });
  // The field name is only kept on the signup result, not on any other event.
  assert.equal(sanitizeAnalyticsEvent("growth_cta_click", { field: "email" })?.properties.field, undefined);
});

test("the analytics field list matches every field the signup policy can reject", async () => {
  const { readFileSync } = await import("node:fs");
  const { SIGNUP_FORM_FIELDS } = await import("../../lib/analytics-content-policy");
  const policy = readFileSync("lib/signup/policy.ts", "utf8");
  const union = policy.match(/type SignupValidationError =([\s\S]*?)\n\n/)?.[1] ?? "";
  const fields = [...union.matchAll(/field: "([A-Za-z]+)"/g)].map((match) => match[1]).sort();
  assert.ok(fields.length > 0, "SignupValidationError must list its fields");
  assert.deepEqual([...SIGNUP_FORM_FIELDS].sort(), fields);
});
