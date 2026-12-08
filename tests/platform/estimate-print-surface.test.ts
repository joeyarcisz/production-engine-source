import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const abs = (file: string) => path.join(ROOT, file);
const read = (file: string) => readFileSync(abs(file), "utf8");

/**
 * Comments in these files explain WHY a seam is not used ("runPageInTenantScope
 * cannot provide the scope here"), so a negative assertion has to look at code
 * rather than prose or it fails on its own documentation.
 */
const code = (file: string) =>
  read(file)
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/^\s*\/\/.*$/gm, "");

const SHARED_BODY = "lib/estimate-print.tsx";
const PRODUCER_PREVIEW = "app/app/estimates/[id]/preview/page.tsx";
const CLIENT_PRINT = "app/estimate/[token]/print/page.tsx";

/**
 * A producer could send an estimate to a client portal but could not produce a
 * printable copy of it: nothing rendered an estimate on paper, for a PDF, or
 * for an email attachment.
 *
 * The failure mode a second surface invites is drift, which is why this suite
 * pins the shape lib/call-sheet-print.tsx established: ONE body component and
 * ONE Prisma include, rendered by both the internal preview and the
 * client-facing page. Two hand-written renderers agree on the day they are
 * written and disagree on the day one of them is changed, and the producer
 * finds out when the client's copy is missing a line.
 */

test("the shared estimate print body exists", () => {
  assert.ok(
    existsSync(abs(SHARED_BODY)),
    `${SHARED_BODY} must hold the one print body both surfaces render`,
  );
  const source = read(SHARED_BODY);
  assert.match(source, /export const ESTIMATE_PRINT_INCLUDE/);
  assert.match(source, /export async function EstimatePrintBody/);
});

test("both print surfaces render the same body and fetch the same shape", () => {
  for (const file of [PRODUCER_PREVIEW, CLIENT_PRINT]) {
    assert.ok(existsSync(abs(file)), `${file} must exist`);
    const source = read(file);
    assert.match(
      source,
      /ESTIMATE_PRINT_INCLUDE/,
      `${file} must fetch through the shared include, so neither surface can quietly stop loading a relation the body prints`,
    );
    assert.match(
      source,
      /<EstimatePrintBody/,
      `${file} must render the shared body rather than its own markup`,
    );
  }
});

test("neither print surface builds its own line item markup", () => {
  // The whole point of the shared body. If a surface starts mapping line items
  // itself, the two copies of the estimate have started to drift.
  for (const file of [PRODUCER_PREVIEW, CLIENT_PRINT]) {
    const source = read(file);
    assert.doesNotMatch(
      source,
      /lineItems\.map\(/,
      `${file} must not render line items itself`,
    );
  }
});

test("the print body reads money through the shared cents helpers", () => {
  const source = read(SHARED_BODY);

  // A bare toLocaleString() renders $1,247.5 on a $1,247.50 estimate, which is
  // the one number on the page a client is guaranteed to read closely.
  assert.doesNotMatch(source, /\.toLocaleString\(\)/);
  assert.match(
    source,
    /formatCents/,
    "money on the printed estimate must go through lib/money",
  );
  assert.match(
    source,
    /formatLineItemRateExpression/,
    "the per-line rate expression must be the same one the client portal prints",
  );
});

test("the client-facing print page resolves its tenant from the token", () => {
  const source = read(CLIENT_PRINT);

  // A session-less public surface cannot scope off the caller's session: the
  // caller is a client with no session, or a signed-in producer whose session
  // names a DIFFERENT workspace. The token is what names the tenant.
  assert.match(source, /resolveEstimatePortalToken\(token\)/);
  assert.match(source, /withTenant\(\{ tenantId: resolved\.tenantId \}/);
  assert.doesNotMatch(
    code(CLIENT_PRINT),
    /runPageInTenantScope\(/,
    "a public token page must not scope off the caller's session",
  );
});

test("the producer preview runs inside the caller's tenant scope", () => {
  const source = read(PRODUCER_PREVIEW);
  assert.match(source, /runPageInTenantScope\(/);
  assert.match(
    source,
    /prisma\.estimate\.findFirst/,
    "a bare-id lookup must stay inside the tenant filter, so findFirst rather than findUnique",
  );
  assert.doesNotMatch(code(PRODUCER_PREVIEW), /findUnique/);
});

test("an expired client link does not print the estimate", () => {
  const source = read(CLIENT_PRINT);
  assert.match(
    source,
    /isViewTokenExpired/,
    "the print page must honour the same token expiry the portal does, or it becomes a way around it",
  );
});

test("neither print surface is indexable", () => {
  for (const file of [PRODUCER_PREVIEW, CLIENT_PRINT]) {
    const source = read(file);
    assert.match(
      source,
      /robots:\s*\{\s*index:\s*false/,
      `${file} prints priced collateral and must not be indexed`,
    );
  }
});

test("no route-level loading.tsx is introduced alongside the print routes", () => {
  // A route-level Suspense boundary flushes HTTP 200 before the page body
  // runs, which hides a real error behind a healthy status code. The repo has
  // zero of them on purpose and a platform test enforces it; this is a local
  // guard so a print route does not become the first.
  for (const dir of [
    "app/app/estimates/[id]/preview",
    "app/estimate/[token]/print",
  ]) {
    assert.ok(
      !existsSync(abs(`${dir}/loading.tsx`)),
      `${dir}/loading.tsx must not exist`,
    );
  }
});

test("the producer can reach the print view from the estimate builder", () => {
  const source = read("app/app/estimates/EstimateBuilder.tsx");
  assert.match(
    source,
    /\/preview/,
    "a print surface a producer cannot find is the same as no print surface",
  );
});

test("the client can reach the print view from the estimate portal", () => {
  const source = read("app/estimate/[token]/page.tsx");
  assert.match(
    source,
    /\/print/,
    "the client-facing portal must link to its own printable copy",
  );
});

test("the printed copy never names the reserved Unassigned client", () => {
  const source = code(SHARED_BODY);

  // Estimate.clientId is required, so an estimate created before a client is
  // known adopts the tenant's reserved bucket (ensureUnassignedClient in
  // lib/crm.ts). Printing its name put "Client: Unassigned" on the document a
  // producer sends to that client. isDefault is the only thing separating the
  // bucket from a real client called anything at all, so the read has to
  // select it and the derivation has to branch on it.
  assert.match(
    source,
    /client: \{ select: \{[^}]*isDefault: true/,
    "the print include must select client.isDefault",
  );
  assert.match(
    source,
    /isDefault \?[^;]*null/,
    "the client name must resolve to null for the reserved bucket, not to its name",
  );
});
