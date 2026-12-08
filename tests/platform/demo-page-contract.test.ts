/**
 * The contract that keeps /demo and /demo/booked from turning back into the
 * defect they were built to fix.
 *
 * The defect: a visitor booked a demo and landed on cal.com's confirmation
 * page, a third party surface with a Cal.com advertisement and no route back
 * to Production Engine. The fix depends on three properties that are easy to
 * lose in a later edit, so they are asserted here rather than remembered:
 *
 *   1. The useful content is server rendered by the page, not by the embed.
 *      If cal.com's script is blocked or slow, the reader still gets the
 *      confirmation wording, the trial link, and the capability list.
 *   2. Neither page special cases its own indexability. Both take the shared
 *      marketing robots treatment, whatever it currently resolves to.
 *   3. Nothing under app/demo turns a URL parameter into markup or into a
 *      destination.
 */
import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type * as CalBookingPanelModule from "@/app/demo/CalBookingPanel";
import type * as BookingConfirmationModule from "@/app/demo/BookingConfirmation";
import type * as DemoBriefingModule from "@/app/demo/DemoBriefing";
import { loadWithCssModules } from "./helpers/load-with-css-modules";

// The components style themselves with CSS modules, which node cannot import.
// They load through the CSS-module seam and render their real markup.
const { CalBookingPanel } = loadWithCssModules<typeof CalBookingPanelModule>("app/demo/CalBookingPanel.tsx");
const { BookingConfirmation } = loadWithCssModules<typeof BookingConfirmationModule>("app/demo/BookingConfirmation.tsx");
const { DemoBriefing } = loadWithCssModules<typeof DemoBriefingModule>("app/demo/DemoBriefing.tsx");

const DEMO_DIR = "app/demo";

function demoFiles(): string[] {
  const found: string[] = [];
  const walk = (dir: string) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (/\.tsx?$/.test(entry.name)) found.push(full);
    }
  };
  walk(DEMO_DIR);
  return found;
}

const read = (rel: string) => readFileSync(rel, "utf8");
const demoPage = read(`${DEMO_DIR}/page.tsx`);
const bookedPage = read(`${DEMO_DIR}/booked/page.tsx`);
const panel = read(`${DEMO_DIR}/CalBookingPanel.tsx`);

test("both demo pages exist and are real routes", () => {
  for (const file of [`${DEMO_DIR}/page.tsx`, `${DEMO_DIR}/booked/page.tsx`]) {
    assert.ok(statSync(file).isFile(), `${file} must exist`);
  }
});

