/**
 * A trialing workspace is told how long is left, not just that a trial exists.
 *
 * WHAT WAS WRONG. `TrialNotice` has always been able to render a countdown:
 * it takes `daysLeft` and renders one of three lines from it: "Free trial"
 * (null), "Free trial ends today" (0), "Free trial, N days left" (N). Its own
 * doc comment invited callers to pass the number. Its ONLY caller,
 * app/app/layout.tsx, never did. So two of the three branches were unreachable
 * in the product, and every trialing workspace read the same two words on
 * every page for fourteen days: "Free trial". The one fact a customer wants
 * from a trial banner, how long have I got, was the fact it could not say.
 *
 * WHAT IS PINNED HERE.
 *
 *   1. The count is CALENDAR DAYS in the workspace zone, not elapsed hours.
 *      That is the only rule that gets both ends of the trial right: day one
 *      of a fourteen-day trial reads 14 for the whole day, and the last day
 *      reads "ends today" for the whole day. Both alternatives were tried and
 *      each loses one end: rounding down makes day one read 13, rounding up
 *      makes the last 24 hours read "1 day left" and never prints "ends
 *      today".
 *   2. The zone is actually threaded, not assumed. The same two instants
 *      answer differently in two zones, which is what proves the layout's
 *      workspace zone reaches the arithmetic.
 *   3. Daylight saving cannot move the number. The count is dates, so the
 *      23-hour day a zone loses in spring is still one day. A millisecond
 *      diff would be off by one here, which is why this test exists.
 *   4. An end date already in the past reads null, not 0. Nothing flips
 *      TRIALING when the clock runs out, so a stale trial would otherwise
 *      claim "ends today" every day forever. Same rule the settings card
 *      already applies to the date it prints (components/admin/BillingSettings
 *      .tsx): a missing fact beats a wrong one.
 *   5. Bad zone data degrades to UTC instead of throwing. This runs inside a
 *      layout, where a RangeError is a 500 on every page of the workspace.
 *   6. The three rendered lines, against real markup rather than source text.
 *   7. The wiring: the layout imports the helper, passes its result as
 *      `daysLeft`, and hands it the workspace zone rather than a literal. The
 *      tenant context carries `trialEndsAt` and the shell read returns the
 *      zone. Without 7 everything above passes and the customer still sees two
 *      words, which is exactly the state this file was written in.
 *
 * WHAT IT DOES NOT PIN. That the layout, executed end to end, prints a
 * specific number. That path needs a request cookie, a session and a database,
 * which is tests/e2e territory. The computation is pinned as a pure function
 * against real inputs and the call site is pinned as a call site; the seam
 * between them is one JSX attribute.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, test } from "node:test";

import {
  TRIAL_IMPORT_HREF,
  TrialNotice,
} from "../../components/app/TrialNotice";
import { decidePathAccess } from "../../lib/section-permissions";
import { trialDaysLeft } from "../../lib/billing/trial";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

/** The zone prisma/seed.ts gives a workspace. UTC-6 in winter, UTC-5 in summer. */
const CHICAGO = "America/Chicago";
const UTC = "UTC";

/** Fixed instants, so the calendar is the subject and never the wall clock. */
const utc = (iso: string) => new Date(iso);

function render(daysLeft: number | null | undefined) {
  return renderToStaticMarkup(
    createElement(TrialNotice, { status: "TRIALING", daysLeft }),
  );
}

