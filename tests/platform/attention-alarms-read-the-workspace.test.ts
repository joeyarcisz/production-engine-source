/**
 * Two attention alarms counted rows that had fitted in a list, and one of them
 * could never fire at all.
 *
 * OVER THE APPROVED AMOUNT. /app/financials/procurement read the twelve most
 * recently issued open purchase orders for its list, then counted the
 * over-invoiced ones in that same twelve. A workspace with a thirteenth open PO
 * could be over its approved spend and never be told.
 *
 * DUE WITHIN 14 DAYS. Worse than a cap: the wrong question. The page took the
 * sixteen EARLIEST-DUE open commitments and then filtered them to the next
 * fourteen days. A workspace carrying sixteen already-overdue commitments got
 * sixteen past-due rows, none of them inside the window, so the alarm stayed
 * silent forever. The backlog that makes the warning matter was exactly what
 * suppressed it. It is a date question now, asked of the database.
 *
 * READY TO ISSUE / READY TO CLOSE OUT. /app/financials/payroll counted the
 * states present in its twenty-row list, so a workspace carrying more than
 * twenty open closeouts under-reported the work waiting on it.
 *
 * Same family as the vendor queues and the invoice tiles
 * (tests/platform/headline-metrics-read-the-workspace.test.ts,
 * tests/platform/invoice-tiles-read-every-invoice.test.ts). A count in an
 * alarm is a claim about the workspace, and it has to be read from one.
 */
import { readFileSync } from "node:fs";
import test from "node:test";
import assert from "node:assert/strict";

const PROCUREMENT = "app/app/financials/procurement/page.tsx";
const PAYROLL = "app/app/financials/payroll/page.tsx";
const read = (file: string) => readFileSync(file, "utf8");

/** The interpolated expressions inside every `title:` on an attention item. */
function alarmTitles(source: string): string[] {
  return [...source.matchAll(/title: `([^`]*)`/g)].map((hit) => hit[1]);
}

test("no attention alarm counts the rows a list happened to render", () => {
  const listLocals: Record<string, string[]> = {
    [PROCUREMENT]: ["livePurchaseOrders", "liveDueSoon", "dueSoon", "openPurchaseOrders", "commitmentEvents"],
    [PAYROLL]: ["readyCloseouts", "issuedCloseouts", "closeouts"],
  };
  const offences: string[] = [];
  for (const [file, locals] of Object.entries(listLocals)) {
    for (const title of alarmTitles(read(file))) {
      for (const local of locals) {
        if (new RegExp(`\\$\\{${local}\\.length`).test(title)) {
          offences.push(`${file}: ${title}`);
        }
      }
    }
  }
  assert.deepEqual(
    offences,
    [],
    `these alarms count a window and read as a claim about the workspace:\n${offences.join("\n")}`,
  );
});

test("due-soon is a date range the database answers, not a slice of a backlog", () => {
  const source = read(PROCUREMENT);
  // The bug was `orderBy: dueDate asc, take: N` followed by a 0-14 day filter.
  // The read has to carry the window itself, or a backlog of overdue rows
  // consumes the take before the window is reached.
  assert.match(
    source,
    /dueDate: dueSoonBounds\(\),/,
    "the due-soon read must bound itself by date",
  );
  assert.match(
    source,
    /function dueSoonBounds\(\)[\s\S]{0,240}?gte: new Date\(nowMs - MS_PER_DAY\),[\s\S]{0,80}?lte: new Date\(nowMs \+ 15 \* MS_PER_DAY\),/,
    "and the window is a fortnight ahead, loose by a day on each side",
  );
  // Loose by a day on each side on purpose; daysUntil still decides.
  assert.match(
    source,
    /const dueSoonCount = dueSoonEntries\.filter\(/,
    "and the exact arithmetic stays in daysUntil",
  );
});

test("over-authorization is counted across every open purchase order", () => {
  const source = read(PROCUREMENT);
  assert.match(
    source,
    /const overCommittedCount = allOpenPurchaseOrders\.filter\(/,
    "the alarm must read the workspace-wide set",
  );
  // Narrow enough to run over the whole table: two integers and the project
  // reference the fixture rule needs.
  assert.match(
    source,
    /select: \{\s*id: true,\s*amountCents: true,\s*project: \{ select: \{ id: true, isExample: true \} \},\s*invoices: \{ select: \{ amountCents: true \} \},\s*\}/,
    "and must not pull the rich shape to do it",
  );
});

test("payroll counts its closeout states in the database", () => {
  const source = read(PAYROLL);
  const counts = [...source.matchAll(/prisma\.payrollCloseout\.count\(/g)];
  assert.ok(
    counts.length >= 3,
    `ready, issued and the open total each need their own count(); found ${counts.length}`,
  );
  assert.match(source, /const CLOSEOUT_WINDOW = \d+;/, "the list size must be named");
  assert.match(source, /take: CLOSEOUT_WINDOW,/);
});

test("a windowed payroll list says the counts read further than it does", () => {
  const source = read(PAYROLL);
  assert.match(source, /const windowed = openCloseoutCount > closeouts\.length/);
  assert.match(source, /\{windowed \?/);
});
