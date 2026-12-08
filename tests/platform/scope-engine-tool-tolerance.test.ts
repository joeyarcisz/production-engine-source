/**
 * Scope-engine tool input tolerance.
 *
 * A scope packet arrives as ONE tool-input object, so Zod validates it whole:
 * a single out-of-vocabulary token makes the AI SDK emit `tool-input-error`,
 * the part never reaches `input-available`, and a finished multi-minute run is
 * thrown away with nothing saved. The model reaches for "paid_social" for a
 * paid social cutdown, which the platform enum did not carry.
 *
 * Two guarantees here:
 *  - paid_social / owned_social are real vocabulary and map to delivery lanes.
 *  - every brittle field in the same schema degrades instead of rejecting.
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import {
  normalizeEnumToken,
  tolerantEnum,
  tolerantInt,
} from "../../lib/ai-tool-input-coercion";
import { DELIVERABLE_PLATFORMS } from "../../lib/scope-engine-types";
import { deriveDeliveryLane } from "../../lib/project-engine/promote-handoff";
import {
  generateFastScopePacketTool,
  generateScopePacketTool,
} from "../../lib/scope-engine-tools";

function packetInputSchema(tool: unknown) {
  const schema = (tool as { inputSchema: { safeParse: (v: unknown) => unknown } })
    .inputSchema;
  return schema as {
    safeParse: (v: unknown) => { success: boolean; data?: Record<string, unknown> };
  };
}

/** A complete, otherwise-valid scope packet. Only the field under test moves. */
function scopePacket(overrides: Record<string, unknown> = {}) {
  return {
    title: "Northstar launch film",
    summary: "Two shoot days in Chicago with a lean crew and a paid social cutdown.",
    market: "Chicago",
    projectType: "Social campaign",
    shootDays: 2,
    confidence: "high",
    assumptions: [{ text: "Non-union talent" }],
    exclusions: [{ text: "Music licensing" }],
    risks: [{ text: "Weather on the exterior day", severity: "medium" }],
    deliverableMatrix: {
      rows: [
        {
          platform: "broadcast",
          aspect: "16:9",
          runtime: ":60",
          language: "English",
          versions: 1,
          legalCopy: null,
        },
      ],
    },
    bidScenarios: [
      {
        label: "B",
        title: "Recommended base",
        estimateStub: { shootDays: 2, projectType: "Social campaign" },
      },
    ],
    ...overrides,
  };
}

test("paid_social and owned_social are deliverable-platform vocabulary", () => {
  assert.ok(
    (DELIVERABLE_PLATFORMS as readonly string[]).includes("paid_social"),
    "paid_social must be a platform the scope packet can carry",
  );
  assert.ok(
    (DELIVERABLE_PLATFORMS as readonly string[]).includes("owned_social"),
    "owned_social must be a platform the scope packet can carry",
  );
});

test("the new platforms map to real delivery lanes, not the 'other' bucket", () => {
  assert.equal(deriveDeliveryLane("paid_social"), "paid_social");
  assert.equal(deriveDeliveryLane("owned_social"), "organic_social");
});

test("a packet naming paid_social survives validation instead of being discarded", () => {
  for (const tool of [generateFastScopePacketTool, generateScopePacketTool]) {
    const parsed = packetInputSchema(tool).safeParse(
      scopePacket({
        deliverableMatrix: {
          rows: [
            {
              platform: "paid_social",
              aspect: "9:16",
              runtime: ":15",
              language: "English",
              versions: 3,
              legalCopy: null,
            },
          ],
        },
      }),
    );
    assert.equal(parsed.success, true, "paid_social must not reject the packet");
    const rows = (
      parsed.data?.deliverableMatrix as { rows: { platform: string }[] }
    ).rows;
    assert.equal(rows[0].platform, "paid_social");
  }
});

