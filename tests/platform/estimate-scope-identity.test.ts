import { describe, test } from "node:test";
import assert from "node:assert/strict";

import {
  buildEstimateScopeIdentity,
  estimateScopeIdentitiesAreEqual,
} from "../../lib/estimate-scope-identity";

const baseLine = {
  name: "  Director   of Photography ",
  category: "CREW",
  department: " Camera  ",
  quantity: 1,
  days: 2,
  rateType: "DAY",
  unitRate: 1_000,
  lineTotal: 2_000,
  baseRate: 800,
  markupPercent: 10,
  taxable: true,
  isOwnerLabor: true,
  notes: "Minimum-path note",
  rateBasis: "Minimum-path basis",
  sourceClass: "official_rate_reference",
  sourceDocument: "minimum.pdf",
  confidence: "high",
};

describe("estimate scope identity boundary", () => {
  test("emits exactly the five canonical scope fields", () => {
    const identity = buildEstimateScopeIdentity([baseLine]);

    assert.deepEqual(identity, [
      {
        name: "director of photography",
        category: "CREW",
        department: "camera",
        quantity: 1,
        days: 2,
      },
    ]);
    assert.deepEqual(Object.keys(identity[0]), [
      "name",
      "category",
      "department",
      "quantity",
      "days",
    ]);
  });

  test("DAY, FLAT, and HOUR plus every non-scope field cannot change identity", () => {
    const flatVariant = {
      ...baseLine,
      name: "director OF photography",
      department: "CAMERA",
      rateType: "FLAT",
      unitRate: 9_999,
      lineTotal: 99_999,
      baseRate: 7_777,
      markupPercent: 35,
      taxable: false,
      isOwnerLabor: false,
      notes: "Right-path note",
      rateBasis: "Right-path basis",
      sourceClass: "field_intelligence",
      sourceDocument: "right.pdf",
      confidence: "medium",
    };
    const hourVariant = {
      ...baseLine,
      name: "DIRECTOR OF PHOTOGRAPHY",
      department: "camera",
      rateType: "HOUR",
      unitRate: 1,
      lineTotal: 2,
      baseRate: 0.5,
      markupPercent: 99,
      taxable: null,
      isOwnerLabor: null,
      notes: null,
      rateBasis: null,
      sourceClass: null,
      sourceDocument: null,
      confidence: "low",
    };

    assert.equal(estimateScopeIdentitiesAreEqual([baseLine], [flatVariant]), true);
    assert.equal(estimateScopeIdentitiesAreEqual([baseLine], [hourVariant]), true);
  });

  test("each real scope dimension changes identity", () => {
    const changes = [
      ["name", { name: "Camera Operator" }],
      ["category", { category: "EQUIPMENT" }],
      ["department", { department: "Lighting" }],
      ["quantity", { quantity: 2 }],
      ["days", { days: 3 }],
    ] as const;

    for (const [dimension, change] of changes) {
      assert.equal(
        estimateScopeIdentitiesAreEqual([baseLine], [{ ...baseLine, ...change }]),
        false,
        dimension,
      );
    }
  });

  test("preserves duplicate cardinality while ignoring line order", () => {
    const sound = {
      ...baseLine,
      name: "Sound Mixer",
      department: "Sound",
    };

    assert.equal(
      estimateScopeIdentitiesAreEqual(
        [baseLine, sound, sound],
        [sound, baseLine, sound],
      ),
      true,
    );
    assert.equal(
      estimateScopeIdentitiesAreEqual(
        [baseLine, sound],
        [baseLine, sound, sound],
      ),
      false,
    );
    assert.equal(buildEstimateScopeIdentity([sound, sound]).length, 2);
  });
});
