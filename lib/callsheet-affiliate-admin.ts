import { z } from "zod";

if (typeof window !== "undefined") {
  throw new Error("CallSheet affiliate administration is server-only.");
}

const CONTRACT_VERSION = "callsheet-affiliate-admin.v2" as const;
const DEFAULT_TIMEOUT_MS = 8_000;
const MAX_RESPONSE_BYTES = 256 * 1_024;
const CALLSHEET_ORIGIN = "https://callsheet.production-engine.com";
export const CALLSHEET_PARTNER_EXPLAINER_URL = `${CALLSHEET_ORIGIN}/partners`;
const APPLE_APP_ID = "6790024107";
const TAX_CONFIRMATION = "I CONFIRM THE CURRENT STRIPE TAX RECORD WAS REVIEWED" as const;

const recordId = z.string().regex(/^[A-Za-z0-9_-]{1,128}$/u);
const safeCents = z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER);
const positiveCents = z.number().int().positive().max(Number.MAX_SAFE_INTEGER);
const isoDateTime = z.string().refine(
  (value) => Number.isFinite(Date.parse(value)),
  "Expected an ISO-8601 timestamp",
);

const httpsUrl = z.string().url().refine((value) => {
  try {
    const url = new URL(value);
    return url.protocol === "https:" && !url.username && !url.password && !url.port;
  } catch {
    return false;
  }
}, "Expected an HTTPS URL without credentials or a port");

const publicHttpsUrl = httpsUrl.refine((value) => isPublicHostname(new URL(value).hostname), "Expected a public HTTPS URL");

const callSheetShareUrl = httpsUrl.refine((value) => {
  const url = new URL(value);
  return url.origin === CALLSHEET_ORIGIN
    && /^\/partners\/[a-z0-9]+(?:-[a-z0-9]+)*$/u.test(url.pathname)
    && !url.search
    && !url.hash;
}, "Expected a creator-specific CallSheet share URL");

const appleRedemptionUrl = httpsUrl.refine((value) => {
  const url = new URL(value);
  const keys = [...url.searchParams.keys()];
  return url.origin === "https://apps.apple.com"
    && url.pathname === "/redeem"
    && url.searchParams.get("ctx") === "offercodes"
    && url.searchParams.get("id") === APPLE_APP_ID
    && url.searchParams.has("code")
    && keys.length === 3
    && keys.every((key) => ["ctx", "id", "code"].includes(key))
    && !url.hash;
}, "Expected an exact Apple offer-code redemption URL");

const oneTimeInviteUrl = httpsUrl.refine(
  (value) => exactCapabilityUrl(value, "invite"),
  "Expected a one-time CallSheet invitation URL",
);
const oneTimePortalUrl = httpsUrl.refine(
  (value) => exactCapabilityUrl(value, "portal"),
  "Expected a one-time CallSheet portal URL",
);

