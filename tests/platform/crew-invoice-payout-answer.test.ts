/**
 * A crew invoice never recorded how to pay the crew member.
 *
 * `CrewInvoice.paymentMethod` and `paymentDetails` are columns the producer's
 * invoice list renders, the crew-invoice PATCH validates, and nothing ever
 * wrote. Both callers of that PATCH send `status` and `paidNote` and nothing
 * else, so the list's Method column read the same placeholder on every row for
 * the life of a workspace. The crew member's own answer went into the
 * document's formData blob, which the invoice list, the QuickBooks bill and
 * the mark-paid flow do not read.
 *
 * lib/quickbooks-payment-methods.ts, the two methods a Bill Pay bill can
 * actually execute, had been in the tree with zero importers the whole time.
 * It is the crew invoice template's option list now, the sign route's guard,
 * and the list's label.
 *
 * The other half of the fix is in the seeder: document templates are
 * product-owned (there is no route that edits one), so `update: {}` was not
 * protecting a customization. It froze every existing workspace on the schema
 * that shipped the day its tenant was created, which would have meant the
 * payout question reaching new workspaces only.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, test } from "node:test";

import { PaymentMethod } from "@prisma/client";
import {
  QUICKBOOKS_CREW_PAYMENT_METHOD_OPTIONS,
  crewPaymentDetailsFromAnswer,
  isQuickBooksCrewPaymentMethod,
  quickBooksCrewPaymentMethodLabel,
} from "../../lib/quickbooks-payment-methods";

const REPO_ROOT = process.cwd();
const read = (rel: string) => readFileSync(path.join(REPO_ROOT, rel), "utf8");

const TEMPLATES = read("lib/document-templates.ts");
const SIGN = read("app/api/doc/[token]/sign/route.ts");
const LIST = read("components/admin/CrewInvoiceList.tsx");

describe("the crew invoice asks how to pay, and keeps the answer", () => {
  test("the offered methods are real PaymentMethod values", () => {
    // A label a bill cannot execute would be a promise the workspace breaks
    // at payment time, and a value outside the enum would fail the write.
    const enumValues = Object.values(PaymentMethod) as string[];
    for (const option of QUICKBOOKS_CREW_PAYMENT_METHOD_OPTIONS) {
      assert.ok(
        enumValues.includes(option.value),
        `${option.value} is offered but is not a PaymentMethod`,
      );
      assert.ok(option.label.trim().length > 0);
      assert.ok(isQuickBooksCrewPaymentMethod(option.value));
    }
  });

  test("the guard rejects the methods a bill cannot execute", () => {
    for (const value of ["ZELLE", "WIRE", "CARD", "VENMO", "OTHER"]) {
      assert.equal(
        isQuickBooksCrewPaymentMethod(value),
        false,
        `${value} is a PaymentMethod, but not one Bill Pay can execute`,
      );
    }
    for (const value of [null, undefined, "", "ach", 1, {}]) {
      assert.equal(isQuickBooksCrewPaymentMethod(value), false);
    }
  });

  test("a method recorded by hand after payment still reads as itself", () => {
    // The producer can mark an invoice paid by any method through the PATCH.
    // The list must not blank out a real record it does not have a label for.
    assert.equal(quickBooksCrewPaymentMethodLabel("ACH"), "Bank transfer");
    assert.equal(quickBooksCrewPaymentMethodLabel("CHECK"), "Mailed check");
    assert.equal(quickBooksCrewPaymentMethodLabel("ZELLE"), "ZELLE");
    assert.equal(quickBooksCrewPaymentMethodLabel(null), null);
    assert.equal(quickBooksCrewPaymentMethodLabel(undefined), null);
  });

  test("the crew invoice template asks the question", () => {
    const crewInvoice =
      TEMPLATES.split("\n").find((line) => line.includes('slug: "crew-invoice"')) ??
      "";
    assert.ok(crewInvoice, "the crew-invoice template seed is gone");
    assert.match(
      crewInvoice,
      /choice\("paymentMethod", "How should we pay you\?", QUICKBOOKS_CREW_PAYMENT_METHOD_OPTIONS/,
      "the options come from the shared list, not a second copy of it",
    );
    assert.match(
      crewInvoice,
      /field\("paymentDetails"/,
      "the details field is still asked for alongside the method",
    );
    // `choice` builds on `field`, whose default is required: true. A signer
    // who can skip the question leaves the producer where they started.
    assert.match(
      TEMPLATES,
      /const choice = \([^)]*\) => \(\{ \.\.\.field\(name, label, "select"\)/,
    );
  });

  test("the seeder refreshes the schema on workspaces that already exist", () => {
    assert.match(
      TEMPLATES,
      /update: \{ fieldSchema: template\.fieldSchema, description: template\.description \}/,
      "an empty update freezes existing workspaces on the schema they were created with",
    );
  });

  test("signing a crew invoice writes the answer onto the invoice", () => {
    assert.match(SIGN, /from "@\/lib\/quickbooks-payment-methods"/);
    assert.match(SIGN, /crewInvoices: \{ select: \{ id: true \}, take: 1 \}/);
    assert.match(
      SIGN,
      /if \(isQuickBooksCrewPaymentMethod\(method\)\) data\.paymentMethod = method;/,
    );
    assert.match(SIGN, /if \(details\) data\.paymentDetails = details;/);

    // Inside the same transaction as the document claim. A separate write
    // could land after a signature that the conflict check rejected.
    const tx = SIGN.slice(SIGN.indexOf("await prisma.$transaction("));
    const body = tx.slice(0, tx.indexOf("\n      });"));
    assert.ok(
      body.includes("tx.crewInvoice.update("),
      "the invoice write is outside the signature transaction",
    );
    assert.ok(
      body.indexOf("if (claimed.count !== 1) throw new SignatureConflict();") <
        body.indexOf("tx.crewInvoice.update("),
      "the invoice must not be written before the document claim is won",
    );
  });

  test("the details stored on the invoice are shaped, not raw prose", () => {
    assert.deepEqual(crewPaymentDetailsFromAnswer("  Chase 021000021  "), {
      notes: "Chase 021000021",
    });
    // Bounded: this is free text a stranger typed into a public form.
    assert.equal(
      crewPaymentDetailsFromAnswer("x".repeat(5_000))?.notes.length,
      2_000,
    );
    // An empty answer must not overwrite details a producer entered by hand.
    for (const empty of ["", "   ", null, undefined, 42, {}, ["a"]]) {
      assert.equal(crewPaymentDetailsFromAnswer(empty), null);
    }
    assert.match(SIGN, /crewPaymentDetailsFromAnswer\(mergedFormData\.paymentDetails\)/);
  });

  test("the list reads a label, and says so when there is none", () => {
    assert.match(LIST, /quickBooksCrewPaymentMethodLabel\(inv\.paymentMethod\)/);
    assert.doesNotMatch(
      LIST,
      /\{inv\.paymentMethod \?\? "--"\}/,
      "a raw enum and an em-dash told a producer nothing",
    );
    assert.match(LIST, /"Not stated"/);
  });
});
