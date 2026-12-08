/**
 * The AI spend gate, as arithmetic and as policy.
 *
 * Self-serve signup points a public door at a paid AI gateway on the owner's
 * card. These assertions are the ones that decide who can spend the owner's
 * money, so they are written as claims about money, not about code shape. The
 * rule they pin: a model call runs only on money already collected, a comp
 * budget the owner set or prepaid credits, and never past its worst case.
 */
import { describe, test } from "node:test";
import assert from "node:assert/strict";

import {
  UNKNOWN_MODEL_PRICE,
  callCostMicroCents,
  formatMicroCentsUsd,
  microCentsToUsd,
  parsePriceOverrides,
  priceForModel,
  usdToMicroCents,
} from "../../lib/ai/model-pricing";
import {
  DEFAULT_MAX_OUTPUT_TOKENS,
  MAX_INPUT_TOKENS,
  inputTokenBound,
  maxEmbeddingCallCostMicroCents,
  maxLanguageCallCostMicroCents,
} from "../../lib/ai/call-bound";
import {
  AiSpendLimitError,
  SPEND_WINDOW_MS,
  decideNoWorkspaceSpend,
  decideSpend,
  isPaidPeriod,
  parseCompBudgets,
  resolvePlatformBudget,
  type SpendTenant,
} from "../../lib/ai/spend-policy";

const NOW = new Date("2026-10-27T12:00:00Z");
const DAY = 24 * 60 * 60 * 1000;

const PAID: SpendTenant = { status: "ACTIVE", hasSubscription: true };

/** Every writable workspace that is not paying for its current period. None has credits until it pays. */
const UNPAID: Record<string, SpendTenant> = {
  "a free trial": { status: "TRIALING", hasSubscription: false },
  "a plan inside its carried-over trial": {
    status: "ACTIVE",
    hasSubscription: true,
    subscriptionTrialEnd: new Date(NOW.getTime() + 10 * DAY),
  },
  "a granted founder or comped workspace": { status: "ACTIVE", hasSubscription: false },
  "a past-due workspace": { status: "PAST_DUE", hasSubscription: true },
};

function decide(
  tenant: SpendTenant,
  budget: { compBudgetUsd?: number; compSpentUsd?: number; creditsUsd?: number; writable?: boolean } = {},
) {
  return decideSpend({
    ...tenant,
    writable: budget.writable ?? true,
    compBudgetMicroCents: usdToMicroCents(budget.compBudgetUsd ?? 0),
    compSpentMicroCents: usdToMicroCents(budget.compSpentUsd ?? 0),
    creditMicroCents: usdToMicroCents(budget.creditsUsd ?? 0),
    now: NOW,
  });
}

const ALL: Record<string, SpendTenant> = { "a paying workspace": PAID, ...UNPAID };

