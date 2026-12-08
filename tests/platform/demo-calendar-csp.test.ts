/**
 * /demo embeds the cal.com calendar, so its policy has to let cal.com's
 * script, frame and font through. The public policy carried no such
 * allowance from the day it landed (#277, ten days after the embed in #197),
 * and every visitor to /demo got the "calendar did not load" note instead of
 * a calendar. These tests hold the allowance to exactly that page and exactly
 * the origin lib/marketing-booking.ts validated.
 */
import assert from "node:assert/strict";
import test from "node:test";
import { NextRequest } from "next/server";
import proxy from "../../proxy";

const ENV = "CAL_DEMO_BOOKING_URL";
const CALENDAR_DIRECTIVES = ["script-src", "font-src", "frame-src"];

async function policyFor(path: string, bookingUrl: string | undefined) {
  const previous = process.env[ENV];
  if (bookingUrl === undefined) delete process.env[ENV];
  else process.env[ENV] = bookingUrl;
  try {
    const response = await proxy(
      new NextRequest(new URL(path, "https://production-engine.example"), {
        headers: { accept: "text/html" },
      }),
    );
    const csp = response.headers.get("Content-Security-Policy");
    assert.ok(csp, `expected a CSP on ${path}`);
    return new Map(
      csp.split(";").map((part) => {
        const [name, ...sources] = part.trim().split(/\s+/);
        return [name, sources] as const;
      }),
    );
  } finally {
    if (previous === undefined) delete process.env[ENV];
    else process.env[ENV] = previous;
  }
}

test("/demo lets the configured cal.com calendar load: script, font and frame", async () => {
  const policy = await policyFor("/demo", "https://cal.com/pe/demo");
  assert.ok(policy.get("script-src")?.includes("https://cal.com"));
  assert.ok(policy.get("font-src")?.includes("https://cal.com"));
  // With the booking URL on cal.com itself, embed.js frames app.cal.com.
  assert.ok(policy.get("frame-src")?.includes("https://app.cal.com"));
});

test("a booking URL on a cal.com subdomain allows that subdomain and no other", async () => {
  const policy = await policyFor("/demo", "https://team.cal.com/pe/demo");
  assert.ok(policy.get("script-src")?.includes("https://team.cal.com"));
  assert.ok(policy.get("frame-src")?.includes("https://team.cal.com"));
  assert.ok(!policy.get("frame-src")?.includes("https://app.cal.com"));
  assert.ok(!policy.get("script-src")?.includes("https://cal.com"));
});

test("no other public page carries the calendar allowance", async () => {
  for (const path of ["/", "/pricing", "/demo/booked", "/sign-in"]) {
    const policy = await policyFor(path, "https://cal.com/pe/demo");
    for (const name of CALENDAR_DIRECTIVES) {
      const sources = policy.get(name) ?? [];
      assert.ok(
        !sources.some((source) => source.includes("cal.com")),
        `${path} ${name} must not name cal.com: ${sources.join(" ")}`,
      );
    }
  }
});

test("an unset or invalid booking URL adds nothing to /demo", async () => {
  for (const url of [
    undefined,
    "",
    "http://cal.com/pe/demo",
    "https://evil.example/pe/demo",
    "https://cal.com.evil.example/pe/demo",
    "https://cal.com/",
  ]) {
    const policy = await policyFor("/demo", url);
    for (const name of CALENDAR_DIRECTIVES) {
      const sources = policy.get(name) ?? [];
      assert.ok(
        !sources.some((source) => /cal\.com|evil/.test(source)),
        `${String(url)}: ${name} gained ${sources.join(" ")}`,
      );
    }
  }
});
