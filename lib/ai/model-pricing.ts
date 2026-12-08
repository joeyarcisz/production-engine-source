/**
 * What a model call costs us, in integer micro-cents.
 *
 * Self-serve signup opens a public door onto the owner's AI Gateway balance,
 * so the trial ceiling has to be denominated in money, not in requests. This
 * table is how tokens become money.
 *
 * Money convention: the repo persists integer CENTS everywhere. Token prices
 * are far below a cent per token, so cents alone would round every call to
 * zero. This module works in MICRO-CENTS (1 cent = 1000 micro-cents) and every
 * conversion rounds UP, so the ledger never under-reports.
 *
 * Prices are DELIBERATELY CONSERVATIVE. They are list-price ceilings, not a
 * live feed: an unrecognised model is charged at the most expensive known rate
 * rather than treated as free, so adding a model to a call site can never
 * silently open an unmetered lane. If a real invoice ever exceeds what this
 * table predicted, raise the numbers here (or set PE_AI_PRICE_OVERRIDES):
 * the ceiling is only as honest as this table.
 *
 * Prepaid AI credits (lib/ai/credits.ts) are spent at these rates, so a price
 * here is also what a customer pays. A known model is priced at its list rate;
 * only a model nobody priced falls to the expensive default.
 */

/** Micro-cents per one million tokens. USD per Mtok x 100_000. */
export interface ModelPrice {
  inputPerMillion: number;
  outputPerMillion: number;
}

const USD_PER_MILLION_TO_MICRO_CENTS = 100_000;

function usd(inputPerMillion: number, outputPerMillion: number): ModelPrice {
  return {
    inputPerMillion: inputPerMillion * USD_PER_MILLION_TO_MICRO_CENTS,
    outputPerMillion: outputPerMillion * USD_PER_MILLION_TO_MICRO_CENTS,
  };
}

/**
 * Matched in order, first prefix wins. Keep the most specific prefixes first.
 * Values are USD per million tokens at list price.
 */
const PRICE_TABLE: ReadonlyArray<readonly [string, ModelPrice]> = [
  // Opus 4.6 onward lists at $5/$25. Credits are sold at list price, so these
  // have to be exact: charging the old rate would sell a third of the AI a
  // customer paid for. Any other Opus keeps the old, higher rate below.
  ["anthropic/claude-opus-4.6", usd(5, 25)],
  ["anthropic/claude-opus-4.7", usd(5, 25)],
  ["anthropic/claude-opus-4.8", usd(5, 25)],
  ["anthropic/claude-opus", usd(15, 75)],
  ["anthropic/claude-sonnet", usd(3, 15)],
  ["anthropic/claude-haiku", usd(1, 5)],
  ["anthropic/", usd(15, 75)],
  ["openai/text-embedding-3-large", usd(0.13, 0)],
  ["openai/text-embedding-3-small", usd(0.02, 0)],
  ["openai/gpt-4", usd(30, 60)],
  // The search checker (lib/search/jev-search.ts). TypeSafe publishes $0.042
  // per million input tokens with output free; both are rounded up to $0.05
  // so a price change on their side cannot spend money nobody paid.
  ["typesafe/jev", usd(0.05, 0.05)],
  ["openai/", usd(30, 60)],
];

/**
 * The rate an unrecognised model is billed at: the worst price in the table.
 * Fail-expensive on purpose: a model nobody priced must never look free.
 */
export const UNKNOWN_MODEL_PRICE: ModelPrice = usd(30, 60);

/**
 * Optional deployment override, so a price change is an env edit rather than
 * a deploy. Format: "prefix=inputUsdPerMtok:outputUsdPerMtok", comma separated.
 *   PE_AI_PRICE_OVERRIDES="anthropic/claude-opus=18:90,openai/=25:50"
 * A malformed entry is ignored rather than crashing the AI path; the built-in
 * table (or the fail-expensive default) still applies.
 */
export function parsePriceOverrides(
  raw: string | undefined,
): Array<readonly [string, ModelPrice]> {
  if (!raw?.trim()) return [];
  const out: Array<readonly [string, ModelPrice]> = [];
  for (const entry of raw.split(",")) {
    const [prefix, prices] = entry.split("=");
    if (!prefix?.trim() || !prices) continue;
    const [input, output] = prices.split(":");
    const inputUsd = Number(input);
    const outputUsd = Number(output);
    if (!Number.isFinite(inputUsd) || !Number.isFinite(outputUsd)) continue;
    if (inputUsd < 0 || outputUsd < 0) continue;
    out.push([prefix.trim(), usd(inputUsd, outputUsd)]);
  }
  return out;
}

export function priceForModel(
  modelId: string,
  overrides: ReadonlyArray<readonly [string, ModelPrice]> = [],
): ModelPrice {
  const id = modelId.trim().toLowerCase();
  for (const [prefix, price] of overrides) {
    if (id.startsWith(prefix.toLowerCase())) return price;
  }
  for (const [prefix, price] of PRICE_TABLE) {
    if (id.startsWith(prefix)) return price;
  }
  return UNKNOWN_MODEL_PRICE;
}

/**
 * Cost of one call in integer micro-cents, rounded UP.
 *
 * Cached-read input tokens still cost money at every provider we use, so they
 * are billed at the full input rate here. That over-states a cache-heavy call
 * slightly, which is the direction we want a spend ceiling to err in.
 */
export function callCostMicroCents(args: {
  modelId: string;
  inputTokens: number;
  outputTokens: number;
  overrides?: ReadonlyArray<readonly [string, ModelPrice]>;
}): number {
  const price = priceForModel(args.modelId, args.overrides ?? []);
  const input = Math.max(0, Math.trunc(args.inputTokens));
  const output = Math.max(0, Math.trunc(args.outputTokens));
  return (
    Math.ceil((input * price.inputPerMillion) / 1_000_000) +
    Math.ceil((output * price.outputPerMillion) / 1_000_000)
  );
}

export const MICRO_CENTS_PER_USD = 100_000;

export function usdToMicroCents(usdAmount: number): number {
  return Math.round(usdAmount * MICRO_CENTS_PER_USD);
}

export function microCentsToUsd(microCents: number): number {
  return microCents / MICRO_CENTS_PER_USD;
}

export function formatMicroCentsUsd(microCents: number): string {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(microCentsToUsd(microCents));
}