const contractVersion = z.literal(CONTRACT_VERSION);
const invitationStatus = z.enum(["PENDING", "REVIEW_REQUIRED", "ACTIVE", "REVOKED", "EXPIRED"]);
const invitationBlocker = z.enum(["INVITATIONS_INACTIVE", "CONFIGURATION_INCOMPLETE", "NO_SLOT_AVAILABLE"]);
const payoutBlocker = z.enum(["PAYOUTS_INACTIVE", "CONFIGURATION_INCOMPLETE"]);
const appleStatus = z.enum(["PENDING_VERIFICATION", "VERIFIED", "REVIEW_REQUIRED"]);
const appleBlocker = z.enum([
  "HISTORY_NOT_RECONCILED",
  "PAID_TRANSACTION_NOT_FOUND",
  "HISTORY_UNAVAILABLE",
  "HISTORY_CONTRADICTION",
]);
const stripeStatus = z.enum(["NOT_STARTED", "ACTION_REQUIRED", "VERIFYING", "READY", "RESTRICTED"]);
const stripeBlocker = z.enum([
  "SETUP_REQUIRED",
  "REQUIREMENTS_DUE",
  "VERIFICATION_PENDING",
  "CAPABILITY_RESTRICTED",
  "PROVIDER_UNAVAILABLE",
  "MODE_MISMATCH",
]);
const taxStatus = z.enum(["NOT_REVIEWED", "READY", "BLOCKED"]);
const transferStatus = z.enum([
  "APPROVED",
  "SUBMITTING",
  "TRANSFERRED_TO_STRIPE",
  "FUNDING_REQUIRED",
  "REVIEW_REQUIRED",
  "CANCELLED",
]);
const transferFailureCode = z.enum([
  "INSUFFICIENT_STRIPE_BALANCE",
  "STRIPE_RESULT_UNKNOWN",
  "STRIPE_REJECTED",
  "MODE_MISMATCH",
]);
const actionBlocker = z.enum([
  "INVITATIONS_INACTIVE",
  "PAYOUTS_INACTIVE",
  "INVITATION_NOT_ACTIVE",
  "APPLE_HISTORY_PENDING",
  "APPLE_REVIEW_REQUIRED",
  "STRIPE_SETUP_REQUIRED",
  "STRIPE_ACTION_REQUIRED",
  "STRIPE_VERIFYING",
  "STRIPE_RESTRICTED",
  "TAX_REVIEW_REQUIRED",
  "TAX_REVIEW_BLOCKED",
  "NO_MATURED_BALANCE",
  "MINIMUM_NOT_MET",
  "TRANSFER_RESERVED",
  "FUNDING_REQUIRED",
  "TRANSFER_REVIEW_REQUIRED",
]);

const earningsSchema = z.object({
  currency: z.literal("USD"),
  pendingVerificationCents: safeCents,
  earnedCents: safeCents,
  reversedCents: safeCents,
  pendingNet30Cents: safeCents,
  availableCents: safeCents,
  reservedCents: safeCents,
  transferredToStripeCents: safeCents,
  negativeCarryForwardCents: safeCents,
}).strict();

const appleSchema = z.object({
  status: appleStatus,
  blocker: appleBlocker.nullable(),
}).strict().superRefine((apple, context) => {
  const valid = apple.status === "PENDING_VERIFICATION"
    ? apple.blocker === "HISTORY_NOT_RECONCILED" || apple.blocker === "PAID_TRANSACTION_NOT_FOUND"
    : apple.status === "VERIFIED"
      ? apple.blocker === null || apple.blocker === "PAID_TRANSACTION_NOT_FOUND"
      : apple.blocker === "HISTORY_UNAVAILABLE" || apple.blocker === "HISTORY_CONTRADICTION";
  if (!valid) context.addIssue({ code: "custom", path: ["blocker"], message: "Apple status and blocker must agree" });
});

const stripeSchema = z.object({
  status: stripeStatus,
  blocker: stripeBlocker.nullable(),
}).strict().superRefine((stripe, context) => {
  const ordinary = {
    NOT_STARTED: "SETUP_REQUIRED",
    ACTION_REQUIRED: "REQUIREMENTS_DUE",
    VERIFYING: "VERIFICATION_PENDING",
    READY: null,
    RESTRICTED: "CAPABILITY_RESTRICTED",
  } as const;
  if (
    stripe.blocker !== ordinary[stripe.status]
    && stripe.blocker !== "PROVIDER_UNAVAILABLE"
    && !(stripe.status === "RESTRICTED" && stripe.blocker === "MODE_MISMATCH")
  ) {
    context.addIssue({ code: "custom", path: ["blocker"], message: "Stripe status and blocker must agree" });
  }
});

const taxReviewSchema = z.object({
  status: taxStatus,
  year: z.number().int().min(2026).max(9999).nullable(),
  reviewedAt: isoDateTime.nullable(),
}).strict().superRefine((review, context) => {
  const reviewed = review.status !== "NOT_REVIEWED";
  if (reviewed !== Boolean(review.year) || reviewed !== Boolean(review.reviewedAt)) {
    context.addIssue({ code: "custom", message: "Tax-review status, year, and timestamp must agree" });
  }
});

