/**
 * Per-tenant rate cards (plan table-stakes #6), the mechanism that replaces
 * DFW-anchored generation with the tenant's own numbers. Entries are integer
 * cents; buildRateCardPromptContext renders them into a prompt block the
 * estimator route injects alongside the KB context.
 *
 * A rate card is NOT the rate catalog. CatalogItem (/app/estimates/catalog)
 * holds the priced line items a producer drops onto an estimate by hand, with
 * a markup and a bill rate. RateCardEntry holds what the AI estimator reads
 * BEFORE it writes anything: role rates whose notes may carry a range, and
 * binding policy rules that carry no price at all. The two tables are read by
 * different code and neither one backfills the other.
 *
 * Until now the card was writable only by scripts/seed-owner-rate-card.ts, so
 * a paying customer could not see or change the numbers their estimates were
 * built from. /app/estimates/rate-card and /api/rate-cards are the tenant-
 * facing write path, and the CRUD helpers below are its domain layer.
 *
 * TWO KINDS OF ROW, AND WHY THE DIFFERENCE IS ENFORCED HERE
 *
 * A priced rate carries a positive amount. A POLICY row carries rateCents 0
 * and exists to render a rule. Storing them in one table means a row can be
 * saved in a shape that lies: a POLICY at $750 would be counted as a price by
 * countPricedRates, and a CREW row at $0 renders "$0.00/day" into the prompt
 * as though the company works for free. normalizeRateCardEntry refuses both,
 * so every stored row is one thing or the other by construction rather than
 * by a filter somebody downstream has to remember.
 */
import { prisma } from "./prisma";
import { requireTenant } from "./tenant-context";
import { assertCents, formatCents } from "./money";
import { DEFAULT_ESTIMATOR_PROFILE } from "./estimator-prompt";
import { countPricedRates, type PricedRateCounts } from "./rate-catalog-status";

export interface RateCardEntryInput {
  category: string;
  role: string;
  unit: string;
  rateCents: number;
  notes?: string;
}

/**
 * Entries in this category are BINDING RATE POLICIES, not priced roles: the
 * rateCents value is ignored and the notes text is rendered as a rule the
 * estimator must follow (e.g. markup doctrine, gear-source rules, refusal
 * boundaries).
 */
export const RATE_POLICY_CATEGORY = "POLICY";

/** The unit stored on a policy row. It has no rate, so it has no per-unit. */
export const RATE_POLICY_UNIT = "policy";

/** True for a row that renders as a rule rather than as a price. */
export function isPolicyEntry(entry: { category: string }): boolean {
  return entry.category === RATE_POLICY_CATEGORY;
}

/**
 * True for a row that reaches the estimator as a price.
 *
 * The `rateCents > 0` half is not defensive noise. Rows predating the write
 * path, and rows written by a script, can hold a non-policy category at zero.
 * Such a row is a placeholder, and rendering it would put "$0.00/day" in front
 * of the model as this company's rate for the role.
 */
export function isPricedEntry(entry: {
  category: string;
  rateCents: number;
}): boolean {
  return !isPolicyEntry(entry) && entry.rateCents > 0;
}

/**
 * One split, used by the prompt builder, the API and the page, so the three
 * can never disagree about what a row is. `unpriced` is the leftover: a
 * non-policy row at zero, which reaches the estimator as nothing at all and is
 * shown in the UI as the dead weight it is.
 */
export function splitRateCardEntries<
  T extends { category: string; rateCents: number; notes?: string | null },
>(entries: ReadonlyArray<T>): { rates: T[]; policies: T[]; unpriced: T[] } {
  const rates: T[] = [];
  const policies: T[] = [];
  const unpriced: T[] = [];
  for (const entry of entries) {
    if (isPolicyEntry(entry)) {
      // A policy with an empty note renders nothing, so it is not a rule
      // either. It sorts with the other rows the estimator ignores.
      if (entry.notes?.trim()) policies.push(entry);
      else unpriced.push(entry);
    } else if (entry.rateCents > 0) {
      rates.push(entry);
    } else {
      unpriced.push(entry);
    }
  }
  return { rates, policies, unpriced };
}

/**
 * The tenant's active rate card (prefers the one flagged isDefault, else the
 * most recently updated), with its entries. Null when the tenant has none:
 * generation then falls back to the prompt's baseline rates.
 */
