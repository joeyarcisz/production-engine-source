import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { acceptSignerFields } from "@/lib/document-signer-fields";
import type { FieldSchema } from "@/lib/document-types";

/**
 * The public sign route merged the request body's form data into the document
 * wholesale, so whoever held the token could write any key: a field the
 * producer filled in, or one the template never declared. The document then
 * reached COMPLETED with a signature attesting to whatever was written.
 *
 * Nothing was exploitable through it. Every field in every seeded template is
 * signer-owned, and no route lets a tenant author a template, so there was no
 * producer-owned field to overwrite. That is a fact about today's template
 * set, not a property of the endpoint: the first field marked
 * prefilledByAdmin would have become signer-writable with nothing to catch it.
 */

const schema: FieldSchema = {
  sections: [
    {
      title: "Deal memo",
      fields: [
        { name: "crewName", label: "Crew member", type: "text", required: true },
        {
          name: "rate",
          label: "Rate",
          type: "currency",
          required: true,
          prefilledByAdmin: true,
        },
      ],
    },
  ],
} as FieldSchema;

test("a signer fills their own fields", () => {
  assert.deepEqual(
    acceptSignerFields(schema, { crewName: "Alex Rivera" }),
    { crewName: "Alex Rivera" },
  );
});

test("a signer cannot rewrite the rate the producer set", () => {
  assert.deepEqual(
    acceptSignerFields(schema, { crewName: "Alex Rivera", rate: 1 }),
    { crewName: "Alex Rivera" },
    "rate is prefilledByAdmin, so it is not the signer's to change",
  );
});

test("keys the template never declared are dropped", () => {
  assert.deepEqual(
    acceptSignerFields(schema, {
      crewName: "Alex Rivera",
      totalPayment: 999999,
      lineItems: [{ description: "made up", amount: 50000 }],
    }),
    { crewName: "Alex Rivera" },
    "form data is read for money elsewhere; a signer does not get to invent keys in it",
  );
});

test("a template with no fields accepts nothing", () => {
  assert.deepEqual(
    acceptSignerFields({ sections: [] } as FieldSchema, { anything: "at all" }),
    {},
    "nothing to fill means nothing written, and the signature still records",
  );
});

test("the sign route does not spread the request body into the document", () => {
  const route = readFileSync("app/api/doc/[token]/sign/route.ts", "utf8");
  assert.match(
    route,
    /\.\.\.acceptSignerFields\(fieldSchema, submitted\)/,
    "the merge has to go through the field filter",
  );
  assert.doesNotMatch(
    route,
    /\{\s*\.\.\.existing,\s*\.\.\.submitted\s*\}/,
    "this is the unbounded merge the filter replaced",
  );
});
