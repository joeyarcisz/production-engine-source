import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

// Frozen inventory of the existing controls. New controls require a fresh audit.
const clientSurfaces = [
  "app/app/estimates/EstimateBuilder.tsx",
  "app/app/estimates/catalog/CatalogManager.tsx",
  "app/app/locations/LocationDirectoryPanel.tsx",
  "app/app/network/NetworkPageClient.tsx",
  "app/app/production/callsheets/CallSheetsPageClient.tsx",
  "app/app/production/projects/ProjectsPageClient.tsx",
  "app/app/production/projects/[id]/callsheets/[callSheetId]/CallSheetDetailClient.tsx",
  "app/app/production/projects/[id]/guide/ExampleProjectGuideClient.tsx",
  "app/app/production/projects/[id]/tabs/OverviewTab.tsx",
  "app/app/production/shotlists/ShotListsPageClient.tsx",
  "app/app/production/talent-callsheets/TalentCallSheetsClient.tsx",
  "components/admin/ContactSearchField.tsx",
  "components/admin/CrewInvoiceList.tsx",
  "components/admin/EstimateSearch.tsx",
  "components/admin/GearInventoryAdmin.tsx",
  "components/admin/production/CastSelector.tsx",
  "components/admin/production/CrewSelector.tsx",
  "components/admin/production/EquipmentSelector.tsx",
  "components/admin/production/project-shell/ProjectCommandBar.tsx",
  "components/documents/DocumentCreator.tsx",
  "components/documents/ProductionDocumentLibrary.tsx",
  "components/onboarding/GuidanceLibrary.tsx",
  "components/system/UsersManager.tsx"
];
const serverFlows = [
  "app/api/admin/location-listings/route.ts",
  "app/api/admin/network-resources/route.ts",
  "app/api/documents/route.ts",
  "app/api/gear/items/route.ts",
  "app/api/people/crew/route.ts",
  "app/api/production/locations/route.ts",
  "app/api/production/project-contact-options/route.ts",
  "app/api/production/projects/[id]/boards/search/route.ts",
  "app/api/production/projects/[id]/locations/search/route.ts",
  "app/api/vendors/route.ts",
  "app/app/crew/page.tsx",
  "app/app/locations/page.tsx",
  "app/app/people/page.tsx",
  "app/app/production/cast/page.tsx",
  "app/app/vendors/page.tsx",
  "lib/crew-sourcing.ts",
  "lib/people/booking-candidates.ts"
];

test("every inventoried search flow reaches the shared JEV integration", () => {
  assert.equal(clientSurfaces.length, 23);
  assert.equal(serverFlows.length, 17);
  for (const file of clientSurfaces) assert.match(readFileSync(file, "utf8"), /useJevSearch\(/, file);
  for (const file of serverFlows) assert.match(readFileSync(file, "utf8"), /semanticSearchIds\(/, file);
});
