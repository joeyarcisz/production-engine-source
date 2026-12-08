/**
 * Estimator tool repair platform proof.
 *
 * A malformed field must not reject an otherwise complete three-path
 * estimate, while missing financial values remain impossible to invent.
 */
import { test, describe } from "node:test";
import assert from "node:assert/strict";

import { InvalidToolInputError, NoSuchToolError } from "ai";
import { z } from "zod";

import {
  createEstimatorToolRepair,
  repairEstimatorToolInput,
  restoreDroppedFields,
} from "../../lib/estimator-tool-repair";
import type { ModelRepairFn } from "../../lib/estimator-tool-repair";
import {
  askQuestionInputSchema,
  generateEstimateInputSchema,
  generateEstimateTool,
} from "../../lib/estimator-tools";

const validLineItem = {
  name: "Camera package",
  category: "GEAR",
  department: "Camera",
  rateType: "DAY",
  unitRate: 2500,
  quantity: 1,
  days: 1,
  lineTotal: 2500,
  notes: null,
};

const validPath = {
  summary: "Controlled one-day scope",
  shootDays: 1,
  crewShape: "3-person: DP, sound, producer",
  lineItems: [validLineItem],
  notIncluded: ["Location fees"],
  whyTheseNumbers: "The scope protects the core production day and delivery.",
  confidence: "medium",
};

const validEstimatePayload = {
  title: "Regional campaign estimate",
  projectType: "Commercial campaign",
  market: "Dallas, TX",
  paths: {
    minimum: {
      ...validPath,
      summary: "Lean production scope",
      lineItems: [{ ...validLineItem, name: "Minimum camera package" }],
    },
    right: {
      ...validPath,
      summary: "Recommended production scope",
      lineItems: [
        {
          ...validLineItem,
          name: "Right production package",
          unitRate: 4500,
          lineTotal: 4500,
        },
      ],
    },
    premium: {
      ...validPath,
      summary: "Strongest production scope",
      lineItems: [
        {
          ...validLineItem,
          name: "Premium production package",
          unitRate: 7000,
          lineTotal: 7000,
        },
      ],
    },
  },
  recommendedPath: "right",
  recommendationReason: "The right path protects the production without unnecessary expansion.",
  priceMovers: ["Final usage term"],
  warnings: ["Talent costs remain subject to casting."],
  assumptions: ["Client provides one approved location."],
  terms: [
    "Estimate valid for 14 days.",
    "Fifty percent deposit to book; balance on delivery.",
    "Two revision rounds included.",
  ],
};

function freshValidPayload() {
  return structuredClone(validEstimatePayload);
}

function malformedIncidentPayload() {
  const payload = freshValidPayload();
  Object.assign(payload, { evalComplexities: null, warnings: null });
  Object.assign(payload.paths.minimum.lineItems[0], { unitRate: "2500" });
  Object.assign(payload.paths.right.lineItems[0], { lineTotal: 4500.75 });
  Reflect.deleteProperty(payload.paths.premium.lineItems[0], "notes");
  Object.assign(payload.paths.right, { confidence: "Medium" });
  return payload;
}

const inputSchema = async () => ({}) as never;

