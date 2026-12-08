import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
import { test } from "node:test";

/**
 * A traffic package's spec and delivery file, rendered as links.
 *
 * The defect: TrafficPackage carries `specUrl`, `fileName` and `fileUrl`, all
 * typed in by hand, and none of them appeared anywhere except as inputs inside
 * the package's own edit form. Reaching a delivery master meant opening Edit
 * and copying a URL out of a text box, and the deliverable page a producer
 * actually works from on delivery day showed nothing at all. Localizations on
 * that same page have always linked their file.
 *
 * These are structural pins rather than render tests: the repo has no DOM
 * harness, and what regressed here is a page forgetting to render a column, so
 * a page-source assertion is the thing that catches it coming back.
 */

const COMPONENT = "components/admin/traffic/PackageFileLinks.tsx";
const DETAIL_PAGE = "app/app/traffic/packages/[id]/page.tsx";
const VERSIONS_PAGE =
  "app/app/production/projects/[id]/traffic/versions/[deliverableId]/page.tsx";

test("both package surfaces render the file links", () => {
  for (const page of [DETAIL_PAGE, VERSIONS_PAGE]) {
    const source = readFileSync(page, "utf8");
    assert.match(
      source,
      /<PackageFileLinks/,
      `${page} does not render the package's files`,
    );
  }
});

test("the links come from one component, so the two pages cannot drift", () => {
  for (const page of [DETAIL_PAGE, VERSIONS_PAGE]) {
    assert.match(
      readFileSync(page, "utf8"),
      /import PackageFileLinks from "@\/components\/admin\/traffic\/PackageFileLinks"/,
    );
  }
});

test("all three captured fields reach the component", () => {
  for (const page of [DETAIL_PAGE, VERSIONS_PAGE]) {
    const source = readFileSync(page, "utf8");
    const call = source.slice(source.indexOf("<PackageFileLinks"));
    for (const prop of ["specUrl=", "fileName=", "fileUrl="]) {
      assert.ok(
        call.slice(0, 300).includes(prop),
        `${page} does not pass ${prop} to PackageFileLinks`,
      );
    }
  }
});

test("external file links carry the noopener guard", () => {
  const source = readFileSync(COMPONENT, "utf8");
  const anchors = source.match(/<a\b[\s\S]*?>/g) ?? [];
  assert.ok(anchors.length >= 2, "expected a spec anchor and a file anchor");
  for (const anchor of anchors) {
    assert.match(anchor, /target="_blank"/);
    assert.match(anchor, /rel="noopener noreferrer"/);
  }
});

test("a package with nothing attached renders nothing", () => {
  // The component sits in a row on the deliverable page. An empty div would
  // put a gap under every package that has no file yet.
  const source = readFileSync(COMPONENT, "utf8");
  assert.match(source, /if \(!specUrl && !fileUrl && !hasName\) return null;/);
});

test("a file name with no URL is still shown, and says why it is not a link", () => {
  // Half-filled is the state that used to be invisible twice over: the name
  // was captured, nothing rendered it, and nothing said the URL was missing.
  const source = readFileSync(COMPONENT, "utf8");
  assert.match(source, /\(no link\)/);
});

test("the detail page explains the fields when the package has none", () => {
  const source = readFileSync(DETAIL_PAGE, "utf8");
  assert.match(source, /No spec or delivery file on this package/);
});