export async function getDefaultRateCard(): Promise<{
  card: { id: string; name: string; market: string };
  entries: {
    id: string;
    category: string;
    role: string;
    unit: string;
    rateCents: number;
    notes: string | null;
  }[];
} | null> {
  requireTenant();
  const card = await prisma.rateCard.findFirst({
    orderBy: [{ isDefault: "desc" }, { updatedAt: "desc" }],
  });
  if (!card) return null;
  const entries = await prisma.rateCardEntry.findMany({
    where: { rateCardId: card.id },
    orderBy: [{ category: "asc" }, { role: "asc" }],
  });
  return {
    card: { id: card.id, name: card.name, market: card.market },
    entries: entries.map((e) => ({
      id: e.id,
      category: e.category,
      role: e.role,
      unit: e.unit,
      rateCents: e.rateCents,
      notes: e.notes,
    })),
  };
}

/**
 * What the estimator can actually price from. Every surface that speaks for
 * the estimator reads this, and nothing else.
 *
 * WHY THIS EXISTS. countPricedRates answers "has this workspace set a price
 * anywhere", summing CatalogItem (the rate catalog) and RateCardEntry across
 * EVERY card. The estimator prompt reads neither of those totals. It reads
 * getDefaultRateCard, which resolves to exactly ONE card, and renders only the
 * priced rows on that card. The two questions were being answered by one
 * count, and they disagree in states a customer reaches on the normal path:
 *
 *   - An owner prices the rate catalog, which is where the onboarding step
 *     "Verify the rate catalog" sends them, and never opens the rate card. The
 *     estimator got none of their numbers.
 *   - A card holds only POLICY rules while the catalog is priced. Same result.
 *   - Priced entries sit on a non-default card. Same result.
 *
 * In all three, /app/estimator printed "PRICED ON YOUR RATES", the onboarding
 * caveat went quiet, and the model was handed the baseline tables with nothing
 * telling it to say so. The number that reached the client was a market
 * baseline wearing the customer's name. The failure was silent because the
 * check and the prompt read different tables.
 *
 * countPricedRates is not wrong; it answers the setup question correctly and
 * still owns it. It just never answered this one.
 */
export interface EstimatorRateSources {
  /** Priced rows on the ONE card buildTenantEstimatorSystemPrompt renders. */
  rateCardRates: number;
  /** Priced rate-catalog rows. The estimator prompt cannot read these. */
  catalogRates: number;
  /** Priced rows the workspace holds anywhere (countPricedRates().total). */
  workspaceRates: number;
  /**
   * True when the prompt carries none of this workspace's own prices, so every
   * number in the estimate comes from the baseline tables. This is the only
   * fact the estimator's banner and its prompt disclaimer may be built from.
   */
  pricesOnBaselines: boolean;
}

/**
 * The pure half, so a caller that already read the card does not read it twice
 * and cannot answer from a different card than the one it rendered.
 */
export function estimatorRateSourcesFrom(
  card: {
    entries: ReadonlyArray<{
      category: string;
      rateCents: number;
      notes?: string | null;
    }>;
  } | null,
  priced: PricedRateCounts,
): EstimatorRateSources {
  // splitRateCardEntries is the same function buildRateCardPromptContext uses
  // to decide what becomes a priced line, so "what the model was given" and
  // "what we claim it was given" are computed by one rule.
  const rateCardRates = card ? splitRateCardEntries(card.entries).rates.length : 0;
  return {
    rateCardRates,
    catalogRates: priced.catalogItems,
    workspaceRates: priced.total,
    pricesOnBaselines: rateCardRates === 0,
  };
}

/** The same answer, for a caller holding neither read yet. */
export async function readEstimatorRateSources(): Promise<EstimatorRateSources> {
  const [card, priced] = await Promise.all([
    getDefaultRateCard(),
    countPricedRates(),
  ]);
  return estimatorRateSourcesFrom(card, priced);
}

export async function createRateCard(input: {
  name: string;
  market: string;
  isDefault?: boolean;
  entries: RateCardEntryInput[];
}) {
  const { tenantId } = requireTenant();

  return await prisma.$transaction(async (tx) => {
    const card = await tx.rateCard.create({
      data: {
        tenantId,
        name: input.name,
        market: input.market,
        isDefault: input.isDefault ?? false,
      },
    });
    const entries = [];
    for (const entry of input.entries) {
      entries.push(
        await tx.rateCardEntry.create({
          data: {
            tenantId,
            rateCardId: card.id,
            category: entry.category,
            role: entry.role,
            unit: entry.unit,
            rateCents: assertCents(entry.rateCents, `rate for ${entry.role}`),
            notes: entry.notes,
          },
        })
      );
    }
    return { card, entries };
  });
}

