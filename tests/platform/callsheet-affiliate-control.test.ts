import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { test } from "node:test";

const ROOT = process.cwd();
const CONTRACT_VERSION = "callsheet-affiliate-admin.v2";
const ORIGIN = "https://callsheet.production-engine.com";
const TOKEN = "server-only-admin-token-0000000001";
const GOLDEN_PATH = "tests/platform/fixtures/callsheet-affiliate-admin.v2.json";
const GOLDEN_SHA256 = "85429e531396d0a06fa3fe6b12fe9e370a4c3b4c9ef62f19c604b8c3eb531520";

function read(path: string): string {
  return readFileSync(resolve(ROOT, path), "utf8");
}

const GOLDEN = JSON.parse(read(GOLDEN_PATH)) as {
  requests: {
    createInvitation: { ownerLabel: string };
    taxReview: { taxYear: number; status: "READY"; confirmation: string };
    submitTransfer: { action: "submit"; payoutPreviewId: string; expectedAmountCents: number; confirmation: string };
    retryTransfer: { action: "retry"; transferId: string; expectedAmountCents: number; confirmation: string };
  };
  responses: {
    ledger: Record<string, unknown>;
    created: Record<string, unknown>;
    createReplay: Record<string, unknown>;
  };
};

type AffiliateClient = ReturnType<Awaited<ReturnType<typeof loadFactory>>>;

async function loadFactory() {
  const path = resolve(ROOT, "lib/callsheet-affiliate-admin.ts");
  assert.ok(existsSync(path), "missing server-only CallSheet affiliate proxy");
  const loaded = await import(pathToFileURL(path).href);
  assert.equal(typeof loaded.createCallSheetAffiliateAdminClient, "function");
  return loaded.createCallSheetAffiliateAdminClient as (options: {
    env: Record<string, string | undefined>;
    fetchImpl: typeof fetch;
    timeoutMs?: number;
  }) => {
    getProgram(): Promise<Record<string, unknown>>;
    createInvitation(input: Record<string, unknown>): Promise<Record<string, unknown>>;
    reissueInvitation(input: Record<string, unknown>): Promise<Record<string, unknown>>;
    revokeInvitation(input: Record<string, unknown>): Promise<Record<string, unknown>>;
    rotatePortalAccess(input: Record<string, unknown>): Promise<Record<string, unknown>>;
    refreshStripeReadiness(input: Record<string, unknown>): Promise<Record<string, unknown>>;
    updateTaxReview(input: Record<string, unknown>): Promise<Record<string, unknown>>;
    createPayoutPreview(input: Record<string, unknown>): Promise<Record<string, unknown>>;
    submitTransfer(input: Record<string, unknown>): Promise<Record<string, unknown>>;
    retryTransfer(input: Record<string, unknown>): Promise<Record<string, unknown>>;
  };
}

function configuredClient(factory: Awaited<ReturnType<typeof loadFactory>>, fetchImpl: typeof fetch): AffiliateClient {
  return factory({
    env: {
      NODE_ENV: "production",
      CALLSHEET_AFFILIATE_API_ORIGIN: ORIGIN,
      CALLSHEET_AFFILIATE_ADMIN_TOKEN: TOKEN,
    },
    fetchImpl,
    timeoutMs: 100,
  });
}

function clone<T>(value: T): T {
  return structuredClone(value);
}

function activeInvitation() {
  return clone((GOLDEN.responses.ledger as { invitations: Record<string, unknown>[] }).invitations[0]);
}

function pendingInvitation() {
  return clone((GOLDEN.responses.created as { invitation: Record<string, unknown> }).invitation);
}

