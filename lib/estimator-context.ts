/**
 * Tenant-aware estimator prompt composition (plan table-stakes #6).
 *
 * Runs inside the tenant scope (entered by withAppTenant at request time) and
 * builds the system prompt from the tenant's own identity + rates:
 *  1. TenantConfig → EstimatorProfile (company, market), or, when a tenant
 *     has no config yet (signup provisions Tenant+Membership but not config),
 *     fall back to the Tenant's name + the default market.
 *  2. The tenant's default RateCard → an override block appended to the prompt
 *     so generation prices on THEIR numbers, not the DFW baseline.
 *
 * The ~11k-token rate corpus (lib/estimator-prompt.ts) is unchanged; only
 * identity/market/rates are per-tenant. Query-time RAG context is still added
 * by the route, as before.
 */
import { prisma } from "./prisma";
import { requireTenant } from "./tenant-context";
import {
  buildEstimatorSystemPrompt,
  DEFAULT_ESTIMATOR_PROFILE,
} from "./estimator-prompt";
import type { EstimatorProfile } from "./estimator-prompt";
import { assertEstimatorRateSourceChoice } from "./estimator-rate-source-choice";
import { estimatorProfileFromTenantConfig } from "./tenant-config";
import {
  getDefaultRateCard,
  buildRateCardPromptContext,
  estimatorRateSourcesFrom,
  type EstimatorRateSources,
} from "./rate-cards";
import { countPricedRates, type PricedRateCounts } from "./rate-catalog-status";

type DefaultRateCardSnapshot = Awaited<ReturnType<typeof getDefaultRateCard>>;

/** One immutable-in-memory view authorizes and renders one prompt. */
export interface TenantEstimatorPromptSnapshot {
  tenantId: string;
  profile: Partial<EstimatorProfile>;
  /** Configured market only; the generic profile fallback is not consent. */
  homeMarket: string | null;
  defaultRateCard: DefaultRateCardSnapshot;
  pricedRates: PricedRateCounts;
}

/**
 * The block that stops the model claiming rates it was never handed.
 *
 * Two situations reach it and the opening sentence has to tell them apart,
 * because the model relays this to the client. Telling an owner who priced
 * their whole rate catalog that they "have not set a single rate" would be a
 * second false statement stacked on the first, and the closing instruction
 * would send them to the page they already filled in.
 *
 * Everything after the opening is shared on purpose: the sourceClass ban and
 * the client-facing warning are the same duty in both states, and splitting
 * them into two strings is how one of them drifts.
 */
function noTenantRatesBlock(sources: EstimatorRateSources): string {
  const nothingAnywhere = sources.workspaceRates === 0;

  const opening = nothingAnywhere
    ? "NO COMPANY RATES ON FILE. This workspace has not set a single rate " +
      "in its rate catalog or any rate card, so you have nothing of theirs " +
      "to price from."
    : "NO COMPANY RATES AVAILABLE TO THIS ESTIMATOR. This workspace has " +
      "priced rates " +
      (sources.catalogRates > 0 ? "in its rate catalog" : "elsewhere in the workspace") +
      ", but you price only from the workspace's rate card and that card " +
      "carries no priced rate, so you have nothing of theirs to price from.";

  // Where the owner has to put a rate for it to reach you. The rate catalog
  // is the answer only when they have not priced it already.
  const destination = nothingAnywhere ? "rate catalog" : "rate card";

  return (
    opening +
    " Do not imply otherwise. Every rate you use comes from the " +
    "baseline tables above, so set sourceClass to \"official_rate_reference\" " +
    "or \"estimator_assumption\" on every line and never to " +
    "\"tenant_rate_card\". Open the warnings array with a warning saying the " +
    "estimate is priced on market baselines rather than this company's rates, " +
    `and that the owner should set their rates in the ${destination} before ` +
    "sending it to a client."
  );
}

export async function readTenantEstimatorPromptSnapshot(): Promise<TenantEstimatorPromptSnapshot> {
  const { tenantId } = requireTenant();
  const [tenant, config, defaultRateCard, pricedRates] = await Promise.all([
    prisma.tenant.findUnique({ where: { id: tenantId } }),
    // TenantConfig is unique per tenant; scoped findFirst returns this tenant's.
    prisma.tenantConfig.findFirst(),
    getDefaultRateCard(),
    countPricedRates(),
  ]);

  const profile = config
    ? estimatorProfileFromTenantConfig(config)
    : {
        companyName: tenant?.name ?? DEFAULT_ESTIMATOR_PROFILE.companyName,
        homeMarket: DEFAULT_ESTIMATOR_PROFILE.homeMarket,
      };

  return {
    tenantId,
    profile,
    homeMarket: config?.homeMarket.trim() || null,
    defaultRateCard,
    pricedRates,
  };
}

/**
 * Authorize and render the same captured inputs. A card or configuration
 * change after capture affects the next generation, never this prompt midway.
 */
export async function buildTenantEstimatorSystemPromptFromSnapshot(
  snapshot: TenantEstimatorPromptSnapshot,
): Promise<string> {
  const { tenantId, userId } = requireTenant();
  if (snapshot.tenantId !== tenantId) {
    throw new Error("Estimator prompt snapshot belongs to another tenant.");
  }

  // Paid-beta producer generations must name their rate authority before the
  // prompt can be built. Userless tenant scopes are reserved for internal
  // maintenance and deterministic prompt tests; they are not an authenticated
  // producer generation path.
  if (userId) await assertEstimatorRateSourceChoice(snapshot);

  let prompt = buildEstimatorSystemPrompt(snapshot.profile);

  // buildRateCardPromptContext returns "" for a card whose rows all reach the
  // model as nothing (no priced rate, no policy carrying wording). Appending
  // it unconditionally on entries.length alone put two blank lines and a bare
  // card name into the prompt as though something had been said.
  if (snapshot.defaultRateCard && snapshot.defaultRateCard.entries.length > 0) {
    const block = buildRateCardPromptContext(
      snapshot.defaultRateCard.card,
      snapshot.defaultRateCard.entries,
    );
    if (block) prompt += "\n\n" + block;
  }

  // The disclaimer is decided by what THIS prompt was just given, not by what
  // the workspace owns.
  //
  // It used to be gated on countPricedRates().total, which sums the rate
  // catalog and every rate card. The prompt above reads one card. So an owner
  // who priced the rate catalog, or whose priced entries sit on a non-default
  // card, silenced this block while the model held none of their numbers: no
  // rates, and nothing telling it to say so. estimatorRateSourcesFrom answers
  // from the card that was actually rendered, so the two cannot disagree.
  //
  // After the producer records baseline consent, the estimate still has to say
  // out loud that it is priced on baselines. Consent identifies the source; it
  // does not turn a starting point into the company's rate card.
  const sources = estimatorRateSourcesFrom(
    snapshot.defaultRateCard,
    snapshot.pricedRates,
  );
  if (sources.pricesOnBaselines) {
    prompt += "\n\n" + noTenantRatesBlock(sources);
  }

  return prompt;
}

export async function buildTenantEstimatorSystemPrompt(): Promise<string> {
  const snapshot = await readTenantEstimatorPromptSnapshot();
  return buildTenantEstimatorSystemPromptFromSnapshot(snapshot);
}
