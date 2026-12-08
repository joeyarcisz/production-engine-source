import test from "node:test";
import assert from "node:assert/strict";
import {
  deriveDeliverableAttention,
  isDeliverableOverdue,
  summarizeDeliverables,
  type DeliverableAttentionInput,
  type DeliverableReviewSummary,
} from "../../lib/deliverable-attention";

const now = new Date("2026-10-10T12:00:00Z");

function review(overrides: Partial<DeliverableReviewSummary> = {}): DeliverableReviewSummary {
  return {
    latestVersion: 1,
    latestDecision: "PENDING",
    latestUploadedAt: "2026-10-01T00:00:00Z",
    openNotes: 0,
    hasLiveLink: false,
    ...overrides,
  };
}

function input(overrides: Partial<DeliverableAttentionInput> = {}): DeliverableAttentionInput {
  return {
    status: "IN_PROGRESS",
    dueDate: null,
    review: review(),
    ...overrides,
  };
}

test("no review at all reads as idle, no cut uploaded", () => {
  const result = deriveDeliverableAttention(input({ review: null }), now);
  assert.equal(result.kind, "idle");
  assert.equal(result.headline, "No cut uploaded yet");
});

test("status DELIVERED reads as done", () => {
  const result = deriveDeliverableAttention(input({ status: "DELIVERED" }), now);
  assert.equal(result.kind, "done");
});

test("latest decision APPROVED reads as done regardless of status", () => {
  const result = deriveDeliverableAttention(
    input({ review: review({ latestDecision: "APPROVED" }) }),
    now,
  );
  assert.equal(result.kind, "done");
});

test("REVISION_REQUESTED with open notes reads as ours with a note count", () => {
  const result = deriveDeliverableAttention(
    input({ review: review({ latestDecision: "REVISION_REQUESTED", openNotes: 2 }) }),
    now,
  );
  assert.equal(result.kind, "ours");
  assert.match(result.headline, /2 notes to address/);
});

test("PENDING with one open note reads as ours, one open note on v1", () => {
  const result = deriveDeliverableAttention(
    input({ review: review({ latestDecision: "PENDING", openNotes: 1 }) }),
    now,
  );
  assert.equal(result.kind, "ours");
  assert.equal(result.headline, "1 open note on v1");
});

test("PENDING, no notes, no live link reads as ours, not shared yet", () => {
  const result = deriveDeliverableAttention(
    input({ review: review({ latestDecision: "PENDING", openNotes: 0, hasLiveLink: false }) }),
    now,
  );
  assert.equal(result.kind, "ours");
  assert.match(result.headline, /not shared yet/);
});

test("PENDING, no notes, live link reads as client, waiting on client: v3 sent", () => {
  const result = deriveDeliverableAttention(
    input({
      review: review({
        latestVersion: 3,
        latestDecision: "PENDING",
        openNotes: 0,
        hasLiveLink: true,
        latestUploadedAt: "2026-10-01T00:00:00Z",
      }),
    }),
    now,
  );
  assert.equal(result.kind, "client");
  assert.match(result.headline, /^Waiting on client: v3 sent/);
});

test("past due and not finished reads as overdue, preserving the underlying kind", () => {
  const result = deriveDeliverableAttention(
    input({ dueDate: "2026-10-01T00:00:00Z", review: review({ latestDecision: "PENDING", openNotes: 0, hasLiveLink: false }) }),
    now,
  );
  assert.equal(result.kind, "overdue");
  assert.equal(result.underlying, "ours");
  assert.match(result.headline, /^Overdue\. /);
});

test("past due but APPROVED is not overdue", () => {
  const result = deriveDeliverableAttention(
    input({ dueDate: "2026-10-01T00:00:00Z", review: review({ latestDecision: "APPROVED" }) }),
    now,
  );
  assert.notEqual(result.kind, "overdue");
});

test("isDeliverableOverdue is false with no due date or a finished status", () => {
  assert.equal(isDeliverableOverdue(null, "IN_PROGRESS", now), false);
  assert.equal(isDeliverableOverdue("2026-10-01T00:00:00Z", "APPROVED", now), false);
  assert.equal(isDeliverableOverdue("2026-10-01T00:00:00Z", "IN_PROGRESS", now), true);
});

test("summarizeDeliverables counts overdue, ours and client and picks the nearest future due date", () => {
  const items: DeliverableAttentionInput[] = [
    // overdue, ours underlying
    input({ dueDate: "2026-10-01T00:00:00Z", review: review({ latestDecision: "PENDING", openNotes: 1 }) }),
    // client, due in the future, earliest
    input({
      dueDate: "2026-10-15T00:00:00Z",
      review: review({ latestVersion: 2, latestDecision: "PENDING", openNotes: 0, hasLiveLink: true }),
    }),
    // client, due later
    input({
      dueDate: "2026-11-01T00:00:00Z",
      review: review({ latestVersion: 2, latestDecision: "PENDING", openNotes: 0, hasLiveLink: true }),
    }),
    // finished, due date should be ignored even though it is in the future
    input({ dueDate: "2026-10-12T00:00:00Z", status: "DELIVERED", review: review({ latestDecision: "APPROVED" }) }),
    // idle, no due date
    input({ dueDate: null, review: null }),
  ];

  const summary = summarizeDeliverables(items, now);
  assert.equal(summary.overdue, 1);
  assert.equal(summary.ours, 1);
  assert.equal(summary.client, 2);
  assert.equal(summary.nextDue, "2026-10-15T00:00:00Z");
});

// The client portal opens the same review room, so a cut on a deliverable
// shared to the portal is out with the client even with no review link.
test("a cut on a portal-shared deliverable with no live link waits on the client", () => {
  const result = deriveDeliverableAttention(
    input({ review: review({ latestVersion: 2, hasLiveLink: false, inPortal: true }) }),
    now,
  );
  assert.equal(result.kind, "client");
  assert.match(result.headline, /^Waiting on client: v2 sent/);
});

test("a hand-set REVISION status with no cut reads as ours, changes requested", () => {
  const result = deriveDeliverableAttention(
    input({ status: "REVISION", review: review({ latestVersion: null, latestDecision: null }) }),
    now,
  );
  assert.equal(result.kind, "ours");
  assert.equal(result.headline, "Changes requested");
});

test("a REVISION status outranks an older approval on the cut", () => {
  const result = deriveDeliverableAttention(
    input({ status: "REVISION", review: review({ latestDecision: "APPROVED" }) }),
    now,
  );
  assert.equal(result.kind, "ours");
});

test("IN_REVIEW with no cut is idle, not waiting on the client", () => {
  const result = deriveDeliverableAttention(
    input({ status: "IN_REVIEW", review: review({ latestVersion: null, latestDecision: null }) }),
    now,
  );
  assert.equal(result.kind, "idle");
  assert.equal(result.headline, "No cut uploaded yet");
});

test("an APPROVED status with no review reads as done", () => {
  const result = deriveDeliverableAttention(input({ status: "APPROVED", review: null }), now);
  assert.equal(result.kind, "done");
});