test("the page and every server action independently require the current platform owner", () => {
  for (const path of [
    "lib/callsheet-affiliate-admin.ts",
    "app/(platform-admin)/platform/callsheet-affiliates/page.tsx",
    "app/(platform-admin)/platform/callsheet-affiliates/actions.ts",
    "app/(platform-admin)/platform/callsheet-affiliates/AffiliateControlClient.tsx",
  ]) assert.ok(existsSync(resolve(ROOT, path)), `missing ${path}`);

  const page = read("app/(platform-admin)/platform/callsheet-affiliates/page.tsx");
  const actions = read("app/(platform-admin)/platform/callsheet-affiliates/actions.ts");
  const layout = read("app/(platform-admin)/platform/layout.tsx");
  assert.match(page, /await requirePlatformOwner\(\)/);
  assert.match(actions, /^["']use server["']/);
  const actionCount = (actions.match(/export\s+async\s+function\s+/g) ?? []).length;
  const guardCount = (actions.match(/await requirePlatformOwner\(\)/g) ?? []).length;
  assert.equal(actionCount, 9, "only the nine frozen owner mutations should be exported");
  assert.equal(guardCount, actionCount, "every server action must run its own owner guard");
  assert.match(layout, /await requirePlatformOwner\(\)/);
  assert.match(layout, /href=["'{`]\/platform\/callsheet-affiliates/);
});

test("consumes the exact shared v2 golden fixture and never recovers a replayed capability", async () => {
  assert.equal(createHash("sha256").update(read(GOLDEN_PATH)).digest("hex"), GOLDEN_SHA256);
  const factory = await loadFactory();
  const bodies = [GOLDEN.responses.ledger, GOLDEN.responses.created, GOLDEN.responses.createReplay];
  const client = configuredClient(factory, async () => new Response(JSON.stringify(bodies.shift()), {
    status: 200,
    headers: { "content-type": "application/json" },
  }));
  await assert.doesNotReject(client.getProgram());
  const created = await client.createInvitation({ ownerLabel: "Synthetic Camera Creator", idempotencyKey: "golden-create" });
  const replay = await client.createInvitation({ ownerLabel: "Synthetic Camera Creator", idempotencyKey: "golden-create" });
  assert.equal("inviteUrl" in created, true);
  assert.equal("inviteUrl" in replay, false);
});

test("proxy sends the bearer only to the exact CallSheet origin and rejects another HTTPS origin before fetch", async () => {
  const factory = await loadFactory();
  let calls = 0;
  assert.throws(() => factory({
    env: {
      CALLSHEET_AFFILIATE_API_ORIGIN: "https://affiliate-proxy.example.com",
      CALLSHEET_AFFILIATE_ADMIN_TOKEN: TOKEN,
    },
    fetchImpl: async () => {
      calls += 1;
      return new Response("{}");
    },
  }), /CONFIGURATION_INCOMPLETE/);
  assert.equal(calls, 0);
  for (const origin of [
    `${ORIGIN}/`,
    `${ORIGIN}:443`,
    `${ORIGIN}:444`,
    `${ORIGIN}/api`,
    `${ORIGIN}/?next=1`,
    `${ORIGIN}/#fragment`,
    `https://user:pass@callsheet.production-engine.com`,
  ]) {
    assert.throws(() => factory({
      env: { CALLSHEET_AFFILIATE_API_ORIGIN: origin, CALLSHEET_AFFILIATE_ADMIN_TOKEN: TOKEN },
      fetchImpl: async () => new Response("{}"),
    }), /CONFIGURATION_INCOMPLETE/);
  }
});

test("server proxy uses only fixed v2 routes, strict bodies, bearer auth, no-store, timeout, and idempotency", async () => {
  const factory = await loadFactory();
  const pending = pendingInvitation();
  const active = activeInvitation();
  const revoked = { ...pending, status: "REVOKED", revokedAt: "2026-07-31T13:00:00.000Z" };
  const preview = clone(((active as { creator: { payout: { preview: Record<string, unknown> } } }).creator.payout.preview));
  const transferred = {
    id: "native-transfer-0001",
    amountCents: 2100,
    currency: "USD",
    status: "TRANSFERRED_TO_STRIPE",
    approvedAt: "2026-08-31T00:06:00.000Z",
    transferredAt: "2026-08-31T00:07:00.000Z",
    failureCode: null,
  };
  const reviewTransfer = { ...transferred, status: "REVIEW_REQUIRED", transferredAt: null, failureCode: "STRIPE_RESULT_UNKNOWN" };
  const bodies = [
    GOLDEN.responses.ledger,
    GOLDEN.responses.created,
    { contractVersion: CONTRACT_VERSION, kind: "reissued", invitation: pending, inviteUrl: "https://callsheet.production-engine.com/partners/join#invite=replacement-invitation-token-0000001" },
    { contractVersion: CONTRACT_VERSION, kind: "revoked", invitation: revoked },
    { contractVersion: CONTRACT_VERSION, kind: "rotated", invitation: active, portalUrl: "https://callsheet.production-engine.com/partners/join#portal=replacement-portal-token-0000000001" },
    { contractVersion: CONTRACT_VERSION, kind: "refreshed", invitation: active },
    { contractVersion: CONTRACT_VERSION, kind: "updated", invitation: active },
    { contractVersion: CONTRACT_VERSION, kind: "created", invitation: active, payoutPreview: preview },
    { contractVersion: CONTRACT_VERSION, kind: "submitted", invitation: active, transfer: transferred },
    { contractVersion: CONTRACT_VERSION, kind: "retry_submitted", invitation: active, transfer: reviewTransfer },
  ];
  const calls: Array<{ url: string; init: RequestInit }> = [];
  const client = configuredClient(factory, async (input, init = {}) => {
    calls.push({ url: String(input), init });
    return new Response(JSON.stringify(bodies.shift()), { status: 200, headers: { "content-type": "application/json" } });
  });

  await client.getProgram();
  await client.createInvitation({ ownerLabel: "Creator A", idempotencyKey: "create-1", destination: "forbidden", currency: "EUR" });
  await client.reissueInvitation({ invitationId: "invitation-pending", idempotencyKey: "reissue-1" });
  await client.revokeInvitation({ invitationId: "invitation-pending", idempotencyKey: "revoke-1" });
  await client.rotatePortalAccess({ invitationId: "invitation-active", idempotencyKey: "portal-1" });
  await client.refreshStripeReadiness({ invitationId: "invitation-active", idempotencyKey: "stripe-1" });
  await client.updateTaxReview({ invitationId: "invitation-active", idempotencyKey: "tax-1", ...GOLDEN.requests.taxReview });
  await client.createPayoutPreview({ invitationId: "invitation-active", idempotencyKey: "preview-1" });
  await client.submitTransfer({ invitationId: "invitation-active", idempotencyKey: "submit-1", ...GOLDEN.requests.submitTransfer, destination: "forbidden", currency: "EUR" });
  await client.retryTransfer({ invitationId: "invitation-active", idempotencyKey: "retry-1", ...GOLDEN.requests.retryTransfer, destination: "forbidden", currency: "EUR" });

  assert.deepEqual(calls.map(({ url, init }) => [init.method ?? "GET", new URL(url).pathname]), [
    ["GET", "/api/internal/affiliate-program"],
    ["POST", "/api/internal/affiliate-program/invitations"],
    ["POST", "/api/internal/affiliate-program/invitations/invitation-pending/reissue"],
    ["POST", "/api/internal/affiliate-program/invitations/invitation-pending/revoke"],
    ["POST", "/api/internal/affiliate-program/invitations/invitation-active/portal-access/rotate"],
    ["POST", "/api/internal/affiliate-program/invitations/invitation-active/stripe-refresh"],
    ["POST", "/api/internal/affiliate-program/invitations/invitation-active/tax-review"],
    ["POST", "/api/internal/affiliate-program/invitations/invitation-active/payout-preview"],
    ["POST", "/api/internal/affiliate-program/invitations/invitation-active/transfers"],
    ["POST", "/api/internal/affiliate-program/invitations/invitation-active/transfers"],
  ]);
  for (const { url, init } of calls) {
    assert.equal(new URL(url).origin, ORIGIN);
    assert.equal(new Headers(init.headers).get("authorization"), `Bearer ${TOKEN}`);
    assert.equal(init.cache, "no-store");
    assert.ok(init.signal instanceof AbortSignal);
  }
  assert.deepEqual(JSON.parse(String(calls[1].init.body)), { ownerLabel: "Creator A" });
  assert.deepEqual(JSON.parse(String(calls[6].init.body)), GOLDEN.requests.taxReview);
  assert.deepEqual(JSON.parse(String(calls[8].init.body)), GOLDEN.requests.submitTransfer);
  assert.deepEqual(JSON.parse(String(calls[9].init.body)), GOLDEN.requests.retryTransfer);
  assert.equal(JSON.stringify(calls).includes("forbidden"), false);

  const before = calls.length;
  for (const invitationId of [".", "..", "a/b", "a?b", "%2e%2e"]) {
    assert.throws(() => client.revokeInvitation({ invitationId, idempotencyKey: "bad-path" }), /VALIDATION_FAILED/);
  }
  assert.equal(calls.length, before);
});

test("strict v2 parsing accepts zero attribution and rejects unknown, secret, provider, identifier, malformed, and contradictory fields", async () => {
  const factory = await loadFactory();
  let body: unknown = GOLDEN.responses.ledger;
  const client = configuredClient(factory, async () => new Response(JSON.stringify(body), {
    status: 200,
    headers: { "content-type": "application/json" },
  }));

  const zero = clone(GOLDEN.responses.ledger) as { invitations: Array<{ creator: { apple: Record<string, unknown> } }> };
  zero.invitations[0].creator.apple = { status: "PENDING_VERIFICATION", blocker: "PAID_TRANSACTION_NOT_FOUND" };
  body = zero;
  await assert.doesNotReject(client.getProgram());

  const cancelled = clone(GOLDEN.responses.ledger) as {
    invitations: Array<{ creator: { payout: { preview: unknown; latestTransfer: unknown } } }>;
  };
  cancelled.invitations[0].creator.payout.preview = null;
  cancelled.invitations[0].creator.payout.latestTransfer = {
    id: "native-transfer-cancelled",
    amountCents: 2100,
    currency: "USD",
    status: "CANCELLED",
    approvedAt: "2026-08-31T00:06:00.000Z",
    transferredAt: null,
    failureCode: null,
  };
  body = cancelled;
  await assert.doesNotReject(client.getProgram());

  const invalidBodies = [
    { ...GOLDEN.responses.ledger, contractVersion: "callsheet-affiliate-admin.v1" },
    { ...GOLDEN.responses.ledger, unexpected: true },
    mutateLedger((row) => { row.rawEmail = "private@example.com"; }),
    mutateLedger((row) => { row.tokenHash = "secret"; }),
    mutateLedger((row) => { row.stripeAccountId = "acct_private"; }),
    mutateLedger((row) => { row.appleTransactionId = "transaction-private"; }),
    mutateLedger((row) => { row.externalDestination = "bank-private"; }),
    mutateLedger((row) => { (row.creator as Record<string, unknown>).shareUrl = "https://evil.example.net/partners/casey"; }),
    mutateLedger((row) => { ((row.creator as { earnings: Record<string, unknown> }).earnings).availableCents = -1; }),
    mutateLedger((row) => { ((row.creator as { earnings: Record<string, unknown> }).earnings).currency = "EUR"; }),
    mutateLedger((row) => { ((row.creator as { apple: Record<string, unknown> }).apple) = { status: "VERIFIED", blocker: "HISTORY_NOT_RECONCILED" }; }),
    mutateLedger((row) => { ((row.creator as { stripe: Record<string, unknown> }).stripe) = { status: "READY", blocker: "SETUP_REQUIRED" }; }),
    mutateLedger((row) => { ((row.creator as { taxReview: Record<string, unknown> }).taxReview) = { status: "NOT_REVIEWED", year: 2026, reviewedAt: "2026-07-31T12:00:00.000Z" }; }),
    mutateLedger((row) => { ((row.creator as { payout: { latestTransfer: Record<string, unknown> } }).payout.latestTransfer) = { id: "cancelled-transfer", amountCents: 2100, currency: "USD", status: "CANCELLED", approvedAt: "2026-07-31T12:00:00.000Z", transferredAt: null, failureCode: "STRIPE_RESULT_UNKNOWN" }; }),
  ];
  for (const invalid of invalidBodies) {
    body = invalid;
    await assert.rejects(client.getProgram(), /UPSTREAM_CONTRACT_INVALID/);
  }

  body = { ...GOLDEN.responses.createReplay, inviteUrl: "https://callsheet.production-engine.com/partners/join#invite=must-not-return-capability-000001" };
  await assert.rejects(client.createInvitation({ ownerLabel: "Creator", idempotencyKey: "replay" }), /UPSTREAM_CONTRACT_INVALID/);
});

test("owner UI exposes native Apple, earnings, Stripe, tax, preview and exact transfer recovery without client secrets", () => {
  const page = read("app/(platform-admin)/platform/callsheet-affiliates/page.tsx");
  const actions = read("app/(platform-admin)/platform/callsheet-affiliates/actions.ts");
  const client = read("app/(platform-admin)/platform/callsheet-affiliates/AffiliateControlClient.tsx");
  const proxy = read("lib/callsheet-affiliate-admin.ts");
  const ui = `${page}\n${client}`;
  const feature = `${proxy}\n${actions}\n${ui}`;

  assert.match(ui, /Create creator invitation/i);
  assert.match(ui, /No creator-attributed paid annual conversion yet/);
  assert.match(ui, /Sanitized earnings/);
  assert.match(ui, /Pending verification/);
  assert.match(ui, /Pending NET-30/);
  assert.match(ui, /Transferred to Stripe/);
  assert.match(ui, /Stripe recipient/);
  assert.match(ui, /Owner tax review/);
  assert.match(ui, /I CONFIRM THE CURRENT STRIPE TAX RECORD WAS REVIEWED/);
  assert.match(ui, /TRANSFER \$\{amount\} USD TO STRIPE/);
  for (const status of ["APPROVED", "SUBMITTING", "FUNDING_REQUIRED", "REVIEW_REQUIRED"]) assert.match(client, new RegExp(status));
  assert.match(ui, /Retry same transfer/);
  assert.match(ui, /reload\/crash recovery uses this recorded transfer/i);
  assert.match(ui, /Cancelled before transfer after the eligible balance changed/);
  assert.match(ui, /Copy one-time result/);
  assert.match(ui, /Rotate private portal/);
  assert.match(ui, /trial[^\n]*monthly[^\n]*renewal[^\n]*\$0/i);
  assert.match(ui, /bank[^\n]*(not|is not)[^\n]*confirm/i);
  assert.doesNotMatch(client, /CALLSHEET_AFFILIATE_ADMIN_TOKEN|CALLSHEET_AFFILIATE_API_ORIGIN/);
  assert.doesNotMatch(client, /localStorage|sessionStorage|document\.cookie/);
  assert.doesNotMatch(feature, new RegExp(["First", "Promoter"].join(""), "i"));
  assert.doesNotMatch(actions + client, /sendEmail|resend/i);
});

test("owner UI links to the exact public creator explainer without exposing a private capability", () => {
  const page = read("app/(platform-admin)/platform/callsheet-affiliates/page.tsx");
  const proxy = read("lib/callsheet-affiliate-admin.ts");

  assert.match(proxy, /CALLSHEET_PARTNER_EXPLAINER_URL\s*=\s*`\$\{CALLSHEET_ORIGIN\}\/partners`/);
  assert.match(page, /href=\{CALLSHEET_PARTNER_EXPLAINER_URL\}/);
  assert.match(page, /Open the sendable creator explainer/);
  assert.match(page, /target="_blank"/);
  assert.match(page, /rel="noopener noreferrer"/);
  assert.doesNotMatch(page, /#(?:invite|portal)=/);
});

function mutateLedger(mutate: (row: Record<string, unknown>) => void) {
  const ledger = clone(GOLDEN.responses.ledger) as { invitations: Record<string, unknown>[] };
  mutate(ledger.invitations[0]);
  return ledger;
}
