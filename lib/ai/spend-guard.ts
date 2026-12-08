/**
 * The database half of the AI spend ceiling. Pure decision logic lives in
 * lib/ai/spend-policy.ts; this file reads the counters and writes the ledgers.
 *
 * Two ledgers, on purpose:
 *   - AiSpendEntry  [SCOPED]   per-workspace detail. Auto-stamped and
 *                              auto-filtered by the tenant extension, so a
 *                              workspace can only ever read its own spend.
 *   - AiSpendLedger [PLATFORM] every call's bucket and cost, and the counter
 *                              for the platform budget. Carries NO tenant
 *                              identifier at all, which is what lets it be read
 *                              on the scoped client with no tenant scope, and
 *                              without reaching for the unscoped client. The
 *                              budget needs one number, not a list of who
 *                              spent it, so it never has to see across tenants.
 *
 * Credits: a workspace spending prepaid credits has each call's worst case
 * taken from its balance before the call runs (reserveAiSpend) and settled to
 * the real cost after (recordAiSpend). lib/ai/credits.ts holds the balance.
 *
 * FAILURE POSTURE: closed, for everyone. If the counters or the workspace row
 * cannot be read, the call is refused. A paid workspace loses AI for the length
 * of a database outage; that is the price of never running a call nothing is
 * known to pay for. The rest of the product keeps working either way.
 *
 * A call with no workspace is refused unless it runs inside the platform
 * operator scope (lib/platform-ai-scope.ts), and then only inside
 * PE_PLATFORM_AI_USD_CAP.
 */
import { prisma } from "@/lib/prisma";
import { getTenant } from "@/lib/tenant-context";
import { getPlatformAiScope } from "@/lib/platform-ai-scope";
import { isWritable } from "@/lib/billing/enforcement";
import { logError } from "@/lib/logger";
import {
  disputeHoldsAi,
  ensureYearlyCreditsCurrent,
  expireIncludedCredits,
  microCentsToCredits,
  reserveCredits,
  returnCredits,
  settleCredits,
} from "./credits";
import {
  callCostMicroCents,
  parsePriceOverrides,
  priceForModel,
  type ModelPrice,
} from "./model-pricing";
import {
  AiSpendLimitError,
  SPEND_WINDOW_MS,
  decideNoWorkspaceSpend,
  decideSpend,
  parseCompBudgets,
  resolvePlatformBudget,
  type SpendBucket,
  type SpendDecision,
} from "./spend-policy";

export { AiSpendLimitError } from "./spend-policy";

function overrides(): ReadonlyArray<readonly [string, ModelPrice]> {
  return parsePriceOverrides(process.env.PE_AI_PRICE_OVERRIDES);
}

export interface AiSpendState {
  /** Null when there is no tenant scope. */
  tenantId: string | null;
  bucket: SpendBucket;
  decision: SpendDecision;
  /** The comp or platform budget, in micro-cents. 0 when there is none. */
  budgetMicroCents: number;
  /** Micro-cents already drawn from that budget inside the window. */
  spentMicroCents: number;
  /** The workspace's prepaid credit balance. 0 with no workspace. */
  creditMicroCents: number;
}

