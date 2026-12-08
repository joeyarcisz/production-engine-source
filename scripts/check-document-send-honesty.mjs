/**
 * Guard against the false-success class on the document send path.
 *
 * The bug this exists to prevent: POST /api/documents/[id]/share returns a
 * `delivery` object whose `sent` is false while outbound tenant email is
 * parked, and the UI rendered "Email accepted for <addr> at <time>." anyway.
 * The producer believed a signer had been emailed. Nothing had been sent.
 *
 * Scope, stated plainly: this is a PATH-SCOPED lexical check, not a universal
 * semantic one. It proves two things and nothing more.
 *
 *   1. Every .tsx that POSTs to /api/documents/<id>/share renders its result
 *      through documentShareResultMessage() from lib/document-share, which is
 *      the only function that reads delivery.sent before claiming delivery.
 *   2. The share route itself still returns a `delivery` object.
 *   3. Every optional field on the document CREATE schema is also nullable.
 *
 * Rule 3 covers the create-path 400 that made the send path unreachable:
 * `crewMemberId` was `.optional()` but not `.nullable()` while DocumentCreator
 * always sends a literal null, so every create returned 400. This is checkable
 * with zero false positives ONLY because the schema is isolated in one file
 * whose entire purpose is that contract. The general form of the rule, "no
 * schema anywhere may reject a value its client actually sends", needs
 * cross-file dataflow and is not attempted here.
 *
 * It does NOT audit the other share endpoints in the repo. Attempting that
 * with a lexical rule produced false positives, so it is deliberately not
 * claimed here.
 */
import { readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";

const HELPER = "documentShareResultMessage";
const ROUTE = "app/api/documents/[id]/share/route.ts";
const CALL_PATTERN = "/api/documents/\\$\\{[^}]+\\}/share";

const failures = [];

// 1. The route must still describe delivery honestly.
//
// The value has to come from one of lib/document-share's builders, or be an
// object literal written on the spot. Both builders are honest by
// construction: parkedDocumentDelivery() is always sent:false, and
// documentShareDelivery() returns sent:true only for a Resend `accepted`
// state. Naming them here rather than accepting any expression is what keeps
// this from degrading into "the word delivery appears somewhere".
const routeSource = readFileSync(ROUTE, "utf8");
if (
  !/delivery: (parkedDocumentDelivery\(\)|documentShareDelivery\()|delivery: \{/.test(
    routeSource,
  )
) {
  failures.push(
    `${ROUTE}: the share response no longer carries a \`delivery\` object. Callers cannot tell whether mail went out.`,
  );
}

// 3. The create contract must accept every null the real form sends.
const CREATE_SCHEMA = "lib/document-create-input.ts";
const createSource = readFileSync(CREATE_SCHEMA, "utf8");
const schemaBody = createSource.slice(
  createSource.indexOf("documentCreateSchema = z.object({"),
  createSource.indexOf("DOCUMENT_CREATE_NULLABLE_FIELDS"),
);
for (const line of schemaBody.split("\n")) {
  const match = line.match(/^\s*([A-Za-z0-9_]+):\s*z\..*\.optional\(\)/);
  if (!match) continue;
  if (!line.includes(".nullable()")) {
    failures.push(
      `${CREATE_SCHEMA}: \`${match[1]}\` is .optional() but not .nullable(). DocumentCreator sends explicit nulls for absent optional fields, so this rejects the real form's payload with a 400.`,
    );
  }
}

// 2. Every caller must route its success copy through the helper.
let callers = [];
try {
  callers = execFileSync(
    "rg",
    ["-l", "--glob", "*.tsx", CALL_PATTERN, "app", "components"],
    { encoding: "utf8" },
  )
    .trim()
    .split("\n")
    .filter(Boolean);
} catch (error) {
  if (error.status !== 1) throw error;
}

if (callers.length === 0) {
  failures.push(
    "No UI caller of the document share endpoint was found. If the endpoint moved, update this check.",
  );
}

for (const file of callers) {
  const source = readFileSync(file, "utf8");
  if (!source.includes(HELPER)) {
    failures.push(
      `${file}: calls the document share endpoint but does not use ${HELPER}() from lib/document-share. Reporting success without reading delivery.sent is how the send path lied.`,
    );
  }
}

if (failures.length) {
  console.error("check:send-honesty FAILED\n");
  for (const failure of failures) console.error(`  - ${failure}`);
  process.exit(1);
}

console.log(
  `check:send-honesty ✓ ${callers.length} share caller(s) report through ${HELPER}; create schema accepts client nulls`,
);