// ─── Tenant-facing writes (/api/rate-cards) ─────────────────────────────────

/** A rejected entry. The message is shown to the owner verbatim. */
export class RateCardEntryError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "RateCardEntryError";
  }
}

export interface RateCardEntryDraft {
  category: string;
  role: string;
  unit: string;
  rateCents: number;
  notes: string | null;
}

/**
 * Validate and square up one submitted row. Throws RateCardEntryError with a
 * message written for the person who typed it.
 *
 * The two shapes cannot blur into each other:
 *   - POLICY  → rateCents pinned to 0, unit pinned, note REQUIRED (the note is
 *     the entire payload; a policy with no text renders nothing).
 *   - a rate  → amount REQUIRED and strictly positive, unit required. There is
 *     no "save it blank for now": a zero would be stored as a price.
 */
export function normalizeRateCardEntry(draft: {
  category?: unknown;
  role?: unknown;
  unit?: unknown;
  rateCents?: unknown;
  notes?: unknown;
}): RateCardEntryDraft {
  const category = typeof draft.category === "string" ? draft.category.trim() : "";
  if (!category) throw new RateCardEntryError("Pick a category.");

  const role = typeof draft.role === "string" ? draft.role.trim() : "";
  if (!role) throw new RateCardEntryError("Name the role or rule.");

  const notesRaw = typeof draft.notes === "string" ? draft.notes.trim() : "";
  const notes = notesRaw === "" ? null : notesRaw;

  if (category === RATE_POLICY_CATEGORY) {
    if (!notes) {
      throw new RateCardEntryError(
        "A policy is its wording. Write the rule the estimator has to follow.",
      );
    }
    return { category, role, unit: RATE_POLICY_UNIT, rateCents: 0, notes };
  }

  const unit = typeof draft.unit === "string" ? draft.unit.trim() : "";
  if (!unit) throw new RateCardEntryError("Give the rate a unit, such as day or hour.");

  const rateCents = draft.rateCents;
  if (typeof rateCents !== "number" || !Number.isSafeInteger(rateCents)) {
    throw new RateCardEntryError("Enter an amount.");
  }
  if (rateCents <= 0) {
    throw new RateCardEntryError(
      "A rate needs a real amount. Save it as a policy instead if there is no number yet.",
    );
  }

  return { category, role, unit, rateCents, notes };
}

/**
 * The card every tenant-facing write lands on, created empty on first use.
 *
 * Creating it carries no money and invents no rate: it is the container the
 * first entry needs, named from the workspace's own config by the caller. The
 * row that costs a client money is the entry, and one of those exists only
 * after an owner typed an amount.
 */
export async function getOrCreateDefaultRateCard(fallback: {
  name: string;
  market: string;
}): Promise<{ id: string; name: string; market: string }> {
  const { tenantId } = requireTenant();
  const existing = await prisma.rateCard.findFirst({
    orderBy: [{ isDefault: "desc" }, { updatedAt: "desc" }],
  });
  if (existing) {
    return { id: existing.id, name: existing.name, market: existing.market };
  }
  const created = await prisma.rateCard.create({
    data: {
      tenantId,
      name: fallback.name,
      market: fallback.market,
      isDefault: true,
    },
  });
  return { id: created.id, name: created.name, market: created.market };
}

export async function createRateCardEntry(
  cardId: string,
  draft: RateCardEntryDraft,
) {
  const { tenantId } = requireTenant();
  return await prisma.rateCardEntry.create({
    data: {
      tenantId,
      rateCardId: cardId,
      category: draft.category,
      role: draft.role,
      unit: draft.unit,
      rateCents: assertCents(draft.rateCents, `rate for ${draft.role}`),
      notes: draft.notes,
    },
  });
}

/**
 * Update one entry. The id is a bare cuid on a [SCOPED] model, so the lookup
 * is findFirst under the tenant scope (npm run check:tenancy enforces it):
 * findUnique would resolve another workspace's row before the filter runs.
 */