const payoutPreviewSchema = z.object({
  id: recordId,
  amountCents: positiveCents,
  currency: z.literal("USD"),
  eligibleThrough: isoDateTime,
  expiresAt: isoDateTime,
}).strict().superRefine((preview, context) => {
  if (Date.parse(preview.expiresAt) <= Date.parse(preview.eligibleThrough)) {
    context.addIssue({ code: "custom", path: ["expiresAt"], message: "Payout preview must expire after its eligibility timestamp" });
  }
});

const transferSchema = z.object({
  id: recordId,
  amountCents: positiveCents,
  currency: z.literal("USD"),
  status: transferStatus,
  approvedAt: isoDateTime,
  transferredAt: isoDateTime.nullable(),
  failureCode: transferFailureCode.nullable(),
}).strict().superRefine((transfer, context) => {
  if ((transfer.status === "TRANSFERRED_TO_STRIPE") !== Boolean(transfer.transferredAt)) {
    context.addIssue({ code: "custom", path: ["transferredAt"], message: "Transferred state and timestamp must agree" });
  }
  if (transfer.status === "FUNDING_REQUIRED" && transfer.failureCode !== "INSUFFICIENT_STRIPE_BALANCE") {
    context.addIssue({ code: "custom", path: ["failureCode"], message: "Funding-required state needs its fixed failure code" });
  }
  if (
    ["APPROVED", "SUBMITTING", "TRANSFERRED_TO_STRIPE", "CANCELLED"].includes(transfer.status)
    && transfer.failureCode !== null
  ) {
    context.addIssue({ code: "custom", path: ["failureCode"], message: "This transfer state cannot carry a failure code" });
  }
  if (
    transfer.status === "REVIEW_REQUIRED"
    && !["STRIPE_RESULT_UNKNOWN", "STRIPE_REJECTED", "MODE_MISMATCH"].includes(transfer.failureCode ?? "")
  ) {
    context.addIssue({ code: "custom", path: ["failureCode"], message: "Review-required state needs a review failure code" });
  }
});

const creatorSchema = z.object({
  name: z.string().min(1).max(100),
  channelUrl: publicHttpsUrl,
  shareUrl: callSheetShareUrl,
  redemptionCode: z.string().regex(/^[A-Za-z0-9]{1,64}$/u),
  redemptionUrl: appleRedemptionUrl,
  bindings: z.object({
    appleSlot: z.literal(true),
    offerMapping: z.literal(true),
    portalAccess: z.literal(true),
  }).strict(),
  apple: appleSchema,
  earnings: earningsSchema,
  stripe: stripeSchema,
  taxReview: taxReviewSchema,
  payout: z.object({
    preview: payoutPreviewSchema.nullable(),
    latestTransfer: transferSchema.nullable(),
  }).strict(),
}).strict().superRefine((creator, context) => {
  if (new URL(creator.redemptionUrl).searchParams.get("code") !== creator.redemptionCode) {
    context.addIssue({ code: "custom", path: ["redemptionUrl"], message: "Apple redemption URL must match the creator code" });
  }
});

const invitationSchema = z.object({
  id: recordId,
  ownerLabel: z.string().min(1).max(120),
  status: invitationStatus,
  createdAt: isoDateTime,
  expiresAt: isoDateTime,
  revokedAt: isoDateTime.nullable(),
  acceptedAt: isoDateTime.nullable(),
  applicant: z.object({
    name: z.string().min(1).max(100),
    channelUrl: publicHttpsUrl,
  }).strict().nullable(),
  creator: creatorSchema.nullable(),
  actionBlockers: z.array(actionBlocker).max(16).refine(
    (items) => new Set(items).size === items.length,
    "Action blockers must be unique",
  ),
}).strict().superRefine((invitation, context) => {
  if ((invitation.status === "ACTIVE") !== Boolean(invitation.creator)) {
    context.addIssue({ code: "custom", path: ["creator"], message: "Only an active invitation may carry a creator statement" });
  }
  if (invitation.creator && invitation.applicant && (
    invitation.creator.name !== invitation.applicant.name
    || invitation.creator.channelUrl !== invitation.applicant.channelUrl
  )) {
    context.addIssue({ code: "custom", path: ["creator"], message: "Creator and applicant identity must agree" });
  }
});