test("both pages take the shared marketing robots treatment, with no self exemption", () => {
  for (const [label, source] of [
    ["/demo", demoPage],
    ["/demo/booked", bookedPage],
  ] as const) {
    assert.match(
      source,
      /buildPageMetadata\(/,
      `${label} must build metadata with lib/seo's buildPageMetadata`,
    );
    assert.doesNotMatch(
      source,
      /robots:\s*\{/,
      `${label} must not pass its own robots value: it follows MARKETING_INDEXABLE ` +
        `like every other marketing page`,
    );
    assert.match(source, /\btitle\b/);
    assert.match(source, /\bdescription\b/);
  }
});

test("the confirmation and the briefing are server components, so no script gates them", () => {
  for (const file of [
    `${DEMO_DIR}/BookingConfirmation.tsx`,
    `${DEMO_DIR}/DemoBriefing.tsx`,
    `${DEMO_DIR}/page.tsx`,
    `${DEMO_DIR}/booked/page.tsx`,
  ]) {
    assert.doesNotMatch(
      read(file),
      /"use client"/,
      `${file} must stay server rendered`,
    );
  }
  // Exactly one client component in the feature: the embed itself.
  const clientFiles = demoFiles().filter((file) =>
    /"use client"/.test(read(file)),
  );
  assert.deepEqual(clientFiles, [`${DEMO_DIR}/CalBookingPanel.tsx`]);
});

test("both pages render the briefing outside the booking panel", () => {
  for (const [label, source] of [
    ["/demo", demoPage],
    ["/demo/booked", bookedPage],
  ] as const) {
    assert.match(
      source,
      /<DemoBriefing \/>/,
      `${label} must render the plan path and capability list itself`,
    );
  }
  // /demo/booked has no client dependency at all.
  assert.doesNotMatch(bookedPage, /CalBookingPanel/);
});

test("the initial HTML of the booking panel is useful with no JavaScript at all", () => {
  // renderToStaticMarkup runs no effects, which is exactly the state a reader
  // gets when the browser never executes the page's JavaScript.
  const html = renderToStaticMarkup(
    React.createElement(CalBookingPanel, {
      target: {
        bookingUrl: "https://cal.com/pe/demo?utm_source=production-engine",
        calLink: "pe/demo",
        origin: "https://cal.com",
      },
    }),
  );

  assert.match(html, /<h1/, "the heading must be in the server HTML");
  assert.match(html, /Pick a time/);
  assert.match(html, /<noscript>/);
  assert.match(
    html,
    /href="https:\/\/cal\.com\/pe\/demo[^"]*"/,
    "the no JavaScript path must offer the real cal.com link",
  );
  assert.doesNotMatch(
    html,
    /Loading the calendar/,
    "a reader with no JavaScript must not be shown a spinner that never resolves",
  );
});

test("the embed script and iframe come from the validated URL, never a literal", () => {
  assert.match(
    panel,
    /\$\{target\.origin\}\/embed\/embed\.js/,
    "the script source must be derived from the validated booking URL",
  );
  assert.doesNotMatch(
    panel,
    /https:\/\/cal\.com/,
    "no hardcoded cal.com origin: the host check in lib/marketing-booking.ts " +
      "is what decides where this script may come from",
  );
  assert.match(read(`${DEMO_DIR}/cal-embed.ts`), /marketingBookingUrl/);
});

test("nothing under app/demo writes raw HTML or navigates from a parameter", () => {
  for (const file of demoFiles()) {
    const source = read(file);
    assert.doesNotMatch(
      source,
      /dangerouslySetInnerHTML/,
      `${file} must not write raw HTML`,
    );
    assert.doesNotMatch(
      source,
      /\bredirect\s*\(/,
      `${file} must not redirect: a booking parameter must never become a destination`,
    );
    assert.doesNotMatch(
      source,
      /window\.location\s*=|location\.(href|replace|assign)\s*[=(]/,
      `${file} must not drive navigation from client state`,
    );
    assert.doesNotMatch(
      source,
      /searchParams\.get\(/,
      `${file} must read query parameters through parseBookedMeeting, which ` +
        `shape checks them, not directly`,
    );
  }
});

test("the briefing carries one h2 per section and leaves the h1 to the page", () => {
  const html = renderToStaticMarkup(
    React.createElement(DemoBriefing),
  );
  assert.equal(
    (html.match(/<h1/g) ?? []).length,
    0,
    "the briefing must not compete with the page heading",
  );
  assert.equal((html.match(/<h2/g) ?? []).length, 3);

  const confirmation = renderToStaticMarkup(
    React.createElement(BookingConfirmation, { meeting: null }),
  );
  assert.equal((confirmation.match(/<h1/g) ?? []).length, 1);
});

test("the demo intake still hands demo bookers our own page, not cal.com", () => {
  const route = read("app/api/marketing/request-access/route.ts");
  assert.match(route, /DEMO_PAGE_PATH = "\/demo"/);
  assert.match(
    route,
    /bookingUrl:\s*\n?\s*data\.bookingIntent === "demo" && bookingUrl \? DEMO_PAGE_PATH : null/,
    "a demo intake must return our /demo page, and only when a real cal.com " +
      "URL is configured",
  );
  assert.match(
    route,
    /href="\$\{escapeHtml\(DEMO_PAGE_URL\)\}"/,
    "the demo confirmation email must link to /demo",
  );
});
