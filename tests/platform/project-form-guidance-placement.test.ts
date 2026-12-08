import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import ts from "typescript";

const ROOT = path.resolve(import.meta.dirname, "../..");
const cases = [
  ["shotlists/new/page.tsx", "NewShotListForm"],
  ["shotlists/[shotListId]/shots/new/page.tsx", "ShotForm"],
  ["shotlists/[shotListId]/shots/[shotId]/page.tsx", "ShotForm"],
  ["shotlists/[shotListId]/import/page.tsx", "ShotImportForm"],
  ["shoot-day-schedules/[scheduleId]/blocks/new/page.tsx", "ScheduleBlockForm"],
  ["shoot-day-schedules/[scheduleId]/blocks/[blockId]/page.tsx", "ScheduleBlockForm"],
] as const;

for (const [relative, form] of cases) {
  test(`${relative}: task form leads and exactly one shared guide remains`, () => {
    const filename = path.join(ROOT, "app/app/production/projects/[id]", relative);
    const text = readFileSync(filename, "utf8");
    const source = ts.createSourceFile(filename, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
    const wrappers: ts.JsxElement[] = [];
    function visit(node: ts.Node) {
      if (ts.isJsxElement(node) && node.openingElement.tagName.getText(source) === "AdminPaperPage") wrappers.push(node);
      ts.forEachChild(node, visit);
    }
    visit(source);
    assert.equal(wrappers.length, 1, "Keep one paper wrapper for the working form");
    const wrapper = wrappers[0];
    // The per-page help block, the `guidance` prop, and the PageGuidance
    // component were all removed deliberately in #385. This test was written
    // before that landed and used to assert their placement here. What it is
    // really protecting is the rest: one wrapper, the task form leading it, and
    // the two branches below that are easy to drop in a refactor.
    const children = wrapper.children.filter((node) => ts.isJsxSelfClosingElement(node)).map((node) => node.tagName.getText(source));
    assert.deepEqual(children, [form], "The working form must lead the page");
    assert.equal((text.match(/<PageGuidance\b/g) ?? []).length, 0, "PageGuidance was removed in #385; it must not come back here");
    assert.match(text, /ClosedProjectNotice/, "Preserve the closed-project recovery branch");
    assert.match(text, /runPageInTenantScope/, "Preserve tenant-scoped execution");
  });
}

test("the shared paper surface no longer carries a guidance block", () => {
  // #385 removed the per-page help block from every paper surface. Asserting
  // its absence keeps the deletion deliberate: reintroducing it would put a
  // second guide above every form this suite covers.
  const paper = readFileSync(path.join(ROOT, "components/admin/AdminPaper.tsx"), "utf8");
  assert.doesNotMatch(paper, /guidance/i);
  assert.doesNotMatch(paper, /PageGuidance/);
});