const programSchema = z.object({
  contractVersion,
  activation: z.object({
    invitationsActive: z.boolean(),
    payoutsActive: z.boolean(),
    invitationBlockerCode: invitationBlocker.nullable(),
    payoutBlockerCode: payoutBlocker.nullable(),
  }).strict(),
  slots: z.object({
    available: safeCents,
    reserved: safeCents,
    assigned: safeCents,
    disabled: safeCents,
    limit: z.literal(10),
  }).strict(),
  invitations: z.array(invitationSchema),
}).strict().superRefine((program, context) => {
  const slotCount = program.slots.available + program.slots.reserved + program.slots.assigned + program.slots.disabled;
  if (slotCount > program.slots.limit) {
    context.addIssue({ code: "custom", path: ["slots"], message: "Apple offer-slot inventory exceeds the pilot cap" });
  }
  if (program.activation.invitationsActive && program.activation.invitationBlockerCode === "INVITATIONS_INACTIVE") {
    context.addIssue({ code: "custom", path: ["activation", "invitationBlockerCode"], message: "Invitation activation state is contradictory" });
  }
  if (program.activation.payoutsActive && program.activation.payoutBlockerCode !== null) {
    context.addIssue({ code: "custom", path: ["activation", "payoutBlockerCode"], message: "Payout activation state is contradictory" });
  }
});

const createdSchema = z.discriminatedUnion("kind", [
  z.object({ contractVersion, kind: z.literal("created"), invitation: invitationSchema, inviteUrl: oneTimeInviteUrl }).strict(),
  z.object({ contractVersion, kind: z.literal("already_created"), invitation: invitationSchema }).strict(),
]);
const reissuedSchema = z.discriminatedUnion("kind", [
  z.object({ contractVersion, kind: z.literal("reissued"), invitation: invitationSchema, inviteUrl: oneTimeInviteUrl }).strict(),
  z.object({ contractVersion, kind: z.literal("already_reissued"), invitation: invitationSchema }).strict(),
]);
const revokedSchema = z.object({
  contractVersion,
  kind: z.enum(["revoked", "already_revoked"]),
  invitation: invitationSchema,
}).strict();
const rotatedSchema = z.discriminatedUnion("kind", [
  z.object({ contractVersion, kind: z.literal("rotated"), invitation: invitationSchema, portalUrl: oneTimePortalUrl }).strict(),
  z.object({ contractVersion, kind: z.literal("already_rotated"), invitation: invitationSchema }).strict(),
]);
const refreshedSchema = z.object({
  contractVersion,
  kind: z.literal("refreshed"),
  invitation: invitationSchema,
}).strict();
const taxReviewResultSchema = z.object({
  contractVersion,
  kind: z.enum(["updated", "already_updated"]),
  invitation: invitationSchema,
}).strict();
const payoutPreviewResultSchema = z.object({
  contractVersion,
  kind: z.enum(["created", "already_created"]),
  invitation: invitationSchema,
  payoutPreview: payoutPreviewSchema,
}).strict();
const transferResultSchema = z.object({
  contractVersion,
  kind: z.enum(["submitted", "already_submitted", "retry_submitted", "already_retry_submitted"]),
  invitation: invitationSchema,
  transfer: transferSchema,
}).strict();

