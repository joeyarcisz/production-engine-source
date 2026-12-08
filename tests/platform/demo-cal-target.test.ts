/**
 * The inline embed on /demo loads a script from, and iframes, whatever
 * CAL_DEMO_BOOKING_URL points at. That makes the host check in
 * lib/marketing-booking.ts a security boundary and not just tidiness, so
 * app/demo/cal-embed.ts calls it rather than re-implementing it.
 *
 * These tests hold that boundary from both ends: the shared validator still
 * rejects everything that is not https on a cal.com host, and the embed layer
 * inherits every one of those refusals.
 */
import assert from "node:assert/strict";
import test from "node:test";
import { marketingBookingUrl } from "@/lib/marketing-booking";
import { demoEmbedTarget } from "@/app/demo/cal-embed";

const REJECTED = [
  "http://cal.com/production-engine/demo", // not https
  "https://evil.example.com/production-engine/demo",
  "https://cal.com.evil.example.com/production-engine/demo",
  "https://calxcom/production-engine/demo",
  "https://notcal.com/production-engine/demo",
  "javascript:alert(1)",
  "//cal.com/production-engine/demo",
  "cal.com/production-engine/demo",
  "",
  "   ",
];

function withBookingUrl<T>(value: string | undefined, run: () => T): T {
  const previous = process.env.CAL_DEMO_BOOKING_URL;
  if (value === undefined) delete process.env.CAL_DEMO_BOOKING_URL;
  else process.env.CAL_DEMO_BOOKING_URL = value;
  try {
    return run();
  } finally {
    if (previous === undefined) delete process.env.CAL_DEMO_BOOKING_URL;
    else process.env.CAL_DEMO_BOOKING_URL = previous;
  }
}

test("the shared booking validator still rejects every non cal.com host", () => {
  for (const value of REJECTED) {
    withBookingUrl(value, () => {
      assert.equal(
        marketingBookingUrl({ intent: "demo", name: "A", email: "a@b.co" }),
        null,
        `marketingBookingUrl accepted ${value}`,
      );
    });
  }
});

test("the demo embed inherits those refusals and renders nothing to load", () => {
  for (const value of [...REJECTED, undefined]) {
    withBookingUrl(value, () => {
      assert.equal(
        demoEmbedTarget(),
        null,
        `demoEmbedTarget accepted ${String(value)}`,
      );
    });
  }
});

test("a cal.com URL yields the event path and an origin the script can come from", () => {
  withBookingUrl("https://cal.com/production-engine/demo", () => {
    const target = demoEmbedTarget();
    assert.ok(target);
    assert.equal(target.calLink, "production-engine/demo");
    assert.equal(target.origin, "https://cal.com");
    assert.match(target.bookingUrl, /^https:\/\/cal\.com\/production-engine\/demo\?/);
    // Attribution survives; the empty prefill placeholders do not.
    assert.match(target.bookingUrl, /utm_source=production-engine/);
    assert.doesNotMatch(target.bookingUrl, /[?&]name=/);
    assert.doesNotMatch(target.bookingUrl, /[?&]email=/);
  });
});

test("a cal.com subdomain and a trailing slash are handled", () => {
  withBookingUrl("https://acme.cal.com/team/pe/demo/", () => {
    const target = demoEmbedTarget();
    assert.ok(target);
    assert.equal(target.calLink, "team/pe/demo");
    assert.equal(target.origin, "https://acme.cal.com");
  });
});

test("a cal.com URL with no event path is refused rather than embedding the site root", () => {
  withBookingUrl("https://cal.com/", () => {
    assert.equal(demoEmbedTarget(), null);
  });
});
