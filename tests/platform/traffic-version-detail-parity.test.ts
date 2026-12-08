import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const read = (file: string) => readFileSync(path.join(ROOT, file), "utf8");

test("Traffic deliverable detail restores the donor operating cockpit", () => {
  const page = read(
    "app/app/production/projects/[id]/traffic/versions/[deliverableId]/page.tsx",
  );
  for (const marker of [
    "ReleaseReadinessPanel",
    "RightsStatusGrid",
    "VersionStatusChip",
    "DeliveryLaneBadge",
    "QCResultChip",
    "RoundKindChip",
    "AssetIdentifierForm",
    "parentVersionStatus",
  ]) {
    assert.ok(page.includes(marker), `missing donor marker: ${marker}`);
  }
  assert.match(page, /runPageInTenantScope/);
  assert.match(page, /\/app\/production\/projects/);
  assert.doesNotMatch(page, /\/admin\/production\/projects/);
});

test("Traffic donor forms and readiness helpers are restored", () => {
  for (const file of [
    "components/admin/traffic/VersionVariantForm.tsx",
    "components/admin/traffic/LegalCopyForm.tsx",
    "components/admin/traffic/QCPassForm.tsx",
    "components/admin/traffic/LocalizationForm.tsx",
    "components/admin/traffic/TrafficPackageForm.tsx",
    "components/admin/traffic/DeliveryReceiptForm.tsx",
    "components/admin/traffic/RightsWindowForm.tsx",
    "components/admin/traffic/AssetIdentifierForm.tsx",
    "components/admin/traffic/AdvanceVersionButton.tsx",
    "components/admin/traffic/ReleaseReadinessPanel.tsx",
    "components/admin/traffic/RightsStatusGrid.tsx",
  ]) {
    assert.ok(read(file).length > 500, `${file} is still a thin placeholder`);
  }
  assert.match(read("lib/release-readiness.ts"), /computeReleaseReadiness/);
  assert.match(read("lib/traffic-naming.ts"), /composeVersionFileName/);
  assert.match(read("lib/version-status.ts"), /nextVersionStatus/);
});

test("Traffic asset identifiers and version transitions keep tenant seams", () => {
  const schema = read("prisma/schema.prisma");
  const identifiers = read("app/api/traffic/asset-identifiers/route.ts");
  const versions = read("app/api/traffic/versions/route.ts");
  const advance = read("app/api/traffic/versions/[id]/advance/route.ts");
  assert.match(schema, /model AssetIdentifier[\s\S]*tenantId\s+String/);
  assert.match(identifiers, /tenantId: auth\.tenantId/);
  assert.match(identifiers, /withTenantRoute/);
  assert.match(versions, /composeVersionFileName/);
  assert.match(versions, /tenantId: auth\.tenantId/);
  assert.match(advance, /computeReleaseReadiness/);
  assert.match(advance, /withTenantRoute/);
});