describe("repairEstimatorToolInput", () => {
  test("repairs the combined production incident payload without losing estimate paths", () => {
    const result = repairEstimatorToolInput(
      "generate_estimate",
      JSON.stringify(malformedIncidentPayload()),
    );

    assert.equal(result.status, "repaired");
    if (result.status !== "repaired") {
      assert.fail("Expected repaired result");
    }

    const parsed = generateEstimateInputSchema.parse(JSON.parse(result.input));
    assert.equal(parsed.paths.minimum.lineItems[0].unitRate, 2500);
    assert.equal(typeof parsed.paths.minimum.lineItems[0].unitRate, "number");
    assert.equal(parsed.paths.right.lineItems[0].lineTotal, 4501);
    assert.equal(parsed.paths.premium.lineItems[0].notes, null);
    assert.deepEqual(parsed.warnings, []);
    assert.equal(parsed.paths.right.confidence, "medium");
    assert.equal(parsed.title, validEstimatePayload.title);
    assert.deepEqual(Object.keys(parsed.paths), ["minimum", "right", "premium"]);
    assert.deepEqual(
      Object.values(parsed.paths).map((path) => path.lineItems.map((line) => line.name)),
      [
        ["Minimum camera package"],
        ["Right production package"],
        ["Premium production package"],
      ],
    );
  });

  test("returns valid for an already-valid estimate payload", () => {
    const result = repairEstimatorToolInput(
      "generate_estimate",
      JSON.stringify(freshValidPayload()),
    );

    assert.equal(result.status, "valid");
    if (result.status !== "valid") {
      assert.fail("Expected valid result");
    }
    assert.doesNotThrow(() => generateEstimateInputSchema.parse(JSON.parse(result.input)));
  });

  test("returns unrepairable for truncated JSON", () => {
    const rawInput = JSON.stringify(freshValidPayload());
    const result = repairEstimatorToolInput(
      "generate_estimate",
      rawInput.slice(0, Math.floor(rawInput.length / 2)),
    );

    assert.equal(result.status, "unrepairable");
  });

  test("does not invent a missing required quantity", () => {
    const payload = freshValidPayload();
    Reflect.deleteProperty(payload.paths.minimum.lineItems[0], "quantity");

    const result = repairEstimatorToolInput("generate_estimate", JSON.stringify(payload));

    assert.equal(result.status, "unrepairable");
  });

  test("does not coerce an empty-string rate to zero", () => {
    const payload = freshValidPayload();
    Object.assign(payload.paths.minimum.lineItems[0], { unitRate: "" });

    const result = repairEstimatorToolInput("generate_estimate", JSON.stringify(payload));

    assert.equal(result.status, "unrepairable");
  });

  test("removes null options from ask_question input", () => {
    const result = repairEstimatorToolInput(
      "ask_question",
      JSON.stringify({
        text: "How many shoot days are planned?",
        options: null,
        context: "Shoot days determine crew duration.",
        impact: "More days increase labor and equipment costs.",
      }),
    );

    assert.equal(result.status, "repaired");
    if (result.status !== "repaired") {
      assert.fail("Expected repaired result");
    }
    const parsed = askQuestionInputSchema.parse(JSON.parse(result.input));
    assert.equal(Object.prototype.hasOwnProperty.call(parsed, "options"), false);
    assert.equal(parsed.options, undefined);
  });
});

describe("createEstimatorToolRepair", () => {
  test("returns null for NoSuchToolError without calling model repair", async () => {
    let modelRepairCalls = 0;
    const repair = createEstimatorToolRepair({
      route: "test",
      model: "test-model",
      modelRepair: async () => {
        modelRepairCalls += 1;
        return freshValidPayload();
      },
    });

    const result = await repair({
      system: undefined,
      messages: [],
      toolCall: {
        type: "tool-call",
        toolCallId: "call_1",
        toolName: "generate_estimate",
        input: JSON.stringify(freshValidPayload()),
      },
      tools: { generate_estimate: generateEstimateTool },
      inputSchema,
      error: new NoSuchToolError({
        toolName: "bogus_tool",
        availableTools: ["generate_estimate"],
      }),
    });

    assert.equal(result, null);
    assert.equal(modelRepairCalls, 0);
  });

  test("returns a deterministic repair with the original tool call id", async () => {
    let modelRepairCalls = 0;
    const rawInput = JSON.stringify(malformedIncidentPayload());
    const repair = createEstimatorToolRepair({
      route: "test",
      model: "test-model",
      modelRepair: async () => {
        modelRepairCalls += 1;
        return freshValidPayload();
      },
    });

    const result = await repair({
      system: undefined,
      messages: [],
      toolCall: {
        type: "tool-call",
        toolCallId: "call_1",
        toolName: "generate_estimate",
        input: rawInput,
      },
      tools: { generate_estimate: generateEstimateTool },
      inputSchema,
      error: new InvalidToolInputError({
        toolInput: rawInput,
        toolName: "generate_estimate",
        cause: new Error("invalid"),
      }),
    });

    assert.ok(result);
    assert.equal(result.toolCallId, "call_1");
    assert.doesNotThrow(() => generateEstimateInputSchema.parse(JSON.parse(result.input)));
    assert.equal(modelRepairCalls, 0);
  });

  test("uses one model round for deterministically unrepairable input", async () => {
    const validRawInput = JSON.stringify(freshValidPayload());
    const rawInput = validRawInput.slice(0, Math.floor(validRawInput.length / 2));
    let receivedArgs: Parameters<ModelRepairFn>[0] | undefined;
    let modelRepairCalls = 0;
    const modelRepair: ModelRepairFn = async (args) => {
      receivedArgs = args;
      modelRepairCalls += 1;
      return freshValidPayload();
    };
    const repair = createEstimatorToolRepair({
      route: "test",
      model: "test-model",
      modelRepair,
    });

    const result = await repair({
      system: undefined,
      messages: [],
      toolCall: {
        type: "tool-call",
        toolCallId: "call_1",
        toolName: "generate_estimate",
        input: rawInput,
      },
      tools: { generate_estimate: generateEstimateTool },
      inputSchema,
      error: new InvalidToolInputError({
        toolInput: rawInput,
        toolName: "generate_estimate",
        cause: new Error("invalid"),
      }),
    });

    assert.equal(modelRepairCalls, 1);
    assert.ok(receivedArgs);
    assert.equal(receivedArgs.model, "test-model");
    assert.equal(receivedArgs.toolName, "generate_estimate");
    assert.ok(result);
    assert.doesNotThrow(() => generateEstimateInputSchema.parse(JSON.parse(result.input)));
  });

  test("returns null when the model repair round throws", async () => {
    const validRawInput = JSON.stringify(freshValidPayload());
    const rawInput = validRawInput.slice(0, Math.floor(validRawInput.length / 2));
    const repair = createEstimatorToolRepair({
      route: "test",
      model: "test-model",
      modelRepair: async () => {
        throw new Error("model repair failed");
      },
    });

    const result = await repair({
      system: undefined,
      messages: [],
      toolCall: {
        type: "tool-call",
        toolCallId: "call_1",
        toolName: "generate_estimate",
        input: rawInput,
      },
      tools: { generate_estimate: generateEstimateTool },
      inputSchema,
      error: new InvalidToolInputError({
        toolInput: rawInput,
        toolName: "generate_estimate",
        cause: new Error("invalid"),
      }),
    });

    assert.equal(result, null);
  });
});

