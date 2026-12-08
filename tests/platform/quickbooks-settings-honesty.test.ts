import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import test from "node:test";

/**
 * The QuickBooks panel told a connected workspace four things that were not
 * true. It rendered on /app/settings when these were written; it now renders
 * on /app/system/integrations, the page whose connect button matches the gate
 * every one of these routes actually applies.
 *
 * The QuickBooks card said "Invoices, customers, and payments will sync
 * automatically". Nothing in Production Engine is on a schedule, and payments
 * are never read back from QuickBooks at all, so a producer waiting for a
 * client payment to appear here would have waited forever.
 *
 * The sync dashboard offered "Refresh All Payments", which called an endpoint
 * that reads exported invoices back and compares their total and number,
 * returning {checked, alerts} and touching no payment. It reported `updated`
 * and `hasMore`, neither of which that endpoint returns, so it always said
 * "updated 0" and silently dropped the count of drift alerts it had raised.
 *
 * It also offered "Refresh Crew Payments" and "Backfill Crew Vendors" while
 * their endpoints were unconditional 501s that blamed missing credentials.
 * Both are built now (the donor's crew-bill sync, ported), so the buttons are
 * back and the assertions below pin that each one reaches a real handler.
 */

const DASHBOARD = "components/admin/QBSyncDashboard.tsx";
const CARD = "components/system/QuickBooksConnectionDetail.tsx";
const CREW_PAYMENTS = "app/api/admin/quickbooks/sync/crew-payments/route.ts";
const CREW_VENDORS = "app/api/admin/quickbooks/sync/crew-vendors/route.ts";
const RECONCILE = "lib/quickbooks-reconcile.ts";

const read = (path: string) => readFileSync(path, "utf8");
/** Source with comments removed, for assertions about what the code does. */
const code = (path: string) =>
  read(path)
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/\{\/\*[\s\S]*?\*\/\}/g, "")
    .replace(/\/\/.*$/gm, "");

test("the connected card does not promise a sync that never runs", () => {
  const card = code(CARD);
  assert.doesNotMatch(card, /sync\s+automatically/i);
  // The read sync is on a 15-minute schedule in production (vercel.json,
  // /api/cron/quickbooks-read-sync) and its lock row advances every tick, so
  // the card must not tell a producer nothing runs until they press a button.
  assert.doesNotMatch(card, /not on a schedule/i);
  assert.match(card, /run every 15 minutes/);
  assert.match(read("vercel.json"), /"path": "\/api\/cron\/quickbooks-read-sync",\s*"schedule": "\*\/15 \* \* \* \*"/);
  // Both directions are real now: the client pays the QuickBooks invoice and
  // the read sync files that payment here.
  assert.match(card, /Clients pay the QuickBooks invoice/);
  assert.match(card, /filed here as a receipt on the next read sync/);
  // Copy rule for this repo.
  assert.doesNotMatch(card, /\u2014/);
});