describe("model pricing", () => {
  test("known models price at their published rate", () => {
    // Opus 4.7 lists at $5 in and $25 out per million tokens. Credits are
    // sold at list price, so overcharging here sells less AI than was paid for.
    assert.equal(
      microCentsToUsd(
        callCostMicroCents({
          modelId: "anthropic/claude-opus-4.7",
          inputTokens: 1_000_000,
          outputTokens: 0,
        }),
      ),
      5,
    );
    assert.equal(
      microCentsToUsd(
        callCostMicroCents({
          modelId: "anthropic/claude-opus-4.7",
          inputTokens: 0,
          outputTokens: 1_000_000,
        }),
      ),
      25,
    );
    // An Opus the table does not name keeps the older, higher rate.
    assert.equal(
      microCentsToUsd(
        callCostMicroCents({
          modelId: "anthropic/claude-opus-4.1",
          inputTokens: 1_000_000,
          outputTokens: 1_000_000,
        }),
      ),
      90,
    );
    assert.equal(
      microCentsToUsd(
        callCostMicroCents({
          modelId: "anthropic/claude-sonnet-4.6",
          inputTokens: 1_000_000,
          outputTokens: 1_000_000,
        }),
      ),
      18,
    );
  });

  test("an unrecognised model is billed at the worst known rate, never free", () => {
    const price = priceForModel("some-vendor/brand-new-model-9");
    assert.deepEqual(price, UNKNOWN_MODEL_PRICE);
    assert.ok(
      callCostMicroCents({
        modelId: "some-vendor/brand-new-model-9",
        inputTokens: 1000,
        outputTokens: 1000,
      }) > 0,
      "a model nobody priced must not look free to the ceiling",
    );
  });

  test("a real-sized call is measured in cents, not rounded to zero", () => {
    // The estimator's shape: a large prompt, a large structured answer.
    const cost = callCostMicroCents({
      modelId: "anthropic/claude-opus-4.7",
      inputTokens: 8_000,
      outputTokens: 6_000,
    });
    assert.equal(microCentsToUsd(cost), 0.19);
    assert.equal(formatMicroCentsUsd(cost), "$0.19");
  });

  test("cost rounds UP, so the ledger never under-reports", () => {
    // One token of an embedding model is a fraction of a micro-cent.
    const cost = callCostMicroCents({
      modelId: "openai/text-embedding-3-small",
      inputTokens: 1,
      outputTokens: 0,
    });
    assert.equal(cost, 1, "a sub-unit call still costs one micro-cent, not zero");
  });

  test("negative or fractional token counts cannot produce a credit", () => {
    assert.equal(
      callCostMicroCents({
        modelId: "anthropic/claude-opus-4.7",
        inputTokens: -5_000_000,
        outputTokens: -1,
      }),
      0,
    );
  });

  test("price overrides parse, and garbage is ignored rather than crashing", () => {
    const parsed = parsePriceOverrides("anthropic/claude-opus=18:90,broken,x=a:b,neg=-1:2");
    assert.equal(parsed.length, 1);
    assert.equal(parsed[0][0], "anthropic/claude-opus");
    assert.equal(
      microCentsToUsd(
        callCostMicroCents({
          modelId: "anthropic/claude-opus-4.7",
          inputTokens: 1_000_000,
          outputTokens: 0,
          overrides: parsed,
        }),
      ),
      18,
    );
    assert.deepEqual(parsePriceOverrides(undefined), []);
    assert.deepEqual(parsePriceOverrides("   "), []);
  });
});

describe("what a call runs on", () => {
  for (const [name, tenant] of Object.entries(ALL)) {
    test(`${name} gets no AI with no credits and no comp budget`, () => {
      const decision = decide(tenant);
      assert.equal(decision.allowed, false);
      assert.equal(decision.allowed === false && decision.reason, "no_credits");
      assert.equal(decision.bucket, "CREDITS");
    });

    test(`${name} runs AI on credits it has, whatever its plan`, () => {
      assert.deepEqual(decide(tenant, { creditsUsd: 0.01 }), { allowed: true, bucket: "CREDITS" });
    });

    test(`${name} draws on a comp budget before its credits, and stops at it`, () => {
      assert.deepEqual(decide(tenant, { compBudgetUsd: 50, compSpentUsd: 49.99, creditsUsd: 10 }), {
        allowed: true,
        bucket: "COMP",
      });
      assert.deepEqual(decide(tenant, { compBudgetUsd: 50, compSpentUsd: 50, creditsUsd: 10 }), {
        allowed: true,
        bucket: "CREDITS",
      });
      const spent = decide(tenant, { compBudgetUsd: 50, compSpentUsd: 50 });
      assert.equal(spent.allowed, false);
      assert.equal(spent.allowed === false && spent.reason, "comp_budget_spent");
    });
  }

  test("a paid plan is not a blank cheque: it runs on its credits like everyone else", () => {
    // The old rule ran a paying workspace uncapped. Now a large spend on
    // record and no balance means no call.
    const decision = decide(PAID, { compSpentUsd: 10_000 });
    assert.equal(decision.allowed, false);
    assert.equal(decision.allowed === false && decision.reason, "no_credits");
  });

  test("each refusal tells the workspace what turns AI on, and that the rest works", () => {
    const trial = decide(UNPAID["a free trial"]);
    const carried = decide(UNPAID["a plan inside its carried-over trial"]);
    const comped = decide(UNPAID["a granted founder or comped workspace"]);
    const pastDue = decide(UNPAID["a past-due workspace"]);
    const paid = decide(PAID);
    for (const decision of [trial, carried, comped, pastDue, paid]) {
      assert.equal(decision.allowed, false);
      if (decision.allowed) continue;
      assert.match(decision.message, /Everything else|everything else/);
      // A credit pack turns AI on for every one of them, plan or not.
      assert.match(decision.message, /credit pack in Plan & Billing/);
      assert.doesNotMatch(decision.message, /\u2014|\u2013/);
    }
    assert.match(!trial.allowed ? trial.message : "", /choose a plan, which includes credits every month/);
    assert.match(!comped.allowed ? comped.message : "", /has none/);
    assert.match(!pastDue.allowed ? pastDue.message : "", /payment method/);
    assert.match(!paid.allowed ? paid.message : "", /next plan payment adds/);
    // It already has a subscription, so it is never told to start one.
    assert.doesNotMatch(!carried.allowed ? carried.message : "", /Choose a plan/);
    assert.match(!carried.allowed ? carried.message : "", /first payment clears/);
  });

  test("a paid period is an ACTIVE subscription past any carried-over trial", () => {
    assert.equal(isPaidPeriod(PAID, NOW), true);
    for (const [name, tenant] of Object.entries(UNPAID)) {
      assert.equal(isPaidPeriod(tenant, NOW), false, name);
    }
    const lapsed = { ...PAID, subscriptionTrialEnd: new Date(NOW.getTime() - 1) };
    assert.equal(isPaidPeriod(lapsed, NOW), true);
  });

  test("a read-only workspace is refused before any budget or balance is consulted", () => {
    for (const tenant of Object.values(ALL)) {
      const decision = decide(tenant, { compBudgetUsd: 1_000, creditsUsd: 1_000, writable: false });
      assert.equal(decision.allowed, false);
      assert.equal(decision.allowed === false && decision.reason, "workspace_not_writable");
    }
  });
});

