/**
 * Live 2026-09-23: Email from Production Engine left the builder holding a
 * stale version (the send writes the estimate), so the next Save reported
 * somebody else's edit. The email invited a reply with no reply-to, a failed
 * save still sent the older version, a producer read "Forbidden", and the
 * button stayed disabled after one send.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const route = readFileSync("app/api/estimates/[id]/send/route.ts", "utf8");
const src = readFileSync("app/app/estimates/EstimateBuilder.tsx", "utf8");
const handler = src.slice(
  src.indexOf("async function handleSendToClient()"),
  src.indexOf("async function markSentIfDraft("),
);

test("the send returns the estimate's new version and the builder keeps it", () => {
  assert.match(route, /updatedAt: written\?\.updatedAt\.toISOString\(\) \?\? null/);
  assert.match(handler, /if \(data\.updatedAt\) rememberVersion\(data\.updatedAt\)/);
});

test("client replies reach the workspace reply-to address", () => {
  assert.match(route, /replyToEmail: true/);
  assert.match(route, /replyTo: mailConfig\.replyToEmail/);
});

test("a failed save stops the send", () => {
  assert.doesNotMatch(handler, /savedId \|\| estimateId/);
  assert.match(handler, /if \(!savedId\) return;/);
});

test("a producer is told why, and the button can send again", () => {
  assert.match(handler, /res\.status === 403\s*\?\s*CLIENT_SEND_ADMIN_ONLY/);
  assert.doesNotMatch(src, /sendSuccess !== null \|\|/);
  assert.match(src, /"Sent · Send Again"/);
});
