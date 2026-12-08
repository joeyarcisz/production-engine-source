/**
 * A warning light wired to the newest hundred rows is not a warning light.
 *
 * The three vendor money queues each ran ONE capped read and used it twice:
 * once to fill the lists, once to compute the numbers in the header. Past the
 * cap the header stopped describing the workspace and started describing a
 * window, without saying so.
 *
 *   /app/vendors/purchase-orders   Authorized and Invoiced understated, and
 *                                  "Over: 0" while an over-invoiced PO sat
 *                                  outside the window.
 *   /app/vendors/commitments       Committed understated, and "Needs PO: 0"
 *                                  while an unauthorized booking sat outside.
 *   /app/vendors/invoices          Exposure understated, and "Overdue: 0"
 *                                  while an invoice went unpaid past its due
 *                                  date outside the window.
 *   /app/vendors/quotes            Active and Accepted counted inside the
 *                                  hundred most recently updated quotes, and
 *                                  Quoted summed over the same hundred.
 *                                  "Active" is the tile a producer reads to
 *                                  decide there is nothing left to chase.
 *
 * Two of those three are counts a producer acts on. The dollars were wrong;
 * the zeros were worse, because a zero reads as all clear.
 *
 * Each page now reads its header separately, an aggregate or a count where
 * the answer is a column, a narrow findMany where it is a comparison or a
 * derived state, and says under the header when the lists below it are
 * showing less than the numbers counted.
 *
 * This is the same defect /app/financials/invoices had, fixed the same way;
 * tests/platform/invoice-tiles-read-every-invoice.test.ts carries the
 * arithmetic that shows what a window costs.
 */
import { readFileSync } from "node:fs";
import test from "node:test";
import assert from "node:assert/strict";

/**
 * Each queue, the local its lists are built from, and the identifiers its
 * header must use instead.
 *
 * `listLocals` is the mapped window and everything sliced out of it. If a
 * header metric is ever computed from one of them again, the page is back to
 * calling a hundred rows a workspace. The sliced names have to be listed too:
 * this page's tiles read `activeQuotes.length`, not `quotes.length`, so a
 * check that only knew the base name would have watched it happen.
 */
const QUEUES = [
  {
    page: "app/app/vendors/purchase-orders/page.tsx",
    listLocals: ["orders", "overAuthorized", "openOrders"],
    windowConst: "PO_TABLE_WINDOW",
    headerValues: ["openOrderCount", "overAuthorizedCount", "authorizedValue", "invoicedValue"],
  },
  {
    page: "app/app/vendors/commitments/page.tsx",
    listLocals: ["commitments"],
    windowConst: "COMMITMENT_TABLE_WINDOW",
    headerValues: ["liveCount", "needsPoCount", "committedValue"],
  },
  {
    page: "app/app/vendors/invoices/page.tsx",
    listLocals: ["invoices"],
    windowConst: "INVOICE_TABLE_WINDOW",
    headerValues: ["unpaidCount", "overdueCount", "readyCount", "totalUnpaid"],
  },
  {
    page: "app/app/vendors/quotes/page.tsx",
    listLocals: ["quotes", "activeQuotes", "acceptedQuotes", "closedQuotes"],
    windowConst: "QUOTE_LIST_WINDOW",
    headerValues: ["activeCount", "acceptedCount", "quotedAmount"],
  },
] as const;

/** The `<Metric ... value={X} />` expressions a page renders. */
function metricValues(source: string): string[] {
  return [...source.matchAll(/<Metric[^>]*?value=\{([^}]*)\}/g)].map((hit) =>
    hit[1].trim(),
  );
}

test("every header metric is one the page read separately", () => {
  const offences: string[] = [];
  for (const { page, headerValues } of QUEUES) {
    const source = readFileSync(page, "utf8");
    const values = metricValues(source);
    assert.ok(values.length > 0, `${page} must render Metric tiles`);
    for (const value of values) {
      const named = headerValues.some((name) => value.includes(name));
      if (!named) offences.push(`${page}: value={${value}}`);
    }
  }
  assert.deepEqual(
    offences,
    [],
    `these header numbers are not built from a workspace-wide read:\n${offences.join("\n")}`,
  );
});

