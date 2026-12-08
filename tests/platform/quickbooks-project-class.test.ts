import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { isClassTrackingUnavailable } from "@/lib/quickbooks-items";

/**
 * Project.qbClassId carried a note saying it "lazy-populates with the Money
 * module's client-invoice mirror path (donor getOrCreateClassForProject)". The
 * Money module landed. The mirror sent no ClassRef, and PE's
 * getOrCreateClassForProject was a stub that took no arguments and returned
 * `{ success: false, error: "Project classes are not configured" }` to nobody,
 * because nothing called it.
 *
 * A Class on every invoice line is how a production company reads P&L by job
 * in QuickBooks. Without it every shoot's revenue lands in one bucket and the
 * report they turned Class Tracking on for comes back empty. The donor has
 * done this since the feature shipped.
 */

const ITEMS = "lib/quickbooks-items.ts";
const SYNC = "lib/quickbooks-sync.ts";
/** Source with comments removed, for assertions about what the code does. */
const code = (path: string) =>
  readFileSync(path, "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/\/\/.*$/gm, "");

test("only a settled fact about the books counts as unavailable", () => {
  // QuickBooks reports the off state several ways, and Simple Start has no
  // Class Tracking at any price.
  for (const detail of [
    "Business Validation Error: ClassTrackingPerTxnLine",
    "Class Tracking is off",
    "Classes are not enabled for this company",
    "Feature Not Supported: Class",
    "This feature is not included in your subscription",
  ]) {
    assert.equal(isClassTrackingUnavailable(detail), true, detail);
  }
  // A real failure must not be swallowed as "they turned it off", or the
  // customer's P&L by job silently comes back empty.
  for (const detail of [
    "Duplicate Name Exists Error",
    "AuthenticationFailed",
    "QuickBooks request failed (503)",
    "Invalid Reference Id",
    "",
  ]) {
    assert.equal(isClassTrackingUnavailable(detail), false, detail || "(empty)");
  }
});

test("the stored id is the cache, and there is no cross-workspace one", () => {
  const source = code(ITEMS);
  assert.match(source, /if \(project\.qbClassId\)/, "a mirrored project does not re-resolve");
  // The donor keeps a module-level Map and a classTrackingKnownDisabled flag.
  // Both are single-tenant assumptions: in a shared process a disabled flag
  // set by one workspace would stop class tracking for every other workspace,
  // and it would keep skipping after a customer enabled the feature until the
  // process restarted.
  assert.doesNotMatch(source, /classTrackingKnownDisabled/);
  assert.doesNotMatch(source, /new Map\(/);
});

test("the class name is the project name, escaped for the query", () => {
  const source = code(ITEMS);
  // The donor reads project.title; PE's column is name.
  assert.match(source, /select: \{ id: true, name: true, qbClassId: true \}/);
  assert.match(source, /escape\(className\)/, "a project named O'Brien Spot must not break the query");
  assert.doesNotMatch(source, /'\$\{className\}'/);
  // An unnamed project is not a Class named "".
  assert.match(source, /no name to use as a Class name/);
});

test("the lookup precedes the create, and both persist the id", () => {
  const source = code(ITEMS);
  const lookupAt = source.indexOf("SELECT Id FROM Class");
  const createAt = source.indexOf('qbRequest("/class"');
  assert.ok(lookupAt > 0 && createAt > lookupAt, "an existing Class is adopted, not duplicated");
  // Both paths go through the same save, so a found Class is cached too.
  assert.equal(source.split("save(String(").length - 1, 2);
  assert.match(source, /project\.updateMany\(\{ where: \{ id: project\.id \}/);
});

test("every invoice line carries the class, and a disabled workspace still ships", () => {
  const source = code(SYNC);
  assert.match(source, /getOrCreateClassForProject\(invoice\.projectId\)/);
  // Disabled is a soft skip; anything else fails the mirror rather than
  // posting an invoice that quietly lost its job split.
  assert.match(source, /if \(!projectClass\.success && !projectClass\.disabled\)/);
  assert.match(source, /throw new Error\(projectClass\.error\)/);
  assert.match(source, /ClassRef: \{ value: projectClass\.qbClassId \}/);
  // Applied to the line detail, which is where QuickBooks splits P&L.
  assert.match(source, /SalesItemLineDetail: withClass\(\{/);
});

test("the schema note no longer describes work that had not happened", () => {
  const schema = readFileSync("prisma/schema.prisma", "utf8");
  const at = schema.indexOf("qbClassId");
  const note = schema.slice(Math.max(0, at - 400), at);
  assert.doesNotMatch(note, /donor getOrCreateClassForProject/);
  assert.match(note, /lib\/quickbooks-items\.ts getOrCreateClassForProject/);
});