/** Resolve the current caller's spend state. */
export async function readAiSpendState(): Promise<AiSpendState> {
  const now = new Date();
  const since = new Date(now.getTime() - SPEND_WINDOW_MS);
  const ctx = getTenant();

  if (!ctx?.tenantId) {
    const platformScope = getPlatformAiScope() !== null;
    const budgetMicroCents = platformScope ? resolvePlatformBudget(process.env) : 0;
    // The platform ledger carries no tenant, so it is readable with no scope.
    const spentMicroCents =
      budgetMicroCents > 0
        ? ((
            await prisma.aiSpendLedger.aggregate({
              where: { bucket: "PLATFORM", createdAt: { gte: since } },
              _sum: { costMicroCents: true },
            })
          )._sum.costMicroCents ?? 0)
        : 0;
    const decision = decideNoWorkspaceSpend({
      platformScope,
      budgetMicroCents,
      spentMicroCents,
    });
    return {
      tenantId: null,
      bucket: decision.bucket,
      decision,
      budgetMicroCents,
      spentMicroCents,
      creditMicroCents: 0,
    };
  }

  // Tenant is a ROOT model: readable on the scoped client.
  const tenant = await prisma.tenant.findUnique({
    where: { id: ctx.tenantId },
    select: {
      slug: true,
      status: true,
      stripeSubscriptionId: true,
      subscriptionTrialEnd: true,
      aiCreditMicroCents: true,
    },
  });

  if (!tenant) {
    throw new AiSpendLimitError({
      allowed: false,
      bucket: "COMP",
      reason: "workspace_not_writable",
      message: "This workspace no longer exists.",
    });
  }

  const billing = {
    status: tenant.status,
    hasSubscription: Boolean(tenant.stripeSubscriptionId),
    // Set while a plan chosen during the trial is still in that trial: the
    // workspace is ACTIVE but unpaid. Only the refusal's wording reads it.
    subscriptionTrialEnd: tenant.subscriptionTrialEnd,
  };
  // A disputed payment stops the workspace's AI until the dispute is won.
  if (await disputeHoldsAi(ctx.tenantId)) {
    return {
      tenantId: ctx.tenantId,
      bucket: "CREDITS",
      decision: {
        allowed: false,
        bucket: "CREDITS",
        reason: "payment_disputed",
        message:
          "AI generation is paused because a payment for this workspace was disputed. " +
          "Everything else in your workspace keeps working.",
      },
      budgetMicroCents: 0,
      spentMicroCents: 0,
      creditMicroCents: tenant.aiCreditMicroCents,
    };
  }
  // A yearly plan's monthly credits are paid out here, as they come due.
  const yearlyGranted = await ensureYearlyCreditsCurrent(
    { id: ctx.tenantId, status: tenant.status, stripeSubscriptionId: tenant.stripeSubscriptionId },
    now,
  );
  // Included credits past their month expire before the balance is read. A
  // failure here only leaves them spendable a little longer.
  const expired = await expireIncludedCredits(ctx.tenantId, now).catch((error: unknown) => {
    logError({ route: "lib/ai/spend-guard.readAiSpendState (EXPIRY)", tenantId: ctx.tenantId }, error);
    return 0;
  });
  const creditMicroCents = tenant.aiCreditMicroCents + yearlyGranted - expired;
  const budgetMicroCents =
    parseCompBudgets(process.env.PE_AI_COMP_BUDGETS).get(tenant.slug) ?? 0;
  // Only a workspace with a comp budget needs its spend read. The scoped
  // ledger is auto-filtered to this workspace by the tenant extension.
  const spentMicroCents =
    budgetMicroCents > 0
      ? ((
          await prisma.aiSpendEntry.aggregate({
            where: { createdAt: { gte: since } },
            _sum: { costMicroCents: true },
          })
        )._sum.costMicroCents ?? 0)
      : 0;

  const decision = decideSpend({
    ...billing,
    // The context flag is authoritative when the seam stamped one; legacy
    // seams leave it undefined, so fall back to the status predicate.
    writable: ctx.writable ?? isWritable(tenant.status),
    compBudgetMicroCents: budgetMicroCents,
    compSpentMicroCents: spentMicroCents,
    creditMicroCents,
    now,
  });

  return {
    tenantId: ctx.tenantId,
    bucket: decision.bucket,
    decision,
    budgetMicroCents,
    spentMicroCents,
    creditMicroCents,
  };
}

/**
 * The gate. Throws AiSpendLimitError (402) when the caller may not spend.
 *
 * Call it at the top of an AI route to give the customer a clean, honest
 * message. The provider middleware (lib/ai/provider.ts) calls it again at the
 * model-call boundary, which is the enforcement that actually counts: a route
 * that forgets this check is still gated.
 */
export async function assertAiSpendAllowed(): Promise<AiSpendState> {
  let state: AiSpendState;
  try {
    state = await readAiSpendState();
  } catch (error) {
    if (error instanceof AiSpendLimitError) throw error;
    // The workspace or its counters are unreadable. Fail closed for everyone.
    logError({ route: "lib/ai/spend-guard.readAiSpendState" }, error);
    throw new AiSpendLimitError({
      allowed: false,
      bucket: getTenant()?.tenantId ? "COMP" : "ANONYMOUS",
      reason: "counters_unavailable",
      message:
        "AI generation is briefly unavailable. Everything else in your " +
        "workspace keeps working; try again in a few minutes.",
    });
  }
  if (!state.decision.allowed) throw new AiSpendLimitError(state.decision);
  return state;
}

/**
 * Take a call's worst-case cost from the credit balance before it runs.
 * Returns the micro-cents taken, which the caller passes back to
 * recordAiSpend (or releaseAiReservation when the call never ran). Takes
 * nothing outside the CREDITS bucket. Throws AiSpendLimitError (402) when the
 * balance cannot cover the worst case, so the call never starts.
 */