test("the dashboard offers no control whose endpoint can only fail", () => {
  const dashboard = code(DASHBOARD);
  const targets = [...dashboard.matchAll(/fetch\(\s*"(\/api\/[^"]+)"/g)].map(
    (match) => match[1],
  );
  assert.ok(targets.length > 0, "the dashboard still calls the sync API");
  for (const target of targets) {
    const route = `app${target}/route.ts`;
    assert.ok(existsSync(route), route);
    const source = code(route);
    const stub =
      /status:\s*(501|410)/.test(source) && !/status:\s*200|NextResponse\.json\(await/.test(source);
    assert.ok(!stub, `${target} is an unconditional stub but the UI offers it`);
  }
  // The two crew controls are offered again only because both handlers now
  // call the sync library rather than answering 501.
  assert.match(dashboard, /crew-payments/);
  assert.match(dashboard, /crew-vendors/);
});

test("the exported-invoice check reports what its endpoint returns", () => {
  const dashboard = code(DASHBOARD);
  // The endpoint returns {checked, alerts} from reconcileExportedClientInvoices.
  assert.match(read(RECONCILE), /return \{ checked: ids\.length, alerts \}/);
  // Only this handler: the crew-payments handler next to it reads `updated`
  // and `hasMore` from an endpoint that does return them.
  const start = dashboard.indexOf("async function handleCheckExportedInvoices");
  const next = dashboard.indexOf("async function handle", start + 1);
  const handler = dashboard.slice(start, next === -1 ? undefined : next);
  assert.match(handler, /data\.alerts \?\? 0/);
  assert.match(handler, /data\.checked \?\? 0/);
  // Fields that endpoint has never returned. Reading them is how the button
  // reported "updated 0" on every run.
  assert.doesNotMatch(handler, /data\.updated/);
  assert.doesNotMatch(handler, /data\.hasMore/);
});

test("the button names the check it runs, not a payment refresh", () => {
  const dashboard = code(DASHBOARD);
  assert.doesNotMatch(dashboard, /Refresh All Payments/);
  assert.match(dashboard, /Refresh Crew Payments/);
  assert.match(dashboard, /Backfill Crew Vendors/);
  assert.match(dashboard, /Check Exported Invoices/);
});

/**
 * The card also gated Connect behind credentials nothing reads.
 *
 * It opened with five setup steps ending in "Enter your credentials below and
 * click Connect", rendered Client ID and Client Secret inputs marked required,
 * and refused to fire until both were filled. POST /api/admin/quickbooks/
 * connect declares no request parameter, QuickBooksConnection has no column
 * for either value, and lib/quickbooks.ts builds the authorize URL and both
 * token exchanges from the platform's QUICKBOOKS_CLIENT_ID and
 * QUICKBOOKS_CLIENT_SECRET.
 *
 * So a workspace that wanted its invoices in QuickBooks had to go register a
 * developer app at Intuit, and hand a client secret to a browser, to reach a
 * button that discarded both. The Client ID field was worse than empty: the
 * settings page prefilled it with the PLATFORM's client id.
 */

const CONNECT_ROUTE = "app/api/admin/quickbooks/connect/route.ts";
const SETTINGS_PAGE = "app/app/settings/page.tsx";
const INTEGRATIONS_PAGE = "app/app/system/integrations/page.tsx";

test("the connect route reads no request body", () => {
  const source = code(CONNECT_ROUTE);
  // The signature is the claim. If this route ever takes a request, the card
  // may ask for something again, and these tests should be revisited together.
  assert.match(source, /async function POSTInner\(\)/);
  assert.doesNotMatch(source, /request\.json\(\)/);
});

test("the card asks for no credential it cannot use", () => {
  const card = code(CARD);
  for (const gone of [
    /clientSecret/,
    /developer\.intuit\.com/,
    /Client ID/,
    /Client Secret/,
    /<input/,
  ]) {
    assert.doesNotMatch(card, gone, `${gone} is back on a card that discards it`);
  }
});

test("reconnect sends no body, because none is read", () => {
  const card = code(CARD);
  const call = card.slice(card.indexOf('fetch("/api/admin/quickbooks/connect"'));
  const init = call.slice(0, call.indexOf("}") + 1);
  assert.match(init, /method:\s*"POST"/);
  assert.doesNotMatch(init, /body:/);
  // One shared starter. Two copies were how the two buttons ended up
  // demanding different credentials for the same request.
  assert.match(card, /function startOAuth\(/);
  assert.doesNotMatch(card, /function handleReconnect\(/);
});

test("the page does not hand the platform client id to the browser", () => {
  // Both, now: the panel moved, and the assertion has to move with it or the
  // guarantee quietly stops covering the file that renders the card.
  for (const page of [SETTINGS_PAGE, INTEGRATIONS_PAGE]) {
    assert.doesNotMatch(code(page), /QUICKBOOKS_CLIENT_ID/, page);
  }
});

test("the not-connected copy promises only the sync that runs", () => {
  const card = code(CARD);
  // "track payments" was the old vague claim. What happens is named instead:
  // payments made in QuickBooks are read back on the next sync.
  assert.doesNotMatch(card, /track\s+payments/i);
  assert.match(card, /Payments made there show up on the next sync/);
});

test("the crew export routes call the sync library instead of answering 501", () => {
  const payments = code(CREW_PAYMENTS);
  assert.match(payments, /refreshAllCrewBillPaymentStatuses\(\)/);
  assert.doesNotMatch(payments, /status: 501/);
  const vendors = code(CREW_VENDORS);
  assert.match(vendors, /backfillCrewVendors\(\{ limit: 25 \}\)/);
  assert.doesNotMatch(vendors, /status: 501/);
});
