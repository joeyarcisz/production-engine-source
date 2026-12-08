import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  resolveDocumentRecipientEmail,
  resolveRecipientEmailFromFormData,
} from "../../lib/document-recipient";

test("the column wins whenever it is set", () => {
  assert.equal(
    resolveDocumentRecipientEmail({
      recipientEmail: "corrected@example.com",
      formData: { crewMemberEmail: "stale@example.com" },
    }),
    "corrected@example.com",
    "a deliberately corrected recipient must not be overridden by the form body",
  );
});

test("a blank column falls through to the form body", () => {
  for (const column of [null, "", "   "]) {
    assert.equal(
      resolveDocumentRecipientEmail({
        recipientEmail: column,
        formData: { crewMemberEmail: "crew@example.com" },
      }),
      "crew@example.com",
    );
  }
});

test("each template's own email key is found", () => {
  assert.equal(
    resolveRecipientEmailFromFormData({ crewEmail: "a@example.com" }),
    "a@example.com",
  );
  assert.equal(
    resolveRecipientEmailFromFormData({ clientEmail: "b@example.com" }),
    "b@example.com",
  );
  assert.equal(
    resolveRecipientEmailFromFormData({ customerEmail: "c@example.com" }),
    "c@example.com",
  );
  assert.equal(
    resolveRecipientEmailFromFormData({ recipientEmail: "d@example.com" }),
    "d@example.com",
  );
});

test("the most specific key wins a tie", () => {
  assert.equal(
    resolveRecipientEmailFromFormData({
      recipientEmail: "generic@example.com",
      crewMemberEmail: "crew@example.com",
    }),
    "crew@example.com",
    "a document carrying a crew key is a crew document, whoever else is named",
  );
});

test("a field that does not hold an address is skipped, not handed to the mailer", () => {
  assert.equal(resolveRecipientEmailFromFormData({ crewEmail: "TBD" }), null);
  assert.equal(resolveRecipientEmailFromFormData({ crewEmail: "" }), null);
  assert.equal(resolveRecipientEmailFromFormData({ crewEmail: "   " }), null);
  assert.equal(resolveRecipientEmailFromFormData({ crewEmail: 42 }), null);
  assert.equal(
    resolveRecipientEmailFromFormData({ crewEmail: "none", clientEmail: "c@x.io" }),
    "c@x.io",
    "one unusable key must not stop the search",
  );
});

test("surrounding whitespace is trimmed off the address", () => {
  assert.equal(
    resolveRecipientEmailFromFormData({ clientEmail: "  b@example.com \n" }),
    "b@example.com",
  );
});

test("a legacy or malformed formData reads as null instead of throwing", () => {
  for (const value of [null, undefined, "a string", 7, [], [{ crewEmail: "a@b.c" }]]) {
    assert.equal(resolveRecipientEmailFromFormData(value), null);
  }
});

test("the share route resolves through the fallback, not the raw column", () => {
  const source = readFileSync("app/api/documents/[id]/share/route.ts", "utf8");
  assert.match(source, /resolveDocumentRecipientEmail\(document\)/);
  assert.doesNotMatch(
    source,
    /recipientEmail: document\.recipientEmail,/,
    "reading the column directly reinstates the dead end this module exists to remove",
  );
});
