#!/usr/bin/env node
/**
 * Static gate against the 100x money-display class.
 *
 * The defect this kills: a component defines its OWN currency formatter that
 * never divides by 100, then feeds it an integer `*Cents` value. That shipped
 * on the client-facing wrap packet, where a $12,450.00 estimate printed as
 * "$1,245,000". The same shape also covers basis points rendered as a percent
 * ("460.0%" for a 4.6% overrun).
 *
 * The rule is deliberately narrow so it can be trusted:
 *
 *   1. Find every locally-declared function in app/ and components/ whose body
 *      formats a currency string - either Intl.NumberFormat with
 *      style:"currency", or a template/concat that pastes a "$" in front of a
 *      number.
 *   2. Decide whether that function divides its input by 100 (directly, or by
 *      delegating to a lib/money.ts helper, or to another local helper that
 *      does).
 *   3. If it does NOT divide, flag it only when it is actually CALLED with an
 *      argument whose name ends in `Cents`.
 *
 * Step 3 is what keeps this quiet: a local formatter that takes dollars is
 * fine and extremely common, so we never flag on shape alone - only on a
 * cents-named value flowing into a non-dividing formatter. Same for bps: a
 * `*Bps` value interpolated straight into a "%" string.
 *
 * lib/money.ts is the sanctioned home for these conversions and is exempt.
 *
 * Run:  node scripts/check-money-formatting.mjs
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";

const ROOTS = ["app", "components"];
const EXEMPT_FILES = new Set([path.join("lib", "money.ts")]);

/** Helpers that are known to divide by 100 internally. */
const SANCTIONED = new Set([
  "formatCents",
  "formatCentsOrPlaceholder",
  "formatBps",
  "formatInvoiceCents",
  "formatMoneyCents",
  "formatEstimateCents",
]);

function walk(dir, out = []) {
  for (const entry of readdirSync(dir)) {
    if (entry === "node_modules" || entry.startsWith(".")) continue;
    const full = path.join(dir, entry);
    if (statSync(full).isDirectory()) walk(full, out);
    else if (/\.(tsx?|jsx?)$/.test(full)) out.push(full);
  }
  return out;
}

/** Extract `function name(...) { ...body... }` blocks by brace matching. */
function localFunctions(source) {
  const found = [];
  const re = /function\s+([A-Za-z_$][\w$]*)\s*\(/g;
  let m;
  while ((m = re.exec(source))) {
    const name = m[1];
    // Walk from the opening paren to the matching brace of the body.
    let i = source.indexOf(")", m.index);
    if (i === -1) continue;
    const braceStart = source.indexOf("{", i);
    if (braceStart === -1) continue;
    let depth = 0;
    let end = -1;
    for (let j = braceStart; j < source.length; j++) {
      if (source[j] === "{") depth++;
      else if (source[j] === "}") {
        depth--;
        if (depth === 0) {
          end = j;
          break;
        }
      }
    }
    if (end === -1) continue;
    found.push({
      name,
      body: source.slice(braceStart, end + 1),
      line: source.slice(0, m.index).split("\n").length,
    });
  }
  return found;
}

/** Does this function body produce a currency-formatted string? */
function formatsCurrency(body) {
  if (/style\s*:\s*["']currency["']/.test(body)) return true;
  // `$${...}` in a template literal, or "$" + number concatenation.
  if (/\$\$\{/.test(body)) return true;
  if (/["']\$["']\s*\+/.test(body)) return true;
  return false;
}

/** Does it convert cents -> dollars, itself or by delegation? */
function dividesByHundred(body, localDividers) {
  if (/\/\s*100\b/.test(body)) return true;
  for (const name of [...SANCTIONED, ...localDividers]) {
    if (new RegExp(`\\b${name}\\s*\\(`).test(body)) return true;
  }
  return false;
}

const violations = [];

for (const root of ROOTS) {
  for (const file of walk(root)) {
    if (EXEMPT_FILES.has(file)) continue;
    const source = readFileSync(file, "utf8");
    const fns = localFunctions(source);

    // Two passes: learn which local helpers divide, then judge the formatters.
    const dividers = new Set();
    for (const fn of fns) {
      if (/\/\s*100\b/.test(fn.body)) dividers.add(fn.name);
      for (const s of SANCTIONED) {
        if (new RegExp(`\\b${s}\\s*\\(`).test(fn.body)) dividers.add(fn.name);
      }
    }

    for (const fn of fns) {
      if (!formatsCurrency(fn.body)) continue;
      if (dividesByHundred(fn.body, dividers)) continue;

      // Non-dividing currency formatter. Only a defect if a *Cents value is
      // actually passed to it somewhere in this file.
      const callRe = new RegExp(`\\b${fn.name}\\s*\\(([^()]*)\\)`, "g");
      let call;
      while ((call = callRe.exec(source))) {
        const arg = call[1];
        if (!/\w*Cents\b/.test(arg)) continue;
        violations.push({
          file,
          line: source.slice(0, call.index).split("\n").length,
          message:
            `${fn.name}() formats currency without dividing by 100, ` +
            `and is called with a *Cents value: ${call[0].trim()}`,
        });
      }
    }

    // Basis points rendered as a percent: `{...Bps}%` or `...Bps.toFixed(n)}%`.
    const bpsRe = /(\w*Bps)\s*(?:\.toFixed\([^)]*\))?\s*\}\s*%/g;
    let b;
    while ((b = bpsRe.exec(source))) {
      violations.push({
        file,
        line: source.slice(0, b.index).split("\n").length,
        message: `${b[1]} is rendered directly as a percent; basis points need /100 (use formatBps)`,
      });
    }
  }
}

if (violations.length > 0) {
  console.error("check:money-formatting FAILED\n");
  for (const v of violations) {
    console.error(`  ${v.file}:${v.line}`);
    console.error(`    ${v.message}\n`);
  }
  console.error(
    "Use formatCents / formatCentsOrPlaceholder / formatBps from lib/money.ts,\n" +
      "or divide by 100 inside the local formatter.",
  );
  process.exit(1);
}

console.log(
  "check:money-formatting ✓ no cents-fed currency formatters or raw bps percents",
);
