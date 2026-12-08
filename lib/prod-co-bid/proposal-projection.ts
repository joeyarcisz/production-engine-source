import { createHash } from "node:crypto";
import { z } from "zod";

export const PROPOSAL_PROJECTION_VERSION = "prod-co-bid.proposal.v1" as const;

const text = (max: number) => z.string().trim().min(1).max(max);
const integer = z.number().int().safe();

const PROPOSAL_RATE_TYPES = [
  "DAY",
  "HOUR",
  "FLAT",
  "PER_MILE",
  "PERCENT_OF_TOTAL",
  "PERCENT_OF_BTL",
  "PERCENT_OF_PAYROLL",
  "PER_PERSON",
  "PER_OCCURRENCE",
  "WEEKLY",
] as const;

const PERCENT_RATE_TYPES = new Set<string>([
  "PERCENT_OF_TOTAL",
  "PERCENT_OF_BTL",
  "PERCENT_OF_PAYROLL",
]);

const riskSchema = z.object({
  text: text(500),
  severity: z.enum(["low", "medium", "high"]),
  mitigation: text(500).nullable(),
}).strict();

const deliverableSchema = z.object({
  platform: text(80),
  aspect: text(80),
  runtime: text(80),
  language: text(80),
  versions: integer.min(1).max(100),
  legalCopy: text(300).nullable(),
}).strict();

const lineSchema = z.object({
  id: text(200),
  sortOrder: integer.min(0),
  label: text(500),
  quantity: z.number().finite().positive(),
  days: integer.min(1),
  rateType: z.enum(PROPOSAL_RATE_TYPES),
  // Native source value: dollars for ordinary rates, cents for mileage, and a
  // whole percentage for percentage rates. It is sealed so the public display
  // retains the rate meaning that produced lineTotalCents.
  rateValue: z.number().finite().nonnegative(),
  unitCents: integer.min(0).nullable(),
  lineTotalCents: integer.min(0),
}).strict().superRefine((value, context) => {
  if (PERCENT_RATE_TYPES.has(value.rateType)) {
    if (value.unitCents !== null || !Number.isInteger(value.rateValue) || value.rateValue > 100) {
      context.addIssue({ code: "custom", message: "Percentage lines must preserve a whole percentage without a unit-cents value." });
    }
    return;
  }
  if (value.unitCents === null) {
    context.addIssue({ code: "custom", message: "Non-percentage lines must preserve unit cents." });
    return;
  }
  const computedDollars = value.rateType === "PER_MILE"
    ? Math.round((value.rateValue / 100) * value.quantity * value.days)
    : Math.round(value.rateValue * value.quantity * value.days);
  const computedTotal = computedDollars * 100;
  if (!Number.isSafeInteger(computedTotal) || computedTotal !== value.lineTotalCents) {
    context.addIssue({
      code: "custom",
      message: "Line rate, quantity, and days must equal lineTotalCents.",
    });
  }
});

const reviewedScopeSchema = z.object({
  summary: text(2_400),
  market: text(160).nullable(),
  projectType: text(160).nullable(),
  shootDays: integer.min(1).max(365),
  confidence: z.enum(["low", "medium", "high"]),
  assumptions: z.array(text(500)).min(1).max(20),
  exclusions: z.array(text(500)).min(1).max(20),
  risks: z.array(riskSchema).max(15),
  deliverables: z.array(deliverableSchema).min(1).max(30),
}).strict();

export const proposalSharedSnapshotSchema = z.object({
  senderName: text(300),
  projectTitle: text(500),
  clientName: text(300).nullable().optional(),
  revisionNumber: integer.min(1),
  issuedAt: z.string().datetime(),
  expiresAt: z.string().datetime(),
  termsText: text(8_000),
}).strict();

