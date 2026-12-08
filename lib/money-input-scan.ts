/**
 * The generalizing half of the money-entry fix.
 *
 * Fixing a list of inputs does not stop the next one from shipping broken, and
 * this repository has already re-learned that. This scanner finds every
 * `<input type="number">` in app/ and components/ whose surrounding markup
 * names a money value, and reports the ones that do not carry the shared
 * `MONEY_INPUT_PROPS` (or an explicit `step` of 0.01).
 *
 * Why an input without both `min` and a cents-sized `step` is a defect:
 * an `<input type="number">` measures `stepMismatch` from a step base, which
 * is the `min` content attribute when present and otherwise the current value.
 *   - `min` present with an integer `step`: the base is fixed, so any amount
 *     carrying cents fails constraint validation. The form never submits and
 *     the browser shows nothing. A dead button.
 *   - no `min`: the base moves with what was just typed, so validation always
 *     passes and a truncating parser destroys the cents instead. Silent loss.
 * Both halves come from the same attribute pair, so both are checked here.
 *
 * A number input this scanner reads as money but that genuinely is not one
 * exempts itself with a marker comment inside its own opening tag, carrying the
 * reason. The exemption lives on the element, so it moves when the element
 * moves; an exemption held anywhere else is a line number in disguise, and the
 * ledger this replaces cost two unrelated pull requests a mechanical renumber.
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";

const ROOTS = ["app", "components"];

/** Words that mark the value a producer is typing as an amount of money. */
const MONEY_WORDS =
  /(rate|fee|amount|price|cost|budget|subtotal|deposit|balance|payment|payout|salary|wage|invoice|value|total)/i;

/**
 * Words that outrank a money word on the same input. A percent, a basis-point
 * field, a count, or a value already denominated in integer cents is not a
 * dollars-with-cents field and must NOT get `step="0.01"`.
 */
const NOT_MONEY =
  /(percent|Pct|Bps|Cents|quantity|qty|count|sortOrder|days|seconds|minutes|duration|weight|rating|followers?)/i;

// The exemption marker, written inside the input's own opening tag:
//
//     <input
//       /* not-money-input: a percentage, step 0.1 */
//       type="number"
//
// Scoped to the element deliberately. A marker sitting on a nearby line would
// be ambiguous about which input it excuses, and would silence its neighbours.
const MARKER = /\/\*\s*not-money-input:\s*(.*?)\s*\*\//;
const ALL_MARKERS = new RegExp(MARKER.source, "g");

export interface MoneyInputFinding {
  file: string;
  line: number;
  snippet: string;
  /**
   * The reason from this input's own marker, or `null` when it carries none.
   * A `null` exemption is the failure the guard exists to raise.
   */
  exemption: string | null;
}

function walk(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir)) {
    if (entry === "node_modules" || entry.startsWith(".")) continue;
    const full = path.join(dir, entry);
    if (statSync(full).isDirectory()) walk(full, out);
    else if (/\.tsx$/.test(full)) out.push(full);
  }
  return out;
}

/**
 * Every money-shaped number input in one file that does not carry the shared
 * props, each with the reason from its marker or `null` if it has none.
 * `file` is the path reported on the finding; `source` is that file's text.
 */
export function scanSource(file: string, source: string): MoneyInputFinding[] {
  const findings: MoneyInputFinding[] = [];
  const lines = source.split("\n");
  lines.forEach((line, i) => {
    if (!/type="number"/.test(line)) return;
    // The element, plus a little context on each side: the label sitting
    // above the input is usually what names the value.
    let start = i;
    while (start > 0 && !/<input/.test(lines[start])) start--;
    let end = i;
    while (end < lines.length - 1 && !/\/>/.test(lines[end])) end++;
    const element = lines.slice(start, Math.min(end + 1, start + 20)).join(" ");
    const preamble = lines.slice(Math.max(0, start - 4), start).join(" ");
    // Read the money question off the code alone. A reason names the thing it
    // excuses ("a percentage", "parking spot count"), and those are the very
    // words that decide the verdict below, so leaving markers in would let the
    // wording of an exemption answer the question instead of recording it.
    const context = (preamble + " " + element).replace(ALL_MARKERS, " ");
    if (!MONEY_WORDS.test(context)) return;
    if (NOT_MONEY.test(context)) return;
    if (/MONEY_INPUT_PROPS/.test(element)) return;
    if (/step=["{]?["']?0\.01/.test(element)) return;
    const reason = MARKER.exec(element)?.[1]?.trim();
    findings.push({
      file,
      line: start + 1,
      snippet: element.replace(/\s+/g, " ").trim().slice(0, 160),
      // A marker with nothing after the colon excuses nothing. Naming the
      // reason is the whole of the deliberate act.
      exemption: reason || null,
    });
  });
  return findings;
}

/**
 * Return every money-shaped number input that does not carry the shared props,
 * across app/ and components/. `root` is the repository root.
 */
export function scanMoneyInputs(root: string): MoneyInputFinding[] {
  const findings: MoneyInputFinding[] = [];
  for (const dir of ROOTS) {
    for (const file of walk(path.join(root, dir))) {
      findings.push(
        ...scanSource(path.relative(root, file), readFileSync(file, "utf8")),
      );
    }
  }
  return findings;
}