describe("a call's worst case, known before it runs", () => {
  const OPUS = "anthropic/claude-opus-4.7";

  test("no tokenizer packs more than a token into a byte, so bytes bound text", () => {
    assert.equal(inputTokenBound("abc"), 3);
    // Multi-byte text counts every byte.
    assert.equal(inputTokenBound("\u00e9"), 2);
    // File bytes count twice: a PDF page costs more than its compressed bytes.
    assert.ok(inputTokenBound({ type: "file", data: new Uint8Array(1_000), mediaType: "application/pdf" }) >= 2_000);
    assert.ok(inputTokenBound({ type: "file", data: "QUJD", mediaType: "image/png" }) >= 8);
  });

  test("the bound is the call's input plus its whole output limit at list price", () => {
    const prompt = [{ role: "user", content: [{ type: "text", text: "x".repeat(10_000) }] }];
    const bound = maxLanguageCallCostMicroCents({ modelId: OPUS, call: { prompt, maxOutputTokens: 6_000 } });
    // 10,000 input tokens and 6,000 output at $5/$25 is $0.20; framing adds a little.
    assert.ok(bound >= usdToMicroCents(0.2), String(bound));
    assert.ok(bound < usdToMicroCents(0.21), String(bound));
  });

  test("a call with no output limit is bounded at the default the provider applies", () => {
    const unset = maxLanguageCallCostMicroCents({ modelId: OPUS, call: { prompt: [] } });
    const set = maxLanguageCallCostMicroCents({
      modelId: OPUS,
      call: { prompt: [], maxOutputTokens: DEFAULT_MAX_OUTPUT_TOKENS },
    });
    assert.equal(unset, set);
  });

  test("an extended-thinking budget is billed on top of the output limit", () => {
    const plain = maxLanguageCallCostMicroCents({ modelId: OPUS, call: { prompt: [], maxOutputTokens: 1_000 } });
    const thinking = maxLanguageCallCostMicroCents({
      modelId: OPUS,
      call: { prompt: [], maxOutputTokens: 1_000, providerOptions: { anthropic: { thinking: { budgetTokens: 4_000 } } } },
    });
    assert.equal(thinking - plain, callCostMicroCents({ modelId: OPUS, inputTokens: 0, outputTokens: 4_000 }));
  });

  test("tool definitions and a response schema count as input", () => {
    const bare = maxLanguageCallCostMicroCents({ modelId: OPUS, call: { prompt: [], maxOutputTokens: 1 } });
    const withTools = maxLanguageCallCostMicroCents({
      modelId: OPUS,
      call: { prompt: [], maxOutputTokens: 1, tools: [{ name: "t", description: "y".repeat(5_000) }] },
    });
    assert.ok(withTools > bare);
  });

  test("nothing is billed past the largest context window", () => {
    const huge = maxEmbeddingCallCostMicroCents({ modelId: "openai/text-embedding-3-small", values: ["x".repeat(3_000_000)] });
    assert.equal(
      huge,
      callCostMicroCents({ modelId: "openai/text-embedding-3-small", inputTokens: MAX_INPUT_TOKENS, outputTokens: 0 }),
    );
  });
});