describe("trialDaysLeft counts calendar days", () => {
  test("no end date is no claim", () => {
    assert.equal(trialDaysLeft(null, utc("2026-08-01T14:00:00Z"), CHICAGO), null);
    assert.equal(
      trialDaysLeft(undefined, utc("2026-08-01T14:00:00Z"), CHICAGO),
      null,
    );
  });

  test("an unparseable date is no claim", () => {
    assert.equal(
      trialDaysLeft(new Date("nonsense"), utc("2026-08-01T14:00:00Z"), CHICAGO),
      null,
    );
  });

  test("day one of a fourteen-day trial reads 14 all day", () => {
    // Signed up 2026-08-01 09:00 Chicago, so the trial ends 2026-08-15.
    const endsAt = utc("2026-08-15T14:00:00Z");
    for (const now of [
      "2026-08-01T14:00:00Z", // the moment of signup, 09:00 local
      "2026-08-01T15:00:00Z", // an hour later
      "2026-08-02T04:59:00Z", // 23:59 local, still day one
    ]) {
      assert.equal(trialDaysLeft(endsAt, utc(now), CHICAGO), 14, now);
    }
    // Midnight local rolls it, and only then.
    assert.equal(trialDaysLeft(endsAt, utc("2026-08-02T05:01:00Z"), CHICAGO), 13);
  });

  test("the last day reads 0 all day, which is 'ends today'", () => {
    const endsAt = utc("2026-08-15T14:00:00Z");
    for (const now of [
      "2026-08-15T05:01:00Z", // 00:01 local on the end date
      "2026-08-15T14:00:00Z", // the exact end instant
      "2026-08-15T20:00:00Z", // 15:00 local, hours after it "expired"
      "2026-08-16T04:59:00Z", // 23:59 local, still the end date
    ]) {
      assert.equal(trialDaysLeft(endsAt, utc(now), CHICAGO), 0, now);
    }
  });

  test("the day before the end reads 1", () => {
    assert.equal(
      trialDaysLeft(utc("2026-08-15T14:00:00Z"), utc("2026-08-14T20:00:00Z"), CHICAGO),
      1,
    );
  });

  test("a date already past is no claim rather than a wrong one", () => {
    // Nothing moves a tenant off TRIALING when the date passes, so this is a
    // real state. "Free trial ends today", printed a week after it ended,
    // would be worse than saying nothing about the clock.
    const endsAt = utc("2026-08-15T14:00:00Z");
    assert.equal(trialDaysLeft(endsAt, utc("2026-08-16T05:01:00Z"), CHICAGO), null);
    assert.equal(trialDaysLeft(endsAt, utc("2026-09-15T14:00:00Z"), CHICAGO), null);
  });

  test("the workspace zone actually decides the answer", () => {
    // 2026-08-15T02:00Z is 21:00 on the 14th in Chicago and 02:00 on the 15th
    // in UTC. Same two instants, different day counts: proof the zone is
    // threaded through rather than assumed.
    const endsAt = utc("2026-08-15T02:00:00Z");
    const now = utc("2026-08-14T20:00:00Z");
    assert.equal(trialDaysLeft(endsAt, now, CHICAGO), 0);
    assert.equal(trialDaysLeft(endsAt, now, UTC), 1);
  });

  test("daylight saving cannot move the number", () => {
    // 2026-03-08 is the US spring-forward date: Chicago goes UTC-6 to UTC-5
    // and that local day is 23 hours long. From noon on the 7th to noon on the
    // 9th is 47 elapsed hours, which a millisecond diff would report as 1.
    // It is two dates.
    const now = utc("2026-03-07T18:00:00Z"); // 12:00 CST
    const endsAt = utc("2026-03-09T17:00:00Z"); // 12:00 CDT
    assert.equal((endsAt.getTime() - now.getTime()) / 3_600_000, 47);
    assert.equal(trialDaysLeft(endsAt, now, CHICAGO), 2);
  });

  test("a fourteen-day trial spans fourteen days across a DST boundary", () => {
    // Signup 2026-03-01, ends 2026-03-15, with the clock change in between.
    assert.equal(
      trialDaysLeft(
        utc("2026-03-15T17:00:00Z"),
        utc("2026-03-01T18:00:00Z"),
        CHICAGO,
      ),
      14,
    );
  });

  test("bad zone data degrades to UTC instead of throwing", () => {
    // This runs inside a layout: a RangeError here is a 500 on every page of
    // the workspace, which is a far worse outcome than an hours-off count.
    const endsAt = utc("2026-08-15T02:00:00Z");
    const now = utc("2026-08-14T20:00:00Z");
    assert.equal(trialDaysLeft(endsAt, now, "Not/AZone"), 1);
    assert.equal(trialDaysLeft(endsAt, now, ""), 1);
  });

  test("it is pure: the same inputs give the same answer", () => {
    const args = [utc("2026-08-15T14:00:00Z"), utc("2026-08-01T14:00:00Z"), CHICAGO] as const;
    assert.equal(trialDaysLeft(...args), trialDaysLeft(...args));
  });
});

