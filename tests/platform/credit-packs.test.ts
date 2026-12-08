/**
 * Credit packs (lib/billing/credit-packs.ts) are priced so the owner never
 * pays for AI: every pack's credits are covered by its own payment after the
 * most a card payment costs, and AI at list price stays under half its price.
 * Only a workspace that can spend credits can buy them.
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import { creditsCoveredByPayment } from "../../lib/ai/credits";
import {
  CREDIT_PACK_IDS,
  CREDIT_PACKS,
  canBuyCreditPacks,
  creditPackById,
} from "../../lib/billing/credit-packs";

test("the approved packs: $10 for 4, $25 for 10, $100 for 50", () => {
  assert.deepEqual(
    CREDIT_PACKS.map((pack) => [pack.id, pack.credits, pack.priceCents]),
    [
      ["credits_4", 4, 1_000],
      ["credits_10", 10, 2_500],
      ["credits_50", 50, 10_000],
    ],
  );
  assert.deepEqual([...CREDIT_PACK_IDS], CREDIT_PACKS.map((pack) => pack.id));
});

test("every pack is paid for by its own payment, with AI at half its price or less", () => {
  for (const pack of CREDIT_PACKS) {
    assert.ok(
      pack.credits <= creditsCoveredByPayment(pack.priceCents),
      `${pack.id} grants more credits than its payment covers`,
    );
    // One credit is $1 of AI at list price.
    assert.ok(pack.credits * 100 * 2 <= pack.priceCents, `${pack.id} sells AI below twice its cost`);
  }
});

test("a pack id the server does not sell resolves to nothing", () => {
  assert.equal(creditPackById("credits_4")?.credits, 4);
  assert.equal(creditPackById("credits_1000"), undefined);
  assert.equal(creditPackById(undefined), undefined);
});

test("the buy route refuses a pack it does not sell before any session or Stripe work", async () => {
  const { POST } = await import("../../app/api/stripe/credit-packs/route");
  const post = (body: unknown, key: string | null = "test-key-0001") =>
    POST(
      new Request("http://localhost/api/stripe/credit-packs", {
        method: "POST",
        headers: { "content-type": "application/json", ...(key ? { "idempotency-key": key } : {}) },
        body: JSON.stringify(body),
      }),
    );

  // The client names a pack, never a price or a credit count.
  for (const body of [{ packId: "credits_1000" }, { packId: 4 }, {}, null]) {
    const response = await post(body);
    assert.equal(response.status, 400, `${JSON.stringify(body)} should be refused`);
  }
  assert.equal((await post({ packId: "credits_4" }, null)).status, 400);
});

test("only a workspace that can spend credits can buy them", () => {
  assert.equal(canBuyCreditPacks("TRIALING"), true);
  assert.equal(canBuyCreditPacks("ACTIVE"), true);
  assert.equal(canBuyCreditPacks("PAST_DUE"), true);
  assert.equal(canBuyCreditPacks("SUSPENDED"), false);
  assert.equal(canBuyCreditPacks("CANCELED"), false);
});
