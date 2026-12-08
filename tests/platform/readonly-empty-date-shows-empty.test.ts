/**
 * A blank date on a document form must read as blank.
 *
 * Safari paints today's date inside an empty date control. On the public
 * signer page, a deal memo's read-only Work dates, left blank by the producer,
 * read 09/30/2026 while the field said "Work dates is required" underneath.
 * The document fields now use AdminDateInput, the product's existing answer
 * to the same WebKit behaviour on admin forms: the native segments are hidden
 * while the value is empty (app/globals.css) and the box says "Not set".
 */
import { strict as assert } from "node:assert";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { DateField, DateRangeField } from "../../components/documents/fields";

const count = (markup: string, needle: string) => markup.split(needle).length - 1;
const range = (value: string, readOnly: boolean) =>
  renderToStaticMarkup(
    createElement(DateRangeField, { name: "workDates", label: "Work dates", value, onChange: () => {}, readOnly }),
  );
const single = (value: string, readOnly: boolean) =>
  renderToStaticMarkup(
    createElement(DateField, { name: "shootDate", label: "Shoot date", value, onChange: () => {}, readOnly }),
  );

test("the signer's blank read-only work dates say Not set on both ends", () => {
  const markup = range("|", true);
  assert.equal(count(markup, 'data-empty="true"'), 2);
  assert.equal(count(markup, ">Not set<"), 2);
  assert.equal(count(markup, 'class="admin-date-input'), 2, "the globals.css rule that hides the painted date applies");
});

test("a half-filled range shows the date it has and Not set for the other", () => {
  const markup = range("2026-10-05|", true);
  assert.match(markup, /value="2026-10-05"/);
  assert.equal(count(markup, 'data-empty="true"'), 1);
  assert.equal(count(markup, ">Not set<"), 1);
});

test("a filled range shows no empty label", () => {
  const markup = range("2026-10-05|2026-10-06", true);
  assert.equal(count(markup, ">Not set<"), 0);
  assert.equal(count(markup, 'data-empty="false"'), 2);
});

test("an editable blank date is just as honest", () => {
  assert.equal(count(range("|", false), ">Not set<"), 2);
  assert.equal(count(single("", false), ">Not set<"), 1);
});

test("a single date: blank says Not set, filled keeps its value", () => {
  assert.equal(count(single("", true), ">Not set<"), 1);
  const filled = single("2026-10-05", true);
  assert.match(filled, /value="2026-10-05"/);
  assert.equal(count(filled, ">Not set<"), 0);
});

test("each box is named for its end of the range", () => {
  const markup = range("|", true);
  assert.match(markup, /aria-label="Work dates start"/);
  assert.match(markup, /aria-label="Work dates end"/);
});
