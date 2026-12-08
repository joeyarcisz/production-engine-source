import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync, mkdtempSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

/**
 * The purchase-order page offers Schedule, Mark paid, Dispute, and Void on a
 * vendor payment. The component POSTs; the route exported PATCH. Next answered
 * 405, the producer saw "Could not move the payment", and everything behind the
 * handler, the concurrency guard that stops two producers from paying and
 * voiding the same invoice, the commitment ledger reconciliation, the paid-rate
 * history the vendor page calls Pricing Memory, had never run once from the
 * product. Both files read correctly on their own; only together were they
 * wrong.
 */

const ROUTE = "app/api/vendor-invoices/[id]/payment-status/route.ts";
const CALLER = "components/vendors/PaymentAdvance.tsx";
const CHECK = "scripts/check-fetch-methods.mjs";
/** Source with comments removed, for assertions about what the code does. */
const code = (path: string) =>
  readFileSync(path, "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/\/\/.*$/gm, "");

test("the payment route answers the verb the button sends", () => {
  const route = code(ROUTE);
  const caller = code(CALLER);

  assert.match(caller, /method: "POST"/);
  assert.match(route, /export const POST = withTenantRoute\(POSTInner\)/);
  // Not "also exports POST": a second verb on the same handler is how the two
  // files stop being forced to agree.
  assert.doesNotMatch(route, /export const PATCH\b/);
});

test("the transition still commits under the guard it was written with", () => {
  // The 405 meant none of this had run. Renaming the export must not have
  // quietly moved any of it.
  const route = code(ROUTE);
  assert.match(route, /updateMany\(\{\s*where: \{ vendorInvoiceId: id, state: current\.state \}/);
  assert.match(route, /if \(transitioned\.count === 0\) return null;/);
  assert.match(route, /recordPaidRate\(/);
  assert.match(route, /voidCommitmentLedgerEntry\(/);
  assert.match(route, /reconcileCommitmentLedgerEntry\(/);
});

test("a payment move lands on the project timeline", () => {
  const route = code(ROUTE);
  assert.match(route, /logActivity\(\{/);
  assert.match(route, /description: `Payment \$\{body\.data\.state\}: invoice/);
  assert.match(route, /projectId: current\.vendorInvoice\.purchaseOrder\.projectId/);

  // The activity write is best-effort, and it has to stay that way: the money
  // already committed above, so a failed timeline row must not hand the caller
  // an error it would retry.
  const source = readFileSync(ROUTE, "utf8");
  const marker = source.indexOf("// failure-honesty:");
  const activity = source.indexOf("logActivity({");
  assert.ok(marker > activity, "the swallowed catch carries a failure-honesty note");
  assert.match(source.slice(marker), /logError\(/);
});

// --- the gate itself -------------------------------------------------------

/** Build a throwaway repo the checker can run against. */
function fixture(files: Record<string, string>) {
  const root = mkdtempSync(join(tmpdir(), "fetch-methods-"));
  for (const [path, contents] of Object.entries(files)) {
    const full = join(root, path);
    mkdirSync(join(full, ".."), { recursive: true });
    writeFileSync(full, contents);
  }
  return root;
}

function run(root: string) {
  try {
    return {
      status: 0,
      output: execFileSync("node", [join(process.cwd(), CHECK)], {
        cwd: root,
        encoding: "utf8",
      }),
    };
  } catch (error) {
    const failure = error as { status: number; stderr: string };
    return { status: failure.status, output: failure.stderr };
  }
}

const HANDLER = (verb: string) =>
  `export const ${verb} = withTenantRoute(inner);\n`;

test("the gate fails a caller whose verb the route does not export", () => {
  const root = fixture({
    "app/api/widgets/[id]/route.ts": HANDLER("PATCH"),
    "components/Widget.tsx":
      'fetch(`/api/widgets/${id}`, { method: "POST", body: "{}" });\n',
  });
  const result = run(root);
  assert.equal(result.status, 1);
  assert.match(result.output, /does not export POST/);
  assert.match(result.output, /answers 405/);
});

test("the gate fails a caller with no route at all", () => {
  const root = fixture({
    "app/api/widgets/route.ts": HANDLER("GET"),
    "components/Widget.tsx": 'fetch("/api/gadgets", { method: "GET" });\n',
  });
  const result = run(root);
  assert.equal(result.status, 1);
  assert.match(result.output, /answers 404/);
});

test("an omitted method is checked as GET, which is what fetch sends", () => {
  const root = fixture({
    "app/api/widgets/route.ts": HANDLER("POST"),
    "components/Widget.tsx": 'const res = await fetch("/api/widgets");\n',
  });
  assert.equal(run(root).status, 1);
});

test("dynamic and catch-all segments resolve", () => {
  const root = fixture({
    "app/api/widgets/[id]/route.ts": HANDLER("GET"),
    "app/api/files/[...path]/route.ts": HANDLER("GET"),
    "components/Widget.tsx":
      'fetch(`/api/widgets/${id}`);\nfetch(`/api/files/${a}/${b}/${c}`);\n',
  });
  assert.equal(run(root).status, 0);
});

test("an interpolated segment may stand for a literal directory", () => {
  // /api/change-orders/${id}/${action} is a real call in this repo: the second
  // interpolation is one of approve, reject, submit. Flagging it would have
  // made the gate unusable, so a wildcard passes when any candidate serves it.
  const root = fixture({
    "app/api/change-orders/[id]/approve/route.ts": HANDLER("POST"),
    "app/api/change-orders/[id]/reject/route.ts": HANDLER("POST"),
    "components/Widget.tsx":
      'fetch(`/api/change-orders/${id}/${action}`, { method: "POST" });\n',
  });
  assert.equal(run(root).status, 0);
});

test("a query string does not hide the route", () => {
  const root = fixture({
    "app/api/widgets/route.ts": HANDLER("GET"),
    "components/Widget.tsx": 'fetch(`/api/widgets?take=${n}&cursor=${c}`);\n',
  });
  assert.equal(run(root).status, 0);
});

test("the gate runs inside npm run check", () => {
  const scripts = JSON.parse(readFileSync("package.json", "utf8")).scripts;
  assert.equal(scripts["check:fetch-methods"], `node ${CHECK}`);
  // `check` chains lint, typecheck and check:guards; the guard scripts live
  // one hop down so CI can run the three legs on separate runners.
  assert.match(scripts.check, /npm run check:guards/);
  assert.match(scripts["check:guards"], /npm run check:fetch-methods/);
});