test("no header metric counts the rows that happened to be listed", () => {
  const offences: string[] = [];
  for (const { page, listLocals } of QUEUES) {
    const source = readFileSync(page, "utf8");
    for (const value of metricValues(source)) {
      // `<local>.length` or a filter over it, straight into a tile.
      if (listLocals.some((local) => new RegExp(`\\b${local}\\b`).test(value))) {
        offences.push(`${page}: value={${value}}`);
      }
    }
  }
  assert.deepEqual(
    offences,
    [],
    `these read the list window, not the workspace:\n${offences.join("\n")}`,
  );
});

test("the list read is windowed by a named constant", () => {
  for (const { page, windowConst } of QUEUES) {
    const source = readFileSync(page, "utf8");
    assert.match(
      source,
      new RegExp(`const ${windowConst} = \\d+;`),
      `${page} must name its list size`,
    );
    assert.match(
      source,
      new RegExp(`take: ${windowConst},`),
      `${page} must use it on the rich read`,
    );
    // A bare `take: 100` next to a named one means a second read got missed.
    assert.doesNotMatch(
      source,
      /take: 100,/,
      `${page} still has an unnamed hundred-row cap`,
    );
  }
});

test("a windowed page says the lists are showing less than the header counted", () => {
  for (const { page } of QUEUES) {
    const source = readFileSync(page, "utf8");
    assert.match(
      source,
      /const windowed = /,
      `${page} must know when its lists are short of the count`,
    );
    assert.match(
      source,
      /\{windowed \?/,
      `${page} must say so on screen`,
    );
  }
});

test("the sourcing header reads carry the same filter as its list", () => {
  // This page's rule is wider than the other three: a quote with no project at
  // all still counts, because producers price options before a job is booked.
  // Writing that rule out four times is how the header and the lists drift
  // apart, so it lives in one constant every read must use.
  // The rule lives in lib/sourcing-scope.ts since the page learned to open for
  // one project (?project=<id>): the same function answers both scopes, so the
  // header and the lists still cannot disagree.
  const source = readFileSync("app/app/vendors/quotes/page.tsx", "utf8");
  const scope = readFileSync("lib/sourcing-scope.ts", "utf8");

  assert.match(
    scope,
    /\): Prisma\.VendorQuoteWhereInput \{[\s\S]*OR: \[\{ projectId: null \}, \{ project: \{ deletedAt: null \} \}\]/,
    "the shared where clause must stay typed, or a bad filter reaches Prisma at runtime instead of tsc",
  );
  assert.equal(
    [...(source + scope).matchAll(/OR: \[\{ projectId: null \}/g)].length,
    1,
    "the rule must be written once; a second copy is where the header and the lists start disagreeing",
  );
  assert.match(
    source,
    /const LIVE_QUOTES = sourcingQuoteWhere\(/,
    "the page must take its filter from the shared rule",
  );

  const reads = [...source.matchAll(/where: (?:LIVE_QUOTES|\{ \.\.\.LIVE_QUOTES)/g)];
  assert.ok(
    reads.length >= 4,
    `every vendorQuote read must go through it; found ${reads.length}`,
  );
});

test("the money reads are still scoped to live projects", () => {
  // Every one of these queues excludes soft-deleted projects in its list read.
  // The header reads have to carry the same filter or the two disagree, which
  // is a subtler version of the bug being fixed.
  for (const { page } of QUEUES.slice(0, 2)) {
    const source = readFileSync(page, "utf8");
    const scoped = [...source.matchAll(/project: \{ deletedAt: null \}/g)];
    assert.ok(
      scoped.length >= 2,
      `${page} must filter deleted projects on the header reads as well as the list read`,
    );
  }
});
