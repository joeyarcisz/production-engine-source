import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

/**
 * The production book has two front doors. `/book-preview/[id]` is behind a
 * session and defaults to showing rates; `/book/[token]` is a public share
 * link and pins `includeRates` to false, because the client holding that link
 * must not read what the production pays its crew, its vendors, or its
 * locations.
 *
 * LocationsSection took no gate at all, so the location day rate rendered on
 * the public link under a "Daily Rate" heading while every other rate on the
 * same page was correctly withheld. A client could read the cost side of a
 * line they were being billed for.
 *
 * These are lexical source checks. They cannot prove a component is correct;
 * they prove that a section rendering money at least receives a gate, which is
 * the specific thing that was missing and the specific thing a new section
 * would forget.
 */

const COMPONENT = "components/production-book/ProductionBook.tsx";
const PUBLIC_ROUTE = "app/book/[token]/page.tsx";

test("every production book section that renders money is behind a gate", () => {
  const source = readFileSync(COMPONENT, "utf8");
  // Top-level function declarations. The leading newline anchors on the
  // declaration rather than on nested arrow functions inside a component.
  const blocks = source.split("\nfunction ").slice(1);
  const ungated: string[] = [];
  for (const block of blocks) {
    const name = block.split("(")[0].split("<")[0].trim();
    if (!name.endsWith("Section")) continue;
    if (!/format(Currency|Cents)\(/.test(block)) continue;
    if (/include(Rates|Budget)/.test(block)) continue;
    ungated.push(name);
  }
  assert.deepEqual(
    ungated,
    [],
    `these sections render money with no includeRates/includeBudget gate: ${ungated.join(", ")}`,
  );
});

test("the public share link withholds rates and the budget", () => {
  const source = readFileSync(PUBLIC_ROUTE, "utf8");
  assert.match(source, /const includeRates = false;/);
  assert.match(source, /const includeBudget = false;/);
  // A query param would let anyone holding a clean link append ?rates=1.
  assert.doesNotMatch(source, /searchParams[\s\S]*rates/);
});

test("locations receive the same gate the other rate sections do", () => {
  const source = readFileSync(COMPONENT, "utf8");
  for (const section of [
    "LocationsSection",
    "CrewContactsSection",
    "EquipmentManifestSection",
  ]) {
    assert.match(
      source,
      new RegExp(`<${section} project=\\{project\\} includeRates=\\{includeRates\\} />`),
      `${section} must be passed includeRates where the book is assembled`,
    );
  }
});
