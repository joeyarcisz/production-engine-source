/**
 * A workspace that picks a plan during its free trial gets a Stripe
 * subscription whose own trial carries the remaining days. Stripe calls that
 * `trialing`, but our row reads status ACTIVE, so the Plan & Billing card had
 * nothing that told the producer the plan was still free or when the first
 * charge would land. `Tenant.subscriptionTrialEnd` holds that date while the
 * carried-over trial runs, null otherwise, and this file pins the sentence
 * that reads it.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, test } from "node:test";

import BillingSettings, {
  type BillingSettingsProps,
} from "../../components/admin/BillingSettings";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

const baseProps: BillingSettingsProps = {
  planName: "Studio",
  status: "ACTIVE",
  currentPeriodEnd: null,
  cancelAt: null,
  trialEndsAt: null,
  subscriptionTrialEnd: null,
  hasStripeCustomer: true,
  hasSubscription: true,
  usedSeats: 1,
  includedSeats: 3,
  extraSeats: 0,
  seatLimit: 3,
  activeProjectLimit: null,
  canManage: true,
};

function render(props: BillingSettingsProps) {
  return renderToStaticMarkup(createElement(BillingSettings, props));
}

describe("the free-period sentence on a carried-over trial", () => {
  test("ACTIVE with a subscriptionTrialEnd and no scheduled cancel says the plan is free", () => {
    const html = render({ ...baseProps, subscriptionTrialEnd: "2026-12-23" });
    assert.match(html, /free until 2026-12-23/);
    assert.match(html, /first charge/);
    assert.match(html, /free trial&#x27;s limit|free trial's limit/);
  });

  test("a scheduled cancellation drops the free-until line and keeps the cancel line", () => {
    const html = render({
      ...baseProps,
      subscriptionTrialEnd: "2026-12-23",
      cancelAt: "2026-12-23",
    });
    assert.doesNotMatch(html, /first charge/);
    assert.match(html, /This plan is cancelled and ends 2026-12-23/);
  });

  test("no subscriptionTrialEnd renders no free-until line", () => {
    const html = render({ ...baseProps, subscriptionTrialEnd: null });
    assert.doesNotMatch(html, /free until/);

    const withoutProp = { ...baseProps };
    delete withoutProp.subscriptionTrialEnd;
    const htmlOmitted = render(withoutProp as BillingSettingsProps);
    assert.doesNotMatch(htmlOmitted, /free until/);
  });

  test("a TRIALING workspace still gets its own sentence, not this one", () => {
    const html = render({
      ...baseProps,
      status: "TRIALING",
      trialEndsAt: "2026-12-23",
      subscriptionTrialEnd: null,
    });
    assert.match(html, /This workspace is on a free trial\. It ends 2026-12-23\./);
    assert.doesNotMatch(html, /free until/);
  });

  test("ACTIVE with a subscriptionTrialEnd and a referralHref renders the referral line", () => {
    const html = render({
      ...baseProps,
      subscriptionTrialEnd: "2026-12-23",
      referralHref: "https://productionengine.com/signup?ref=acme",
    });
    assert.match(html, /claims a founding spot through/);
    assert.match(html, /href="https:\/\/productionengine\.com\/signup\?ref=acme"/);
    assert.match(html, />productionengine\.com\/signup\?ref=acme</);
  });

  test("the same workspace without a referralHref has no referral line", () => {
    const html = render({ ...baseProps, subscriptionTrialEnd: "2026-12-23" });
    assert.doesNotMatch(html, /claims a founding spot/);
  });

  test("a scheduled cancellation drops the referral line along with the free-until one", () => {
    const html = render({
      ...baseProps,
      subscriptionTrialEnd: "2026-12-23",
      cancelAt: "2026-12-23",
      referralHref: "https://productionengine.com/signup?ref=acme",
    });
    assert.doesNotMatch(html, /claims a founding spot/);
  });

  test("a TRIALING workspace with a referralHref gets no referral line here", () => {
    const html = render({
      ...baseProps,
      status: "TRIALING",
      trialEndsAt: "2026-12-23",
      subscriptionTrialEnd: null,
      referralHref: "https://productionengine.com/signup?ref=acme",
    });
    assert.doesNotMatch(html, /claims a founding spot/);
  });
});

describe("the settings page reads and forwards subscriptionTrialEnd", () => {
  const page = readFileSync(path.join(ROOT, "app/app/settings/page.tsx"), "utf8");

  test("the column is selected on both prisma reads", () => {
    const matches = page.match(/subscriptionTrialEnd:\s*true/g) ?? [];
    assert.ok(
      matches.length >= 2,
      `expected subscriptionTrialEnd: true at least twice, found ${matches.length}`,
    );
  });

  test("the value is passed to BillingSettings", () => {
    assert.match(page, /subscriptionTrialEnd=\{/);
  });

  test("the page derives the referral link from isFoundingTenant and /signup?ref=", () => {
    assert.match(page, /isFoundingTenant\(/);
    assert.match(page, /\/signup\?ref=/);
  });
});
