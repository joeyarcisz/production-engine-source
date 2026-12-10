import test from "node:test";
import assert from "node:assert/strict";
import {
  describeReviewLinkAccess,
  formatTimecode,
  frameAt,
  hashReviewPassphrase,
  notesToCarryForward,
  parseAnnotation,
  parseReviewNoteInput,
  reviewLinkState,
  reviewPassphraseProof,
  verifyReviewPassphrase,
} from "../../lib/review-space";

test("timecode counts frames at the declared rate", () => {
  assert.equal(formatTimecode(0, 24), "00:00:00:00");
  assert.equal(formatTimecode(1000, 24), "00:00:01:00");
  assert.equal(formatTimecode(1500, 24), "00:00:01:12");
  assert.equal(formatTimecode(3_661_000, 25), "01:01:01:00");
  // 29.97 is displayed non-drop at 30: frame 30 is the first frame of second one.
  assert.equal(frameAt(1001, 29.97), 30);
  assert.equal(formatTimecode(1001, 29.97), "00:00:01:00");
});

test("a note needs text, a time inside the version, and a range that runs forward", () => {
  const opts = { durationMs: 10_000, allowInternal: true };
  assert.equal(parseReviewNoteInput({ body: "  " }, opts).ok, false);
  assert.equal(parseReviewNoteInput({ body: "x", timeMs: 12_000 }, opts).ok, false);
  assert.equal(parseReviewNoteInput({ body: "x", timeMs: 10_500 }, opts).ok, true, "one second of slack");
  assert.equal(parseReviewNoteInput({ body: "x", timeMs: 5000, endTimeMs: 4000 }, opts).ok, false);
  assert.equal(parseReviewNoteInput({ body: "x", timeMs: 1.5 }, opts).ok, false);
  const ranged = parseReviewNoteInput({ body: " cut here ", timeMs: 1000, endTimeMs: 2000 }, opts);
  assert.deepEqual(ranged.ok && [ranged.note.body, ranged.note.timeMs, ranged.note.endTimeMs], ["cut here", 1000, 2000]);
});

test("a client cannot mark a note internal, and a reply is text only", () => {
  const client = parseReviewNoteInput({ body: "x", internal: true }, { durationMs: null, allowInternal: false });
  assert.equal(client.ok && client.note.internal, false);
  const team = parseReviewNoteInput({ body: "x", internal: true }, { durationMs: null, allowInternal: true });
  assert.equal(team.ok && team.note.internal, true);
  const reply = parseReviewNoteInput({ body: "x", parentId: "n1", timeMs: 500 }, { durationMs: null, allowInternal: true });
  assert.equal(reply.ok && reply.note.timeMs, null, "a reply inherits its parent's place");
  const drawn = { body: "x", parentId: "n1", timeMs: 1, annotation: [{ tool: "line", color: "#e5484d", points: [[0, 0], [1, 1]] }] };
  assert.equal(parseReviewNoteInput(drawn, { durationMs: null, allowInternal: true }).ok, false);
});

test("a drawing is only what the player can draw, inside the frame, on a frame", () => {
  const line = { tool: "line", color: "#e5484d", points: [[0.1, 0.1], [0.9, 0.9]] };
  assert.equal(parseAnnotation([line])?.length, 1);
  assert.equal(parseAnnotation([{ ...line, points: [[0.1, 0.1], [1.2, 0.9]] }]), null, "outside the frame");
  assert.equal(parseAnnotation([{ ...line, tool: "circle" }]), null);
  assert.equal(parseAnnotation([{ ...line, color: "red" }]), null);
  assert.equal(parseAnnotation([{ ...line, points: [[0, 0], [0.5, 0.5], [1, 1]] }]), null, "a line has two points");
  assert.equal(parseAnnotation([{ ...line, tool: "pen", points: [[0, 0], [0.5, 0.5], [1, 1]] }])?.length, 1);
  assert.equal(parseAnnotation([]), null);
  const noFrame = parseReviewNoteInput({ body: "x", annotation: [line] }, { durationMs: null, allowInternal: true });
  assert.equal(noFrame.ok, false);
});

test("a link is a draft until it is published, and revoked beats everything", () => {
  const now = new Date("2026-09-18T12:00:00Z");
  const past = new Date("2026-09-01T00:00:00Z");
  const future = new Date("2026-10-01T00:00:00Z");
  assert.equal(reviewLinkState({ publishedAt: null, expiresAt: null, revokedAt: null }, now), "draft");
  assert.equal(reviewLinkState({ publishedAt: past, expiresAt: null, revokedAt: null }, now), "live");
  assert.equal(reviewLinkState({ publishedAt: past, expiresAt: future, revokedAt: null }, now), "live");
  assert.equal(reviewLinkState({ publishedAt: past, expiresAt: past, revokedAt: null }, now), "expired");
  assert.equal(reviewLinkState({ publishedAt: past, expiresAt: future, revokedAt: past }, now), "revoked");
});

test("the access sentence says exactly what the link allows", () => {
  assert.equal(
    describeReviewLinkAccess({ allowComments: false, allowDownload: false, hasPassphrase: false, expiresAt: null }),
    "Anyone with the link can watch every version.",
  );
  assert.equal(
    describeReviewLinkAccess({ allowComments: true, allowDownload: true, hasPassphrase: true, expiresAt: new Date("2026-10-01T00:00:00Z") }),
    "Anyone with the link and the passphrase can watch every version, leave notes and approve or request changes and download the file until 2026-10-01.",
  );
});

test("a passphrase verifies, and its proof dies when the passphrase changes", async () => {
  const stored = hashReviewPassphrase("open sesame");
  assert.equal(await verifyReviewPassphrase("open sesame", stored), true);
  assert.equal(await verifyReviewPassphrase("open sesam", stored), false);
  assert.equal(await verifyReviewPassphrase("x", "garbage"), false);
  const proof = reviewPassphraseProof("tok", stored);
  assert.notEqual(proof, reviewPassphraseProof("tok", hashReviewPassphrase("open sesame")), "new salt, new proof");
  assert.notEqual(proof, reviewPassphraseProof("other", stored));
});

test("a new version inherits only open top-level notes, clamped, without drawings", () => {
  const base = { annotation: null, authorKind: "CLIENT" as const, authorName: "Dana", internal: false };
  const carried = notesToCarryForward(
    [
      { ...base, id: "a", parentId: null, resolvedAt: null, timeMs: 9000, endTimeMs: 12_000, body: "open" },
      { ...base, id: "b", parentId: null, resolvedAt: new Date(), timeMs: 100, endTimeMs: null, body: "done" },
      { ...base, id: "c", parentId: "a", resolvedAt: null, timeMs: null, endTimeMs: null, body: "reply" },
      { ...base, id: "d", parentId: null, resolvedAt: null, timeMs: null, endTimeMs: null, body: "general", annotation: [1] },
    ],
    10_000,
  );
  assert.deepEqual(carried.map((n) => n.carriedFromNoteId), ["a", "d"]);
  assert.deepEqual([carried[0].timeMs, carried[0].endTimeMs], [9000, 10_000]);
  assert.equal("annotation" in carried[1], false);
});
