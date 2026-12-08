import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { vendorCategorySlug } from "@/lib/vendor-category-slug";

/**
 * A vendor category was write-once.
 *
 * NewCategoryForm created one and nothing could rename or remove it, while
 * PATCH and DELETE /api/vendor-categories/[id] sat there fully written with no
 * caller. A category typed wrong was permanent, and it is not a quiet settings
 * row: it is an option in the category select on every new vendor, a filter on
 * the vendor directory, and the grouping preferred-rate history reads. The
 * workaround was to add the correct spelling beside the typo and live with
 * both.
 *
 * The categories table also showed a "Sort" column whose value was the row's
 * position in the alphabetical list. There is no sortOrder column on
 * VendorCategory, so the number promised an ordering this product does not
 * have.
 */

const ROUTE = readFileSync("app/api/vendor-categories/[id]/route.ts", "utf8");
const ACTIONS = readFileSync(
  "components/admin/VendorCategoryActions.tsx",
  "utf8",
);
const PAGE = readFileSync("app/app/vendors/categories/page.tsx", "utf8");

test("a name becomes the slug the route will accept", () => {
  // The route validates /^[a-z0-9]+(?:-[a-z0-9]+)*$/.
  const ok = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
  for (const name of [
    "Camera",
    "  Grip & Electric  ",
    "Post/Finishing",
    "Art Dept.",
    "2nd Unit",
  ]) {
    const slug = vendorCategorySlug(name);
    assert.match(slug, ok, `${name} produced ${slug}`);
  }
});

test("a name with nothing sluggable produces an empty string, not a bad slug", () => {
  // Sending "" or "-" would come back as the route's regex message, which
  // reads as a bug rather than as "type a real name".
  assert.equal(vendorCategorySlug("!!!"), "");
  assert.equal(vendorCategorySlug("   "), "");
  assert.match(ACTIONS, /if \(!nextSlug\)/);
});

test("create and rename derive the slug the same way", () => {
  for (const file of [
    "components/admin/NewCategoryForm.tsx",
    "components/admin/VendorCategoryActions.tsx",
  ]) {
    assert.match(
      readFileSync(file, "utf8"),
      /vendorCategorySlug/,
      `${file} should derive the slug from the shared rule`,
    );
  }
  // Renaming without moving the slug leaves the directory filtering under the
  // old spelling, which is the half of the typo a producer cannot see.
  assert.match(ACTIONS, /slug: nextSlug/);
});

test("both writers have a front door", () => {
  assert.match(ROUTE, /export const PATCH\b/);
  assert.match(ROUTE, /export const DELETE\b/);
  assert.match(ACTIONS, /method: "PATCH"/);
  assert.match(ACTIONS, /method: "DELETE"/);
  assert.match(ACTIONS, /`\/api\/vendor-categories\/\$\{categoryId\}`/);
  assert.match(PAGE, /<VendorCategoryActions/);
});

test("delete is offered only where the route allows it", () => {
  // The route refuses a category that still has vendors in it.
  assert.match(ROUTE, /_count: \{ select: \{ vendors: true \} \}/);
  assert.match(ROUTE, /status: 409/);
  assert.match(ACTIONS, /vendorCount === 0 && \(/);
  assert.match(PAGE, /vendorCount=\{c\._count\.vendors\}/);
});

test("the donor category order is persisted without exposing a fake table column", () => {
  const schema = readFileSync("prisma/schema.prisma", "utf8");
  const model = schema.slice(
    schema.indexOf("model VendorCategory {"),
    schema.indexOf("model VendorQuote {"),
  );
  assert.ok(model.length > 0, "VendorCategory model should be findable");
  assert.match(model, /sortOrder\s+Int\s+@default\(0\)/);
  assert.match(model, /@@index\(\[tenantId, sortOrder\]\)/);
  assert.doesNotMatch(PAGE, /<th scope="col">Sort<\/th>/);
  assert.doesNotMatch(PAGE, /\{index \+ 1\}/);
});

test("failures are reported, not swallowed", () => {
  assert.match(ACTIONS, /failure\.error \?\?/);
  assert.match(ACTIONS, /role="alert"/);
});
