import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";

/**
 * `pendingDecisions: []` in the project command state is a literal, not a
 * query, and two people have now worked out why from scratch.
 *
 * ApprovalChain, ApprovalStep and ApprovalDecision exist in the schema and
 * nothing in Production Engine writes one. The donor queries approvalChains
 * where PE hardcodes the empty array; there is nothing here to query. So the
 * literal is correct, and the note beside it explains that rather than making
 * the next reader re-derive it.
 *
 * This test is the tripwire. The day a route or a script creates a chain, the
 * literal becomes a lie and two phase-gate clauses silently start passing
 * projects with outstanding approvals, so this fails and points at both.
 */

const LOADER = "lib/production-intelligence/load-project-command-state.ts";
const GATE = "lib/production-intelligence/phase-gates/evaluate-phase-gate.ts";

const SEARCH_ROOTS = ["app", "lib", "scripts"];
const WRITE = /\bprisma\.(approvalChain|approvalStep|approvalDecision)\.(create|createMany|upsert|update|updateMany)\b/;
const TX_WRITE = /\btx\.(approvalChain|approvalStep|approvalDecision)\.(create|createMany|upsert|update|updateMany)\b/;

function* sources(dir: string): Generator<string> {
  for (const entry of readdirSync(dir)) {
    if (entry === "node_modules" || entry.startsWith(".")) continue;
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) yield* sources(full);
    else if (/\.tsx?$/.test(full)) yield full;
  }
}

test("nothing creates an approval chain, so the empty list is the truth", () => {
  const writers: string[] = [];
  for (const root of SEARCH_ROOTS) {
    for (const file of sources(root)) {
      const source = readFileSync(file, "utf8");
      if (WRITE.test(source) || TX_WRITE.test(source)) writers.push(file);
    }
  }
  assert.deepEqual(
    writers,
    [],
    `Something now writes an approval chain. ${LOADER} still hardcodes pendingDecisions: [], and ${GATE} reads it twice. Query the chains and re-check both clauses.`,
  );
});

test("the literal carries the reason it is a literal", () => {
  const source = readFileSync(LOADER, "utf8");
  assert.match(source, /pendingDecisions: \[\]/);
  assert.match(source, /no writer anywhere in Production Engine/);
});

test("both degraded gate clauses are still where the note says they are", () => {
  const source = readFileSync(GATE, "utf8");
  assert.match(source, /clientApprovalsReady =\s*state\.approvals\.pendingDecisions\.length === 0/);
  assert.match(source, /hasApprovedEstimateOrScope =[\s\S]{0,200}?pendingDecisions\.length === 0/);
});
