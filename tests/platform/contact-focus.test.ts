import assert from "node:assert/strict";
import test from "node:test";
import {
  contactFocusMembershipIncluded,
  selectContactFocus,
  syncFreshness,
} from "../../lib/contact-focus";

test("Focus includes only explicit members and ranks due follow-ups first", () => {
  const now = new Date("2026-07-10T20:00:00.000Z");
  const selected = selectContactFocus(
    [
      {
        id: "priority",
        isFocusMember: true,
        preferredTier: "top",
        followUp: null,
        imessage: null,
      },
      {
        id: "due",
        isFocusMember: true,
        preferredTier: "standard",
        followUp: {
          id: "f1",
          title: "Call",
          dueAt: new Date("2026-07-10T19:00:00.000Z"),
          snoozeUntil: null,
        },
        imessage: null,
      },
      {
        id: "excluded",
        isFocusMember: false,
        preferredTier: "top",
        followUp: null,
        imessage: null,
      },
    ],
    now,
  );
  assert.deepEqual(
    selected.map(({ id, attentionState }) => ({ id, attentionState })),
    [
      { id: "due", attentionState: "follow_up_due" },
      { id: "priority", attentionState: "priority" },
    ],
  );
});

test("Focus distinguishes needs-reply, handled, and waiting states", () => {
  const base = {
    isFocusMember: true,
    preferredTier: "standard" as const,
    followUp: null,
  };
  const at = (value: string) => new Date(value);
  const rows = selectContactFocus([
    {
      ...base,
      id: "needs-reply",
      imessage: {
        lastTouchAt: at("2026-07-10T20:00:00Z"),
        lastInboundAt: at("2026-07-10T20:00:00Z"),
        lastOutboundAt: at("2026-07-10T19:00:00Z"),
        handledThroughAt: null,
      },
    },
    {
      ...base,
      id: "handled",
      imessage: {
        lastTouchAt: at("2026-07-10T20:00:00Z"),
        lastInboundAt: at("2026-07-10T20:00:00Z"),
        lastOutboundAt: at("2026-07-10T19:00:00Z"),
        handledThroughAt: at("2026-07-10T20:00:00Z"),
      },
    },
    {
      ...base,
      id: "waiting",
      imessage: {
        lastTouchAt: at("2026-07-10T21:00:00Z"),
        lastInboundAt: at("2026-07-10T20:00:00Z"),
        lastOutboundAt: at("2026-07-10T21:00:00Z"),
        handledThroughAt: null,
      },
    },
  ]);
  assert.deepEqual(
    Object.fromEntries(rows.map((row) => [row.id, row.attentionState])),
    {
      "needs-reply": "needs_reply",
      waiting: "waiting_on_them",
      handled: "handled",
    },
  );
});

test("membership and sync freshness match donor semantics", () => {
  assert.equal(contactFocusMembershipIncluded({ included: true }), true);
  assert.equal(contactFocusMembershipIncluded({ included: false }), false);
  const now = new Date("2026-07-10T20:00:00Z");
  assert.equal(syncFreshness(null, now), "unavailable");
  assert.equal(syncFreshness(new Date("2026-07-10T19:56:00Z"), now), "live");
  assert.equal(syncFreshness(new Date("2026-07-10T19:54:00Z"), now), "stale");
});
