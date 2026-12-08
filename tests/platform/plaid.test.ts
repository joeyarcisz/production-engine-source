/**
 * Plaid bank feeds (lib/plaid.ts, lib/plaid-matching.ts).
 *
 * Every Plaid call is answered by a stubbed fetch, so these pin the requests
 * we send (read-only products, credentials in the body, the right host), the
 * /transactions/sync cursor loop including removed rows and the
 * mutation-during-pagination restart, token encryption, deposit matching,
 * and the not-configured answer.
 */
import { afterEach, beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";

import {
  PLAID_NOT_CONFIGURED,
  PlaidNotConfiguredError,
  createLinkToken,
  decryptAccessToken,
  encryptAccessToken,
  exchangePublicToken,
  plaidErrorResponse,
  refreshBalances,
  removeItem,
  syncTransactions,
} from "../../lib/plaid";
import { depositCents, matchDepositsToInvoices } from "../../lib/plaid-matching";

process.env.MCP_CREDENTIAL_KEY ??= crypto.randomBytes(32).toString("base64");

type Call = { url: string; body: Record<string, unknown> };
const realFetch = globalThis.fetch;
let calls: Call[] = [];

function stubFetch(answer: (call: Call, index: number) => { status?: number; json: unknown }) {
  calls = [];
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const call = { url: String(input), body: JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown> };
    calls.push(call);
    const { status = 200, json } = answer(call, calls.length - 1);
    return new Response(JSON.stringify(json), { status, headers: { "Content-Type": "application/json" } });
  }) as typeof fetch;
}

beforeEach(() => {
  process.env.PLAID_CLIENT_ID = "client_test";
  process.env.PLAID_SECRET = "secret_test";
  delete process.env.PLAID_ENV;
});

afterEach(() => {
  globalThis.fetch = realFetch;
});

function txn(id: string, amount: number, date = "2026-09-20") {
  return { transaction_id: id, account_id: "acc_1", amount, date, name: `T ${id}`, pending: false };
}

test("link token asks for transactions only, on the sandbox host by default", async () => {
  stubFetch(() => ({ json: { link_token: "link-sandbox-123" } }));
  const token = await createLinkToken({ id: "t1", name: "Geared Like A Machine" }, { id: "u1" });
  assert.equal(token, "link-sandbox-123");
  assert.equal(calls[0].url, "https://sandbox.plaid.com/link/token/create");
  assert.deepEqual(calls[0].body.products, ["transactions"]);
  assert.equal(calls[0].body.client_id, "client_test");
  assert.equal(calls[0].body.secret, "secret_test");
  assert.deepEqual(calls[0].body.user, { client_user_id: "t1:u1" });
});

test("PLAID_ENV=production talks to the production host", async () => {
  process.env.PLAID_ENV = "production";
  stubFetch(() => ({ json: { access_token: "access-prod-1", item_id: "item_1" } }));
  const result = await exchangePublicToken("public-1");
  assert.deepEqual(result, { accessToken: "access-prod-1", itemId: "item_1" });
  assert.equal(calls[0].url, "https://production.plaid.com/item/public_token/exchange");
  assert.equal(calls[0].body.public_token, "public-1");
});

test("balances and item removal hit their endpoints with the access token", async () => {
  stubFetch((call) =>
    call.url.endsWith("/accounts/balance/get")
      ? { json: { accounts: [{ account_id: "acc_1", name: "Checking", mask: "0000", type: "depository", subtype: "checking", balances: { current: 100.5, available: 90, iso_currency_code: "USD" } }] } }
      : { json: { request_id: "r" } },
  );
  const accounts = await refreshBalances("access-1");
  assert.equal(accounts[0].balances.current, 100.5);
  await removeItem("access-1");
  assert.deepEqual(calls.map((c) => c.url.replace("https://sandbox.plaid.com", "")), ["/accounts/balance/get", "/item/remove"]);
  assert.ok(calls.every((c) => c.body.access_token === "access-1"));
});

test("a Plaid error surfaces its code and display message", async () => {
  stubFetch(() => ({ status: 400, json: { error_code: "ITEM_LOGIN_REQUIRED", error_message: "login required", display_message: "Sign in to your bank again." } }));
  await assert.rejects(refreshBalances("access-1"), (error: Error & { code?: string }) => {
    assert.equal(error.code, "ITEM_LOGIN_REQUIRED");
    assert.equal(error.message, "Sign in to your bank again.");
    return true;
  });
});

test("sync follows the cursor across pages and collects added, modified and removed", async () => {
  const pages = [
    { added: [txn("a1", 10)], modified: [], removed: [], next_cursor: "c1", has_more: true },
    { added: [txn("a2", -250)], modified: [txn("a1", 12)], removed: [{ transaction_id: "old1" }], next_cursor: "c2", has_more: false, accounts: [] },
  ];
  stubFetch((_call, i) => ({ json: pages[i] }));
  const result = await syncTransactions("access-1", "c0");
  assert.deepEqual(calls.map((c) => c.body.cursor), ["c0", "c1"]);
  assert.deepEqual(result.added.map((t) => t.transaction_id), ["a1", "a2"]);
  assert.deepEqual(result.modified.map((t) => t.transaction_id), ["a1"]);
  assert.deepEqual(result.removed, ["old1"]);
  assert.equal(result.nextCursor, "c2");
});

