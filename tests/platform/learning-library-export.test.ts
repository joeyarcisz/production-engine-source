import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync, readdirSync } from "node:fs";
import { resolve } from "node:path";
import {
  learningLibraryHtml,
  learningLibrarySlug,
  learningLibraryTitle,
} from "../../lib/learning-library-export";

test("learning capture exports use a stable tenant-library identity", () => {
  assert.equal(
    learningLibrarySlug("CMR-Example_12"),
    "project-cmr-example-12-learning",
  );
  assert.equal(
    learningLibraryTitle("Meridian Health"),
    "Meridian Health - Production Learnings",
  );
});

test("learning capture HTML preserves sections and escapes active markup", () => {
  const html = learningLibraryHtml({
    projectId: "project-1",
    projectName: "Meridian <Health>",
    whatWorked: "Locked interviews\nPre-lit the clinic",
    whatFailed: "<script>alert(1)</script>",
    hiddenMultiplier: null,
    pricingAssumptionWrong: null,
    whatChangesNextTime: "Submit drone clearance earlier",
  });

  assert.match(html, /Meridian &lt;Health&gt; - Production Learnings/);
  assert.match(html, /Locked interviews<br>Pre-lit the clinic/);
  assert.match(html, /&lt;script&gt;alert\(1\)&lt;\/script&gt;/);
  assert.doesNotMatch(html, /<script>/);
  assert.match(html, /What changes next time/);
});

test("every authenticated Wrap API route enters the tenant scope", () => {
  const routes = collectRouteFiles(resolve("app/api/wrap"));
  assert.ok(routes.length > 15);
  for (const route of routes) {
    const source = readFileSync(route, "utf8");
    assert.match(source, /withTenantRoute/);
  }
});

function collectRouteFiles(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const fullPath = resolve(directory, entry.name);
    if (entry.isDirectory()) return collectRouteFiles(fullPath);
    return entry.name === "route.ts" ? [fullPath] : [];
  });
}
