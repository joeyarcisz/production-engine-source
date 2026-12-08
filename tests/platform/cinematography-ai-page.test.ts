import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const panel = readFileSync(
  new URL(
    "../../components/cinematography/CinematographyAIPanel.tsx",
    import.meta.url,
  ),
  "utf8",
);
const route = readFileSync(
  new URL(
    "../../app/api/production/projects/[id]/cinematography/chat/route.ts",
    import.meta.url,
  ),
  "utf8",
);
const book = readFileSync(
  new URL(
    "../../app/app/production/projects/[id]/book/ProductionBookView.tsx",
    import.meta.url,
  ),
  "utf8",
);
const legacyPage = readFileSync(
  new URL(
    "../../app/app/production/projects/[id]/cinematography/page.tsx",
    import.meta.url,
  ),
  "utf8",
);
const plansRoute = readFileSync(
  new URL(
    "../../app/api/production/projects/[id]/cinematography/plans/route.ts",
    import.meta.url,
  ),
  "utf8",
);
const extractRoute = readFileSync(
  new URL(
    "../../app/api/production/projects/[id]/cinematography/plans/extract/route.ts",
    import.meta.url,
  ),
  "utf8",
);
const matchesRoute = readFileSync(
  new URL(
    "../../app/api/production/projects/[id]/cinematography/gear-suggestions/matches/route.ts",
    import.meta.url,
  ),
  "utf8",
);

test("Cinematography AI restores donor visual-execution controls", () => {
  for (const label of [
    "Camera plan",
    "Lighting approach",
    "Gear gaps",
    "Night exterior",
    "Saved Cinematography Plans",
  ]) {
    assert.match(panel, new RegExp(label.replace(/[+]/g, "\\+")));
  }
  assert.match(panel, /Visual execution/);
  assert.match(
    panel,
    /`\/api\/production\/projects\/\$\{projectId\}\/cinematography`/,
  );
  assert.doesNotMatch(panel, /\/api\/admin\/production/);
});

test("project cinematography chat is no longer a 501 placeholder", () => {
  assert.doesNotMatch(route, /status: 501/);
  assert.match(route, /assertProjectTenant/);
  assert.match(route, /withTenantRoute/);
  assert.match(route, /projectEquipments/);
  assert.match(route, /referenceItems/);
  assert.match(route, /toUIMessageStreamResponse/);
});

test("saved-plan APIs expose the exact donor UI contract", () => {
  assert.match(plansRoute, /NextResponse\.json\(\{ plans:/);
  assert.match(plansRoute, /serializeCinematographyPlan/);
  assert.match(extractRoute, /extractCinematographyPlan/);
  assert.match(extractRoute, /loadSerializedPlan/);
  assert.doesNotMatch(extractRoute, /status: 501/);
  assert.match(matchesRoute, /async function GETInner/);
  assert.match(matchesRoute, /matchInventoryForProjectSuggestions/);
});

test("Production Book opens the donor Cinematography AI surface", () => {
  assert.match(book, /Open Cinematography AI/);
  assert.match(book, /cinematography-ai/);
  assert.doesNotMatch(book, /href: `\/app\/production\/projects\/\$\{project\.id\}\/cinematography`/);
  assert.match(legacyPage, /redirect\(`\/app\/production\/projects\/\$\{id\}\/cinematography-ai`\)/);
  assert.doesNotMatch(legacyPage, /intentionally unavailable/);
});
