import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const read = (file: string) => readFileSync(path.join(ROOT, file), "utf8");

// The walkthrough dock is fixed in the bottom right, where the binder keeps its
// divider tabs. These pin the hook and the rules that keep the button, the
// welcome card and the walkthrough list off the tabs on project pages.

test("the walkthrough dock carries the hook globals.css targets", () => {
  const bubble = read("components/onboarding/OnboardingBubble.tsx");
  assert.match(bubble, /<div data-walkthrough-dock /);
});

test("on desktop project pages the whole dock moves left of the 190px tab rail", () => {
  const css = read("app/globals.css");
  const rail = read("components/admin/production/project-shell/ProjectBinder.module.css");
  assert.match(rail, /padding-right: 190px;/);
  assert.match(
    css,
    /@media \(min-width: 1024px\) \{\s*body:has\(\.project-shell\) \[data-walkthrough-dock\] \{\s*right: calc\(1rem \+ 190px\);/,
  );
});

test("on tablet project pages the dock rides above the footer tabs", () => {
  const css = read("app/globals.css");
  assert.match(
    css,
    /@media \(min-width: 640px\) and \(max-width: 1023px\) \{\s*body:has\(\.project-shell\) \[data-walkthrough-dock\] \{\s*bottom: calc\(60px \+ env\(safe-area-inset-bottom, 0px\)\);/,
  );
});

test("the dock steps aside while either binder index is open", () => {
  const css = read("app/globals.css");
  const binder = read("components/admin/production/project-shell/ProjectBinder.tsx");
  assert.equal(binder.match(/role="dialog" aria-label="[^"]+" data-binder-index>/g)?.length, 2);
  assert.match(css, /body:has\(\[data-binder-index\]\) \[data-walkthrough-dock\] \{\s*display: none;/);
});
