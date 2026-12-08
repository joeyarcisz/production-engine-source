import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { decidePathAccess } from "../../lib/section-permissions";
import AddQuoteButton from "../../components/vendors/AddQuoteButton";

const page = readFileSync("app/app/vendors/quotes/page.tsx", "utf8");
const button = readFileSync("components/vendors/AddQuoteButton.tsx", "utf8");
// The form and its POST live with the empty-state panel that shares it.
const fields = readFileSync("components/vendors/LogVendorQuoteForm.tsx", "utf8");

/** Rendered code only, so history in the comments does not trip a match. */
const code = (source: string) =>
  source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");

/**
 * The Quotes list logged a quote from a form that sat open at the top of the
 * list, a different shape from every sibling page's header button. One "Add a
 * quote" button now sits on the header, opening one sheet with a row per real
 * way in: write the price down here, or open the job whose Budget tab brings
 * you back scoped to it. Both were doors the queue already had.
 */

test("the header mounts one add button, wired to the access flags", () => {
  assert.match(page, /<AddQuoteButton\b/);
  assert.match(page, /canCreate=\{canCreate\}/);
  assert.match(page, /canOpenProjects=\{canOpenProjects\}/);
  // The ?vendor= deep link that pre-opened the old inline form is carried to
  // the button rather than dropped with the form it used to open.
  assert.match(page, /autoOpen=\{quotes\.length > 0 && Boolean\(scopedVendor\)\}/);
});

test("the sheet reaches the real doors and nothing invented", () => {
  // The log-a-quote door is the shared form, which posts the create.
  assert.match(button, /VendorQuoteFields/);
  assert.match(fields, /"\/api\/vendor-quotes"/);
  assert.match(fields, /method: "POST"/);
  // The second door is the project's Budget tab, reached through the list.
  assert.match(button, /\/app\/production\/projects/);
  // Logging one draws nothing without the create door.
  assert.match(code(button), /if \(!canCreate\) return null/);
  assert.match(code(button), /canOpenProjects \?/);
  // The sheet decides no access itself; the page does, once.
  assert.doesNotMatch(code(button), /decidePathAccess|sections/);
});

test("the page gates each door by the predicate that guards it", () => {
  // Creating a quote is admin-only, so the page asks about the POST, not a page.
  assert.match(
    page,
    /decidePathAccess\(\s*"\/api\/vendor-quotes",\s*authority,\s*"POST",?\s*\)/,
  );
  assert.match(
    page,
    /decidePathAccess\(\s*"\/app\/production\/projects",\s*authority,?\s*\)/,
  );
  assert.ok(existsSync("app/api/vendor-quotes/route.ts"));
  assert.ok(existsSync("app/app/production/projects/page.tsx"));
});

test("the button mounts, and hides entirely without the create door", () => {
  const shown = renderToStaticMarkup(
    createElement(AddQuoteButton, {
      canCreate: true,
      canOpenProjects: true,
      vendors: [{ id: "v1", name: "Acme Grip" }],
      projects: [],
    }),
  );
  assert.match(shown, />Add a quote</);
  const hidden = renderToStaticMarkup(
    createElement(AddQuoteButton, {
      canCreate: false,
      canOpenProjects: true,
      vendors: [{ id: "v1", name: "Acme Grip" }],
      projects: [],
    }),
  );
  assert.equal(hidden, "", "a member who cannot create one is offered no button");
});

test("access decides who is offered which door", () => {
  type Access = Parameters<typeof decidePathAccess>[1];
  const decide = (
    path: string,
    sections: Access["sections"],
    role: Access["role"] = "MEMBER",
    method?: string,
  ) => decidePathAccess(path, { role, sections }, method).allow;

  // An owner gets both doors.
  assert.equal(decide("/api/vendor-quotes", [], "OWNER", "POST"), true);
  assert.equal(decide("/app/production/projects", [], "OWNER"), true);

  // Logging a quote is admin-only: seeing the queue is not enough to write one.
  assert.equal(decide("/api/vendor-quotes", ["resources"], "MEMBER", "POST"), false);

  // The production section is the roster door; resources alone does not open it.
  assert.equal(decide("/app/production/projects", ["production"], "MEMBER"), true);
  assert.equal(decide("/app/production/projects", ["resources"], "MEMBER"), false);
});