describe("the banner renders all three lines", () => {
  test("null says the trial exists and nothing about the clock", () => {
    const html = render(null);
    assert.match(html, />Free trial</);
    assert.doesNotMatch(html, /days left/);
    assert.doesNotMatch(html, /ends today/);
  });

  test("zero says it ends today", () => {
    assert.match(render(0), />Free trial ends today</);
  });

  test("a count says the count, and one day is singular", () => {
    assert.match(render(14), />Free trial, 14 days left</);
    assert.match(render(2), />Free trial, 2 days left</);
    assert.match(render(1), />Free trial, 1 day left</);
  });

  test("a paid workspace still renders nothing at all", () => {
    assert.equal(
      renderToStaticMarkup(
        createElement(TrialNotice, { status: "ACTIVE", daysLeft: 3 }),
      ),
      "",
    );
  });

  test("the banner reads the clock from nobody", () => {
    // The shell must render identically for the same inputs, so the component
    // may not reach for the current time itself.
    const source = readFileSync(
      path.join(ROOT, "components/app/TrialNotice.tsx"),
      "utf8",
    );
    assert.doesNotMatch(source, /new Date\(|Date\.now\(/);
  });
});

describe("the layout actually passes the number", () => {
  const layout = readFileSync(path.join(ROOT, "app/app/layout.tsx"), "utf8");

  test("it computes the count with the shared helper", () => {
    assert.match(layout, /import \{[^}]*\btrialDaysLeft\b[^}]*\} from "@\/lib\/billing\/trial"/);
    assert.match(layout, /trialDaysLeft\(/);
  });

  test("it hands the result to the banner", () => {
    const call = layout.match(/<TrialNotice[\s\S]*?\/>/);
    assert.ok(call, "app/app/layout.tsx no longer renders <TrialNotice />");
    assert.match(call[0], /daysLeft=\{/);
  });

  test("it counts in the workspace zone, not a hardcoded one", () => {
    // A literal here would be the C8 seam violation check:de-glm exists to
    // stop, and would silently date every workspace in one zone.
    // Up to the closing `)}` of the JSX expression, so the `)` inside
    // `new Date()` does not end the match early.
    const call = layout.match(/trialDaysLeft\([\s\S]*?\)\}/);
    assert.ok(call, "app/app/layout.tsx no longer calls trialDaysLeft");
    assert.match(call[0], /timeZone/);
    assert.doesNotMatch(call[0], /"[A-Za-z]+\/[A-Za-z_]+"|"UTC"/);
  });

  test("both inputs ride on reads the layout already makes", () => {
    // The count is free only while trialEndsAt rides on the tenant read in
    // lib/app-auth.ts and the zone rides on the config read the shell resolver
    // already performs. A separate query for either would cost a round trip on
    // all 191 pages under /app.
    const auth = readFileSync(path.join(ROOT, "lib/app-auth.ts"), "utf8");
    const select = auth.match(/prisma\.tenant\.findUnique\(\{[\s\S]*?\}\);/);
    assert.ok(select, "lib/app-auth.ts no longer reads the tenant by id");
    assert.match(select[0], /trialEndsAt:\s*true/);

    const gate = readFileSync(path.join(ROOT, "lib/tenant-gate.ts"), "utf8");
    assert.match(gate, /trialEndsAt\??:\s*Date \| null/);

    const branding = readFileSync(path.join(ROOT, "lib/tenant-branding.ts"), "utf8");
    const shell = branding.match(/export async function getTenantShell[\s\S]*?\n\}/);
    assert.ok(shell, "lib/tenant-branding.ts no longer exports getTenantShell");
    assert.match(shell[0], /include: \{ config: true \}/);
    assert.match(shell[0], /timeZone:/);
  });

  test("the zone stays server-side, off the client shell props", () => {
    // AppShell is a client component, so anything on TenantBranding is
    // serialised into the page. The zone is arithmetic input, not chrome.
    const branding = readFileSync(path.join(ROOT, "lib/tenant-branding.ts"), "utf8");
    const type = branding.match(/export type TenantBranding = \{[\s\S]*?\};/);
    assert.ok(type, "TenantBranding is no longer a type literal");
    assert.doesNotMatch(type[0], /timeZone|ianaTimezone/);
  });
});