const upstreamErrorCode = z.enum([
  "INVITATIONS_INACTIVE",
  "PAYOUTS_INACTIVE",
  "CONFIGURATION_INCOMPLETE",
  "NO_SLOT_AVAILABLE",
  "INVITATION_UNAVAILABLE",
  "PORTAL_UNAVAILABLE",
  "INVITATION_ALREADY_USED",
  "ALREADY_ENROLLED",
  "TERMS_VERSION_MISMATCH",
  "VALIDATION_FAILED",
  "RATE_LIMITED",
  "UPSTREAM_UNAVAILABLE",
  "HISTORY_INCOMPLETE",
  "PAYOUT_NOT_AVAILABLE",
  "STRIPE_NOT_READY",
  "TAX_REVIEW_REQUIRED",
  "FUNDING_REQUIRED",
  "TRANSFER_REVIEW_REQUIRED",
  "INTERNAL_ERROR",
]);
const safeErrorSchema = z.object({
  contractVersion,
  error: z.object({ code: upstreamErrorCode, message: z.string().min(1).max(180) }).strict(),
}).strict();

export type CallSheetAffiliateProgram = z.infer<typeof programSchema>;
export type CallSheetAffiliateInvitation = z.infer<typeof invitationSchema>;
export type CallSheetAffiliateCreateResult = z.infer<typeof createdSchema>;
export type CallSheetAffiliateReissueResult = z.infer<typeof reissuedSchema>;
export type CallSheetAffiliateRevokeResult = z.infer<typeof revokedSchema>;
export type CallSheetAffiliatePortalRotationResult = z.infer<typeof rotatedSchema>;
export type CallSheetAffiliateStripeRefreshResult = z.infer<typeof refreshedSchema>;
export type CallSheetAffiliateTaxReviewResult = z.infer<typeof taxReviewResultSchema>;
export type CallSheetAffiliatePayoutPreviewResult = z.infer<typeof payoutPreviewResultSchema>;
export type CallSheetAffiliateTransferResult = z.infer<typeof transferResultSchema>;
export type CallSheetAffiliateTransfer = z.infer<typeof transferSchema>;

export class CallSheetAffiliateAdminError extends Error {
  readonly code: string;

  constructor(code: string) {
    super(code);
    this.code = code;
    this.name = "CallSheetAffiliateAdminError";
  }
}

type ClientOptions = {
  env?: Record<string, string | undefined>;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
};

