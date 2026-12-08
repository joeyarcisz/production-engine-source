/**
 * The wrap packet is the one screen whose job IS reporting what is absent.
 *
 * It is the document a producer hands over at the end of a job. Ten sections,
 * every one of them compiled from records made on a different screen, and seven
 * of them answered an empty project with a bare noun phrase: "No collection
 * notes.", "No archive records yet.", "No payroll closeout row." A producer
 * reading the packet to find out what still needs doing was told only that it
 * was not done.
 *
 * Two facts were missing from every one of them, and both are decided by
 * lib/wrap-packet.ts:
 *
 *   WHERE THE ROW COMES FROM. Each section maps to exactly one writer. Actuals
 *   and change orders are the Budget tab; closeouts, collections and archive are
 *   the project's own Wrap screens; delivery receipts and rights windows are
 *   Traffic. All seven are reachable from the packet, and none was named.
 *
 *   THAT THE PACKET IS A SNAPSHOT. contentJson is frozen when Compile runs.
 *   Writing the missing record does not change a packet that already exists, so
 *   a producer who fixes the gap and comes back sees the same empty section and
 *   reasonably concludes the product lost their work. Only a re-compile clears
 *   it, and the button is in the header.
 *
 * Section 5 was worse than bare: it listed the schema's own keys, `archive:cos`
 * and `learning:whatChangesNextTime`, on the one section that exists to tell a
 * producer what to go and fix.
 *
 * This guard checks the structure rather than pinning copy: every empty branch
 * routes somewhere real, and no section reports absence and stops. The wording
 * stays free to be edited.
 */
import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import test, { describe } from "node:test";

import { WRAP_PRESERVE_SET_CATEGORIES } from "../../lib/wrap-packet";

const VIEW = "components/admin/wrap/WrapPacketView.tsx";
const source = readFileSync(join(process.cwd(), VIEW), "utf8");

/** Comments stripped: this file's docblock quotes the strings it replaced. */
const code = source
  .replace(/\/\*[\s\S]*?\*\//g, "")
  .replace(/^\s*\/\/.*$/gm, "");

describe("no section of the packet reports absence and stops", () => {
  test("the strings that used to be whole empty states are gone", () => {
    // Each was the entire answer for one of the ten sections.
    const bare = [
      "No actualization summary computed.",
      "No approved change orders.",
      "No payroll closeout row.",
      "No collection notes.",
      "No outstanding rights windows.",
      "No delivery receipts yet.",
      "No archive records yet.",
    ];
    const survivors = bare.filter((phrase) =>
      new RegExp(`>\\s*${phrase.replace(/\./g, "\\.")}\\s*<`).test(code),
    );
    assert.deepEqual(
      survivors,
      [],
      `these say only that something is absent, on the screen whose purpose is saying what to do about it:\n${survivors.join("\n")}`,
    );
  });

  test("every empty section is an EmptyState, which cannot be written bare", () => {
    // components/app/EmptyState.tsx makes `detail` a required prop for exactly
    // this reason, so reaching for it is what stops the regression.
    const uses = [...code.matchAll(/<EmptyState/g)];
    assert.ok(
      uses.length >= 7,
      `seven sections can be empty on a real project; found ${uses.length} EmptyState uses`,
    );
  });

  test("each empty section routes to the screen that writes its rows", () => {
    // A link to a screen that cannot create the missing thing is worse than no
    // link, so these are the seven writers, not seven guesses.
    const writers = [
      "?tab=budget", // actuals, change orders, vendor commitments
      "/wrap/closeouts", // payroll closeout
      "/wrap/collections", // collection notes
      "/wrap/archive", // archive records, and section 5's archive gaps
      "/wrap/learning", // section 5's two learning questions
      "/traffic/rights", // rights windows
      "/traffic", // delivery receipts
    ];
    const missing = writers.filter((href) => !code.includes(href));
    assert.deepEqual(
      missing,
      [],
      `these writers are named in lib/wrap-packet.ts but unreachable from the packet: ${missing.join(", ")}`,
    );
    // All of them hang off the project the packet belongs to.
    assert.match(
      code,
      /const project = `\/app\/production\/projects\/\$\{packet\.projectId\}`;/,
      "the links must be built from the packet's own project, not the current URL",
    );
  });

  test("a zero-invoice project gets a sentence, not six zeroes", () => {
    // Section 3 renders a Record<state, number> that is always fully populated,
    // so an untouched project showed a tidy grid of zeroes and a Total of 0.
    assert.match(
      code,
      /content\.vendorInvoiceStatus\.total === 0 \? \(/,
      "the all-zero case needs its own branch or the section reads as data",
    );
  });
});

describe("the packet says it is a snapshot", () => {
  test("the header explains that a later record needs a re-compile", () => {
    const header = code.slice(0, code.indexOf('Section title="1.'));
    assert.match(
      header,
      /re-compile/i,
      "compiledAt is a freeze, and a producer who fixes a gap and returns must be told why the section is still empty",
    );
  });
});

describe("section 5 names what is missing in a producer's words", () => {
  test("the machine keys are translated", () => {
    assert.match(
      code,
      /function formatMissingItem\(/,
      "lib/wrap-packet.ts writes `archive:<category>` and `learning:<field>`; the packet must not render them raw",
    );
    assert.match(code, /\{formatMissingItem\(item\)\}/);
    assert.doesNotMatch(
      code,
      /<span>\{item\}<\/span>/,
      "the raw key must not be rendered",
    );
  });

  test("every preserve-set category has a label", () => {
    // lib/wrap-packet.ts loops WRAP_PRESERVE_SET_CATEGORIES to build the list,
    // so a category added there without a label here falls through as a slug.
    const table = /const PRESERVE_SET_LABELS: Record<string, string> = \{([\s\S]*?)\n\};/.exec(
      code,
    );
    assert.ok(table, "PRESERVE_SET_LABELS must exist");
    const labelled = [...table[1].matchAll(/^\s*([a-z_]+):/gm)].map((m) => m[1]);
    const unlabelled = WRAP_PRESERVE_SET_CATEGORIES.filter(
      (category) => !labelled.includes(category),
    );
    assert.deepEqual(
      unlabelled,
      [],
      `these preserve-set categories would render as raw slugs: ${unlabelled.join(", ")}`,
    );
  });

  test("both learning fields are translated too", () => {
    for (const field of ["whatFailed", "whatChangesNextTime"]) {
      assert.ok(
        code.includes(`learning:${field}`),
        `lib/wrap-packet.ts can push learning:${field} and the packet must have a phrase for it`,
      );
    }
  });
});