export async function updateRateCardEntry(id: string, draft: RateCardEntryDraft) {
  const existing = await prisma.rateCardEntry.findFirst({ where: { id } });
  if (!existing) return null;
  return await prisma.rateCardEntry.update({
    where: { id: existing.id },
    data: {
      category: draft.category,
      role: draft.role,
      unit: draft.unit,
      rateCents: assertCents(draft.rateCents, `rate for ${draft.role}`),
      notes: draft.notes,
    },
  });
}

export async function deleteRateCardEntry(id: string): Promise<boolean> {
  const existing = await prisma.rateCardEntry.findFirst({ where: { id } });
  if (!existing) return false;
  await prisma.rateCardEntry.delete({ where: { id: existing.id } });
  return true;
}

/**
 * Rename the card or move its market. Market is not decoration: it prints
 * into the prompt block below and tells the model which city these numbers
 * belong to.
 */
export async function updateRateCardMeta(
  id: string,
  meta: { name: string; market: string },
) {
  const name = meta.name.trim();
  const market = meta.market.trim();
  if (!name) throw new RateCardEntryError("Give the rate card a name.");
  if (!market) throw new RateCardEntryError("Name the market these rates are for.");
  const existing = await prisma.rateCard.findFirst({ where: { id } });
  if (!existing) return null;
  return await prisma.rateCard.update({
    where: { id: existing.id },
    data: { name, market },
  });
}

/**
 * Prisma's unique-constraint code, raised by @@unique([tenantId, rateCardId,
 * role]). Two rows for the same role would put two prices for one job in front
 * of the model, so the collision is reported to the owner rather than swallowed.
 */
export function isDuplicateRoleError(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    (error as { code?: string }).code === "P2002"
  );
}

/**
 * The card a first entry lands on, named from the workspace's own config.
 * Naming it invents no money: an empty card holds no rates, and the estimator
 * keeps saying it is pricing on baselines until a priced row exists.
 */
export async function defaultCardIdentity(): Promise<{
  name: string;
  market: string;
}> {
  const { tenantId } = requireTenant();
  const [config, tenant] = await Promise.all([
    prisma.tenantConfig.findFirst(),
    prisma.tenant.findUnique({ where: { id: tenantId } }),
  ]);
  const company =
    config?.companyName ?? tenant?.name ?? DEFAULT_ESTIMATOR_PROFILE.companyName;
  return {
    name: `${company} rate card`,
    market: config?.homeMarket ?? DEFAULT_ESTIMATOR_PROFILE.homeMarket,
  };
}

/** One row as the UI sees it. `rate` is DOLLARS; the column is integer cents. */
export interface RateCardEntryPayload {
  id: string;
  category: string;
  role: string;
  unit: string;
  rate: number;
  notes: string | null;
  /** What this row actually does: price a line, bind a rule, or nothing. */
  kind: "rate" | "policy" | "ignored";
  /**
   * The exact line this row becomes in the estimator prompt, rendered by the
   * same functions that build the prompt. Empty for a row the estimator never
   * sees, which is the point: the blank IS the consequence.
   */
  promptLine: string;
}

export interface RateCardState {
  card: { id: string; name: string; market: string } | null;
  entries: RateCardEntryPayload[];
  /** The literal block the estimator is handed. "" when it is handed nothing. */
  promptPreview: string;
  counts: { rates: number; policies: number; ignored: number };
  /**
   * Priced rates across the WHOLE workspace (rate catalog included). A card can
   * be empty while the catalog is priced, and vice versa.
   *
   * This is NOT what the estimator prices on. The page uses it only to tell an
   * owner with an empty card whether they have rates somewhere else; the
   * baseline-vs-your-rates claim is `counts.rates`, this card's own priced
   * rows, which is the set the prompt is built from.
   */
  workspacePricedRates: number;
}

/**
 * Everything the rate card page needs to tell the truth, in one read.
 *
 * The prompt preview is produced by the SAME function the estimator calls, so
 * the page cannot drift into showing a friendlier version of what the model
 * actually receives.
 */