export async function reserveAiSpend(
  state: AiSpendState,
  maxCostMicroCents: number,
): Promise<number> {
  if (state.bucket !== "CREDITS" || !state.tenantId) return 0;
  // Even a call priced at nothing holds a micro-cent, so a zero balance
  // can never start one.
  const amount = Math.max(1, Math.ceil(maxCostMicroCents));
  let reserved: boolean;
  try {
    reserved = await reserveCredits(state.tenantId, amount);
  } catch (error) {
    logError({ route: "lib/ai/spend-guard.reserveAiSpend" }, error);
    throw new AiSpendLimitError({
      allowed: false,
      bucket: "CREDITS",
      reason: "counters_unavailable",
      message:
        "AI generation is briefly unavailable. Everything else in your " +
        "workspace keeps working; try again in a few minutes.",
    });
  }
  if (!reserved) {
    throw new AiSpendLimitError({
      allowed: false,
      bucket: "CREDITS",
      reason: "insufficient_credits",
      message:
        `This request can use up to ${microCentsToCredits(amount).toFixed(2)} AI credits, ` +
        `and this workspace has ${microCentsToCredits(state.creditMicroCents).toFixed(2)} left. ` +
        "Everything else keeps working.",
    });
  }
  return amount;
}

/** Give back a reservation whose call never ran or failed. Never throws. */
export async function releaseAiReservation(
  state: Pick<AiSpendState, "tenantId">,
  reservedMicroCents: number,
): Promise<void> {
  if (!state.tenantId || reservedMicroCents <= 0) return;
  try {
    await returnCredits(state.tenantId, reservedMicroCents);
  } catch (error) {
    logError({ route: "lib/ai/spend-guard.releaseAiReservation" }, error);
  }
}

/**
 * The most one call can cost at the priciest rate in the table, given the
 * model's own output ceiling. This is the documented overshoot bound: a
 * workspace sitting one micro-cent under its cap can exceed it by at most this
 * much before the next call is refused.
 */
export function maxSingleCallOverrunMicroCents(args: {
  modelId: string;
  maxInputTokens?: number;
  maxOutputTokens?: number;
}): number {
  const price = priceForModel(args.modelId, overrides());
  return (
    Math.ceil(((args.maxInputTokens ?? 200_000) * price.inputPerMillion) / 1_000_000) +
    Math.ceil(((args.maxOutputTokens ?? 64_000) * price.outputPerMillion) / 1_000_000)
  );
}

export interface RecordedUsage {
  kind: "language" | "embedding";
  modelId: string;
  inputTokens: number;
  outputTokens: number;
  /**
   * The cost to bill when the provider reported no usable token counts: the
   * call's worst case. Overrides the price computed from the token counts.
   */
  costMicroCents?: number;
}

/**
 * Write one metered call to both ledgers and, for a CREDITS call, settle the
 * balance against what was reserved for it. Never throws: the model call has
 * already happened and its response is on the wire, so a ledger failure must
 * be logged loudly rather than turned into a customer-facing error. A logged
 * failure here means real spend went uncounted: it is a monitorable event,
 * not a silent one.
 */
export async function recordAiSpend(
  bucket: SpendBucket,
  usage: RecordedUsage,
  reservedMicroCents = 0,
): Promise<number> {
  const costMicroCents =
    usage.costMicroCents ??
    callCostMicroCents({
      modelId: usage.modelId,
      inputTokens: usage.inputTokens,
      outputTokens: usage.outputTokens,
      overrides: overrides(),
    });

  try {
    const ctx = getTenant();
    const writes: Array<Promise<unknown>> = [
      prisma.aiSpendLedger.create({
        data: { bucket, modelId: usage.modelId, costMicroCents },
      }),
    ];
    // The scoped ledger only exists for a real workspace, and only when the
    // context permits writes (a read-only workspace never gets this far).
    if (ctx?.tenantId && ctx.writable !== false) {
      writes.push(
        prisma.aiSpendEntry.create({
          data: {
            // Passed for the type, but the scoping extension re-stamps it from
            // the ambient context and that value is the authority (same
            // pattern as lib/onboarding.ts). A row cannot land in another
            // workspace even if this argument were wrong.
            tenantId: ctx.tenantId,
            kind: usage.kind,
            modelId: usage.modelId,
            inputTokens: usage.inputTokens,
            outputTokens: usage.outputTokens,
            costMicroCents,
          },
        }),
      );
    }
    await Promise.all(writes);
  } catch (error) {
    logError(
      { route: "lib/ai/spend-guard.recordAiSpend (SPEND WENT UNCOUNTED)" },
      error,
    );
  }

  const tenantId = getTenant()?.tenantId;
  if (bucket === "CREDITS" && tenantId) {
    try {
      await settleCredits({
        tenantId,
        reservedMicroCents,
        costMicroCents,
        modelId: usage.modelId,
      });
    } catch (error) {
      logError(
        { route: "lib/ai/spend-guard.recordAiSpend (CREDITS NOT SETTLED)", tenantId },
        error,
      );
    }
  }

  return costMicroCents;
}
