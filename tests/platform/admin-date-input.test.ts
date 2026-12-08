/**
 * An empty <input type="date"> must not look filled in.
 *
 * WebKit paints today's date inside an empty date control. A producer creating
 * a project or an estimate reads that painted date, believes a start, end, or
 * valid-until date is set, and submits an empty string. The stored date is not
 * the date they saw. This is a data-integrity bug wearing a CSS costume, so
 * both halves are pinned here: the component's explicit empty state and the
 * stylesheet rule that suppresses the native segments while it holds.
 */
import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { AdminDateInput } from "../../components/admin/AdminDateInput";

const read = (rel: string) => readFileSync(join(process.cwd(), rel), "utf8");

test("an empty date renders as explicitly not set", () => {
  const markup = renderToStaticMarkup(
    createElement(AdminDateInput, {
      "aria-label": "Shoot start",
      value: "",
      onChange: () => {},
    })
  );

  assert.match(markup, /type="date"/);
  assert.match(markup, /value=""/);
  assert.match(markup, /data-empty="true"/);
  assert.match(markup, /data-date-empty-label="true"/);
  assert.match(markup, /Not set/);
});

test("a known date renders without the empty-state label", () => {
  const markup = renderToStaticMarkup(
    createElement(AdminDateInput, {
      "aria-label": "Shoot start",
      value: "2026-08-04",
      onChange: () => {},
    })
  );

  assert.match(markup, /value="2026-08-04"/);
  assert.match(markup, /data-empty="false"/);
  assert.ok(!markup.includes('data-date-empty-label="true"'));
  assert.ok(!markup.includes("Not set"));
});

test("the WebKit date segments are hidden only while the value is empty", () => {
  const css = read("app/globals.css");

  assert.ok(
    css.includes('.admin-date-input[data-empty="true"]::-webkit-datetime-edit'),
    "Without this rule WebKit still paints today's date into an empty control."
  );
  assert.ok(
    css.includes(
      '.admin-date-input[data-empty="true"]:focus::-webkit-datetime-edit'
    ),
    "The segments must come back on focus or the control cannot be typed into."
  );
});

test("project and estimate intake use the truthful control, not a raw date input", () => {
  const cases: [string, number][] = [
    ["app/app/production/projects/new/NewProjectForm.tsx", 2],
    ["app/app/project-engine/new/page.tsx", 4],
    ["app/app/estimates/EstimateBuilder.tsx", 1],
  ];

  for (const [rel, count] of cases) {
    const source = read(rel);
    assert.ok(
      source.includes('from "@/components/admin/AdminDateInput"'),
      `${rel} must import AdminDateInput.`
    );
    assert.equal(
      (source.match(/<AdminDateInput/g) ?? []).length,
      count,
      `${rel} should render ${count} AdminDateInput controls.`
    );
    assert.ok(
      !source.includes('type="date"'),
      `${rel} still has a raw date input, which paints today's date over an empty value in WebKit.`
    );
  }
});

/** Comments mention `<input type="date">` on purpose; only real JSX counts. */
function stripComments(source: string): string {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/(^|[^:])\/\/.*$/gm, "$1");
}

test("the producer-facing date fields on a live project use the truthful control", () => {
  // Every one of these stores what the producer sees. A start date, a hotel
  // check-out, a booking end, a rights window, a rate's effective date: WebKit
  // paints today into the empty control, the producer reads it as set, and an
  // empty string is what actually gets submitted.
  //
  // The booking START date is deliberately absent. It is genuinely required
  // and the form blocks on it, so an empty-state affordance there would be
  // answering a question nobody is left holding.
  const cases: [string, number][] = [
    ["app/app/people/[id]/StandingRateForm.tsx", 1],
    ["app/app/production/projects/[id]/ProjectDetailClient.tsx", 2],
    ["app/app/production/projects/[id]/tabs/OverviewTab.tsx", 2],
    ["app/app/production/projects/[id]/tabs/TravelTab.tsx", 2],
    ["app/app/production/projects/[id]/tabs/bookings/BookPersonForm.tsx", 1],
    ["app/app/production/projects/[id]/tabs/BudgetTab.tsx", 3],
  ];

  for (const [rel, count] of cases) {
    const source = read(rel);
    assert.ok(
      source.includes('from "@/components/admin/AdminDateInput"'),
      `${rel} must import AdminDateInput.`
    );
    assert.equal(
      (source.match(/<AdminDateInput/g) ?? []).length,
      count,
      `${rel} should render ${count} AdminDateInput controls.`
    );
  }

  const bookings = stripComments(
    read("app/app/production/projects/[id]/tabs/bookings/BookPersonForm.tsx")
  );
  assert.equal(
    (bookings.match(/type="date"/g) ?? []).length,
    1,
    "only the required booking start date stays a raw date input."
  );

  for (const [rel] of cases.filter(
    ([file]) => !file.endsWith("BookPersonForm.tsx")
  )) {
    assert.ok(
      !stripComments(read(rel)).includes('type="date"'),
      `${rel} still has a raw date input, which paints today's date over an empty value in WebKit.`
    );
  }
});