test("an unknown platform token degrades to 'other' and keeps the rest of the packet", () => {
  const parsed = packetInputSchema(generateScopePacketTool).safeParse(
    scopePacket({
      deliverableMatrix: {
        rows: [
          {
            platform: "connected_fridge",
            aspect: "1:1",
            runtime: ":06",
            language: "English",
            versions: 2,
            legalCopy: null,
          },
        ],
      },
    }),
  );
  assert.equal(parsed.success, true);
  const rows = (parsed.data?.deliverableMatrix as { rows: { platform: string }[] })
    .rows;
  assert.equal(rows[0].platform, "other");
  assert.equal(
    (parsed.data?.assumptions as { text: string }[]).length,
    1,
    "the rest of the packet must survive the one bad token",
  );
});

test("casing and separator near-misses normalize rather than reject", () => {
  assert.equal(normalizeEnumToken(" Paid Social "), "paid_social");
  assert.equal(normalizeEnumToken("PAID-SOCIAL"), "paid_social");
  const parsed = packetInputSchema(generateScopePacketTool).safeParse(
    scopePacket({
      confidence: "High",
      risks: [{ text: "Permit timing", severity: "HIGH" }],
      deliverableMatrix: {
        rows: [
          {
            platform: "Paid Social",
            aspect: "9:16",
            runtime: ":15",
            language: "English",
            versions: 2,
            legalCopy: null,
          },
        ],
      },
    }),
  );
  assert.equal(parsed.success, true);
  assert.equal(parsed.data?.confidence, "high");
  assert.equal((parsed.data?.risks as { severity: string }[])[0].severity, "high");
  assert.equal(
    (parsed.data?.deliverableMatrix as { rows: { platform: string }[] }).rows[0]
      .platform,
    "paid_social",
  );
});

test("a fractional version or shoot-day count rounds instead of rejecting", () => {
  const parsed = packetInputSchema(generateScopePacketTool).safeParse(
    scopePacket({
      deliverableMatrix: {
        rows: [
          {
            platform: "youtube",
            aspect: "16:9",
            runtime: ":30",
            language: "English",
            versions: 2.4,
            legalCopy: null,
          },
        ],
      },
      bidScenarios: [
        {
          label: "B",
          title: "Recommended base",
          estimateStub: { shootDays: 1.5, projectType: "Social campaign" },
        },
      ],
    }),
  );
  assert.equal(parsed.success, true);
  assert.equal(
    (parsed.data?.deliverableMatrix as { rows: { versions: number }[] }).rows[0]
      .versions,
    2,
  );
  assert.equal(
    (parsed.data?.bidScenarios as { estimateStub: { shootDays: number } }[])[0]
      .estimateStub.shootDays,
    2,
  );
});

test("a scenario written as 'Scenario B' still lands in slot B", () => {
  const parsed = packetInputSchema(generateScopePacketTool).safeParse(
    scopePacket({
      bidScenarios: [
        {
          label: "Scenario B",
          title: "Recommended base",
          estimateStub: { shootDays: 2, projectType: "Social campaign" },
        },
      ],
    }),
  );
  assert.equal(parsed.success, true);
  assert.equal((parsed.data?.bidScenarios as { label: string }[])[0].label, "B");
});

test("a scenario label with no A/B/C in it still fails: position has no honest fallback", () => {
  const parsed = packetInputSchema(generateScopePacketTool).safeParse(
    scopePacket({
      bidScenarios: [
        {
          label: "premium",
          title: "Elevated",
          estimateStub: { shootDays: 3, projectType: "Social campaign" },
        },
      ],
    }),
  );
  assert.equal(parsed.success, false);
});

test("tolerantInt honours its floor so a count never lands at zero", () => {
  const schema = tolerantInt({ min: 1 });
  assert.equal(schema.parse(0.2), 1);
  assert.equal(schema.parse(4.6), 5);
});

test("tolerantEnum sends anything unrecognizable to the declared fallback", () => {
  const schema = tolerantEnum(["low", "medium", "high"] as const, "medium");
  assert.equal(schema.parse("catastrophic"), "medium");
  assert.equal(schema.parse(42), "medium");
  assert.equal(schema.parse("Low"), "low");
});
