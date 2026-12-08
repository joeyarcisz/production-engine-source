import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { decidePathAccess } from "../../lib/section-permissions";
import CrewInvoiceAddButton from "../../components/admin/CrewInvoiceAddButton";

const page = readFileSync("app/app/crew-invoices/page.tsx", "utf8");
const list = readFileSync("components/admin/CrewInvoiceList.tsx", "utf8");
const button = readFileSync("components/admin/CrewInvoiceAddButton.tsx", "utf8");

/** Rendered code only, so the history in the comments does not trip a guard. */
const code = (source: string) =>
  source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");

/**
 * The Crew Invoices list had no way to add one; the ways to raise a crew
 * invoice were scattered across the bare document route, a project's Documents
 * tab, and the Invoice link on a project's Crew tab. One "Add a crew invoice"
 * button now sits on the list header, opening one sheet with a row per real
 * way in. Each way ends on the same document route.
 */

test("the list mounts one add button, wired to the access flags", () => {
  assert.match(list, /<CrewInvoiceAddButton\b/);
  assert.match(list, /canCreate=\{canCreate\}/);
  assert.match(list, /canOpenProjects=\{canOpenProjects\}/);
});

test("the sheet reaches the real create doors and nothing invented", () => {
  assert.match(button, /template=crew-invoice/);
  assert.match(button, /\/app\/production\/projects/);
  // Creating one is a document; the button draws nothing without that door.
  assert.match(code(button), /if \(!canCreate\) return null/);
  assert.match(code(button), /canOpenProjects \?/);
  // The sheet decides no access itself; the page does, once.
  assert.doesNotMatch(code(button), /decidePathAccess|sections/);
});

test("the page gates each door by the predicate that guards it", () => {
  assert.match(page, /decidePathAccess\(\s*"\/app\/documents\/new"/);
  assert.match(page, /decidePathAccess\(\s*"\/app\/production\/projects"/);
  const bareDoor = `app${"/app/documents/new".replace(/^\/app/, "/app")}`;
  assert.ok(existsSync("app/app/documents/new/page.tsx"), `no page at ${bareDoor}`);
  assert.ok(existsSync("app/app/production/projects/page.tsx"));
});

test("the button mounts, and hides entirely without the create door", () => {
  const shown = renderToStaticMarkup(
    createElement(CrewInvoiceAddButton, {
      canCreate: true,
      canOpenProjects: true,
    }),
  );
  assert.match(shown, />Add a crew invoice</);
  const hidden = renderToStaticMarkup(
    createElement(CrewInvoiceAddButton, {
      canCreate: false,
      canOpenProjects: true,
    }),
  );
  assert.equal(hidden, "", "a member who cannot create one is offered no button");
});

test("access decides who is offered which door", () => {
  type Access = Parameters<typeof decidePathAccess>[1];
  const decide = (
    path: string,
    sections: Access["sections"],
    role: Access["role"] = "FIELD_PRODUCER",
  ) => decidePathAccess(path, { role, sections }).allow;

  // An owner gets both doors.
  assert.equal(decide("/app/documents/new", [], "OWNER"), true);
  assert.equal(decide("/app/production/projects", [], "OWNER"), true);

  // Seeing the list (crew_invoices) does not by itself let you create one.
  assert.equal(decide("/app/documents/new", ["crew_invoices"]), false);

  // The documents section is the create door; production adds the roster path.
  assert.equal(decide("/app/documents/new", ["documents"]), true);
  assert.equal(decide("/app/production/projects", ["documents"]), false);
  assert.equal(decide("/app/production/projects", ["documents", "production"]), true);
});
