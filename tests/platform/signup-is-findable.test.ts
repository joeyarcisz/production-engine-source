import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import test from "node:test";

/**
 * A live front door has to be findable from the front page.
 *
 * Self-serve signup shipped and for a while nothing on the marketing site
 * linked to it. The homepage carried five "Request access" calls to action and
 * zero routes to /signup, so every visitor who wanted to just try the product
 * was funnelled into booking a sales meeting instead. Nothing failed: the route
 * existed, it rendered, it worked, and it was unreachable unless somebody sent
 * you the URL.
 *
 * That is the failure mode this guard exists for. It is not a copy check and it
 * does not care where the link sits or what it says. The trial has since become
 * the primary door sitewide (owner decision 2026-08-16), and the paid
 * design-partner offer the field guides used to sell was retired on
 * 2026-09-24. This still asserts reachability only, and deliberately does NOT
 * assert prominence, because tightening it that far would turn a real
 * invariant into a fight with every future copy edit.
 *
 * Since 2026-11-17 every new account is a paid account: /signup needs a plan
 * picked on /pricing and sends anyone without one there. So the door the
 * public pages must offer is /pricing, whose plan buttons carry the visitor on
 * to /signup with their plan (lib/billing/plan-intent.ts checkoutDestination).
 *
 * If signup is ever genuinely retired, delete the route and this test goes
 * quiet on its own.
 */

const SIGNUP_ROUTE = "app/signup/page.tsx";
const HOME = "app/page.tsx";
/** The front door while signup needs a plan. */
const DOOR = /href=["']\/pricing["']/;

/** Pages a visitor can land on that should offer the door when it is open. */
const PUBLIC_ENTRY_POINTS = [
  HOME,
  // Field guides: the hero on every guide, and the closing block they share.
  "app/production-resources/[slug]/page.tsx",
  "app/production-resources/resource-components.tsx",
];

function source(file: string): string {
  return readFileSync(file, "utf8");
}

test("signup is reachable from the public entry points while the route exists", () => {
  if (!existsSync(SIGNUP_ROUTE)) {
    // Signup was retired. Nothing to link to, and nothing to enforce.
    return;
  }

  const missing = PUBLIC_ENTRY_POINTS.filter(
    (file) => !DOOR.test(source(file)),
  );

  assert.deepEqual(
    missing,
    [],
    `${SIGNUP_ROUTE} exists and accepts real customers, but these public pages ` +
      `never link to /pricing, where signup starts: ${missing.join(", ")}. A ` +
      `visitor who wants to buy has no route to a workspace and gets pushed ` +
      `into a sales conversation instead. Add a link, or retire the signup route.`,
  );
});

test("the trial link reports itself separately from the sales handoff", () => {
  if (!existsSync(SIGNUP_ROUTE)) return;

  const home = source(HOME);

  // Both motions end in "someone wants the product", but only one of them
  // produces a workspace without a human in the loop. Counting them as the
  // same event would make the self-serve funnel invisible in the numbers,
  // which is the measurement version of the bug this file is about.
  assert.match(
    home,
    /href=["']\/pricing["'][\s\S]{0,400}?eventName=["']trial_signup_handoff["']|eventName=["']trial_signup_handoff["'][\s\S]{0,400}?href=["']\/pricing["']/,
    `The /pricing link on ${HOME} is not tagged with the trial_signup_handoff ` +
      `event, so self-serve conversions cannot be told apart from ` +
      `access_request_handoff in analytics.`,
  );
});
