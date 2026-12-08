import { test } from "node:test";
import assert from "node:assert/strict";

import {
  detectHiredVendorSignalFromText,
  resolveGlmEngagementPosture,
} from "../../lib/glm-engagement";

test("hired-vendor detection uses the configured tenant company", () => {
  assert.equal(
    detectHiredVendorSignalFromText(
      "Orbit Films is their vendor for camera gear and an operator.",
      "Orbit Films",
    ),
    true,
  );
  assert.equal(
    detectHiredVendorSignalFromText(
      "Northstar Studio is their vendor for camera gear and an operator.",
      "Orbit Films",
    ),
    false,
  );
});

test("explicit tenant-prime correction wins over a vendor-shaped brief", () => {
  const result = resolveGlmEngagementPosture({
    companyName: "Orbit Films",
    briefText: "Camera package plus operator working under another producer.",
    correctionNotes: "Orbit Films is the producing company for the whole project.",
  });
  assert.equal(result.posture, "prime_production");
  assert.equal(result.source, "producer_notes");
  assert.equal(result.disableUpwardRangePadding, false);
});

test("generic vendor language remains tenant-neutral", () => {
  const result = resolveGlmEngagementPosture({
    companyName: "Orbit Films",
    briefText: "We are just the vendor supplying a gear package and DP.",
  });
  assert.equal(result.posture, "hired_vendor");
  assert.equal(result.source, "heuristic");
  assert.equal(result.disableUpwardRangePadding, true);
});
