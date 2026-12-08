/**
 * The estimator's claim about whose rates it used, against the prompt it
 * actually sent.
 *
 * THE DEFECT THIS LOCKS DOWN
 * Two different reads answered one question. countPricedRates sums CatalogItem
 * (the rate catalog) and RateCardEntry across EVERY rate card;
 * buildTenantEstimatorSystemPrompt renders the priced rows of exactly ONE card
 * (getDefaultRateCard). /app/estimator gated its banner on the first and the
 * prompt gated its disclaimer on the second, so three states that a customer
 * reaches on the normal path had the page printing "PRICED ON YOUR RATES" over
 * an estimate the model built entirely from the DFW baseline tables, with
 * nothing in the prompt telling it to say so:
 *
 *   A. The rate catalog is priced and no rate card exists. This is the DEFAULT
 *      first-run path: the onboarding step "Verify the rate catalog" links to
 *      /app/estimates/catalog, which writes CatalogItem, and nothing there
 *      writes a RateCardEntry.
 *   B. The rate catalog is priced and the card holds only POLICY rules.
 *   C. Priced entries sit on a non-default card. Scripts and direct writes can
 *      reach this one; the product itself only ever uses one card.
 *
 * The number this produced went to a client. These tests build all three
 * states on a real Postgres and assert the single invariant that was missing:
 * the estimator says it is pricing on the company's rates if and only if the
 * prompt carries at least one of the company's rates.
 */
import test from "node:test";
import assert from "node:assert/strict";

import { startDatabase } from "./helpers/ephemeral-db";
import { withTenant } from "../../lib/tenant-context";

/** What a workspace's own rates look like in the prompt when it has any. */
const CLAIMS_YOUR_RATES = /These rates OVERRIDE the baseline rate tables/;
/** The block that tells the model it holds none of them. */
const ADMITS_BASELINES = /NO COMPANY RATES (?:ON FILE|AVAILABLE TO THIS ESTIMATOR)/;