export const proposalOptionSnapshotSchema = z.object({
  position: integer.min(1).max(3),
  label: z.enum(["A", "B", "C"]),
  recommendationPosture: text(300),
  title: text(500),
  estimateNumber: text(300),
  viewMode: text(100),
  clientNotes: z.string().trim().max(8_000).nullable(),
  reviewedScope: reviewedScopeSchema,
  lineItems: z.array(lineSchema).min(1),
  totalCents: integer.min(0),
  currency: z.literal("USD"),
}).strict().superRefine((value, context) => {
  const sum = value.lineItems.reduce((total, line) => total + line.lineTotalCents, 0);
  if (!Number.isSafeInteger(sum) || sum !== value.totalCents) {
    context.addIssue({ code: "custom", message: "Line totals must equal totalCents." });
  }
});

export type ProposalSharedSnapshot = z.infer<typeof proposalSharedSnapshotSchema>;
export type ProposalOptionSnapshot = z.infer<typeof proposalOptionSnapshotSchema>;

export function canonicalProposalJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalProposalJson).join(",")}]`;
  if (value && typeof value === "object") {
    return `{${Object.entries(value as Record<string, unknown>)
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([key, child]) => `${JSON.stringify(key)}:${canonicalProposalJson(child)}`)
      .join(",")}}`;
  }
  const encoded = JSON.stringify(value);
  if (encoded === undefined) throw new TypeError("Proposal JSON cannot encode undefined.");
  return encoded;
}

function sha256(value: string): string {
  return createHash("sha256").update(value, "utf8").digest("hex");
}

export function hashProposalOption(value: Record<string, unknown>): string {
  const parsed = proposalOptionSnapshotSchema.parse(value);
  return sha256(canonicalProposalJson(parsed));
}

export function hashProposalContent(input: {
  shared: Record<string, unknown>;
  options: readonly Record<string, unknown>[];
}): string {
  const shared = proposalSharedSnapshotSchema.parse(input.shared);
  const options = input.options.map((option) => proposalOptionSnapshotSchema.parse(option));
  return sha256(canonicalProposalJson({ projectionVersion: PROPOSAL_PROJECTION_VERSION, shared, options }));
}

export function dollarsToProposalCents(value: number): number {
  if (!Number.isFinite(value) || value < 0 || value > Number.MAX_SAFE_INTEGER / 100) {
    throw new TypeError("Proposal amount must be a safe non-negative dollar value.");
  }
  const cents = value * 100;
  if (!Number.isSafeInteger(cents)) throw new TypeError("Proposal amount must have whole cents.");
  return cents;
}

export type ProposalProjection = {
  shared: ProposalSharedSnapshot;
  options: ProposalOptionSnapshot[];
  contentHash: string;
};

export function verifyStoredProposalProjection(input: {
  projectionVersion: unknown;
  sharedSnapshotJson: unknown;
  options: readonly { snapshotJson: unknown; optionHash: unknown }[];
  contentHash: unknown;
}): { kind: "ready"; projection: ProposalProjection } | { kind: "invalid" } {
  try {
    if (input.projectionVersion !== PROPOSAL_PROJECTION_VERSION || typeof input.sharedSnapshotJson !== "string" || typeof input.contentHash !== "string") return { kind: "invalid" };
    const shared = proposalSharedSnapshotSchema.parse(JSON.parse(input.sharedSnapshotJson));
    const options = input.options.map((row) => {
      if (typeof row.snapshotJson !== "string" || typeof row.optionHash !== "string") throw new TypeError("Stored option is invalid.");
      const option = proposalOptionSnapshotSchema.parse(JSON.parse(row.snapshotJson));
      if (hashProposalOption(option) !== row.optionHash) throw new TypeError("Stored option hash mismatch.");
      return option;
    });
    const labels = options.map(({ label }) => label).join("");
    if (!/^(A|AB|ABC)$/.test(labels)) return { kind: "invalid" };
    const contentHash = hashProposalContent({ shared, options });
    if (contentHash !== input.contentHash) return { kind: "invalid" };
    return { kind: "ready", projection: { shared, options, contentHash } };
  } catch {
    return { kind: "invalid" };
  }
}
