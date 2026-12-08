import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { DEFAULT_DOCUMENT_TEMPLATES } from "../../lib/document-templates";
import { acceptSignerFields, signerFields } from "../../lib/document-signer-fields";
import type { FieldSchema } from "../../lib/document-types";

/**
 * A crew deal memo states the producer's terms; the crew member signs them.
 *
 * Every field of the seeded memo was signer-owned, so the creator showed the
 * producer nothing but the crew picker, and the public page asked the crew
 * member to type their own role, rate, work dates and terms before signing.
 * That is a form the crew member writes and the producer countersigns, not a
 * deal memo. The donor's memo owns role, dates, rate and terms on the
 * producer's side and leaves the crew member's own name to them
 * (gearedlikeamachine lib/document-templates.ts, crew-deal-memo). Walked
 * locally on 2026-09-06.
 */

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const read = (file: string) => readFileSync(path.join(ROOT, file), "utf8");

const memo = DEFAULT_DOCUMENT_TEMPLATES.find((t) => t.slug === "crew-deal-memo")!;
const schema = memo.fieldSchema as unknown as FieldSchema;

test("the producer owns role, rate, work dates and terms; the crew member owns their name", () => {
  const fields = schema.sections.flatMap((s) => s.fields);
  const owner = Object.fromEntries(fields.map((f) => [f.name, f.prefilledByAdmin ? "producer" : "signer"]));
  assert.deepEqual(owner, {
    crewName: "signer",
    role: "producer",
    rate: "producer",
    workDates: "producer",
    terms: "producer",
  });
  assert.deepEqual(signerFields(schema).map((f) => f.name), ["crewName"]);
});

test("a signer cannot rewrite the rate or dates the producer set", () => {
  assert.deepEqual(
    acceptSignerFields(schema, { crewName: "Jordan Lee", rate: 1, workDates: "2030-01-01|2030-01-02", terms: "double" }),
    { crewName: "Jordan Lee" },
  );
});

test("the creator prefills the memo's rate from the roster line or the directory", () => {
  const creator = read("lib/document-creator-prefill.ts");
  assert.match(creator, /template\.slug === "crew-deal-memo" && isEmpty\("rate"\) && dayRate != null\) \{\s*next\.rate = dayRate;/);
});

test("template changes reach every tenant on the next ensure", () => {
  assert.match(read("lib/document-templates.ts"), /update: \{ fieldSchema: template\.fieldSchema, description: template\.description \}/);
});
