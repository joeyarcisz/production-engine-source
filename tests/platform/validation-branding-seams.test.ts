import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const read = (path: string) =>
  readFile(new URL(`../../${path}`, import.meta.url), "utf8");

test("estimate line-item routes share the donor validation boundary", async () => {
  const [validations, createRoute, updateRoute] = await Promise.all([
    read("lib/validations.ts"),
    read("app/api/estimates/[id]/items/route.ts"),
    read("app/api/estimates/[id]/items/[itemId]/route.ts"),
  ]);
  assert.match(validations, /export const estimateLineItemCreateSchema/);
  assert.match(validations, /export const estimateLineItemUpdateSchema/);
  assert.match(createRoute, /estimateLineItemCreateSchema/);
  assert.match(updateRoute, /estimateLineItemUpdateSchema/);
  assert.doesNotMatch(`${validations}\n${createRoute}`, /CLONE-NOTE/);
});

test("project detail resolves the donor task assignee shape", async () => {
  const source = await read("app/app/production/projects/[id]/page.tsx");
  assert.match(source, /attachTaskAssignees/);
  assert.match(source, /tasks: topTasksWithAssignees/);
  assert.doesNotMatch(source, /client renders the unassigned state/);
});

test("estimate mail drafts use tenant legal branding", async () => {
  const [builder, brandingRoute] = await Promise.all([
    read("app/app/estimates/EstimateBuilder.tsx"),
    read("app/api/admin/tenant/branding/route.ts"),
  ]);
  assert.match(builder, /fetch\("\/api\/admin\/tenant\/branding"\)/);
  assert.match(builder, /branding\.legalName/);
  assert.match(builder, /tenantSignature/);
  assert.match(builder, /tenantMarket/);
  assert.match(brandingRoute, /legalName: true/);
  assert.match(brandingRoute, /homeMarket: true/);
});
