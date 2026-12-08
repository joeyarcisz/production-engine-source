/**
 * Every clipboard write goes through copyText in lib/clipboard.ts.
 *
 * WHAT WENT WRONG
 * On 2026-09-29 a one-time MCP token copy failed in Safari because the button
 * called navigator.clipboard.writeText directly, with no fallback, and a token
 * that is shown once cannot be shown again. copyText was added for that, but
 * two later direct calls (ConnectClaudeCard and the developers CodeBlock)
 * slipped in after PR #964 because nothing stopped them.
 *
 * This walks app/, components/ and lib/ and fails on any other mention of
 * navigator.clipboard. The only allowances are lib/clipboard.ts itself and the
 * ClipboardItem (rich content) write in EstimateBuilder, which copyText cannot
 * express. The last test keeps those allowances from outliving their reason.
 */
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import test from "node:test";

const ROOT = process.cwd();
const CLIPBOARD_LIB = "lib/clipboard.ts";
const ESTIMATE_BUILDER = "app/app/estimates/EstimateBuilder.tsx";
const NEEDLE = "navigator.clipboard";

function walk(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir)) {
    if (entry === "node_modules" || entry === ".next") continue;
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) walk(full, out);
    else if (/\.(ts|tsx)$/.test(entry)) out.push(full);
  }
  return out;
}

/** True for the ClipboardItem write path: write, never writeText. */
function isClipboardItemLine(line: string): boolean {
  return /navigator\.clipboard\?\.write(?!Text)/.test(line) || /navigator\.clipboard\.write\(/.test(line);
}

export function findViolations(files: Record<string, string>): string[] {
  const violations: string[] = [];
  for (const [file, text] of Object.entries(files)) {
    if (file === CLIPBOARD_LIB) continue;
    text.split("\n").forEach((line, index) => {
      if (!line.includes(NEEDLE)) return;
      if (file === ESTIMATE_BUILDER && isClipboardItemLine(line)) return;
      violations.push(`${file}:${index + 1}: ${line.trim()}`);
    });
  }
  return violations;
}

test("no direct navigator.clipboard call outside lib/clipboard.ts", () => {
  const files: Record<string, string> = {};
  for (const dir of ["app", "components", "lib"]) {
    for (const full of walk(join(ROOT, dir))) {
      files[relative(ROOT, full)] = readFileSync(full, "utf8");
    }
  }
  const violations = findViolations(files);
  assert.deepEqual(
    violations,
    [],
    `Direct navigator.clipboard use has no fallback and fails in Safari and webviews. Use copyText from lib/clipboard.ts instead:\n${violations.join("\n")}`,
  );
});

test("the guard flags a direct writeText call", () => {
  const found = findViolations({
    "components/x.tsx": 'await navigator.clipboard.writeText("x");',
    [ESTIMATE_BUILDER]: "navigator.clipboard.writeText(html);",
  });
  assert.equal(found.length, 2);
});

test("the allow-list still has its reason", () => {
  const lib = readFileSync(join(ROOT, CLIPBOARD_LIB), "utf8");
  assert.ok(lib.includes(NEEDLE), "lib/clipboard.ts no longer references navigator.clipboard; drop the allowance");
  const builder = readFileSync(join(ROOT, ESTIMATE_BUILDER), "utf8");
  assert.ok(
    builder.split("\n").some((line) => line.includes(NEEDLE) && isClipboardItemLine(line)),
    "EstimateBuilder no longer has the ClipboardItem path; drop the allowance",
  );
});
