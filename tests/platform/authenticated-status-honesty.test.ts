/**
 * No `loading.tsx` may live anywhere under app/app.
 *
 * WHY, measured on a production build (Next 16.2.12) against a seeded
 * two-tenant Postgres on 2026-07-31:
 *
 * A `loading.tsx` wraps its whole subtree in a Suspense boundary. Next flushes
 * the shell, and with it the HTTP status line, before any RSC body beneath the
 * boundary has run. Everything that happens afterwards is therefore invisible
 * to the transport:
 *
 *   with app/app/loading.tsx      without it
 *   ------------------------      ----------
 *   a page that throws     200    500
 *   a page that notFound() 200    404
 *   a foreign-tenant id    200    404
 *   a healthy page         200    200
 *
 * The throwing row is the expensive one. A tenancy bug on /app/settings once
 * shipped to production and survived an audit while silently dropping its
 * QuickBooks and Billing sections, because an error boundary caught the throw
 * after the 200 had already gone out, and the status code was the only signal
 * a monitor could act on.
 *
 * Error monitoring landed on 2026-07-31 (instrumentation.ts) and does NOT
 * retire this rule. It is optional and off by default: with no SENTRY_DSN,
 * which is CI's configuration and the owner's current state, the status line is
 * again the only signal there is.
 *
 * A first draft of this comment also claimed that a failure beneath a streamed
 * 200 produces no monitoring event. Measured, that is FALSE: driving
 * `?mode=suspense-throw-below` on a production build answered 200 and still
 * fired onRequestError, one line, carrying the digest. So with a DSN the
 * monitor does see it. What stays blind is everything that reads the status
 * line: uptime checks, load balancers, and this repo's own e2e suite. That is
 * the signal the ban protects.
 *
 * Narrower fixes were tried and do not work in Next 16:
 *   - notFound() inside generateMetadata still answers 200; metadata streams.
 *   - error.tsx / not-found.tsx are rendered after the flush and cannot set a
 *     status.
 *   - proxy.ts (the Next 16 middleware) cannot observe the downstream status.
 *   - There is no route-segment config that disables streaming for a segment.
 * The presence of the Suspense boundary is the only lever.
 *
 * An error.tsx is NOT that lever and is not banned. It is a React error
 * boundary, not a Suspense boundary, so it flushes nothing early and the render
 * that failed still decides the response. Measured on a production build on
 * 2026-07-31 against the same seeded database, with app/app/error.tsx present
 * and absent, across eight routes each time. The five that carry the argument:
 *
 *   /app/system/status-probe?mode=throw                 500 -> 500
 *   /app/system/status-probe?mode=notfound              404 -> 404
 *   /app/system/status-probe?mode=suspense-throw-above  500 -> 500
 *   /app/system/status-probe?mode=suspense-throw-below  200 -> 200
 *   /app/people (healthy)                               200 -> 200
 *
 * What it changes is what the human sees. Next serves the initial HTML of a
 * thrown page empty and hydrates the boundary in, so the boundary is where the
 * digest can be printed. That digest is the same value onRequestError logs and
 * tags the monitoring event with, which is what lets a producer's screenshot
 * be looked up. Verified in the same run: one server log line per failing
 * request, carrying digest and requestId, with the boundary in place.
 *
 * WHAT IT COST, same build, against a Postgres proxied with a 15ms-per-hop
 * delay to stand in for a remote (Neon) database. "cost" is how much later
 * first paint arrives without the skeleton, which equals the segment's own
 * render time above the ~200ms floor the shell pays either way:
 *
 *   settings 423ms | financials 231ms | pipeline 100ms | project-engine 95ms
 *   rentals 32ms | wrap 32ms | vendors 35ms
 *   /app root, blog, crew, crew-invoices, documents, estimates, locations,
 *   portal, production: 0-3ms
 *
 * Thirteen of the seventeen skeletons were buying nothing. For the four that
 * were, the reference point is /app/people: it already ships with no skeleton
 * at a 432ms TTFB, so the new worst case (/app/settings, 624ms) sits in the
 * range this product already accepts. Recovering that first paint is a
 * separate job, and the way to do it is an in-page <Suspense> around the slow
 * section, which keeps the page shell above the boundary and the status
 * honest. A route-level loading.tsx cannot.
 */
import { strict as assert } from "node:assert";
import { readFileSync, readdirSync } from "node:fs";
import { join, relative } from "node:path";
import test from "node:test";

const APP_DIR = join(process.cwd(), "app", "app");

function findLoadingFiles(dir: string, found: string[] = []): string[] {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) findLoadingFiles(full, found);
    else if (/^loading\.(tsx|ts|jsx|js)$/.test(entry.name)) found.push(full);
  }
  return found;
}

test("no loading.tsx under app/app: a Suspense boundary there flushes a 200 before any page can fail", () => {
  const offenders = findLoadingFiles(APP_DIR).map((f) => relative(process.cwd(), f));
  assert.deepEqual(
    offenders,
    [],
    "These files put a Suspense boundary over authenticated pages, so every " +
      "notFound() and every thrown error beneath them answers HTTP 200:\n  " +
      offenders.join("\n  ") +
      "\nTo keep a skeleton on a slow page, wrap the slow section in an " +
      "in-page <Suspense> instead. That leaves the page shell above the " +
      "boundary, so a failure there still sets a real status."
  );
});

/**
 * The counterpart to the ban above. Deleting app/app/error.tsx would not break
 * a status code, which is exactly why it needs its own guard: every
 * authenticated section without a nearer boundary would silently go back to
 * Next's built-in error page, which renders outside the app shell, offers no
 * way back, and shows no id. tests/e2e/authenticated-status-codes.spec.ts
 * proves the rendered behaviour over real HTTP; this fails fast and in the
 * cheap job.
 */
test("app/app/error.tsx exists and prints the error id a producer can quote", () => {
  const path = join(APP_DIR, "error.tsx");
  const source = readFileSync(path, "utf8");
  assert.match(
    source,
    /^"use client";/,
    "An error.tsx must be a client component; Next will not accept it otherwise."
  );
  // Matches the RENDERED reference, not any mention of error.digest. The
  // boundary reads the same field in its reporting guard below, so a looser
  // pattern passed with the printed line deleted (checked by deleting it).
  assert.match(
    source,
    /Error ID: \{error\.digest\}/,
    "The boundary must print error.digest. It is the only correlation key a " +
      "producer can read off the screen, and the same value the server log " +
      "line and the monitoring event carry. Without it a support message says " +
      "only that the app broke."
  );
  assert.match(
    source,
    /if \(error\.digest\) return;/,
    "The client report must be skipped when a digest is present. A digest " +
      "means the failure happened during a server render, which " +
      "instrumentation.ts already captured, so reporting again would count " +
      "one incident twice."
  );
});

test("the status-honesty probe route stays disabled unless PE_STATUS_PROBE=1", async () => {
  const source = await import("node:fs").then((fs) =>
    fs.readFileSync(join(APP_DIR, "system", "status-probe", "page.tsx"), "utf8")
  );
  assert.match(
    source,
    /process\.env\.PE_STATUS_PROBE === "1"/,
    "The probe route must be gated on PE_STATUS_PROBE so it does not exist on any deployed environment."
  );
  assert.match(
    source,
    /if \(!enabled\(\)\) notFound\(\);/,
    "The probe route must notFound() before doing anything when the gate is off."
  );
});
