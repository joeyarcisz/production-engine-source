import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import {
  clientReplyLabel,
  clientReplyTone,
  hasUnreadClientReply,
} from "@/lib/estimate-status";

/**
 * A client reply looked exactly like silence.
 *
 * lib/estimate-response.ts writes `clientRespondedAt` and
 * `responseAcknowledged: false` on all three client actions, but it only moves
 * `status` on `approve` and `revise`. The `comment` branch deliberately leaves
 * the status alone, because a question is not a decision, and every surface
 * that listed estimates rendered the status and nothing else. A client who
 * asked "can we add a second camera day?" produced a row reading "Sent",
 * identical to one nobody had opened.
 *
 * The only place in the product that read `responseAcknowledged` was the banner
 * inside EstimateBuilder, so the reply was reachable only by opening that one
 * estimate. `/api/app/estimates/[id]/acknowledge-response` had been built and
 * wired to a "Mark as Read" button that nothing told you to go press.
 *
 * The banner also called every reply "Client Requested Changes" whenever the
 * status was not ACCEPTED, which is what a plain comment landed on.
 */

const LIST = readFileSync("app/app/estimates/EstimateList.tsx", "utf8");
const BUILDER = readFileSync("app/app/estimates/EstimateBuilder.tsx", "utf8");
const INTEL = readFileSync("lib/opportunity-intelligence.ts", "utf8");
const RESPONSE = readFileSync("lib/estimate-response.ts", "utf8");

test("a comment really does leave the status where it was", () => {
  // The premise of the whole change. If this ever stops being true, the
  // status pill would carry the signal on its own and the marker below is
  // redundant rather than load-bearing.
  // Anchored on the branch itself. The plain substring also matches the
  // shared `revise || comment` message guard far above it, which would widen
  // the slice to include the approve branch and its status write.
  const comment = RESPONSE.slice(
    RESPONSE.indexOf('if (input.action === "comment") {'),
    RESPONSE.indexOf('if (input.action === "revise") {'),
  );
  assert.ok(comment.length > 0, "the comment branch moved");
  // The estimate write only, not the branch's return value: the API result
  // reports "COMMENTED", which is a response shape and not a stored status.
  const write = comment.slice(
    comment.indexOf("tx.estimate.update("),
    comment.indexOf("tx.estimateSnapshot.create("),
  );
  assert.match(write, /clientRespondedAt: now/);
  assert.match(write, /responseAcknowledged: false/);
  assert.doesNotMatch(write, /status: /);
});

test("an unread reply is the pair, not the status", () => {
  assert.equal(
    hasUnreadClientReply({
      clientRespondedAt: "2026-08-01T00:00:00.000Z",
      responseAcknowledged: false,
    }),
    true,
  );
  // Read.
  assert.equal(
    hasUnreadClientReply({
      clientRespondedAt: "2026-08-01T00:00:00.000Z",
      responseAcknowledged: true,
    }),
    false,
  );
  // Never answered. `responseAcknowledged` defaults false in the schema, so
  // the timestamp is the half that says an answer exists at all.
  assert.equal(
    hasUnreadClientReply({ clientRespondedAt: null, responseAcknowledged: false }),
    false,
  );
});

test("a comment is not a change request", () => {
  // The defect in the banner: everything that was not ACCEPTED read as
  // "Client Requested Changes", and a comment keeps the SENT status.
  assert.equal(clientReplyLabel("SENT"), "Client replied");
  assert.equal(clientReplyLabel("DRAFT"), "Client replied");
  assert.equal(clientReplyLabel("REVISION_REQUESTED"), "Client requested changes");
  assert.equal(clientReplyLabel("ACCEPTED"), "Client approved");
  assert.equal(clientReplyLabel("DECLINED"), "Client declined");
  // APPROVED is PE history for the same outcome (lib/estimate-status.ts).
  assert.equal(clientReplyLabel("APPROVED"), "Client approved");
});

test("tone follows the news, not the alarm", () => {
  assert.equal(clientReplyTone("ACCEPTED"), "positive");
  assert.equal(clientReplyTone("APPROVED"), "positive");
  assert.equal(clientReplyTone("REVISION_REQUESTED"), "attention");
  assert.equal(clientReplyTone("DECLINED"), "attention");
  // A question is information, not a problem.
  assert.equal(clientReplyTone("SENT"), "neutral");
});

test("the estimate list marks and filters the unread replies", () => {
  assert.match(LIST, /clientRespondedAt: string \| null;/);
  assert.match(LIST, /responseAcknowledged: boolean;/);
  assert.match(LIST, /const REPLIED = "Replied";/);
  // The pill filters on the pair, not on a status.
  assert.match(LIST, /estimates\.filter\(hasUnreadClientReply\)/);
  // And every row says so where the producer is already reading.
  assert.match(LIST, /hasUnreadClientReply\(est\) &&/);
  assert.match(LIST, /clientReplyLabel\(est\.status\)/);
});

test("the Replied count is a real count, not a status bucket", () => {
  // statusCounts is keyed by status; REPLIED is a different axis and has to be
  // computed rather than read out of that map, or the pill shows 0 forever.
  assert.match(
    LIST,
    /statusCounts\[REPLIED\] = estimates\.filter\(hasUnreadClientReply\)\.length;/,
  );
});

test("the builder banner names the reply through the shared helper", () => {
  assert.match(BUILDER, /\{clientReplyLabel\(status\)\}/);
  // The old two-way ternary, not the words: the docstring beside the banner
  // quotes the string it used to print.
  assert.doesNotMatch(BUILDER, /status === "ACCEPTED" \? "Client Approved"/);
  // Still gated on the same pair, so acknowledging still clears it.
  assert.match(BUILDER, /clientRespondedAt && !responseAcknowledged &&/);
  assert.match(BUILDER, /acknowledge-response/);
});

test("the pipeline card stops reporting Sent on an answered proposal", () => {
  assert.match(INTEL, /responseAcknowledged\?: boolean;/);
  assert.match(INTEL, /latestEstimate\?\.clientRespondedAt != null &&/);
  assert.match(INTEL, /latestEstimate\.responseAcknowledged === false/);
  assert.match(INTEL, /label: clientReplyLabel\(latestEstimate\.status\)/);
});

test("the recommended move reads the status, not the label it prints", () => {
  // proposalStatus.label === "Revision requested" was a string compare against
  // display copy: rephrasing the label silently deleted the recommendation.
  assert.doesNotMatch(INTEL, /proposalStatus\.label === "Revision requested"/);
  assert.match(INTEL, /latestEstimate\?\.status === "REVISION_REQUESTED"/);
  // Reading the answer outranks whatever the status would have suggested.
  assert.match(INTEL, /: unreadReply\s*\n\s*\? "Read what the client sent back/);
});
