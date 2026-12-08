import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { FOUNDING_OPEN } from "../../lib/billing/founding-terms";
import { foundingSpotsLeft } from "../../lib/billing/founding";
import { isWritable, TENANT_STATUS_LABELS } from "../../lib/billing/enforcement";
import { checkoutTrialEnd } from "../../lib/billing/trial-carryover";
import { TrialNotice } from "../../components/app/TrialNotice";

/**
 * Every new account is a paid account (owner decision 2026-11-17).
 *
 * Founding 100 is closed to new workspaces, a confirmed workspace waits in
 * AWAITING_PAYMENT until its first Stripe Checkout completes, and nothing on
 * the way there promises a free trial. The signup route's refusal of a
 * plan-less submission is pinned in plan-intent-sign-in.test.ts, and the
 * created workspace's shape in signup-tenancy.integration.test.ts.
 */

const read = (file: string) => readFileSync(file, "utf8");

test("Founding 100 offers no spot, without even counting the ones taken", async () => {
  assert.equal(FOUNDING_OPEN, false);
  const client = {
    tenant: {
      count: async (): Promise<number> => {
        throw new Error("a closed offer must not count spots");
      },
    },
  };
  assert.equal(await foundingSpotsLeft(client), 0);
});

test("a workspace waiting for its first payment is read-only and gets no trial at checkout", () => {
  assert.equal(isWritable("AWAITING_PAYMENT"), false);
  assert.equal(TENANT_STATUS_LABELS.AWAITING_PAYMENT, "waiting for its first payment");
  // No trial date, so Checkout charges on the day, with no "nothing is
  // charged today" trial carried over.
  assert.equal(
    checkoutTrialEnd({ status: "AWAITING_PAYMENT", trialEndsAt: null }, new Date("2026-11-18T12:00:00Z")),
    null,
  );
});

test("the workspace line tells an unpaid owner to choose a plan, and promises no trial", () => {
  const owner = renderToStaticMarkup(
    React.createElement(TrialNotice, { status: "AWAITING_PAYMENT", canSubscribe: true }),
  );
  assert.match(owner, /Not paid yet/);
  assert.match(owner, /<a[^>]*href="\/pricing"[^>]*>Choose a plan<\/a>/);
  assert.doesNotMatch(owner, /trial|Founding|free/i);

  const member = renderToStaticMarkup(
    React.createElement(TrialNotice, { status: "AWAITING_PAYMENT", canSubscribe: false }),
  );
  assert.match(member, /The workspace owner chooses the plan\./);
  assert.doesNotMatch(member, /href="\/pricing"/);
});

test("signup without a plan goes to /pricing, and so does an unpaid workspace's first page", () => {
  const page = read("app/signup/page.tsx");
  assert.match(page, /if \(!plan && !founding\) redirect\("\/pricing"\);/);

  const verify = read("app/api/auth/signup/verify/route.ts");
  assert.match(verify, /awaitingPayment = tenant\?\.status === "AWAITING_PAYMENT";/);
  assert.match(verify, /awaitingPayment \? "\/pricing" : "\/app\/getting-started"/);
});

test("new workspaces are created waiting for payment, with no trial date", () => {
  const service = read("lib/signup/service.ts");
  assert.match(service, /: \{ status: "AWAITING_PAYMENT" as const \}\),/);
  // The standard trial is gone from workspace creation; only an open founding
  // spot still writes a trial date.
  assert.doesNotMatch(service, /const days = founding \? FOUNDING_TRIAL_DAYS : trialDays\(\);/);
});
