/**
 * Outstanding, Overdue and Collected were a claim about the last 200 invoices.
 *
 * /app/financials/invoices read `take: 200` once and used that one read for
 * everything: the table, the three money tiles, and the "N invoices" count. The
 * page's own comment called the tiles "a claim about this producer's business".
 * A workspace past two hundred invoices got a smaller Outstanding than it was
 * owed, a smaller Collected than it had banked, an Overdue that could miss the
 * invoice actually past due, and a count frozen at 200 forever. Nothing on the
 * screen said any of it was a window.
 *
 * The reads are now split by what each is for:
 *
 *   TABLE     newest TABLE_WINDOW rows, rich include. A table is read, not
 *             audited, and it says so when it is not showing everything.
 *   TILES     every issued invoice, narrow select. Same query lib/backlog-ar.ts
 *             already runs for the AR report, example fixture dropped in the
 *             `where` and re-checked row-side.
 *   COUNTS    prisma count(). "200 invoices" was the read size, not the answer.
 *
 * The arithmetic test below is the one that matters: it is the difference
 * between the two approaches on a workspace that has outgrown the window.
 */
import { readFileSync } from "node:fs";
import test from "node:test";
import assert from "node:assert/strict";

import { sumRealProjectCents } from "../../lib/example-project";

const PAGE = "app/app/financials/invoices/page.tsx";
const read = () => readFileSync(PAGE, "utf8");

test("summing a window understates a workspace that has outgrown it", () => {
  // 250 invoices of $1,000 each, every one still open. The window is the last
  // 100. This is the whole defect in four lines.
  const all = Array.from({ length: 250 }, (_, index) => ({
    project: { id: `prj_${index}`, isExample: false },
    balanceCents: 100_000,
  }));
  const window = all.slice(0, 100);

  const fromWindow = sumRealProjectCents(
    window,
    (row) => row.project,
    (row) => row.balanceCents,
  );
  const fromEverything = sumRealProjectCents(
    all,
    (row) => row.project,
    (row) => row.balanceCents,
  );

  assert.equal(fromEverything, 25_000_000, "the workspace is owed $250,000");
  assert.equal(fromWindow, 10_000_000, "the window can only see $100,000");
  assert.equal(
    fromEverything - fromWindow,
    15_000_000,
    "$150,000 of real receivables went missing from the tile, silently",
  );
});

test("the table read is windowed and the tile read is not", () => {
  const source = read();
  // The rich read, the one with `include` and its payment rows, is what
  // must not run over every invoice a workspace has ever issued.
  assert.match(
    source,
    /include: \{[\s\S]{0,200}?payments: true,[\s\S]{0,80}?\},\s*orderBy: \{ createdAt: "desc" \},\s*take: TABLE_WINDOW,/,
    "the table's rich read must carry a take",
  );
  // and the tile read must cover the workspace, filtered to what a tile counts.
  assert.match(
    source,
    /where: \{\s*status: \{ notIn: \["draft", "void"\] \},\s*project: EXCLUDE_EXAMPLE_PROJECT_WHERE,\s*\}/,
    "the tiles must read every issued, non-fixture invoice",
  );
});

test("the tiles are summed from the tile read, never from the table rows", () => {
  const source = read();
  // `invoices` is the mapped table window. If a tile is ever summed from it
  // again, the page is back to describing a hundred rows as a business.
  assert.match(
    source,
    /const issued = data\.tileInvoices\.map\(/,
    "the summed set must come from the tile read",
  );
  for (const tile of ["outstandingCents", "paidCents"]) {
    assert.match(
      source,
      new RegExp(`const ${tile} = sumRealProjectCents\\(\\s*issued,`),
      `${tile} must sum the issued set`,
    );
  }
  assert.match(
    source,
    /const overdue = issued\.filter\(/,
    "overdue must be found in the issued set",
  );
  assert.doesNotMatch(
    source,
    /sumRealProjectCents\(\s*invoices,/,
    "`invoices` is the table window; no tile may be summed from it",
  );
});

test("the counts are counted", () => {
  const source = read();
  const counts = [...source.matchAll(/prisma\.clientInvoice\.count\(/g)];
  assert.ok(
    counts.length >= 3,
    `the total, the live count and the draft count each need their own count(); found ${counts.length}`,
  );
  assert.doesNotMatch(
    source,
    /const liveCount = invoices\.length/,
    "the count must not be the number of rows that happened to be read",
  );
  assert.doesNotMatch(
    source,
    /const exampleCount = invoices\.filter/,
    "same for the fixture count",
  );
});

test("a windowed table says it is windowed", () => {
  const source = read();
  assert.match(
    source,
    /const windowed = data\.totalCount > invoices\.length/,
    "the page must know when it is showing a window",
  );
  assert.match(
    source,
    /\{windowed \?/,
    "and must render something when it is",
  );
});

test("the money rule still runs row-side over the tile read", () => {
  const source = read();
  // The `where` drops the fixture already. The row-side check stays for the
  // reason lib/backlog-ar.ts keeps it: a row arriving through a relation the
  // filter did not cover still must not land in a total.
  assert.match(source, /sumRealProjectCents/);
  assert.match(source, /isSyntheticMoneyProject\(invoice\.project\)/);
});
