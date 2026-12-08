import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";
import {
  BINDER_PHASES,
  SECTION_NUMBER,
  SUBPAGE_TAB,
  binderActiveTab,
  binderHref,
} from "@/components/admin/production/project-shell/projectBinderSections";

/*
 * The binder's divider tabs link to `?tab=` sections of the project page and
 * light up for the section in view. A tab id the page does not know would open
 * the default section under the wrong divider, and a sub-page mapped to a tab
 * that is not a divider would light nothing. These checks keep the dividers,
 * the page's tab ids and the sub-page map in step.
 */

const root = process.cwd();
const projectDir = path.join(root, "app/app/production/projects/[id]");
const id = "p1";
const base = `/app/production/projects/${id}`;
const tabs = BINDER_PHASES.flatMap((p) => p.items.map((s) => s.tab));

test("every divider is a distinct section the project page knows", () => {
  const client = readFileSync(path.join(projectDir, "ProjectDetailClient.tsx"), "utf8");
  assert.equal(new Set(tabs).size, tabs.length);
  assert.equal(tabs.length, 16);
  for (const tab of tabs) assert.ok(client.includes(`"${tab}"`), `unknown tab ${tab}`);
  const codes = BINDER_PHASES.flatMap((p) => p.items.map((s) => s.code));
  assert.equal(new Set(codes).size, codes.length);
  for (const code of codes) assert.match(code, /^[A-Z]{3}$/);
});

test("sections number 01 to 16 in binder order", () => {
  tabs.forEach((tab, i) => assert.equal(SECTION_NUMBER.get(tab), i + 1));
});

test("every sub-page maps to a real route and a real divider", () => {
  for (const [segment, tab] of Object.entries(SUBPAGE_TAB)) {
    assert.ok(existsSync(path.join(projectDir, segment)), `no route ${segment}`);
    assert.ok(tabs.includes(tab), `${segment} maps to ${tab}, not a divider`);
  }
});

test("the open divider follows the URL", () => {
  assert.equal(binderActiveTab(id, base, "crew"), "crew");
  assert.equal(binderActiveTab(id, base, null), "overview");
  assert.equal(binderActiveTab(id, `${base}/budget`, null), "budget");
  assert.equal(binderActiveTab(id, `${base}/change-orders/co1`, null), "budget");
  assert.equal(binderActiveTab(id, `${base}/change-orders/new`, null), "budget");
  assert.equal(binderActiveTab(id, `${base}/callsheets/cs1`, null), "callsheets");
  assert.equal(binderActiveTab(id, `${base}/review/r1`, null), "portal");
  assert.equal(binderActiveTab(id, `${base}/book`, null), null);
  assert.equal(binderActiveTab(id, "/app/production/projects/p10", "crew"), null);
  assert.equal(binderActiveTab(id, "/app/production/projects", null), null);
});

test("a divider with its own page links there, and that page lights the same divider", () => {
  const sections = BINDER_PHASES.flatMap((p) => p.items);
  const today = sections.find((s) => s.tab === "command");
  assert.equal(today?.path, "shoot");
  for (const s of sections) {
    const link = binderHref(id, s);
    if (!s.path) {
      assert.equal(link, `${base}?tab=${s.tab}`);
      continue;
    }
    assert.equal(link, `${base}/${s.path}`);
    assert.ok(existsSync(path.join(projectDir, s.path, "page.tsx")), `no page for ${s.path}`);
    assert.equal(binderActiveTab(id, link, null), s.tab);
  }
});
