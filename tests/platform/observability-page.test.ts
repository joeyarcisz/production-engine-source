import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const source = readFileSync("app/app/observability/page.tsx", "utf8");

test("observability retains the donor operating sections", () => {
  for (const label of [
    "What needs action now",
    "Drafts are the queue",
    "Assistant cost and reliability",
    "Traffic without attribution is wasted",
    "PostHog issue ownership",
    "Capture status",
  ]) {
    assert.match(source, new RegExp(label));
  }
});

test("observability is platform-owner gated and tenant scoped", () => {
  assert.match(source, /await requirePlatformOwner\(\)/);
  assert.match(source, /return withTenant\(page\.ctx/);
});

test("observability uses cents and target project names", () => {
  assert.match(source, /totalCents: true/);
  assert.match(source, /formatCurrency\(estimate\.totalCents\)/);
  assert.match(source, /project: \{ select: \{ name: true \} \}/);
  assert.doesNotMatch(source, /399034|TOP_ERROR_ISSUE_ID/);
});
