import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

/**
 * The estimator prompt states the same facts more than once, on purpose: a
 * narrative rates section for the model to reason from, a reference table, and
 * the tool-calling rules that show how to encode a rate. That repetition is
 * what makes the prompt work, and it is also how it rots. One copy gets
 * updated and the others do not, and the model is handed a document that
 * contradicts itself with no error anywhere.
 *
 * That happened. `lib/estimator-prompt.ts` carried "mileage $0.67/mile (2026
 * IRS)" in the travel section while the reference table and the tool rules
 * both said $0.76. The donor has no $0.67 anywhere, so this was the twin's own
 * drift, and it was live: every estimate generated from that prompt was
 * reasoning from two different federal mileage rates at once.
 *
 * These assertions are deliberately about INTERNAL CONSISTENCY, not about what
 * the correct rate is. Rates change every year, and a test that hardcodes the
 * right answer is one more copy to forget. What must never happen is the
 * prompt disagreeing with itself.
 */

const PROMPT = readFileSync("lib/estimator-prompt.ts", "utf8");
const LINE_ITEM = readFileSync("lib/line-item.ts", "utf8");

/**
 * Dollar-and-cents figures written as a per-mile rate, e.g. "$0.76/mile".
 *
 * Bounded to a plausible band. Comments in these files deliberately show WRONG
 * values to explain a bug that was fixed once ("read it as $0.0072/mi, 100x
 * under"), and a guard that flags a documented failure example as drift is a
 * guard someone deletes. No federal mileage rate has ever been under a dime or
 * over a few dollars, so anything outside the band is an illustration rather
 * than a claim about the current rate.
 */
const PLAUSIBLE_MIN = 0.1;
const PLAUSIBLE_MAX = 5;
function mileageRates(source: string): string[] {
  return [...source.matchAll(/\$(\d+\.\d+)\s*\/\s*mi(?:le)?\b/gi)]
    .map((match) => match[1])
    .filter((raw) => {
      const value = Number(raw);
      return value >= PLAUSIBLE_MIN && value <= PLAUSIBLE_MAX;
    });
}

/** The cents integer a PER_MILE unitRate example encodes, e.g. "unitRate: 76". */
function mileageUnitRates(source: string): string[] {
  return [...source.matchAll(/\$0\.(\d+)\s*\/\s*mile\s*(?:=|→|->)\s*unitRate:\s*(\d+)/gi)]
    .map((match) => [match[1], match[2]] as const)
    // Keep only the pairs, so a mismatch between the dollar figure and the
    // integer beside it is visible rather than averaged away.
    .map(([dollars, cents]) => `${dollars}:${cents}`);
}

test("the estimator prompt states one mileage rate, not several", () => {
  const rates = mileageRates(PROMPT);
  assert.ok(
    rates.length > 1,
    "expected the prompt to state the mileage rate more than once; if it now " +
      "states it once, this guard has no drift left to catch and can go",
  );
  const distinct = [...new Set(rates)];
  assert.deepEqual(
    distinct,
    [distinct[0]],
    `lib/estimator-prompt.ts states ${distinct.length} different per-mile rates ` +
      `(${distinct.map((r) => `$${r}`).join(", ")}). The model reasons from the ` +
      `whole prompt, so it is being given contradictory federal rates in one ` +
      `document. Update every copy together.`,
  );
});

test("the mileage rate agrees across the prompt and the tool schema", () => {
  const promptRates = new Set(mileageRates(PROMPT));
  const toolRates = mileageRates(LINE_ITEM);
  assert.ok(
    toolRates.length > 0,
    "lib/line-item.ts no longer shows a PER_MILE example; if that is deliberate, " +
      "drop this assertion rather than leaving it asserting nothing",
  );
  // Deliberately the whole file, not just the `.describe()` payloads that
  // reach the model. The comments here explain the cents encoding with a
  // worked example, and an example carrying last year's rate is how a reader
  // learns the wrong number and then writes it somewhere that does ship. This
  // assertion caught exactly that: a $0.72/mi comment beside a $0.76 describe.
  for (const rate of toolRates) {
    assert.ok(
      promptRates.has(rate),
      `lib/line-item.ts uses $${rate}/mile but lib/estimator-prompt.ts says ` +
        `${[...promptRates].map((r) => `$${r}`).join(", ")}. Both files describe the ` +
        `same PER_MILE encoding to the same model on the same call, so an ` +
        `illustrative rate here has to track the real one.`,
    );
  }
});

test("every PER_MILE example encodes its own dollar figure as cents", () => {
  const pairs = [...mileageUnitRates(PROMPT), ...mileageUnitRates(LINE_ITEM)];
  assert.ok(
    pairs.length > 0,
    "no '$0.NN/mile = unitRate: NN' example found; PER_MILE is the one rate type " +
      "expressed in cents rather than dollars, so the encoding needs to be shown",
  );
  for (const pair of pairs) {
    const [dollars, cents] = pair.split(":");
    assert.equal(
      cents,
      dollars,
      `an example reads "$0.${dollars}/mile = unitRate: ${cents}". PER_MILE unitRate ` +
        `is cents-per-mile, so those two numbers have to match, or the example ` +
        `teaches the model to mis-encode the rate by a factor it will not question.`,
    );
  }
});
