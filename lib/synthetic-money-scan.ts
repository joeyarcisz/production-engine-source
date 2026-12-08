/**
 * The generalizing half of the example-money fix.
 *
 * Fixing four surfaces does not stop the fifth from shipping wrong, and this
 * repository has already re-learned that twice. Every tenant is seeded with the
 * guided-example project and its $81,000 paid invoice, so any NEW financial
 * aggregate written without the rule reports fixture money as the producer's
 * money on the day it ships.
 *
 * This scanner walks the finance surfaces and reports every money aggregate
 * (`.reduce(...Cents...)`, or a Prisma `_sum:`) that sits in a file with no
 * reference to `lib/example-project`. A file that applies the rule anywhere
 * satisfies the scanner; a file that has never heard of it does not.
 *
 * Deliberately coarse. The scanner cannot tell a correct exclusion from an
 * incorrect one, and pretending otherwise would make it a source of false
 * confidence. What it CAN do is guarantee the author of the next aggregate had
 * to think about fixture money, either by importing the rule or by writing
 * their file and reason into the allowlist below. That is the whole job.
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";

/**
 * Where money aggregates are a claim about the producer's business. Kept as an
 * explicit list rather than "everything under app/": a sum inside a single
 * project's own budget page describes THAT project and is right to include its
 * own numbers, fixture or not.
 */
export const FINANCE_SURFACE_ROOTS = [
  "app/app/financials",
  "app/app/crew-invoices",
  "components/admin/finance",
];

/** Individual money-layer libraries the surfaces above read through. */
export const FINANCE_SURFACE_FILES = ["lib/ap-aging.ts", "lib/backlog-ar.ts"];

/** The module every finance aggregate has to have consulted. */
const RULE_MODULE = /example-project/;

/** A running total of money. */
const AGGREGATE = /\.reduce\(|_sum:/;

/** ...that is actually denominated in money. */
const MONEY = /Cents|amount|total|balance|owed|paid/i;

export interface SyntheticMoneyFinding {
  file: string;
  line: number;
  snippet: string;
}

function walk(dir: string, out: string[] = []): string[] {
  let entries: string[];
  try {
    entries = readdirSync(dir);
  } catch {
    return out;
  }
  for (const entry of entries) {
    if (entry === "node_modules" || entry.startsWith(".")) continue;
    const full = path.join(dir, entry);
    if (statSync(full).isDirectory()) walk(full, out);
    else if (/\.tsx?$/.test(full)) out.push(full);
  }
  return out;
}

/** Every finance-surface source file, as repo-relative paths. */
export function financeSurfaceFiles(root: string): string[] {
  const files: string[] = [];
  for (const dir of FINANCE_SURFACE_ROOTS) {
    for (const file of walk(path.join(root, dir))) {
      files.push(path.relative(root, file));
    }
  }
  for (const file of FINANCE_SURFACE_FILES) files.push(file);
  return files.sort();
}

/**
 * Money aggregates on finance surfaces whose file never references the
 * example-project rule. `root` is the repository root.
 */
export function scanUnguardedMoneyAggregates(
  root: string,
): SyntheticMoneyFinding[] {
  const findings: SyntheticMoneyFinding[] = [];
  for (const rel of financeSurfaceFiles(root)) {
    let source: string;
    try {
      source = readFileSync(path.join(root, rel), "utf8");
    } catch {
      continue;
    }
    if (RULE_MODULE.test(source)) continue;
    source.split("\n").forEach((line, i) => {
      // Comments explain the rule; they are not the rule.
      const code = line.replace(/\/\/.*$/, "").replace(/\/\*.*?\*\//g, "");
      if (!AGGREGATE.test(code)) return;
      if (!MONEY.test(code)) return;
      findings.push({
        file: rel,
        line: i + 1,
        snippet: code.replace(/\s+/g, " ").trim().slice(0, 160),
      });
    });
  }
  return findings;
}