export function createCallSheetAffiliateAdminClient({
  env = process.env,
  fetchImpl = globalThis.fetch,
  timeoutMs = DEFAULT_TIMEOUT_MS,
}: ClientOptions = {}) {
  const origin = parseOrigin(env.CALLSHEET_AFFILIATE_API_ORIGIN);
  const token = env.CALLSHEET_AFFILIATE_ADMIN_TOKEN?.trim();
  if (!token || token.length < 32 || token.length > 512) {
    throw new CallSheetAffiliateAdminError("CONFIGURATION_INCOMPLETE");
  }
  if (!Number.isFinite(timeoutMs) || timeoutMs < 50 || timeoutMs > 30_000) {
    throw new CallSheetAffiliateAdminError("CONFIGURATION_INCOMPLETE");
  }

  async function request<T>(
    path: string,
    schema: z.ZodType<T>,
    options: { method?: "GET" | "POST"; body?: Record<string, unknown>; idempotencyKey?: string } = {},
  ): Promise<T> {
    const method = options.method ?? "GET";
    const headers = new Headers({ Accept: "application/json", Authorization: `Bearer ${token}` });
    if (method === "POST") headers.set("Content-Type", "application/json");
    if (options.idempotencyKey) headers.set("Idempotency-Key", requireIdempotencyKey(options.idempotencyKey));
    let response: Response;
    try {
      response = await fetchImpl(new URL(path, origin), {
        method,
        headers,
        cache: "no-store",
        signal: AbortSignal.timeout(timeoutMs),
        ...(options.body ? { body: JSON.stringify(options.body) } : {}),
      });
    } catch {
      throw new CallSheetAffiliateAdminError("UPSTREAM_UNAVAILABLE");
    }
    const body = await readJsonBody(response);
    if (!response.ok) {
      const safe = safeErrorSchema.safeParse(body);
      throw new CallSheetAffiliateAdminError(safe.success ? safe.data.error.code : "UPSTREAM_UNAVAILABLE");
    }
    const parsed = schema.safeParse(body);
    if (!parsed.success) throw new CallSheetAffiliateAdminError("UPSTREAM_CONTRACT_INVALID");
    return parsed.data;
  }

  const emptyMutation = <T>(path: string, schema: z.ZodType<T>, idempotencyKey: string) => request(
    path,
    schema,
    { method: "POST", body: {}, idempotencyKey },
  );

  return {
    getProgram: () => request("/api/internal/affiliate-program", programSchema),
    createInvitation: ({ ownerLabel, idempotencyKey }: { ownerLabel: string; idempotencyKey: string }) => request(
      "/api/internal/affiliate-program/invitations",
      createdSchema,
      { method: "POST", body: { ownerLabel: requireOwnerLabel(ownerLabel) }, idempotencyKey },
    ),
    reissueInvitation: ({ invitationId, idempotencyKey }: { invitationId: string; idempotencyKey: string }) => emptyMutation(
      invitationPath(invitationId, "reissue"), reissuedSchema, idempotencyKey,
    ),
    revokeInvitation: ({ invitationId, idempotencyKey }: { invitationId: string; idempotencyKey: string }) => emptyMutation(
      invitationPath(invitationId, "revoke"), revokedSchema, idempotencyKey,
    ),
    rotatePortalAccess: ({ invitationId, idempotencyKey }: { invitationId: string; idempotencyKey: string }) => emptyMutation(
      invitationPath(invitationId, "portal-access/rotate"), rotatedSchema, idempotencyKey,
    ),
    refreshStripeReadiness: ({ invitationId, idempotencyKey }: { invitationId: string; idempotencyKey: string }) => emptyMutation(
      invitationPath(invitationId, "stripe-refresh"), refreshedSchema, idempotencyKey,
    ),
    updateTaxReview: ({ invitationId, idempotencyKey, taxYear, status, confirmation }: {
      invitationId: string;
      idempotencyKey: string;
      taxYear: number;
      status: "READY" | "BLOCKED";
      confirmation: typeof TAX_CONFIRMATION;
    }) => {
      if (confirmation !== TAX_CONFIRMATION || !Number.isInteger(taxYear) || taxYear < 2026 || taxYear > 9999) {
        throw new CallSheetAffiliateAdminError("VALIDATION_FAILED");
      }
      return request(invitationPath(invitationId, "tax-review"), taxReviewResultSchema, {
        method: "POST",
        body: { taxYear, status, confirmation },
        idempotencyKey,
      });
    },
    createPayoutPreview: ({ invitationId, idempotencyKey }: { invitationId: string; idempotencyKey: string }) => emptyMutation(
      invitationPath(invitationId, "payout-preview"), payoutPreviewResultSchema, idempotencyKey,
    ),
    submitTransfer: ({ invitationId, idempotencyKey, payoutPreviewId, expectedAmountCents, confirmation }: {
      invitationId: string;
      idempotencyKey: string;
      payoutPreviewId: string;
      expectedAmountCents: number;
      confirmation: string;
    }) => {
      const amount = requirePositiveCents(expectedAmountCents);
      if (confirmation !== transferConfirmation(amount)) throw new CallSheetAffiliateAdminError("VALIDATION_FAILED");
      return request(invitationPath(invitationId, "transfers"), transferResultSchema, {
        method: "POST",
        body: { action: "submit", payoutPreviewId: requireRecordId(payoutPreviewId), expectedAmountCents: amount, confirmation },
        idempotencyKey,
      });
    },
    retryTransfer: ({ invitationId, idempotencyKey, transferId, expectedAmountCents, confirmation }: {
      invitationId: string;
      idempotencyKey: string;
      transferId: string;
      expectedAmountCents: number;
      confirmation: string;
    }) => {
      const amount = requirePositiveCents(expectedAmountCents);
      if (confirmation !== transferConfirmation(amount)) throw new CallSheetAffiliateAdminError("VALIDATION_FAILED");
      return request(invitationPath(invitationId, "transfers"), transferResultSchema, {
        method: "POST",
        body: { action: "retry", transferId: requireRecordId(transferId), expectedAmountCents: amount, confirmation },
        idempotencyKey,
      });
    },
  };
}