test("the first sync sends no cursor", async () => {
  stubFetch(() => ({ json: { added: [], modified: [], removed: [], next_cursor: "c1", has_more: false } }));
  const result = await syncTransactions("access-1", null);
  assert.equal("cursor" in calls[0].body, false);
  assert.equal(result.nextCursor, "c1");
});

test("a mutation during pagination restarts from the original cursor and drops partial pages", async () => {
  const answers = [
    { json: { added: [txn("stale", 1)], modified: [], removed: [], next_cursor: "c1", has_more: true } },
    { status: 400, json: { error_code: "TRANSACTIONS_SYNC_MUTATION_DURING_PAGINATION", error_message: "changed" } },
    { json: { added: [txn("fresh", 2)], modified: [], removed: [], next_cursor: "c9", has_more: false } },
  ];
  stubFetch((_call, i) => answers[i]);
  const result = await syncTransactions("access-1", "c0");
  assert.deepEqual(calls.map((c) => c.body.cursor), ["c0", "c1", "c0"]);
  assert.deepEqual(result.added.map((t) => t.transaction_id), ["fresh"]);
  assert.equal(result.nextCursor, "c9");
});

test("access tokens round-trip through encryption and are not stored in the clear", () => {
  const bytes = encryptAccessToken("access-sandbox-abc");
  assert.equal(Buffer.from(bytes).toString("utf8").includes("access-sandbox-abc"), false);
  assert.equal(decryptAccessToken(bytes), "access-sandbox-abc");
});

test("missing credentials throw the not-configured error and answer 503", async () => {
  delete process.env.PLAID_SECRET;
  stubFetch(() => ({ json: {} }));
  await assert.rejects(createLinkToken({ id: "t1" }, { id: "u1" }), PlaidNotConfiguredError);
  assert.equal(calls.length, 0, "no request leaves without credentials");
  const res = plaidErrorResponse(new PlaidNotConfiguredError(), "test", "fallback");
  assert.equal(res.status, 503);
  assert.deepEqual(await res.json(), { error: PLAID_NOT_CONFIGURED });
});

const day = (s: string) => new Date(`${s}T00:00:00Z`);

test("deposits are negative Plaid amounts, in whole cents", () => {
  assert.equal(depositCents(-1250.1), 125010);
  assert.equal(depositCents(40), null);
  assert.equal(depositCents(0), null);
});

test("a deposit matches the one open invoice with the exact outstanding amount in its window", () => {
  const invoices = [
    { id: "inv_a", outstandingCents: 500000, issuedAt: day("2026-09-01"), dueAt: day("2026-10-01") },
    { id: "inv_b", outstandingCents: 120000, issuedAt: day("2026-09-01"), dueAt: day("2026-10-01") },
  ];
  const matches = matchDepositsToInvoices(
    [
      { transactionId: "t_in", amount: -5000, date: day("2026-09-20") },
      { transactionId: "t_out", amount: 5000, date: day("2026-09-20") },
      { transactionId: "t_odd", amount: -4999.99, date: day("2026-09-20") },
    ],
    invoices,
  );
  assert.deepEqual([...matches], [["t_in", "inv_a"]]);
});

test("outside the date window, ambiguous amounts and a second deposit stay unmatched", () => {
  const early = matchDepositsToInvoices(
    [{ transactionId: "t1", amount: -100, date: day("2026-01-01") }],
    [{ id: "inv", outstandingCents: 10000, issuedAt: day("2026-09-01"), dueAt: day("2026-10-01") }],
  );
  assert.equal(early.size, 0);

  const twins = matchDepositsToInvoices(
    [{ transactionId: "t1", amount: -100, date: day("2026-09-10") }],
    [
      { id: "inv1", outstandingCents: 10000, issuedAt: day("2026-09-01"), dueAt: day("2026-10-01") },
      { id: "inv2", outstandingCents: 10000, issuedAt: day("2026-09-02"), dueAt: day("2026-10-02") },
    ],
  );
  assert.equal(twins.size, 0, "two invoices fit, so neither is guessed");

  const once = matchDepositsToInvoices(
    [
      { transactionId: "late", amount: -100, date: day("2026-09-15") },
      { transactionId: "first", amount: -100, date: day("2026-09-10") },
    ],
    [{ id: "inv", outstandingCents: 10000, issuedAt: day("2026-09-01"), dueAt: day("2026-10-01") }],
  );
  assert.deepEqual([...once], [["first", "inv"]]);
});