describe("hollow path rejection", () => {
  test("a payload with an empty lineItems array on any path fails schema validation", () => {
    // Observed in the wild: a complete Minimum followed by hollow Right and
    // Premium paths under long-generation pressure. min(1) makes that payload
    // invalid so it routes into repair instead of persisting a hollow estimate.
    const payload = freshValidPayload();
    payload.paths.right.lineItems = [];

    const parsed = generateEstimateInputSchema.safeParse(payload);
    assert.equal(parsed.success, false);
    if (!parsed.success) {
      assert.ok(
        parsed.error.issues.some((issue) => issue.path.join(".").startsWith("paths.right.lineItems")),
        `expected a paths.right.lineItems issue, got: ${JSON.stringify(parsed.error.issues.map((issue) => issue.path))}`,
      );
    }
  });

  test("all three fully priced paths still validate", () => {
    const parsed = generateEstimateInputSchema.safeParse(freshValidPayload());
    assert.equal(parsed.success, true);
  });

  test("an above-band Right path validates without a forced justification", () => {
    // Loop 3: band discipline is prompt guidance, never a schema gate that can
    // fail a whole estimate. A high total no longer rejects; the model reasons
    // about bands in prose, and the calibration_position behavior check still
    // scores it for the scoreboard.
    const payload = freshValidPayload();
    payload.projectType = "Corporate Interview";
    payload.title = "Founder story interview and b-roll";
    payload.paths.right.lineItems = [
      { ...validLineItem, name: "Right interview production package", unitRate: 44_500, lineTotal: 44_500 },
    ];
    assert.equal(generateEstimateInputSchema.safeParse(payload).success, true);
  });
});

describe("restoreDroppedFields", () => {
  const schema = z.object({
    lineItems: z.array(
      z.object({
        name: z.string(),
        unitRate: z.number().int(),
        rateBasis: z.string().optional(),
        sourceClass: z.string().optional(),
      }),
    ),
  });

  test("puts back provenance the model repair round dropped (live 2026-09-23)", () => {
    const raw = JSON.stringify({
      lineItems: [
        { name: "Director", unitRate: "2500", rateBasis: "DFW mid-market non-union", sourceClass: "official_rate_reference" },
      ],
    });
    const repaired = { lineItems: [{ name: "Director", unitRate: 2500 }] };
    const restored = restoreDroppedFields(schema, raw, repaired) as {
      lineItems: Array<{ unitRate: number; rateBasis?: string; sourceClass?: string }>;
    };
    assert.equal(restored.lineItems[0].rateBasis, "DFW mid-market non-union");
    assert.equal(restored.lineItems[0].sourceClass, "official_rate_reference");
    // The value the repair fixed stays fixed.
    assert.equal(restored.lineItems[0].unitRate, 2500);
  });

  test("keeps the repair's object when restoring would fail validation", () => {
    const raw = JSON.stringify({ lineItems: [{ name: "Director", unitRate: 2500, rateBasis: 7 }] });
    const repaired = { lineItems: [{ name: "Director", unitRate: 2500 }] };
    assert.deepEqual(restoreDroppedFields(schema, raw, repaired), repaired);
  });

  test("does not merge arrays whose length the repair changed", () => {
    const raw = JSON.stringify({
      lineItems: [
        { name: "A", unitRate: 1, rateBasis: "x" },
        { name: "B", unitRate: 2, rateBasis: "y" },
      ],
    });
    const repaired = { lineItems: [{ name: "A", unitRate: 1 }] };
    assert.deepEqual(restoreDroppedFields(schema, raw, repaired), repaired);
  });
});
