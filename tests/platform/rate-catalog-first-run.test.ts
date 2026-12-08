/**
 * The rate catalog's first run, and the money honesty rules around it.
 *
 * THE DEFECT THIS LOCKS DOWN
 * /app/estimates/catalog rendered a heading, a search box, and then nothing at
 * all on a brand-new workspace. CatalogManager skipped every category that had
 * no items, and the only "+ Add Item" button lived inside a category header,
 * so the page that the onboarding step "Verify the rate catalog" links to had
 * no way to add a rate. A new customer could not build a rate card from the
 * product at all.
 *
 * THE RULE THAT MATTERS MORE THAN THE LAYOUT
 * The fix hands a new workspace the STRUCTURE of a rate catalog and no money.
 * A producer can send an estimate built on these rows to a paying client, so a
 * plausible-looking wrong day rate is worse than a visibly blank one. These
 * tests assert the blank stays blank: the starter list carries no amounts, an
 * unpriced row never counts as a set rate, and a workspace with nothing priced
 * is told so instead of being quietly priced on market baselines.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  RATE_CATALOG_STARTER,
  groupStarterRatesByCategory,
  remainingStarterRates,
} from "../../lib/rate-catalog-starter";
import { isPricedCatalogItem } from "../../lib/rate-catalog-status";
import {
  ONBOARDING_VERSION,
  buildOnboardingSnapshot,
  type OnboardingSignals,
  type StoredOnboardingProgress,
} from "../../lib/onboarding-contract";
import { startDatabase } from "./helpers/ephemeral-db";
import { withTenant } from "../../lib/tenant-context";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const CATALOG_MANAGER = path.join(
  ROOT,
  "app/app/estimates/catalog/CatalogManager.tsx",
);

// The five counts after estimateCount arrived with the pipeline map in
// onboarding version 2. Zero here for the same reason as every other field:
// this suite is about the rate catalog on a workspace that holds nothing.
const EMPTY_SIGNALS: OnboardingSignals = {
  workspaceConfigured: false,
  briefCount: 0,
  estimateCount: 0,
  acceptedEstimateCount: 0,
  personCount: 0,
  projectCount: 0,
  callSheetCount: 0,
  shootDayCount: 0,
  wrapPacketCount: 0,
  invoiceCount: 0,
  projectBudgetCount: 0,
  activeMemberCount: 1,
  rateEntryCount: 0,
  estimatorRateCardCount: 0,
  enabledIntegrationCount: 0,
  exampleProjectId: null,
};

const EMPTY_PROGRESS: StoredOnboardingProgress = {
  version: ONBOARDING_VERSION,
  completedSteps: [],
  dismissedAt: null,
};

function rateCatalogStep(signals: OnboardingSignals) {
  const snapshot = buildOnboardingSnapshot(signals, EMPTY_PROGRESS, "OWNER");
  const step = snapshot.steps.find((s) => s.id === "rate_catalog");
  assert.ok(step, "the rate_catalog step should exist for an OWNER");
  return step;
}

// ── 1. The empty page has a working create affordance ────────────────────────

test("an empty catalog still offers a way to add a rate", async (t) => {
  const source = readFileSync(CATALOG_MANAGER, "utf8");

  await t.test("no category-gated early return hides the whole page", () => {
    // The exact line that produced the blank void. Every category returned
    // null when it held no items, so an empty catalog rendered zero rows AND
    // zero buttons.
    assert.ok(
      !source.includes("if (!hasItems && !hasPendingNew) return null;"),
      "the create form must not be reachable only through a rendered category",
    );
  });

  await t.test("the create button lives outside the category loop", () => {
    const loopStart = source.indexOf("CATEGORY_ORDER.map(");
    assert.ok(loopStart > 0, "the category loop should still exist");

    const header = source.slice(0, loopStart);
    assert.ok(
      /startNewItem\(/.test(header),
      "a create affordance must render before the category list, so it " +
        "survives a catalog with no categories to render",
    );
    assert.ok(
      /\+ Add Rate/.test(header),
      "the always-present create button should be labelled for a producer",
    );
  });

  await t.test("the first-run panel names what is empty and what to do", () => {
    assert.ok(source.includes("Your rate catalog is empty"));
    assert.ok(
      source.includes("FirstRunIntro"),
      "the zero-item state should be a real panel, not an absence",
    );
    assert.ok(
      source.includes("StarterWorksheet"),
      "the zero-item state should offer the starter structure",
    );
  });

  await t.test("banned slop words stay out of the new copy", () => {
    const banned = [
      "seamless",
      "intuitive",
      "effortless",
      "robust",
      "streamlined",
      "premium",
      "elevated",
      "unlock",
      "empower",
    ];
    for (const word of banned) {
      assert.ok(
        !new RegExp(`\\b${word}\\b`, "i").test(source),
        `"${word}" should not appear in catalog copy`,
      );
    }
  });

  await t.test("no em-dash in the tsx (CI enforces this repo-wide)", () => {
    assert.ok(!source.includes("\u2014"), "em-dash is banned in .tsx");
  });
});

// ── 2. The starter structure carries structure and no money ──────────────────

test("the starter catalog ships no rates", async (t) => {
  await t.test("every starter row is name, unit, and category only", () => {
    for (const rate of RATE_CATALOG_STARTER) {
      const keys = Object.keys(rate).sort();
      assert.deepEqual(
        keys,
        ["category", "department", "key", "name", "rateType"],
        `${rate.key} must not carry any extra field, least of all an amount`,
      );
      for (const [field, value] of Object.entries(rate)) {
        assert.notEqual(
          typeof value,
          "number",
          `${rate.key}.${field} is a number; the starter must not price anything`,
        );
      }
    }
  });

  await t.test("the source file contains no money literal", () => {
    const source = readFileSync(
      path.join(ROOT, "lib/rate-catalog-starter.ts"),
      "utf8",
    );
    // Strip the file's own comments before scanning: the doc block explains
    // the zero-rate reasoning and legitimately mentions "$0".
    const code = source
      .replace(/\/\*[\s\S]*?\*\//g, "")
      .replace(/^\s*\/\/.*$/gm, "");
    assert.ok(
      !/\$\s*\d/.test(code) && !/\d[\d_]*\s*_?\d*\s*,?\s*\/\/\s*cents/i.test(code),
      "no dollar amount may appear in the starter structure",
    );
    assert.ok(
      !/rateCents|baseRate\s*:/.test(code),
      "the starter must not define a rate field at all",
    );
  });

  await t.test("keys are unique and cover distinct line items", () => {
    const keys = new Set(RATE_CATALOG_STARTER.map((r) => r.key));
    assert.equal(keys.size, RATE_CATALOG_STARTER.length, "keys must be unique");
    const names = new Set(
      RATE_CATALOG_STARTER.map((r) => `${r.category}::${r.name.toLowerCase()}`),
    );
    assert.equal(names.size, RATE_CATALOG_STARTER.length);
    assert.ok(RATE_CATALOG_STARTER.length > 20, "cover a real production crew");
  });

  await t.test("a priced row drops out of the remaining suggestions", () => {
    const dp = RATE_CATALOG_STARTER.find((r) => r.key === "crew-dp");
    assert.ok(dp);
    const before = remainingStarterRates([]);
    assert.equal(before.length, RATE_CATALOG_STARTER.length);

    const after = remainingStarterRates([
      { name: dp.name, category: dp.category },
    ]);
    assert.equal(after.length, RATE_CATALOG_STARTER.length - 1);
    assert.ok(!after.some((r) => r.key === "crew-dp"));
  });

  await t.test("grouping keeps declaration order and loses nothing", () => {
    const groups = groupStarterRatesByCategory(RATE_CATALOG_STARTER);
    const total = groups.reduce((sum, g) => sum + g.rates.length, 0);
    assert.equal(total, RATE_CATALOG_STARTER.length);
    const categories = groups.map((g) => g.category);
    assert.equal(new Set(categories).size, categories.length);
  });
});

// ── 3. An unpriced row is never a set rate ───────────────────────────────────

test("an unpriced row does not count as a rate", async (t) => {
  await t.test("isPricedCatalogItem rejects zero and inactive rows", () => {
    assert.equal(
      isPricedCatalogItem({ baseRateCents: 0, active: true }),
      false,
      "a row at zero is a placeholder, not a price",
    );
    assert.equal(
      isPricedCatalogItem({ baseRateCents: 120_000, active: false }),
      false,
    );
    assert.equal(isPricedCatalogItem({ baseRateCents: 120_000, active: true }), true);
  });

  await t.test("the onboarding rate step stays open with no priced rates", () => {
    assert.equal(rateCatalogStep(EMPTY_SIGNALS).complete, false);
    assert.equal(
      rateCatalogStep({ ...EMPTY_SIGNALS, rateEntryCount: 0 }).complete,
      false,
    );
  });

  await t.test("the step completes only once a real rate exists", () => {
    assert.equal(
      rateCatalogStep({ ...EMPTY_SIGNALS, rateEntryCount: 1 }).complete,
      true,
    );
  });

  await t.test("the UI writes nothing for an empty or zero rate box", () => {
    const source = readFileSync(CATALOG_MANAGER, "utf8");
    const fn = source.slice(
      source.indexOf("async function saveStarterRate"),
      source.indexOf("const grouped = getGroupedItems()"),
    );
    assert.ok(fn.length > 0, "saveStarterRate should exist");
    assert.ok(
      /value\s*<=\s*0/.test(fn) && /!rawValue\.trim\(\)/.test(fn),
      "saveStarterRate must refuse an empty or non-positive rate before POSTing",
    );
    const guardIndex = fn.indexOf("return");
    const postIndex = fn.indexOf("fetch(");
    assert.ok(
      guardIndex > 0 && guardIndex < postIndex,
      "the guard must run before the create request, not after it",
    );
  });
});

// ── 4. Against a real database ───────────────────────────────────────────────

test("priced-rate counting against Postgres", async (t) => {
  const db = await startDatabase();
  if (!db) {
    t.skip("no database available (TEST_DATABASE_URL unset, pglite unavailable)");
    return;
  }
  process.env.POSTGRES_PRISMA_URL = db.url;
  process.env.POSTGRES_URL_NON_POOLING = db.url;

  try {
    const { prisma } = await import("../../lib/prisma");
    const { countPricedRates, hasNoPricedRates } = await import(
      "../../lib/rate-catalog-status"
    );

    const tenant = await prisma.tenant.create({
      data: { slug: "rc-first-run", name: "First Run Films" },
    });
    const asTenant = <T,>(fn: () => T | Promise<T>) =>
      withTenant({ tenantId: tenant.id }, fn);

    await t.test("a brand-new workspace has nothing priced", async () => {
      const counts = await asTenant(() => countPricedRates());
      assert.deepEqual(counts, {
        catalogItems: 0,
        rateCardEntries: 0,
        total: 0,
      });
      assert.equal(await asTenant(() => hasNoPricedRates()), true);
    });

    await t.test("a zero-rate catalog row is not a priced rate", async () => {
      await asTenant(() =>
        prisma.catalogItem.create({
          data: {
            tenantId: tenant.id,
            name: "Director of Photography (DP)",
            department: "Camera",
            category: "CREW",
            rateType: "DAY",
            baseRateCents: 0,
            markupBps: 0,
            billRateCents: 0,
          },
        }),
      );

      const counts = await asTenant(() => countPricedRates());
      assert.equal(
        counts.total,
        0,
        "a placeholder row must not complete the rate-catalog setup step",
      );
      assert.equal(rateCatalogStep({ ...EMPTY_SIGNALS, rateEntryCount: counts.total }).complete, false);
    });

    await t.test("a POLICY rate-card entry is a rule, not a rate", async () => {
      const card = await asTenant(() =>
        prisma.rateCard.create({
          data: {
            tenantId: tenant.id,
            name: "Policies only",
            market: "DFW",
            isDefault: true,
          },
        }),
      );
      await asTenant(() =>
        prisma.rateCardEntry.create({
          data: {
            tenantId: tenant.id,
            rateCardId: card.id,
            category: "POLICY",
            role: "Markup and margin",
            unit: "policy",
            rateCents: 0,
            notes: "There is no default markup.",
          },
        }),
      );

      const counts = await asTenant(() => countPricedRates());
      assert.equal(counts.rateCardEntries, 0);
      assert.equal(counts.total, 0);
    });

    await t.test("the estimator says so when nothing is priced", async () => {
      const { buildTenantEstimatorSystemPrompt } = await import(
        "../../lib/estimator-context"
      );
      const prompt = await asTenant(() => buildTenantEstimatorSystemPrompt());
      assert.ok(
        prompt.includes("NO COMPANY RATES ON FILE"),
        "an unpriced workspace must be told it is not pricing on its own rates",
      );
      assert.ok(
        /never to \"?tenant_rate_card/.test(prompt) ||
          prompt.includes('never to "tenant_rate_card"'),
        "the prompt must forbid claiming a tenant rate card that does not exist",
      );
    });

    await t.test("setting a real catalog rate completes the setup step", async () => {
      await asTenant(() =>
        prisma.catalogItem.create({
          data: {
            tenantId: tenant.id,
            name: "Gaffer",
            department: "Electric",
            category: "CREW",
            rateType: "DAY",
            baseRateCents: 75_000,
            markupBps: 0,
            billRateCents: 75_000,
          },
        }),
      );

      const counts = await asTenant(() => countPricedRates());
      assert.equal(counts.catalogItems, 1, "only the priced row counts");
      assert.equal(counts.total, 1);
      assert.equal(await asTenant(() => hasNoPricedRates()), false);
      assert.equal(
        rateCatalogStep({ ...EMPTY_SIGNALS, rateEntryCount: counts.total })
          .complete,
        true,
      );

      // AND THE ESTIMATOR STILL SAYS IT IS ON BASELINES, BECAUSE IT IS.
      //
      // This assertion used to read the other way: "the warning must disappear
      // once the workspace has a rate". That was the bug. The rate lives in
      // CatalogItem, and buildTenantEstimatorSystemPrompt renders the priced
      // rows of ONE RateCard and nothing else, so the model was handed no rate
      // of this company's and no longer told to say so. The step above is
      // right to complete (the owner really did price a rate); the estimator is
      // right to keep disclaiming (it did not get it). Two different questions,
      // and only one of them countPricedRates can answer. See
      // tests/platform/estimator-rate-source-agreement.test.ts.
      const { buildTenantEstimatorSystemPrompt } = await import(
        "../../lib/estimator-context"
      );
      const prompt = await asTenant(() => buildTenantEstimatorSystemPrompt());
      assert.ok(
        prompt.includes("NO COMPANY RATES AVAILABLE TO THIS ESTIMATOR"),
        "a priced rate catalog does not reach the estimator, so it must still " +
          "say the estimate is built on market baselines",
      );
      assert.ok(
        !prompt.includes("These rates OVERRIDE the baseline rate tables"),
        "and it must not claim rates it was never handed",
      );
    });

    await t.test("an inactive priced row stops counting", async () => {
      await asTenant(() =>
        prisma.catalogItem.updateMany({
          where: { name: "Gaffer" },
          data: { active: false },
        }),
      );
      const counts = await asTenant(() => countPricedRates());
      assert.equal(counts.total, 0);
    });
  } finally {
    await db.stop();
  }
});