describe("comp budgets", () => {
  test("PE_AI_COMP_BUDGETS reads slug=usd pairs", () => {
    const budgets = parseCompBudgets("pe-demo=50, claude-review = 10.5");
    assert.equal(microCentsToUsd(budgets.get("pe-demo") ?? 0), 50);
    assert.equal(microCentsToUsd(budgets.get("claude-review") ?? 0), 10.5);
    assert.equal(budgets.get("someone-else"), undefined);
  });

  test("every mistake in the value fails toward $0", () => {
    assert.equal(parseCompBudgets(undefined).size, 0);
    assert.equal(parseCompBudgets("").size, 0);
    for (const bad of ["pe-demo", "pe-demo=", "pe-demo=abc", "pe-demo=-5", "=50", "pe-demo=5=6"]) {
      assert.equal(parseCompBudgets(bad).get("pe-demo") ?? 0, 0, `"${bad}"`);
    }
    // A slug named twice keeps the smaller budget.
    assert.equal(microCentsToUsd(parseCompBudgets("a=50,a=5").get("a") ?? 0), 5);
    assert.equal(microCentsToUsd(parseCompBudgets("a=5,a=50").get("a") ?? 0), 5);
  });

  test("budgets are measured over a rolling 30 days", () => {
    assert.equal(SPEND_WINDOW_MS, 30 * DAY);
  });
});

describe("a call with no workspace", () => {
  test("is refused outright outside the platform operator scope", () => {
    const decision = decideNoWorkspaceSpend({
      platformScope: false,
      budgetMicroCents: usdToMicroCents(1_000),
      spentMicroCents: 0,
    });
    assert.equal(decision.allowed, false);
    assert.equal(decision.allowed === false && decision.reason, "no_workspace");
    assert.equal(decision.bucket, "ANONYMOUS");
  });

  test("runs for the operator only inside the platform budget, which defaults to $0", () => {
    assert.equal(resolvePlatformBudget({}), 0);
    assert.equal(resolvePlatformBudget({ PE_PLATFORM_AI_USD_CAP: "-3" }), 0);
    assert.equal(resolvePlatformBudget({ PE_PLATFORM_AI_USD_CAP: "nope" }), 0);
    const atDefault = decideNoWorkspaceSpend({
      platformScope: true,
      budgetMicroCents: resolvePlatformBudget({}),
      spentMicroCents: 0,
    });
    assert.equal(atDefault.allowed, false);
    assert.equal(atDefault.allowed === false && atDefault.reason, "platform_budget_spent");

    const budget = resolvePlatformBudget({ PE_PLATFORM_AI_USD_CAP: "20" });
    assert.deepEqual(
      decideNoWorkspaceSpend({ platformScope: true, budgetMicroCents: budget, spentMicroCents: 0 }),
      { allowed: true, bucket: "PLATFORM" },
    );
    assert.equal(
      decideNoWorkspaceSpend({ platformScope: true, budgetMicroCents: budget, spentMicroCents: budget })
        .allowed,
      false,
    );
  });
});

test("AiSpendLimitError carries a 402 and the reason", () => {
  const decision = decide(UNPAID["a free trial"]);
  assert.equal(decision.allowed, false);
  if (decision.allowed) return;
  const error = new AiSpendLimitError(decision);
  assert.equal(error.httpStatus, 402);
  assert.equal(error.name, "AiSpendLimitError");
  assert.equal(error.reason, "no_credits");
  assert.equal(error.bucket, "CREDITS");
  assert.equal(error.message, decision.message);
});

describe("what a workspace that pays nothing can actually cost", () => {
  test("at the default settings, nothing", () => {
    // No comp budgets and no platform budget: the default environment.
    const budgets = parseCompBudgets(undefined);
    for (const [name, tenant] of Object.entries(UNPAID)) {
      const decision = decide(tenant, {
        compBudgetUsd: microCentsToUsd(budgets.get("any-workspace") ?? 0),
      });
      assert.equal(decision.allowed, false, name);
    }
    assert.equal(
      decideNoWorkspaceSpend({
        platformScope: true,
        budgetMicroCents: resolvePlatformBudget({}),
        spentMicroCents: 0,
      }).allowed,
      false,
    );
  });
});