test("the estimator's rate claim and its prompt cannot disagree", async (t) => {
  const db = await startDatabase();
  if (!db) {
    t.skip("no database available (TEST_DATABASE_URL unset, pglite unavailable)");
    return;
  }
  process.env.POSTGRES_PRISMA_URL = db.url;
  process.env.POSTGRES_URL_NON_POOLING = db.url;

  try {
    const { prisma, prismaUnsafe } = await import("../../lib/prisma");
    const { countPricedRates } = await import("../../lib/rate-catalog-status");
    const { readEstimatorRateSources } = await import("../../lib/rate-cards");
    const { buildTenantEstimatorSystemPrompt } = await import(
      "../../lib/estimator-context"
    );

    const asTenant = <T,>(tenantId: string, fn: () => T | Promise<T>) =>
      withTenant({ tenantId }, fn);

    async function makeTenant(slug: string) {
      const tenant = await prismaUnsafe.tenant.create({
        data: { slug, name: slug },
      });
      return tenant.id;
    }

    /** A rate the owner really set, in the rate catalog. */
    async function priceCatalogItem(tenantId: string, name: string) {
      await asTenant(tenantId, () =>
        prisma.catalogItem.create({
          data: {
            tenantId,
            name,
            department: "Camera",
            category: "CREW",
            rateType: "DAY",
            baseRateCents: 120_000,
            markupBps: 0,
            billRateCents: 120_000,
          },
        }),
      );
    }

    async function makeCard(
      tenantId: string,
      name: string,
      isDefault: boolean,
    ) {
      return await asTenant(tenantId, () =>
        prisma.rateCard.create({ data: { tenantId, name, market: "DFW", isDefault } }),
      );
    }

    async function addEntry(
      tenantId: string,
      rateCardId: string,
      entry: { category: string; role: string; unit: string; rateCents: number; notes?: string },
    ) {
      return await asTenant(tenantId, () =>
        prisma.rateCardEntry.create({ data: { tenantId, rateCardId, ...entry } }),
      );
    }

    /**
     * The invariant. Whatever the workspace holds, the surface a producer
     * reads and the prompt the model reads must describe the same estimate.
     */
    async function assertAgreement(tenantId: string, label: string) {
      const sources = await asTenant(tenantId, () => readEstimatorRateSources());
      const prompt = await asTenant(tenantId, () =>
        buildTenantEstimatorSystemPrompt(),
      );

      const promptClaimsYourRates = CLAIMS_YOUR_RATES.test(prompt);
      const promptAdmitsBaselines = ADMITS_BASELINES.test(prompt);

      assert.equal(
        !sources.pricesOnBaselines,
        promptClaimsYourRates,
        `${label}: the page's "priced on your rates" banner must match whether ` +
          `the prompt actually carries this workspace's rates`,
      );
      assert.equal(
        sources.pricesOnBaselines,
        promptAdmitsBaselines,
        `${label}: a prompt with none of the workspace's rates must say so, and ` +
          `a prompt that has them must not`,
      );
      assert.notEqual(
        promptClaimsYourRates,
        promptAdmitsBaselines,
        `${label}: the prompt must not both claim and disclaim the company's rates`,
      );
      return { sources, prompt };
    }

    // ── A. Rate catalog priced, no rate card at all ──────────────────────────

    await t.test(
      "a priced rate catalog with no rate card does not claim the estimator uses it",
      async () => {
        const tenantId = await makeTenant("agree-a-catalog-only");
        await priceCatalogItem(tenantId, "Director of Photography");

        const counts = await asTenant(tenantId, () => countPricedRates());
        assert.deepEqual(
          counts,
          { catalogItems: 1, rateCardEntries: 0, total: 1 },
          "the workspace really has set a rate; the setup step is right to complete",
        );

        const { sources, prompt } = await assertAgreement(tenantId, "A");
        assert.equal(sources.rateCardRates, 0);
        assert.equal(sources.catalogRates, 1);
        assert.equal(sources.pricesOnBaselines, true);
        assert.match(prompt, /NO COMPANY RATES AVAILABLE TO THIS ESTIMATOR/);
        assert.match(
          prompt,
          /has priced rates in its rate catalog, but you price only from the workspace's rate card/,
          "the model must not be told the owner set nothing; they set it elsewhere",
        );
        assert.match(
          prompt,
          /never to "tenant_rate_card"/,
          "with no rates in hand the model may not claim a tenant rate card",
        );
        assert.match(
          prompt,
          /set their rates in the rate card before sending it to a client/,
          "the fix is the rate card, not the catalog they already filled in",
        );
      },
    );

    // ── B. Rate catalog priced, card holds only a POLICY rule ────────────────

    await t.test(
      "a policy-only card over a priced catalog still admits it prices on baselines",
      async () => {
        const tenantId = await makeTenant("agree-b-policy-card");
        await priceCatalogItem(tenantId, "Director of Photography");
        const card = await makeCard(tenantId, "Policies only", true);
        await addEntry(tenantId, card.id, {
          category: "POLICY",
          role: "Markup and margin",
          unit: "policy",
          rateCents: 0,
          notes: "There is no default markup.",
        });

        const { sources, prompt } = await assertAgreement(tenantId, "B");
        assert.equal(sources.rateCardRates, 0);
        assert.equal(sources.workspaceRates, 1);
        assert.match(
          prompt,
          /RATE POLICIES \(BINDING/,
          "the rule still binds; only the pricing claim was wrong",
        );
        assert.doesNotMatch(prompt, CLAIMS_YOUR_RATES);
      },
    );

    // ── C. Priced entries on a card the estimator does not read ──────────────

    await t.test(
      "priced entries on a non-default card do not count as rates the model has",
      async () => {
        const tenantId = await makeTenant("agree-c-non-default-card");
        // getDefaultRateCard orders by isDefault desc, so this one wins and
        // this one is empty.
        await makeCard(tenantId, "House rates 2026", true);
        const archive = await makeCard(tenantId, "2024 archive", false);
        await addEntry(tenantId, archive.id, {
          category: "CREW",
          role: "Gaffer",
          unit: "day",
          rateCents: 120_000,
        });

        const counts = await asTenant(tenantId, () => countPricedRates());
        assert.equal(
          counts.rateCardEntries,
          1,
          "countPricedRates counts every card, which is why it cannot answer this",
        );

        const { sources, prompt } = await assertAgreement(tenantId, "C");
        assert.equal(sources.rateCardRates, 0);
        assert.equal(sources.catalogRates, 0);
        assert.equal(sources.workspaceRates, 1);
        assert.match(prompt, /NO COMPANY RATES AVAILABLE TO THIS ESTIMATOR/);
        assert.match(
          prompt,
          /has priced rates elsewhere in the workspace/,
          "with an empty catalog the block must not name the catalog",
        );
        assert.doesNotMatch(
          prompt,
          /\$1,200\.00\/day/,
          "a rate on a card the prompt never read must not appear in it",
        );
      },
    );

    // ── D. Nothing priced anywhere: the original wording is unchanged ────────

    await t.test(
      "an empty workspace still gets the exact block it got before",
      async () => {
        const tenantId = await makeTenant("agree-d-empty");
        const { sources, prompt } = await assertAgreement(tenantId, "D");
        assert.equal(sources.workspaceRates, 0);
        assert.ok(
          prompt.endsWith(
            "NO COMPANY RATES ON FILE. This workspace has not set a single rate " +
              "in its rate catalog or any rate card, so you have nothing of theirs " +
              "to price from. Do not imply otherwise. Every rate you use comes " +
              "from the baseline tables above, so set sourceClass to " +
              '"official_rate_reference" or "estimator_assumption" on every line ' +
              'and never to "tenant_rate_card". Open the warnings array with a ' +
              "warning saying the estimate is priced on market baselines rather " +
              "than this company's rates, and that the owner should set their " +
              "rates in the rate catalog before sending it to a client.",
          ),
          "the wording for a workspace that has set nothing must not have drifted",
        );
      },
    );

    // ── E. Control: a priced row on the card the estimator reads ─────────────

    await t.test(
      "a priced row on the default card is the one state that may claim your rates",
      async () => {
        const tenantId = await makeTenant("agree-e-healthy");
        const card = await makeCard(tenantId, "House rates", true);
        await addEntry(tenantId, card.id, {
          category: "CREW",
          role: "Gaffer",
          unit: "day",
          rateCents: 120_000,
        });

        const { sources, prompt } = await assertAgreement(tenantId, "E");
        assert.equal(sources.rateCardRates, 1);
        assert.equal(sources.pricesOnBaselines, false);
        assert.match(prompt, /- Gaffer \(CREW\): \$1,200\.00\/day/);
        assert.doesNotMatch(prompt, ADMITS_BASELINES);
      },
    );

    // ── F. A catalog rate does not rescue a card whose rate was deleted ──────

    await t.test(
      "deleting the card's last rate puts the disclaimer back even with a priced catalog",
      async () => {
        const tenantId = await makeTenant("agree-f-regression");
        await priceCatalogItem(tenantId, "Director of Photography");
        const card = await makeCard(tenantId, "House rates", true);
        const rate = await addEntry(tenantId, card.id, {
          category: "CREW",
          role: "Gaffer",
          unit: "day",
          rateCents: 120_000,
        });

        let checked = await assertAgreement(tenantId, "F before");
        assert.equal(checked.sources.pricesOnBaselines, false);

        await asTenant(tenantId, () =>
          prisma.rateCardEntry.delete({ where: { id: rate.id } }),
        );

        checked = await assertAgreement(tenantId, "F after");
        assert.equal(checked.sources.pricesOnBaselines, true);
        assert.equal(
          checked.sources.workspaceRates,
          1,
          "the catalog rate is still there, and it still reaches the model as nothing",
        );
      },
    );
  } finally {
    try {
      const { prismaUnsafe } = await import("../../lib/prisma");
      await prismaUnsafe.$disconnect();
    } catch {
      // client never came up
    }
    await db.stop();
  }
});
