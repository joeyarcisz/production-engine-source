import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import {
  normalizeRouteSignature,
  validateTenantReadyParityManifest,
} from "../../scripts/build-tenant-ready-parity-manifest.mjs";

const DONOR_SHA = "23415cc0d9b3dbb4bea68cc2c084106ff2d56f21";
const TARGET_SHA = "2a04a3f7ad24bfd5f8ff8078d7623bb5e9be8322";
const FROZEN_MANIFEST = JSON.parse(
  readFileSync(
    new URL(
      "../../docs/parity/tenant-ready-saas-manifest.json",
      import.meta.url,
    ),
    "utf8",
  ),
);

function frozenManifest() {
  return structuredClone(FROZEN_MANIFEST);
}

test("route signatures ignore parameter labels but preserve catch-all shape", () => {
  assert.equal(
    normalizeRouteSignature(
      "sales-force/playbook-runs/[id]/decision/route.ts",
    ),
    normalizeRouteSignature(
      "sales-force/playbook-runs/[runId]/decision/route.ts",
    ),
  );
  assert.equal(
    normalizeRouteSignature("files/[...slug]/route.ts"),
    "files/[...param]/route",
  );
  assert.equal(
    normalizeRouteSignature("files/[[...path]]/route.tsx"),
    "files/[[...param]]/route",
  );
  assert.notEqual(
    normalizeRouteSignature("files/[slug]/route.ts"),
    normalizeRouteSignature("files/[...slug]/route.ts"),
  );
});

test("validator rejects missing and duplicate donor dispositions", () => {
  const valid = frozenManifest();

  const missing = structuredClone(valid);
  missing.entries[0].disposition = "";
  assert.throws(
    () => validateTenantReadyParityManifest(missing),
    /missing disposition/,
  );

  const duplicate = structuredClone(valid);
  duplicate.entries.push(structuredClone(duplicate.entries[0]));
  assert.throws(
    () => validateTenantReadyParityManifest(duplicate),
    /duplicate donor disposition/,
  );
});

test("committed frozen manifest accounts for donor and target inventories", () => {
  // CI checks out Production Engine only. Cross-repo regeneration remains an
  // explicit local audit; this portable contract validates the frozen artifact
  // that the release actually ships.
  const manifest = frozenManifest();
  assert.doesNotThrow(() => validateTenantReadyParityManifest(manifest));

  assert.equal(manifest.fingerprints.donor.sha, DONOR_SHA);
  assert.equal(manifest.fingerprints.target.sha, TARGET_SHA);
  assert.deepEqual(manifest.summary.adminRoutes, {
    donor: 165,
    target: 181,
    normalizedMatches: 163,
    donorDifferences: 2,
    targetOnly: 18,
  });
  assert.deepEqual(manifest.summary.apiRoutes, {
    donor: 554,
    target: 521,
    normalizedMatches: 463,
    donorDifferences: 91,
    targetOnly: 58,
  });
  assert.deepEqual(manifest.summary.prismaModels, {
    donor: 274,
    target: 245,
    normalizedMatches: 226,
    donorDifferences: 48,
    targetOnly: 19,
  });
  assert.deepEqual(manifest.summary.prismaEnums, {
    donor: 112,
    target: 119,
    normalizedMatches: 99,
    donorDifferences: 13,
    targetOnly: 20,
  });

  const targetOnlyRows = manifest.entries.filter(
    (entry: { relation: string }) => entry.relation === "target-only",
  );
  assert.equal(targetOnlyRows.length, 115);
  assert.deepEqual(
    manifest.auditLineage.frozenTargetAdditionsSincePriorAudit,
    [
      "app/api/admin/integrations/mcp/[id]/oauth/callback/route.ts",
      "app/api/system/integrations/[id]/sync/route.ts",
    ],
  );

  const acknowledgedResponse = manifest.entries.find(
    (entry: { sourcePath: string | null }) =>
      entry.sourcePath ===
      "app/api/admin/estimates/[id]/acknowledge-response/route.ts",
  );
  assert.equal(acknowledgedResponse?.disposition, "renamed");
  assert.equal(
    acknowledgedResponse?.targetPath,
    "app/api/app/estimates/[id]/acknowledge-response/route.ts",
  );

  const contactRestore = manifest.entries.find(
    (entry: { sourcePath: string | null }) =>
      entry.sourcePath ===
      "app/api/people/contacts/[id]/restore/route.ts",
  );
  assert.equal(contactRestore?.disposition, "cloned");
  assert.equal(
    contactRestore?.targetPath,
    "app/api/people/contacts/[id]/restore/route.ts",
  );
  assert.deepEqual(contactRestore?.dependencies.requirements, [
    "The current target implementation remains admin-authorized and tenant-scoped.",
    "Focused proof covers success, conflict, missing id, and foreign-tenant isolation.",
  ]);

  for (const sourcePath of [
    "app/admin/pipeline/sales-actions/page.tsx",
    "app/admin/project-engine/sales-force/page.tsx",
  ]) {
    const row = manifest.entries.find(
      (entry: { sourcePath: string | null }) =>
        entry.sourcePath === sourcePath,
    );
    assert.equal(row?.disposition, "blocked");
    assert.equal(row?.releaseLane, "post-p1");
    assert.ok(row?.revisitCondition);
  }

  const salesForce = manifest.entries.find(
    (entry: { sourcePath: string | null }) =>
      entry.sourcePath ===
      "app/admin/project-engine/sales-force/page.tsx",
  );
  assert.deepEqual(salesForce?.dependencies.components, [
    "components/admin/SalesForceWorkSurface.tsx",
    "components/admin/SalesActionsQueue.tsx",
    "components/admin/SalesForceLeadDesk.tsx",
    "components/admin/SalesForceEmailComposer.tsx",
    "components/admin/SalesLeadFeedbackActions.tsx",
    "components/admin/SalesLearningReviewQueue.tsx",
  ]);
  assert.deepEqual(salesForce?.dependencies.scoringSeams, [
    "lib/platform-owner-guard.ts#GLM_TENANT_ID",
    "lib/sales-force/customer-fit.ts#evaluateGlmCustomerFit",
    "donor /admin route assumptions",
  ]);
});
