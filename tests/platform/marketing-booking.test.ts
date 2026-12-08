import assert from "node:assert/strict";
import test from "node:test";
import { marketingBookingUrl } from "../../lib/marketing-booking";
import { paidOnboardingTier } from "../../lib/marketing-onboarding";

test("paid onboarding choices map to the matching paid workspace tiers", () => {
  assert.equal(paidOnboardingTier("studio"), "PRODUCTION");
  assert.equal(paidOnboardingTier("company"), "AGENCY");
});

test("demo booking uses the configured Cal event and prefills intake identity", () => {
  const previous = process.env.CAL_DEMO_BOOKING_URL;
  process.env.CAL_DEMO_BOOKING_URL =
    "https://cal.com/joey-arcisz-ntaeqn/production-engine-demo";

  try {
    const value = marketingBookingUrl({
      intent: "demo",
      name: "Avery Producer",
      email: "avery@example.com",
    });
    assert.ok(value);
    const url = new URL(value);
    assert.equal(url.pathname, "/joey-arcisz-ntaeqn/production-engine-demo");
    assert.equal(url.searchParams.get("name"), "Avery Producer");
    assert.equal(url.searchParams.get("email"), "avery@example.com");
    assert.equal(url.searchParams.get("utm_campaign"), "demo");
  } finally {
    if (previous === undefined) delete process.env.CAL_DEMO_BOOKING_URL;
    else process.env.CAL_DEMO_BOOKING_URL = previous;
  }
});

test("booking URL fails closed when the Cal event is missing or off-domain", () => {
  const previous = process.env.CAL_ONBOARDING_BOOKING_URL;

  try {
    delete process.env.CAL_ONBOARDING_BOOKING_URL;
    assert.equal(
      marketingBookingUrl({
        intent: "onboarding",
        name: "Avery Producer",
        email: "avery@example.com",
      }),
      null,
    );

    process.env.CAL_ONBOARDING_BOOKING_URL =
      "https://example.com/production-engine-onboarding";
    assert.equal(
      marketingBookingUrl({
        intent: "onboarding",
        name: "Avery Producer",
        email: "avery@example.com",
      }),
      null,
    );
  } finally {
    if (previous === undefined) delete process.env.CAL_ONBOARDING_BOOKING_URL;
    else process.env.CAL_ONBOARDING_BOOKING_URL = previous;
  }
});

test("onboarding uses the private production event path", () => {
  const previous = process.env.CAL_ONBOARDING_BOOKING_URL;
  process.env.CAL_ONBOARDING_BOOKING_URL =
    "https://cal.com/joey-arcisz-ntaeqn/pe-onboarding-18f51f857579";

  try {
    const value = marketingBookingUrl({
      intent: "onboarding",
      name: "Paid Customer",
      email: "customer@example.com",
    });
    assert.ok(value);
    assert.equal(
      new URL(value).pathname,
      "/joey-arcisz-ntaeqn/pe-onboarding-18f51f857579",
    );
  } finally {
    if (previous === undefined) delete process.env.CAL_ONBOARDING_BOOKING_URL;
    else process.env.CAL_ONBOARDING_BOOKING_URL = previous;
  }
});