describe("the plan link is offered only to the member who can subscribe", () => {
  // Checkout is OWNER-only (app/api/stripe/checkout/route.ts) and lives on
  // /pricing. A member who followed the banner there chose a plan and met an
  // error, so the banner names who decides instead of linking them to it.
  const render = (canSubscribe: boolean) =>
    renderToStaticMarkup(
      createElement(TrialNotice, { status: "TRIALING", daysLeft: 5, canSubscribe }),
    );

  test("an owner gets the link to /pricing", () => {
    assert.match(render(true), /<a[^>]*href="\/pricing"[^>]*>Choose a plan<\/a>/);
  });

  test("anyone else is told the owner chooses, with no plan link", () => {
    const html = render(false);
    assert.doesNotMatch(html, /href="\/pricing"/);
    assert.match(html, /The workspace owner chooses the plan\./);
  });

  test("the layout decides it from the role, and checkout is still owner-only", () => {
    const layout = readFileSync(path.join(ROOT, "app/app/layout.tsx"), "utf8");
    assert.match(layout, /canSubscribe=\{page\.ctx\.role === "OWNER"\}/);
    const route = readFileSync(path.join(ROOT, "app/api/stripe/checkout/route.ts"), "utf8");
    assert.match(route, /\{ role: "OWNER" \}/);
  });
});

describe("the import link is offered only to the member who can open it", () => {
  // The same defect as the plan link above, one element down, and found the
  // same way: a MEMBER invited with sections ["crew", "documents"] accepted,
  // landed on /app/getting-started, and read a banner offering to import their
  // vendors. /app/crew and /app/documents answered 200 for that session and
  // /app/system/import answered a bare Next.js 404: no explanation, and no
  // way to tell it from a URL that does not exist, because the shell's gate
  // uses notFound() precisely so there is nothing to probe.
  //
  // THE TRAP THIS FILE EXISTS TO HOLD SHUT. "Gated behind the `system`
  // section" is only half of why. /app/system/import is ALSO an ADMIN_PATHS
  // entry, so the two requirements stack, and a fix that tested the section
  // alone would have left a MEMBER explicitly granted `system` looking at the
  // same 404 while every test passed. The predicate below is the one the
  // destination itself is gated by, which is why it cannot be half right.
  const render = (canImport: boolean) =>
    renderToStaticMarkup(
      createElement(TrialNotice, { status: "TRIALING", daysLeft: 5, canImport }),
    );

  test("someone who can open the importers gets the link", () => {
    assert.match(
      render(true),
      new RegExp(`<a[^>]*href="${TRIAL_IMPORT_HREF}"[^>]*>Import your vendors and locations</a>`),
    );
  });

  test("anyone else is told who imports, with no link to the 404", () => {
    const html = render(false);
    assert.doesNotMatch(html, new RegExp(`href="${TRIAL_IMPORT_HREF}"`));
    assert.match(html, /An owner or admin imports your vendors and locations\./);
    // Still a banner, not a blank: the other two facts are untouched.
    assert.match(html, />Free trial, 5 days left</);
  });

  test("the destination refuses exactly the members the banner now excludes", () => {
    // Not a restatement of the tables: this is the claim the prop rests on,
    // and it is what turns false if /app/system/import ever moves or relaxes.
    for (const role of ["OWNER", "ADMIN"] as const) {
      assert.equal(
        decidePathAccess(TRIAL_IMPORT_HREF, { role, sections: [] }).allow,
        true,
        role,
      );
    }

    // The live reproduction, exactly as it was invited.
    const invited = decidePathAccess(TRIAL_IMPORT_HREF, {
      role: "MEMBER",
      sections: ["crew", "documents"],
    });
    assert.equal(invited.allow, false);
    assert.equal(invited.refusedBy, "section");

    // And the trap: the section alone is NOT enough.
    const granted = decidePathAccess(TRIAL_IMPORT_HREF, {
      role: "MEMBER",
      sections: ["system"],
    });
    assert.equal(granted.allow, false);
    assert.equal(granted.refusedBy, "workspaceAdmin");
  });

  test("the layout decides it with that predicate, not with the section", () => {
    const layout = readFileSync(path.join(ROOT, "app/app/layout.tsx"), "utf8");
    assert.match(
      layout,
      /canImport=\{decidePathAccess\(TRIAL_IMPORT_HREF, authority\)\.allow\}/,
    );
    // The href the banner renders and the path the gate was asked about are
    // one constant, so a move cannot correct one and orphan the other.
    assert.match(
      layout,
      /import \{[\s\S]*?\bTRIAL_IMPORT_HREF\b[\s\S]*?\} from "@\/components\/app\/TrialNotice"/,
    );
    const banner = readFileSync(
      path.join(ROOT, "components/app/TrialNotice.tsx"),
      "utf8",
    );
    assert.match(banner, /href=\{TRIAL_IMPORT_HREF\}/);
    assert.doesNotMatch(banner, /href="\/app\/system\/import"/);
  });
});