export function affiliateTaxConfirmation(): typeof TAX_CONFIRMATION {
  return TAX_CONFIRMATION;
}

export function transferConfirmation(amountCents: number): string {
  return `TRANSFER ${requirePositiveCents(amountCents)} USD TO STRIPE`;
}

function invitationPath(
  invitationId: string,
  action: "reissue" | "revoke" | "portal-access/rotate" | "stripe-refresh" | "tax-review" | "payout-preview" | "transfers",
): string {
  return `/api/internal/affiliate-program/invitations/${encodeURIComponent(requireRecordId(invitationId))}/${action}`;
}

function exactCapabilityUrl(value: string, key: "invite" | "portal"): boolean {
  try {
    const url = new URL(value);
    return url.origin === CALLSHEET_ORIGIN
      && url.pathname === "/partners/join"
      && !url.search
      && new RegExp(`^#${key}=[A-Za-z0-9_-]{32,256}$`, "u").test(url.hash);
  } catch {
    return false;
  }
}

function requireRecordId(value: string): string {
  if (!/^[A-Za-z0-9_-]{1,128}$/u.test(value)) throw new CallSheetAffiliateAdminError("VALIDATION_FAILED");
  return value;
}

function requirePositiveCents(value: number): number {
  if (!Number.isSafeInteger(value) || value <= 0) throw new CallSheetAffiliateAdminError("VALIDATION_FAILED");
  return value;
}

function requireOwnerLabel(value: string): string {
  const normalized = value.trim().normalize("NFKC").replace(/\s+/gu, " ");
  if (!normalized || normalized.length > 120 || containsControlOrMarkup(normalized)) {
    throw new CallSheetAffiliateAdminError("VALIDATION_FAILED");
  }
  return normalized;
}

function requireIdempotencyKey(value: string): string {
  if (!value || value.length > 256 || containsControlOrMarkup(value)) {
    throw new CallSheetAffiliateAdminError("VALIDATION_FAILED");
  }
  return value;
}

function containsControlOrMarkup(value: string): boolean {
  return /[\u0000-\u001F\u007F<>]/u.test(value);
}

function parseOrigin(value: string | undefined): URL {
  try {
    if (value !== CALLSHEET_ORIGIN) throw new Error();
    const url = new URL(value);
    if (
      url.origin !== CALLSHEET_ORIGIN
      || url.protocol !== "https:"
      || url.username
      || url.password
      || url.port
      || url.pathname !== "/"
      || url.search
      || url.hash
    ) {
      throw new Error();
    }
    return url;
  } catch {
    throw new CallSheetAffiliateAdminError("CONFIGURATION_INCOMPLETE");
  }
}

function isPublicHostname(hostname: string): boolean {
  const host = hostname.toLowerCase();
  if (
    host === "localhost"
    || host.endsWith(".localhost")
    || host.endsWith(".local")
    || host.endsWith(".test")
    || host.endsWith(".invalid")
    || host.endsWith(".example")
    || !host.includes(".")
  ) return false;
  if (/^\d+(?:\.\d+){3}$/u.test(host)) {
    const parts = host.split(".").map(Number);
    return !(parts[0] === 10
      || parts[0] === 127
      || (parts[0] === 169 && parts[1] === 254)
      || (parts[0] === 172 && (parts[1] ?? 0) >= 16 && (parts[1] ?? 0) <= 31)
      || (parts[0] === 192 && parts[1] === 168));
  }
  return true;
}

async function readJsonBody(response: Response): Promise<unknown> {
  const text = await response.text();
  if (!text || text.length > MAX_RESPONSE_BYTES) throw new CallSheetAffiliateAdminError("UPSTREAM_CONTRACT_INVALID");
  try {
    return JSON.parse(text);
  } catch {
    throw new CallSheetAffiliateAdminError("UPSTREAM_CONTRACT_INVALID");
  }
}