export async function readRateCardState(): Promise<RateCardState> {
  const card = await getDefaultRateCard();
  const priced = await countPricedRates();

  if (!card) {
    return {
      card: null,
      entries: [],
      promptPreview: "",
      counts: { rates: 0, policies: 0, ignored: 0 },
      workspacePricedRates: priced.total,
    };
  }

  const split = splitRateCardEntries(card.entries);
  const rateIds = new Set(split.rates.map((e) => e.id));
  const policyIds = new Set(split.policies.map((e) => e.id));

  return {
    card: card.card,
    entries: card.entries.map((e) => ({
      id: e.id,
      category: e.category,
      role: e.role,
      unit: e.unit,
      rate: e.rateCents / 100,
      notes: e.notes,
      kind: rateIds.has(e.id) ? "rate" : policyIds.has(e.id) ? "policy" : "ignored",
      promptLine: rateIds.has(e.id)
        ? renderRateLine(e)
        : policyIds.has(e.id)
          ? renderPolicyLine(e)
          : "",
    })),
    promptPreview: buildRateCardPromptContext(card.card, card.entries),
    counts: {
      rates: split.rates.length,
      policies: split.policies.length,
      ignored: split.unpriced.length,
    },
    workspacePricedRates: priced.total,
  };
}

// ─── Prompt rendering ───────────────────────────────────────────────────────

const MAX_PROMPT_ENTRIES = 200;

/** One priced row, exactly as the model reads it. */
export function renderRateLine(entry: {
  category: string;
  role: string;
  unit: string;
  rateCents: number;
  notes?: string | null;
}): string {
  const note = entry.notes?.trim() ? `; ${entry.notes.trim()}` : "";
  return `- ${entry.role} (${entry.category}): ${formatCents(entry.rateCents)}/${entry.unit}${note}`;
}

/** One policy row, exactly as the model reads it. */
export function renderPolicyLine(entry: {
  role: string;
  notes?: string | null;
}): string {
  return `- ${entry.role}: ${entry.notes?.trim() ?? ""}`;
}

function renderPolicyBlock(
  policies: ReadonlyArray<{ role: string; notes?: string | null }>,
): string {
  if (policies.length === 0) return "";
  return (
    `\n\nRATE POLICIES (BINDING: these override any conflicting baseline guidance):\n` +
    policies.map(renderPolicyLine).join("\n")
  );
}

/**
 * Renders a rate card into a prompt-injectable block. Tenant rates OVERRIDE
 * the baseline tables for matching roles; anything not listed falls back to
 * the baseline (with the MARKET NOTE disclaimer for non-DFW markets).
 * POLICY-category entries render as binding rules instead of priced lines.
 *
 * A CARD WITH NO PRICED RATE MAKES NO OVERRIDE CLAIM. The header used to be
 * unconditional, so a card holding only POLICY rules opened with "These rates
 * OVERRIDE the baseline rate tables ... set sourceClass to tenant_rate_card on
 * those lines" above an empty list. lib/estimator-context.ts then appended the
 * NO COMPANY RATES block, which forbids that exact sourceClass, and the model
 * was handed two contradictory instructions about a set of rates that did not
 * exist. The policies still bind in that state; nothing overrides.
 */
export function buildRateCardPromptContext(
  card: { name: string; market: string },
  entries: ReadonlyArray<{
    category: string;
    role: string;
    unit: string;
    rateCents: number;
    notes?: string | null;
  }>
): string {
  const { rates, policies } = splitRateCardEntries(entries);

  if (rates.length === 0) {
    if (policies.length === 0) return "";
    return (
      `TENANT RATE POLICIES: "${card.name}", market: ${card.market}\n` +
      `This workspace has set NO priced rate on this card, so nothing here ` +
      `overrides the baseline rate tables and no line may claim sourceClass ` +
      `"tenant_rate_card". The rules below still bind.` +
      renderPolicyBlock(policies)
    );
  }

  const shown = rates.slice(0, MAX_PROMPT_ENTRIES);
  const lines = shown.map(renderRateLine);
  const omitted =
    rates.length > shown.length ? `\n(+${rates.length - shown.length} more entries omitted)` : "";

  return (
    `TENANT RATE CARD: "${card.name}", market: ${card.market}\n` +
    `These rates OVERRIDE the baseline rate tables for matching roles; treat them ` +
    `as the primary rate source, say so in rateBasis, and set sourceClass to ` +
    `"tenant_rate_card" on those lines.\n` +
    `When an entry's note gives a range, use it across paths: Minimum prices near ` +
    `the floor, Right in the middle of the range, Premium near the ceiling.\n` +
    lines.join("\n") +
    omitted +
    renderPolicyBlock(policies)
  );
}
