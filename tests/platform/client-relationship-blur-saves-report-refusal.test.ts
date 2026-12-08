/**
 * A blur-save that was refused is the hardest silence to notice.
 *
 * Every field on this card saves when it loses focus, and the input keeps
 * whatever the producer typed either way. So a refused save looked exactly
 * like a successful one: the value is on screen, the "saving..." chip has
 * gone, and the only difference is a "saved" tick that never appeared and was
 * going to disappear after 1.4 seconds regardless. Nothing is left to look at.
 *
 * They move on. Next time they open the card the old value is back. On the
 * billing address that is the version an invoice was addressed from, and
 * nobody involved has any reason to suspect the card.
 *
 * The failure is per-field, because the seven fields patch independently and a
 * card-level banner cannot say which one did not take. It sits in the same
 * corner the "saved" tick uses, so a producer watching for the tick finds this
 * instead of finding nothing, and it does not clear itself on a timer:
 * "saved" going away claims nothing, "not saved" going away claims the
 * problem is over.
 */
import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import test, { describe } from "node:test";

const FILE = "app/app/people/[id]/sections/ClientRelationshipSection.tsx";
const source = readFileSync(join(process.cwd(), FILE), "utf8");

function handlers(): { name: string; body: string }[] {
  return source
    .split(/\n(?=\s*(?:async function|function )\s)/)
    .map((body) => ({
      name: /(?:async function|function)\s+(\w+)/.exec(body)?.[1] ?? "(anonymous)",
      body,
    }));
}

describe("a blur-save that is refused says so", () => {
  test("the only write on this card reports a refusal", () => {
    const patch = handlers().find((h) => h.name === "patchContact");
    assert.ok(patch, "patchContact must still exist");
    assert.match(patch.body, /if \(!res\.ok\)/);
    assert.match(patch.body, /setFailed\(/);
    assert.match(patch.body, /catch \(err\)/, "a thrown request must report too");
    // Both paths, not just the non-ok one.
    assert.equal(
      (patch.body.match(/setFailed\(\{/g) ?? []).length,
      2,
      "the res.ok branch and the catch must both set a failure",
    );
  });

  test("the message says the card still holds the old value", () => {
    const patch = handlers().find((h) => h.name === "patchContact");
    // This is the fact the producer cannot see for themselves. The input in
    // front of them shows what they typed; the record does not.
    assert.match(patch!.body, /still holds the old value/);
    assert.equal(
      (patch!.body.match(/still holds the old value/g) ?? []).length,
      2,
      "both failure paths must say it",
    );
  });

  test("the failure does not clear itself on a timer", () => {
    const patch = handlers().find((h) => h.name === "patchContact");
    // 1400 is the "saved" flash and may stay. A timer on the failure would
    // reproduce the original defect with two extra seconds of warning.
    const timers = [...patch!.body.matchAll(/setTimeout\([\s\S]*?, (\d+)\)/g)].map(
      (m) => m[1],
    );
    assert.deepEqual(timers, ["1400"], "only the saved flash may time out");
    // Cleared when that same field is tried again, and only then.
    assert.match(patch!.body, /setFailed\(\(prev\) => \(prev\?\.field === field \? null : prev\)\)/);
  });

  test("every field block can show a failure", () => {
    // A block that takes saving and saved but not failure is a field whose
    // refusal renders nowhere.
    const blocks = [...source.matchAll(/<FieldBlock\n([\s\S]*?)>/g)].map((m) => m[1]);
    assert.equal(blocks.length, 4, `expected the four field blocks, found ${blocks.length}`);
    const undrawn = blocks.filter((b) => !/failure=\{failureFor\(/.test(b));
    assert.deepEqual(undrawn, [], "every FieldBlock must be handed a failure");

    // And FieldBlock has to draw it, in both places.
    assert.match(source, /failure\?: string \| null;/);
    assert.match(source, /\) : failure \? \(/, "the chip replaces the saved tick");
    assert.match(source, /\{failure \? \(\n\s*<p role="alert"/, "the sentence renders below");
  });

  test("the billing block covers all four of its fields", () => {
    // Street, city, state and zip are one visual block but four PatchFields.
    // Passing only one of them would leave three refusals invisible.
    assert.match(
      source,
      /failureFor\("billingStreet", "billingCity", "billingState", "billingZip"\)/,
    );
  });
});
