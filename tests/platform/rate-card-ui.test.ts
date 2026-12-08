/**
 * The rate card's tenant-facing surface, and the honesty rules around it.
 *
 * THE DEFECT THIS LOCKS DOWN
 * RateCardEntry is the table the AI estimator prices from, and it had no UI
 * anywhere in the product. The only writer was scripts/seed-owner-rate-card.ts,
 * so a paying customer could not see, correct, or remove the numbers their own
 * client-facing estimates were built from. /app/estimates/rate-card and
 * /api/rate-cards are the write path; these tests hold its edges.
 *
 * THE RULES THAT MATTER MORE THAN THE FORM
 *  1. No amount is ever invented. A fresh row starts blank and a rate cannot
 *     be saved at zero, because a plausible wrong day rate that reaches a
 *     client is worse than a visibly blank one.
 *  2. A POLICY row is a rule, not a price. It stores zero, is excluded from
 *     every priced-rate count, and cannot be saved carrying an amount.
 *  3. A card holding only policies claims nothing. The prompt block used to
 *     open with "These rates OVERRIDE the baseline rate tables ... set
 *     sourceClass to tenant_rate_card" above an empty list, while
 *     lib/estimator-context.ts appended the block forbidding that exact
 *     sourceClass. The model was handed both instructions at once.
 *  4. The estimator's baseline-vs-your-rates banner keeps telling the truth
 *     in both directions.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  RATE_POLICY_CATEGORY,
  RateCardEntryError,
  buildRateCardPromptContext,
  isPricedEntry,
  normalizeRateCardEntry,
  splitRateCardEntries,
} from "../../lib/rate-cards";
import { startDatabase } from "./helpers/ephemeral-db";
import { withTenant } from "../../lib/tenant-context";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const read = (rel: string) => readFileSync(path.join(ROOT, rel), "utf8");

const COLLECTION_ROUTE = "app/api/rate-cards/route.ts";
const ENTRY_ROUTE = "app/api/rate-cards/[id]/route.ts";
const MANAGER = "components/rate-cards/RateCardManager.tsx";
const PAGE = "app/app/estimates/rate-card/page.tsx";

// ── 1. The surface exists, and is gated the way every other one is ───────────

test("the rate card has a page and an API, on the sanctioned seams", async (t) => {
  await t.test("the page renders the manager and nothing else", () => {
    const page = read(PAGE);
    assert.match(page, /RateCardManager/);
  });

  await t.test("both routes are section-gated and tenant-scoped", () => {
    // Was adminOnly on both. A rate card is what the `estimates` section
    // prices work from, and maintaining it is that section's job. The
    // workspace-wide money settings that an estimator must NOT set are
    // /api/admin/burden-profile, which is still an ADMIN_PATHS row.
    for (const route of [COLLECTION_ROUTE, ENTRY_ROUTE]) {
      const source = read(route);
      assert.match(
        source,
        /authorizeRequest\(/,
        `${route} must enter through the shared auth seam`,
      );
      assert.doesNotMatch(
        source,
        /adminOnly/,
        `${route} is section work now; see the four rules in lib/section-permissions.ts`,
      );
      assert.match(
        source,
        /withTenantRoute\(/,
        `${route} must run inside the tenant scope`,
      );
    }
  });

  await t.test("the write path is classified, so the gate does not deny it", () => {
    const sections = read("lib/section-permissions.ts");
    assert.match(sections, /\{ prefix: "\/api\/rate-cards", section: "estimates" \}/);
    // The page needs no entry of its own: /app/estimates already classifies
    // the whole subtree, and a duplicate prefix fails check:sections.
    assert.match(sections, /\{ prefix: "\/app\/estimates", section: "estimates" \}/);
  });

  await t.test("the nav distinguishes it from the line-item catalog", () => {
    const nav = read("lib/app-nav.ts");
    assert.match(nav, /"Estimator Rates", href: "\/app\/estimates\/rate-card"/);
    assert.match(nav, /"Rate Catalog", href: "\/app\/estimates\/catalog"/);
  });

  await t.test("bare-id lookups use findFirst, never findUnique", () => {
    const domain = read("lib/rate-cards.ts");
    assert.match(domain, /rateCardEntry\.findFirst\(\{ where: \{ id \} \}\)/);
    assert.doesNotMatch(
      domain,
      /rateCardEntry\.findUnique/,
      "a scoped bare-id findUnique resolves another workspace's row",
    );
  });

  await t.test("dollars become cents exactly once, at the route boundary", () => {
    for (const route of [COLLECTION_ROUTE, ENTRY_ROUTE]) {
      assert.match(
        read(route),
        /Math\.round\(body\.rate \* 100\)/,
        `${route} must convert the submitted dollars to integer cents once`,
      );
    }
  });
});

// ── 2. The form invents no money ─────────────────────────────────────────────

test("the rate card UI never suggests an amount", async (t) => {
  const manager = read(MANAGER);

  await t.test("a fresh row carries an empty rate field", () => {
    const start = manager.indexOf("function emptyDraft");
    assert.ok(start > 0, "emptyDraft should exist");
    const body = manager.slice(start, manager.indexOf("\n}", start));
    assert.match(body, /rate:\s*""/, "a new row must start with no amount");
    assert.doesNotMatch(
      body,
      /rate:\s*["']?\d/,
      "a new row must not be pre-filled with a number",
    );
  });

  await t.test("no money literal appears anywhere in the component", () => {
    // The placeholder range in the note field is illustrative copy inside a
    // sentence, not a value that can be saved, so it is matched and excluded
    // deliberately rather than by accident.
    const withoutPlaceholders = manager
      .split("\n")
      .filter((line) => !line.includes("Range $1,200 to $2,500 per day."))
      .join("\n");
    assert.doesNotMatch(
      withoutPlaceholders,
      /\$\d/,
      "no component-side money literal may become a stored rate",
    );
  });

  await t.test("switching a row to a rule drops the amount", () => {
    assert.match(
      manager,
      /rate: option\.key \? "" : draft\.rate/,
      "an amount typed on a rate must not ride into a policy row",
    );
  });
});

// ── 3. What a row does to the prompt ─────────────────────────────────────────

test("a POLICY entry is never a priced rate", async (t) => {
  const policy = {
    category: RATE_POLICY_CATEGORY,
    role: "Markup and margin",
    unit: "policy",
    rateCents: 0,
    notes: "There is no default markup.",
  };
  const rate = {
    category: "CREW",
    role: "Gaffer",
    unit: "day",
    rateCents: 75_000,
    notes: null,
  };

  await t.test("isPricedEntry rejects it whatever the amount says", () => {
    assert.equal(isPricedEntry(policy), false);
    assert.equal(isPricedEntry({ ...policy, rateCents: 75_000 }), false);
    assert.equal(isPricedEntry(rate), true);
    assert.equal(isPricedEntry({ ...rate, rateCents: 0 }), false);
  });

  await t.test("the splitter sorts rows by what they actually do", () => {
    const split = splitRateCardEntries([
      policy,
      rate,
      { ...rate, role: "Unpriced DP", rateCents: 0 },
      { ...policy, role: "Empty rule", notes: "  " },
    ]);
    assert.deepEqual(split.rates.map((e) => e.role), ["Gaffer"]);
    assert.deepEqual(split.policies.map((e) => e.role), ["Markup and margin"]);
    assert.deepEqual(split.unpriced.map((e) => e.role), ["Unpriced DP", "Empty rule"]);
  });

  await t.test("a policy cannot be saved carrying a rate", () => {
    const normalized = normalizeRateCardEntry({
      category: RATE_POLICY_CATEGORY,
      role: "Markup and margin",
      unit: "day",
      rateCents: 75_000,
      notes: "There is no default markup.",
    });
    assert.equal(normalized.rateCents, 0, "a policy stores zero, always");
    assert.equal(normalized.unit, "policy");
  });

  await t.test("a rate cannot be saved blank or at zero", () => {
    const base = { category: "CREW", role: "Gaffer", unit: "day" };
    assert.throws(
      () => normalizeRateCardEntry({ ...base, rateCents: 0 }),
      RateCardEntryError,
    );
    assert.throws(
      () => normalizeRateCardEntry({ ...base, rateCents: undefined }),
      RateCardEntryError,
    );
    assert.throws(
      () => normalizeRateCardEntry({ ...base, rateCents: -1000 }),
      RateCardEntryError,
    );
    assert.equal(
      normalizeRateCardEntry({ ...base, rateCents: 75_000 }).rateCents,
      75_000,
    );
  });

  await t.test("a policy with no wording is refused", () => {
    assert.throws(
      () =>
        normalizeRateCardEntry({
          category: RATE_POLICY_CATEGORY,
          role: "Markup",
          unit: "policy",
          rateCents: 0,
          notes: "   ",
        }),
      RateCardEntryError,
    );
  });
});

test("a card of only policies claims no override", async (t) => {
  const policyOnly = buildRateCardPromptContext({ name: "Rules", market: "DFW" }, [
    {
      category: RATE_POLICY_CATEGORY,
      role: "Markup and margin",
      unit: "policy",
      rateCents: 0,
      notes: "There is no default markup.",
    },
  ]);

  await t.test("the override preamble is absent", () => {
    assert.doesNotMatch(policyOnly, /These rates OVERRIDE/);
    assert.doesNotMatch(
      policyOnly,
      /set sourceClass to\s*"tenant_rate_card"/,
      "nothing may instruct the model to cite a rate card that prices nothing",
    );
  });

  await t.test("the rules still bind, and say they price nothing", () => {
    assert.match(policyOnly, /RATE POLICIES \(BINDING/);
    assert.match(policyOnly, /There is no default markup\./);
    assert.match(policyOnly, /NO priced rate/);
  });

  await t.test("one priced rate brings the override claim back", () => {
    const mixed = buildRateCardPromptContext({ name: "Rules", market: "DFW" }, [
      {
        category: RATE_POLICY_CATEGORY,
        role: "Markup and margin",
        unit: "policy",
        rateCents: 0,
        notes: "There is no default markup.",
      },
      { category: "CREW", role: "Gaffer", unit: "day", rateCents: 75_000 },
    ]);
    assert.match(mixed, /These rates OVERRIDE/);
    assert.match(mixed, /\$750\.00\/day/);
    assert.match(mixed, /RATE POLICIES \(BINDING/);
  });

  await t.test("a row at zero is dropped rather than quoted as free work", () => {
    const zeroed = buildRateCardPromptContext({ name: "Card", market: "DFW" }, [
      { category: "CREW", role: "Gaffer", unit: "day", rateCents: 0 },
    ]);
    assert.equal(zeroed, "", "a card whose only row prices nothing says nothing");
  });
});

// ── 4. Against a real database ───────────────────────────────────────────────

test("an owner can build and correct a rate card", async (t) => {
  const db = await startDatabase();
  if (!db) {
    t.skip("no database available (TEST_DATABASE_URL unset, pglite unavailable)");
    return;
  }
  process.env.POSTGRES_PRISMA_URL = db.url;
  process.env.POSTGRES_URL_NON_POOLING = db.url;

  try {
    const { prisma, prismaUnsafe } = await import("../../lib/prisma");
    const {
      createRateCardEntry,
      deleteRateCardEntry,
      getOrCreateDefaultRateCard,
      readRateCardState,
      updateRateCardEntry,
      updateRateCardMeta,
    } = await import("../../lib/rate-cards");
    const { countPricedRates } = await import("../../lib/rate-catalog-status");
    const { buildTenantEstimatorSystemPrompt } = await import(
      "../../lib/estimator-context"
    );

    const tenant = await prismaUnsafe.tenant.create({
      data: { slug: "rate-card-ui", name: "Rate Card Films" },
    });
    const other = await prismaUnsafe.tenant.create({
      data: { slug: "rate-card-ui-b", name: "Other Films" },
    });
    const asTenant = <T,>(fn: () => T | Promise<T>) =>
      withTenant({ tenantId: tenant.id }, fn);
    const asOther = <T,>(fn: () => T | Promise<T>) =>
      withTenant({ tenantId: other.id }, fn);

    // The exact call chain POST /api/rate-cards runs.
    const post = (body: Parameters<typeof normalizeRateCardEntry>[0]) =>
      asTenant(async () => {
        const draft = normalizeRateCardEntry(body);
        const card = await getOrCreateDefaultRateCard({
          name: "Rate Card Films rate card",
          market: "DFW",
        });
        return createRateCardEntry(card.id, draft);
      });

    await t.test("a fresh workspace holds no card and no rates", async () => {
      const state = await asTenant(() => readRateCardState());
      assert.equal(state.card, null);
      assert.equal(state.entries.length, 0);
      assert.equal(state.promptPreview, "");
      assert.equal(state.workspacePricedRates, 0);
    });

    await t.test("the estimator says it is pricing on baselines", async () => {
      const prompt = await asTenant(() => buildTenantEstimatorSystemPrompt());
      assert.match(prompt, /NO COMPANY RATES ON FILE/);
      assert.doesNotMatch(prompt, /TENANT RATE CARD/);
    });

    let policyId = "";
    await t.test("adding a rule creates the card without pricing anything", async () => {
      const entry = await post({
        category: RATE_POLICY_CATEGORY,
        role: "Markup and margin",
        unit: "day",
        rateCents: 250_000,
        notes: "There is no default markup. It is a per job decision.",
      });
      policyId = entry.id;

      assert.equal(entry.rateCents, 0, "a rule stores no money");
      const counts = await asTenant(() => countPricedRates());
      assert.equal(counts.rateCardEntries, 0);
      assert.equal(counts.total, 0);

      const state = await asTenant(() => readRateCardState());
      assert.ok(state.card, "the card exists once the first row lands");
      assert.equal(state.counts.rates, 0);
      assert.equal(state.counts.policies, 1);
      assert.equal(state.entries[0].kind, "policy");
      assert.match(state.entries[0].promptLine, /Markup and margin: There is no default markup/);
    });

    await t.test("the banner still reads baselines, and the prompt agrees", async () => {
      const prompt = await asTenant(() => buildTenantEstimatorSystemPrompt());
      assert.match(prompt, /NO COMPANY RATES ON FILE/);
      assert.doesNotMatch(
        prompt,
        /These rates OVERRIDE/,
        "a policy-only card must not tell the model it overrides the baseline",
      );
      assert.match(prompt, /RATE POLICIES \(BINDING/, "the rule still binds");
    });

    let rateId = "";
    await t.test("adding a real rate flips the source, once", async () => {
      const entry = await post({
        category: "CREW",
        role: "Gaffer",
        unit: "day",
        // 750.00 dollars, converted at the route boundary the same way.
        rateCents: Math.round(750 * 100),
        notes: "Range $750 to $900 per day.",
      });
      rateId = entry.id;
      assert.equal(entry.rateCents, 75_000);

      const state = await asTenant(() => readRateCardState());
      assert.equal(state.counts.rates, 1);
      assert.equal(state.counts.policies, 1);
      assert.equal(state.workspacePricedRates, 1);
      const rate = state.entries.find((e) => e.id === rateId)!;
      assert.equal(rate.kind, "rate");
      assert.equal(rate.rate, 750, "the UI reads dollars from an integer-cents column");
      assert.match(rate.promptLine, /Gaffer \(CREW\): \$750\.00\/day/);
      assert.match(state.promptPreview, /These rates OVERRIDE/);

      const prompt = await asTenant(() => buildTenantEstimatorSystemPrompt());
      assert.doesNotMatch(prompt, /NO COMPANY RATES ON FILE/);
      assert.match(prompt, /TENANT RATE CARD/);
      assert.match(prompt, /\$750\.00\/day/);
    });

    await t.test("editing a rate changes what the estimator reads", async () => {
      await asTenant(() =>
        updateRateCardEntry(
          rateId,
          normalizeRateCardEntry({
            category: "CREW",
            role: "Gaffer",
            unit: "day",
            rateCents: Math.round(825.5 * 100),
            notes: "Range $825.50 to $1,000 per day.",
          }),
        ),
      );
      const state = await asTenant(() => readRateCardState());
      const rate = state.entries.find((e) => e.id === rateId)!;
      assert.equal(rate.rate, 825.5);
      assert.match(rate.promptLine, /\$825\.50\/day/);
      assert.match(state.promptPreview, /\$825\.50\/day/);
    });

    await t.test("a rate cannot be edited down to zero", async () => {
      await assert.rejects(
        () =>
          asTenant(() =>
            updateRateCardEntry(
              rateId,
              normalizeRateCardEntry({
                category: "CREW",
                role: "Gaffer",
                unit: "day",
                rateCents: 0,
              }),
            ),
          ),
        RateCardEntryError,
      );
      const state = await asTenant(() => readRateCardState());
      assert.equal(state.entries.find((e) => e.id === rateId)!.rate, 825.5);
    });

    await t.test("the market on the card is the owner's to set", async () => {
      const cardId = (await asTenant(() => readRateCardState())).card!.id;
      await asTenant(() =>
        updateRateCardMeta(cardId, {
          name: "House rates 2026",
          market: "Austin, Texas",
        }),
      );
      const state = await asTenant(() => readRateCardState());
      assert.equal(state.card!.market, "Austin, Texas");
      assert.match(state.promptPreview, /"House rates 2026", market: Austin, Texas/);
    });

    await t.test("another workspace sees none of it", async () => {
      const state = await asOther(() => readRateCardState());
      assert.equal(state.card, null);
      assert.equal(state.entries.length, 0);
      assert.equal(
        await asOther(() => updateRateCardEntry(rateId, {
          category: "CREW",
          role: "Gaffer",
          unit: "day",
          rateCents: 1,
          notes: null,
        })),
        null,
        "an entry id from another tenant must not resolve",
      );
      assert.equal(await asOther(() => deleteRateCardEntry(rateId)), false);
      assert.equal(
        (await asTenant(() => readRateCardState())).entries.find((e) => e.id === rateId)!.rate,
        825.5,
        "the row survived the cross-tenant write attempt",
      );
    });

    await t.test("removing the last rate puts the banner back", async () => {
      assert.equal(await asTenant(() => deleteRateCardEntry(rateId)), true);

      const state = await asTenant(() => readRateCardState());
      assert.equal(state.counts.rates, 0);
      assert.equal(state.counts.policies, 1);
      assert.equal(state.workspacePricedRates, 0);
      assert.doesNotMatch(state.promptPreview, /These rates OVERRIDE/);

      const prompt = await asTenant(() => buildTenantEstimatorSystemPrompt());
      assert.match(prompt, /NO COMPANY RATES ON FILE/);
      assert.doesNotMatch(prompt, /These rates OVERRIDE/);

      // And the rule that was never a rate is still there, still binding.
      assert.equal(
        (await asTenant(() => readRateCardState())).entries.find((e) => e.id === policyId)!.kind,
        "policy",
      );
    });

    await t.test("a legacy row at zero is shown as reaching nothing", async () => {
      const card = (await asTenant(() => readRateCardState())).card!;
      const legacy = await asTenant(() =>
        prisma.rateCardEntry.create({
          data: {
            tenantId: tenant.id,
            rateCardId: card.id,
            category: "CREW",
            role: "Unpriced DP",
            unit: "day",
            rateCents: 0,
          },
        }),
      );
      const state = await asTenant(() => readRateCardState());
      const row = state.entries.find((e) => e.id === legacy.id)!;
      assert.equal(row.kind, "ignored");
      assert.equal(row.promptLine, "", "an unpriced row contributes no prompt line");
      assert.equal(state.counts.ignored, 1);
      assert.equal(state.workspacePricedRates, 0);
    });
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
