/**
 * Two guards on the Estimator Rates form (components/rate-cards/RateCardManager.tsx):
 *
 *   1. A failed /api/rate-cards load must offer a real retry, through the
 *      shared LoadFailureNotice, not a dead-end telling the producer to
 *      reload the whole page by hand.
 *   2. A rate row's amount must be a real, positive number before Save is
 *      pressable, using the same parse the save body sends (parseMoney), so
 *      the button and the server can never disagree about what counts.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const code = (source: string) =>
  source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");

const manager = code(
  readFileSync("components/rate-cards/RateCardManager.tsx", "utf8"),
);

test("a load failure offers a real retry, not a reload instruction", () => {
  assert.match(
    manager,
    /import\s*\{\s*LoadFailureNotice\s*\}\s*from\s*"@\/components\/app\/LoadFailureNotice"/,
    "LoadFailureNotice must be imported",
  );
  assert.match(
    manager,
    /<LoadFailureNotice[\s\S]*?onRetry=\{/,
    "LoadFailureNotice must be rendered with an onRetry handler",
  );
  assert.doesNotMatch(
    manager,
    /Reload the page/,
    "the dead-end reload instruction must be gone",
  );
});

test("load() clears loadFailed on success, so a retry can actually recover", () => {
  assert.match(
    manager,
    /setLoadFailed\(false\)/,
    "a successful load must clear the failure flag",
  );
});

test("the rate amount field carries a real minimum", () => {
  assert.match(
    manager,
    /id=\{`\$\{idPrefix\}-rate`\}[\s\S]{0,120}min="0\.01"/,
    "the rate input must declare min=\"0.01\"",
  );
});

test("Save is disabled while a rate row's amount is invalid", () => {
  assert.match(
    manager,
    /const rateAmountValid = draft\.isPolicy \|\| isValidRateAmount\(draft\.rate\)/,
    "validity must be computed for rate rows only, from the shared parser",
  );
  assert.match(
    manager,
    /disabled=\{busy \|\| !rateAmountValid\}/,
    "the submit button's disabled expression must reference rate validity",
  );
});

test("an invalid, non-empty amount shows an inline alert, in ASCII", () => {
  assert.match(
    manager,
    /role="alert"[^>]*>\s*Enter an amount above zero\./,
    "the inline message must read exactly \"Enter an amount above zero.\"",
  );
});

test("no amount is ever pre-filled on a fresh row", () => {
  assert.doesNotMatch(
    manager,
    /isValidRateAmount\("[1-9]/,
    "the validity helper must never be seeded with a default amount",
  );
});

test("the amount check refuses zero, negatives and blanks, and takes real prices", async () => {
  const { isValidRateAmount } = await import("../../components/rate-cards/RateCardManager");
  for (const bad of ["", "0", "0.00", "0.004", "-5", "abc"]) {
    assert.equal(isValidRateAmount(bad), false, `${JSON.stringify(bad)} should be refused`);
  }
  for (const good of ["850", "0.01", "1250.50"]) {
    assert.equal(isValidRateAmount(good), true, `${good} should be accepted`);
  }
});
