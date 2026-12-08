import test from "node:test";
import assert from "node:assert/strict";
import {
  decodeGearMetadata,
  deterministicGearMatches,
  encodeGearMetadata,
  generateCinematographyShareToken,
  heuristicPlanExtraction,
  serializeCinematographyPlan,
} from "../../lib/cinematography-plans";

test("cinematography share tokens are high entropy", () => { const a = generateCinematographyShareToken(); const b = generateCinematographyShareToken(); assert.match(a, /^[0-9a-f]{64}$/); assert.notEqual(a, b); });
test("gear matching is deterministic", () => { const rows = deterministicGearMatches("handheld camera lens", [{ id: "2", name: "Tripod", category: "Support" }, { id: "1", name: "Cinema camera", category: "Camera" }]); assert.deepEqual(rows.map((r) => r.id), ["1"]); });

test("heuristic extraction preserves donor look, camera, and lighting sections", () => {
  const extracted = heuristicPlanExtraction(
    "## The Look\nNatural contrast.\n\n## Camera and Lensing\n32mm prime.\n\n## Lighting\nWindow key and negative fill.",
  );
  assert.match(extracted.look, /Natural contrast/);
  assert.match(extracted.cameraAndLensing, /32mm prime/);
  assert.match(extracted.lighting, /negative fill/);
});

test("tenant JSON storage serializes back to the donor plan contract", () => {
  const rationale = encodeGearMetadata({
    category: "Camera",
    quantity: 2,
    dailyRate: 1650,
    notes: "A/B bodies",
  });
  assert.deepEqual(decodeGearMetadata(rationale), {
    category: "Camera",
    quantity: 2,
    dailyRate: 1650,
    notes: "A/B bodies",
    projectEquipmentId: null,
    taskId: null,
  });

  const serialized = serializeCinematographyPlan({
    id: "plan-1",
    tenantId: "tenant-1",
    projectId: "project-1",
    title: "Visual plan",
    status: "ACTIVE",
    activeVersionId: "version-1",
    shareToken: null,
    shareExpiresAt: null,
    shareRevokedAt: null,
    createdAt: new Date("2026-07-15T00:00:00Z"),
    updatedAt: new Date("2026-07-15T00:00:00Z"),
    versions: [{
      id: "version-1",
      tenantId: "tenant-1",
      planId: "plan-1",
      version: 1,
      content: {
        title: "Visual plan v1",
        look: "Natural contrast",
        cameraAndLensing: "32mm prime",
        lighting: "Window key",
        rawOutput: "raw",
        status: "approved",
        audience: "client_safe",
        needsDpConfirmation: true,
      },
      createdAt: new Date("2026-07-15T00:00:00Z"),
    }],
    actions: [{
      id: "action-1",
      tenantId: "tenant-1",
      planId: "plan-1",
      actionType: "dp_gaffer",
      payload: { title: "Confirm lighting", detail: "Review plan", targetRole: "DP" },
      status: "proposed",
      createdAt: new Date("2026-07-15T00:00:00Z"),
      updatedAt: new Date("2026-07-15T00:00:00Z"),
    }],
    gearSuggestions: [{
      id: "gear-1",
      tenantId: "tenant-1",
      planId: "plan-1",
      name: "Camera body",
      rationale,
      gearItemId: null,
      status: "suggested",
      createdAt: new Date("2026-07-15T00:00:00Z"),
      updatedAt: new Date("2026-07-15T00:00:00Z"),
    }],
    notes: [],
  });

  assert.equal(serialized.status, "approved");
  assert.equal(serialized.audience, "client_safe");
  assert.equal(serialized.versions[0]?.cameraAndLensing, "32mm prime");
  assert.equal(serialized.actions[0]?.title, "Confirm lighting");
  assert.equal(serialized.gearSuggestions[0]?.quantity, 2);
});
