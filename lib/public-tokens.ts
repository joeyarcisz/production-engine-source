/**
 * Public-token resolvers, the ONE sanctioned crossing of the tenant
 * boundary outside platform-admin.
 *
 * Public surfaces (estimate approval, call sheets, crew invoices, W-9…) are
 * reached by 64-hex token URLs with no session. The tenant is not known
 * until the token row is read, so resolution necessarily runs UNSCOPED:
 * this module is allowlisted in scripts/check-tenancy.mjs for exactly that.
 *
 * Rules that keep this safe:
 *  - isPublicToken shape-check BEFORE any query (no probing with garbage).
 *  - Resolvers return the MINIMUM needed to enter the tenant scope; all
 *    subsequent reads/writes happen inside withTenant({ tenantId }) through
 *    the scoped client.
 *  - Only exact-token equality lookups. Never list, never filter-less.
 */
import { prismaUnsafe } from "./prisma";
import { isPublicToken } from "./tokens";
import { isShareToken } from "./share-tokens";
import { isProviderMessageId } from "./email-delivery-events";
import { isProjectFileShareToken } from "./project-file-share";
import type { ApprovalTokenStatus } from "@prisma/client";
import { hashMembershipInviteToken } from "./membership-invites";
import { parseSectionGrants, type AppSection } from "./section-permissions";
import type { TenantStatus } from "@prisma/client";
import { PLAN_SUBJECT_SELECT, planSubjectOf, type PlanSubject } from "./billing/plan-features";

// GLM's discovery-drip capability is 32 random bytes encoded as base64url.
// It cannot use the product's 64-hex public-token validator because the
// donor format is deliberately distinct and existing Contact rows keep it.
const DRIP_UNSUBSCRIBE_TOKEN_RE = /^[A-Za-z0-9_-]{43}$/;
const SHA256_HEX_RE = /^[a-f0-9]{64}$/;

export interface ResolvedProposalAccessToken {
  id: string;
  tenantId: string;
  briefId: string;
  revisionId: string;
  digestKeyVersion: number;
  tokenDigest: string;
  tokenFingerprint: string;
  expiresAt: Date;
  revokedAt: Date | null;
}

/** Resolve only the exact proposal capability digest needed to enter scope. */
export async function resolveProposalAccessTokenDigest(input: {
  keyVersion: number;
  tokenDigest: string;
  tokenFingerprint: string;
}): Promise<ResolvedProposalAccessToken | null> {
  if (
    !Number.isSafeInteger(input.keyVersion) ||
    input.keyVersion < 1 ||
    !SHA256_HEX_RE.test(input.tokenDigest) ||
    !/^[a-f0-9]{16}$/.test(input.tokenFingerprint)
  ) {
    return null;
  }
  const rows = await prismaUnsafe.proposalAccessToken.findMany({
    where: {
      digestKeyVersion: input.keyVersion,
      tokenDigest: input.tokenDigest,
    },
    select: {
      id: true,
      tenantId: true,
      briefId: true,
      revisionId: true,
      digestKeyVersion: true,
      tokenDigest: true,
      tokenFingerprint: true,
      expiresAt: true,
      revokedAt: true,
    },
    take: 2,
  });
  if (
    rows.length !== 1 ||
    rows[0]!.tokenFingerprint !== input.tokenFingerprint
  ) {
    return null;
  }
  return rows[0]!;
}

export interface ResolvedContactUnsubscribeToken {
  contactId: string;
  tenantId: string;
}

/**
 * Resolve the tenant behind GLM's public discovery-drip opt-out token.
 *
 * This is a capability lookup, not a contact search: malformed tokens never
 * reach the database, and the caller receives only the ids needed to re-enter
 * tenant scope before reading or changing the Contact row.
 */
export async function resolveContactUnsubscribeToken(
  token: string,
): Promise<ResolvedContactUnsubscribeToken | null> {
  if (!DRIP_UNSUBSCRIBE_TOKEN_RE.test(token)) return null;
  const row = await prismaUnsafe.contact.findUnique({
    where: { unsubscribeToken: token },
    select: { id: true, tenantId: true },
  });
  return row ? { contactId: row.id, tenantId: row.tenantId } : null;
}

export interface ResolvedMembershipInviteToken {
  inviteId: string;
  tenantId: string;
  email: string;
  role: "ADMIN" | "MEMBER" | "FIELD_PRODUCER";
  /**
   * The sections this invitation confers, resolved the same way a membership's
   * are: empty for an ADMIN, who holds every section by role. Accepting writes
   * these onto the new membership, which is what stops a teammate arriving able
   * to open nothing.
   */
  sections: AppSection[];
}

export async function resolveMembershipInviteToken(
  token: string,
): Promise<ResolvedMembershipInviteToken | null> {
  const tokenHash = hashMembershipInviteToken(token);
  if (!tokenHash) return null;
  const row = await prismaUnsafe.membershipInvite.findUnique({
    where: { tokenHash },
    select: {
      id: true,
      tenantId: true,
      email: true,
      role: true,
      permissions: true,
      expiresAt: true,
      acceptedAt: true,
      revokedAt: true,
    },
  });
  if (!row || row.acceptedAt || row.revokedAt || row.expiresAt <= new Date())
    return null;
  if (row.role === "OWNER") return null;
  return {
    inviteId: row.id,
    tenantId: row.tenantId,
    email: row.email,
    role: row.role,
    // Not `grantedSections`, which answers "everything" for an ADMIN by
    // expanding the role. What is written onto the membership is the STORED
    // list, so the role keeps doing the expanding on every later read and the
    // row never asserts a grant the role is already responsible for.
    sections: parseSectionGrants(row.permissions),
  };
}

export interface ResolvedApiToken {
  tokenId: string;
  tenantId: string;
  tenantName: string;
  /** Read with the token so the caller can refuse a lapsed plan without a second unscoped read. */
  tenantStatus: TenantStatus;
  /** The same read, for the plan check (lib/billing/plan-features.ts). */
  tenantPlan: PlanSubject;
  userId: string;
  /** The label the admin gave it; /api/v1 reports it and names writes after it. */
  name: string;
  access: string;
  /** REST API v1 scopes; empty for a token made before v1. */
  scopes: string[];
  /** Null never expires. The caller compares it with the request time. */
  expiresAt: Date | null;
  lastUsedAt: Date | null;
}

/**
 * MCP server API token lookup (lib/api-tokens.ts). Only the SHA-256 is stored,
 * so the caller passes the hash; the tenant comes FROM the row. Every later
 * read (the maker's membership, the tools) re-enters tenant scope.
 */
export async function resolveApiTokenHash(
  tokenHash: string,
): Promise<ResolvedApiToken | null> {
  const row = await prismaUnsafe.apiToken.findUnique({
    where: { tokenHash },
    select: {
      id: true,
      tenantId: true,
      userId: true,
      name: true,
      access: true,
      scopes: true,
      expiresAt: true,
      lastUsedAt: true,
      revokedAt: true,
      tenant: { select: { name: true, ...PLAN_SUBJECT_SELECT } },
    },
  });
  if (!row || row.revokedAt) return null;
  return {
    tokenId: row.id,
    tenantId: row.tenantId,
    tenantName: row.tenant.name,
    tenantStatus: row.tenant.status,
    tenantPlan: planSubjectOf(row.tenant),
    userId: row.userId,
    name: row.name,
    access: row.access,
    scopes: row.scopes,
    expiresAt: row.expiresAt,
    lastUsedAt: row.lastUsedAt,
  };
}

export interface ResolvedOAuthGrant {
  grantId: string;
  tenantId: string;
  tenantName: string;
  /** Read with the grant so the caller can refuse a lapsed plan without a second unscoped read. */
  tenantStatus: TenantStatus;
  /** The same read, for the plan check (lib/billing/plan-features.ts). */
  tenantPlan: PlanSubject;
  userId: string;
  clientId: string;
  clientName: string;
  redirectUri: string;
  resource: string;
  scope: string;
  codeChallenge: string;
  codeExpiresAt: Date;
  codeUsedAt: Date | null;
  accessExpiresAt: Date | null;
  refreshExpiresAt: Date | null;
  previousRefreshTokenHash: string | null;
  lastUsedAt: Date | null;
}

type OAuthGrantHashField = "codeHash" | "accessTokenHash" | "refreshTokenHash" | "previousRefreshTokenHash";

/**
 * OAuth connection lookup for the MCP server (lib/oauth/server.ts). The caller
 * passes the SHA-256 of a code, access token or refresh token; the tenant
 * comes FROM the row, and a revoked connection never resolves. Expiry and
 * one-time use are the caller's to check, because each grant type reads a
 * different clock.
 */
export async function resolveOAuthGrantHash(
  field: OAuthGrantHashField,
  hash: string,
): Promise<ResolvedOAuthGrant | null> {
  if (!SHA256_HEX_RE.test(hash)) return null;
  const where =
    field === "codeHash"
      ? { codeHash: hash }
      : field === "accessTokenHash"
        ? { accessTokenHash: hash }
        : field === "refreshTokenHash"
          ? { refreshTokenHash: hash }
          : { previousRefreshTokenHash: hash };
  const row = await prismaUnsafe.oAuthGrant.findUnique({
    where,
    select: {
      id: true,
      tenantId: true,
      userId: true,
      oauthClientId: true,
      redirectUri: true,
      resource: true,
      scope: true,
      codeChallenge: true,
      codeExpiresAt: true,
      codeUsedAt: true,
      accessExpiresAt: true,
      refreshExpiresAt: true,
      previousRefreshTokenHash: true,
      lastUsedAt: true,
      revokedAt: true,
      tenant: { select: { name: true, ...PLAN_SUBJECT_SELECT } },
      client: { select: { clientName: true } },
    },
  });
  if (!row || row.revokedAt) return null;
  return {
    grantId: row.id,
    tenantId: row.tenantId,
    tenantName: row.tenant.name,
    tenantStatus: row.tenant.status,
    tenantPlan: planSubjectOf(row.tenant),
    userId: row.userId,
    clientId: row.oauthClientId,
    clientName: row.client.clientName,
    redirectUri: row.redirectUri,
    resource: row.resource,
    scope: row.scope,
    codeChallenge: row.codeChallenge,
    codeExpiresAt: row.codeExpiresAt,
    codeUsedAt: row.codeUsedAt,
    accessExpiresAt: row.accessExpiresAt,
    refreshExpiresAt: row.refreshExpiresAt,
    previousRefreshTokenHash: row.previousRefreshTokenHash,
    lastUsedAt: row.lastUsedAt,
  };
}

/** Any consumed refresh hash identifies only the grant to revoke on replay. */
export async function resolveConsumedOAuthRefreshToken(
  hash: string,
): Promise<Pick<ResolvedOAuthGrant, "grantId" | "tenantId" | "clientId" | "resource" | "redirectUri"> | null> {
  if (!SHA256_HEX_RE.test(hash)) return null;
  const row = await prismaUnsafe.oAuthConsumedRefreshToken.findUnique({
    where: { tokenHash: hash },
    select: { tenantId: true, grantId: true, grant: { select: { oauthClientId: true, resource: true, redirectUri: true, revokedAt: true } } },
  });
  if (!row || row.grant.revokedAt) return null;
  return { grantId: row.grantId, tenantId: row.tenantId, clientId: row.grant.oauthClientId, resource: row.grant.resource, redirectUri: row.grant.redirectUri };
}

export interface ResolvedApprovalToken {
  approvalTokenId: string;
  tenantId: string;
  estimateId: string;
  status: ApprovalTokenStatus;
  expiresAt: Date | null;
}

export interface ResolvedCinematographyPlanToken {
  planId: string;
  tenantId: string;
}

/**
 * Exact public cinematography share lookup; all artifact reads re-enter tenant
 * scope. A closed job is NOT checked here: the page's scoped read filters the
 * job's deletedAt, the same split the production book uses.
 */
export async function resolveCinematographyPlanToken(
  token: string,
): Promise<ResolvedCinematographyPlanToken | null> {
  // isShareToken, not isPublicToken: this column is minted by
  // generateShareToken (32 base64url chars), never by generatePublicToken
  // (64 hex), so the 64-hex gate rejected every real link.
  if (!isShareToken(token)) return null;
  const row = await prismaUnsafe.cinematographyPlan.findUnique({
    where: { shareToken: token },
    select: {
      id: true,
      tenantId: true,
      shareExpiresAt: true,
      shareRevokedAt: true,
    },
  });
  if (
    !row ||
    row.shareRevokedAt ||
    !row.shareExpiresAt ||
    row.shareExpiresAt <= new Date()
  )
    return null;
  return { planId: row.id, tenantId: row.tenantId };
}

/** Resolve an estimate-approval token. Null for malformed or unknown tokens. */
export async function resolveApprovalToken(
  token: string,
): Promise<ResolvedApprovalToken | null> {
  if (!isPublicToken(token)) return null;
  const row = await prismaUnsafe.approvalToken.findFirst({ where: { token } });
  if (!row) return null;
  return {
    approvalTokenId: row.id,
    tenantId: row.tenantId,
    estimateId: row.estimateId,
    status: row.status,
    expiresAt: row.expiresAt,
  };
}

/**
 * Estimate portal tokens (GLM Admin clone, module 2). Client links carry a
 * 64-hex `viewToken`; internal-review links carry a shorter base64url
 * `shareToken`. Both land on session-less public routes, so the tenant is
 * unknown until the token row is read, same rules as above: shape-check,
 * exact-equality lookup, minimal fields, then everything else inside
 * withTenant({ tenantId }).
 */
const PORTAL_TOKEN_RE = /^[A-Za-z0-9_-]{16,128}$/;

export interface ResolvedEstimatePortalToken {
  estimateId: string;
  tenantId: string;
  matched: "viewToken" | "shareToken";
}

export async function resolveEstimatePortalToken(
  token: string,
): Promise<ResolvedEstimatePortalToken | null> {
  if (!token || !PORTAL_TOKEN_RE.test(token)) return null;
  const byView = await prismaUnsafe.estimate.findFirst({
    where: { viewToken: token },
    select: { id: true, tenantId: true },
  });
  if (byView) {
    return {
      estimateId: byView.id,
      tenantId: byView.tenantId,
      matched: "viewToken",
    };
  }
  const byShare = await prismaUnsafe.estimate.findFirst({
    where: { shareToken: token },
    select: { id: true, tenantId: true },
  });
  if (byShare) {
    return {
      estimateId: byShare.id,
      tenantId: byShare.tenantId,
      matched: "shareToken",
    };
  }
  return null;
}

export interface ResolvedClientInvoicePayToken {
  invoiceId: string;
  tenantId: string;
}

/**
 * The no-login invoice pay link.
 *
 * Resolution is deliberately dumb: shape-check, exact-equality, return the two
 * ids. Every reason the link might not be payable (revoked, expired, the
 * invoice already settled, the workspace's Stripe account not ready) is
 * decided INSIDE the tenant scope by lib/client-invoice-pay-link.ts, against
 * the full row. Answering "revoked" from out here would mean either widening
 * this select or duplicating the rules, and a second copy of a money rule is
 * how the page and the pay route end up disagreeing about whether a client
 * still owes anything.
 */
export async function resolveClientInvoicePayToken(
  token: string,
): Promise<ResolvedClientInvoicePayToken | null> {
  if (!isPublicToken(token)) return null;
  const row = await prismaUnsafe.clientInvoice.findFirst({
    where: { payToken: token },
    select: { id: true, tenantId: true },
  });
  return row ? { invoiceId: row.id, tenantId: row.tenantId } : null;
}

/**
 * The workspace behind a Stripe Connect account id.
 *
 * A Connect webhook names the account and nothing else, so this lookup is
 * tenant-blind for the same structural reason a token lookup is, and belongs
 * in the same quarantine. Unlike a token, `acct_...` is not entropy and is not
 * a capability: nothing is authorized by knowing it. The authorization on the
 * Connect webhook is the Stripe signature on the raw body, checked before this
 * is ever called.
 */
export async function resolveStripeConnectAccount(
  stripeAccountId: string,
): Promise<{ tenantId: string; paymentAccountId: string } | null> {
  if (!/^acct_[A-Za-z0-9]{4,}$/.test(stripeAccountId)) return null;
  const row = await prismaUnsafe.tenantPaymentAccount.findFirst({
    where: { stripeAccountId },
    select: { id: true, tenantId: true },
  });
  return row ? { tenantId: row.tenantId, paymentAccountId: row.id } : null;
}

/** Public client-portal deliverable download lookup. */
export async function resolveDownloadableFileToken(token: string) {
  if (!token || !PORTAL_TOKEN_RE.test(token)) return null;
  return prismaUnsafe.downloadableFile.findUnique({
    where: { downloadToken: token },
    include: {
      deliverable: {
        select: {
          title: true,
          status: true,
          projectId: true,
          project: { select: { name: true, tenantId: true } },
        },
      },
    },
  });
}

/**
 * Call-sheet public links (GLM Admin clone, module 3 wave 3A). Two token
 * classes land on the session-less /cs/[token] and /tcs/[token] surfaces:
 *  - a per-recipient token (CallSheetRecipient.token / TalentCallSheetRecipient
 *    .token) minting the personalized view + one-tap confirm;
 *  - the whole-sheet shareToken (CallSheet.shareToken / TalentCallSheet
 *    .shareToken) for legacy anonymous links.
 * Same rules as resolveEstimatePortalToken: shape-check, exact-equality
 * lookup, minimal fields (incl. tenantId) back; everything else runs inside
 * withTenant({ tenantId }) on the scoped client.
 */
export interface ResolvedCallSheetToken {
  tenantId: string;
  matched: "recipient" | "shareToken";
  /** Recipient row id when matched === "recipient". */
  recipientId: string | null;
  /** Parent sheet id (CallSheet or TalentCallSheet per resolver). */
  sheetId: string;
}

export async function resolveCallSheetToken(
  token: string,
): Promise<ResolvedCallSheetToken | null> {
  if (!token || !PORTAL_TOKEN_RE.test(token)) return null;
  const recipient = await prismaUnsafe.callSheetRecipient.findFirst({
    where: { token },
    select: { id: true, tenantId: true, callSheetId: true },
  });
  if (recipient) {
    return {
      tenantId: recipient.tenantId,
      matched: "recipient",
      recipientId: recipient.id,
      sheetId: recipient.callSheetId,
    };
  }
  const sheet = await prismaUnsafe.callSheet.findFirst({
    where: { shareToken: token },
    select: { id: true, tenantId: true },
  });
  if (sheet) {
    return {
      tenantId: sheet.tenantId,
      matched: "shareToken",
      recipientId: null,
      sheetId: sheet.id,
    };
  }
  return null;
}

export async function resolveTalentCallSheetToken(
  token: string,
): Promise<ResolvedCallSheetToken | null> {
  if (!token || !PORTAL_TOKEN_RE.test(token)) return null;
  const recipient = await prismaUnsafe.talentCallSheetRecipient.findFirst({
    where: { token },
    select: { id: true, tenantId: true, talentCallSheetId: true },
  });
  if (recipient) {
    return {
      tenantId: recipient.tenantId,
      matched: "recipient",
      recipientId: recipient.id,
      sheetId: recipient.talentCallSheetId,
    };
  }
  const sheet = await prismaUnsafe.talentCallSheet.findFirst({
    where: { shareToken: token },
    select: { id: true, tenantId: true },
  });
  if (sheet) {
    return {
      tenantId: sheet.tenantId,
      matched: "shareToken",
      recipientId: null,
      sheetId: sheet.id,
    };
  }
  return null;
}

/** W-9 upload tokens are uuids (W9Request.token @default(uuid())). */
const W9_TOKEN_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface ResolvedW9Token {
  id: string;
  tenantId: string;
  personId: string | null;
  vendorId: string | null;
  status: string;
  expiresAt: Date | null;
  recipientName: string | null;
  uploadedAt: Date | null;
  fileName: string | null;
}

/**
 * Resolve a public W-9 upload token (GLM Admin clone, module 1). Same rules
 * as resolveApprovalToken: shape-check before any query, exact-equality
 * lookup only, minimal fields back; ALL subsequent reads/writes run inside
 * withTenant({ tenantId }) on the scoped client.
 */
export async function resolveW9Token(
  token: string,
): Promise<ResolvedW9Token | null> {
  if (!W9_TOKEN_RE.test(token)) return null;
  return prismaUnsafe.w9Request.findUnique({
    where: { token },
    select: {
      id: true,
      tenantId: true,
      personId: true,
      vendorId: true,
      status: true,
      expiresAt: true,
      recipientName: true,
      uploadedAt: true,
      fileName: true,
    },
  });
}

export interface ResolvedShotListShareToken {
  shotListId: string;
  tenantId: string;
}

/**
 * Resolve a public shot-list share token (GLM Admin clone, module 3 wave 3B).
 * Same rules as resolveEstimatePortalToken: shape-check before any query,
 * exact-equality lookup only, minimal fields back; ALL subsequent reads run
 * inside withTenant({ tenantId }) on the scoped client.
 */
export async function resolveShotListShareToken(
  token: string,
): Promise<ResolvedShotListShareToken | null> {
  if (!token || !PORTAL_TOKEN_RE.test(token)) return null;
  const row = await prismaUnsafe.shotList.findFirst({
    where: { shareToken: token },
    select: { id: true, tenantId: true },
  });
  if (!row) return null;
  return { shotListId: row.id, tenantId: row.tenantId };
}

export interface ResolvedProjectBudgetShareToken {
  budgetId: string;
  tenantId: string;
}

/**
 * Resolve a public project-budget share token. Same rules as the shot-list
 * and production-book share tokens: shape-check before any query,
 * exact-equality lookup only, minimal fields back; every subsequent read runs
 * inside withTenant({ tenantId }) on the scoped client.
 *
 * Expiry is NOT checked here. It lives on the row and the page decides, the
 * same split the production book uses, so an expired link can say so instead
 * of rendering as a missing budget. A closed job is not checked here either:
 * the page's scoped read filters the job's deletedAt, as the book's loader does.
 */
export async function resolveProjectBudgetShareToken(
  token: string,
): Promise<ResolvedProjectBudgetShareToken | null> {
  if (!token || !PORTAL_TOKEN_RE.test(token)) return null;
  const row = await prismaUnsafe.projectBudget.findFirst({
    where: { shareToken: token },
    select: { id: true, tenantId: true },
  });
  if (!row) return null;
  return { budgetId: row.id, tenantId: row.tenantId };
}

export interface ResolvedShootDayScheduleToken {
  scheduleId: string;
  tenantId: string;
}

/** Resolve the session-less /sds/[token] schedule link to its tenant. */
export async function resolveShootDayScheduleToken(
  token: string,
): Promise<ResolvedShootDayScheduleToken | null> {
  if (!token || !PORTAL_TOKEN_RE.test(token)) return null;
  const row = await prismaUnsafe.shootDaySchedule.findFirst({
    where: { shareToken: token },
    select: { id: true, tenantId: true },
  });
  if (!row) return null;
  return { scheduleId: row.id, tenantId: row.tenantId };
}

export interface ResolvedProjectBookToken {
  projectId: string;
  tenantId: string;
}

/**
 * Resolve a public production-book share token (GLM Admin clone, module 3
 * wave 4B), Project.shareToken behind the session-less /book/[token] page.
 * Same rules as resolveEstimatePortalToken: shape-check before any query,
 * exact-equality lookup only, minimal fields back; ALL subsequent reads run
 * inside withTenant({ tenantId }) on the scoped client.
 */
export async function resolveProjectBookToken(
  token: string,
): Promise<ResolvedProjectBookToken | null> {
  if (!token || !PORTAL_TOKEN_RE.test(token)) return null;
  const row = await prismaUnsafe.project.findFirst({
    where: { shareToken: token },
    select: { id: true, tenantId: true },
  });
  if (!row) return null;
  return { projectId: row.id, tenantId: row.tenantId };
}

/** Treatment view tokens are 64-char lowercase hex (generateTreatmentViewToken). */
const TREATMENT_VIEW_TOKEN_RE = /^[a-f0-9]{64}$/;

export interface ResolvedTreatmentViewToken {
  treatmentId: string;
  tenantId: string;
}

/**
 * Resolve a public treatment view token (GLM Admin clone, module 3 wave 4A)
 * behind the session-less /treatment/[token] page. Same rules as
 * resolveEstimatePortalToken: shape-check before any query, exact-equality
 * lookup only, minimal fields back; ALL subsequent reads run inside
 * withTenant({ tenantId }) on the scoped client.
 */
export async function resolveTreatmentViewToken(
  token: string,
): Promise<ResolvedTreatmentViewToken | null> {
  if (!token || !TREATMENT_VIEW_TOKEN_RE.test(token)) return null;
  const row = await prismaUnsafe.treatment.findFirst({
    where: { viewToken: token },
    select: { id: true, tenantId: true },
  });
  if (!row) return null;
  return { treatmentId: row.id, tenantId: row.tenantId };
}

export interface ResolvedDocumentToken {
  documentId: string;
  tenantId: string;
}

export interface ResolvedCompanyDocumentShareToken {
  shareId: string;
  tenantId: string;
  companyDocumentId: string;
}

// generateCompanyDocumentShareToken() mints exactly 32 random bytes as
// unpadded base64url: 43 characters, with sixteen valid terminal sextets
// (the low two bits are padding zeros for a 256-bit payload).
const COMPANY_DOCUMENT_SHARE_TOKEN_RE = /^[A-Za-z0-9_-]{42}[AEIMQUYcgkosw048]$/;

export function isCompanyDocumentShareToken(token: string): boolean {
  return COMPANY_DOCUMENT_SHARE_TOKEN_RE.test(token);
}

/**
 * Resolve the unguessable token carried by /library/[token]. Only the tenant
 * coordinates cross the unscoped boundary; lifecycle state and authored HTML
 * are deliberately read again after the request enters that tenant's scope.
 */
export async function resolveCompanyDocumentShareToken(
  token: string,
): Promise<ResolvedCompanyDocumentShareToken | null> {
  if (!isCompanyDocumentShareToken(token)) return null;
  const row = await prismaUnsafe.companyDocumentShare.findUnique({
    where: { token },
    select: { id: true, tenantId: true, companyDocumentId: true },
  });
  return row
    ? {
        shareId: row.id,
        tenantId: row.tenantId,
        companyDocumentId: row.companyDocumentId,
      }
    : null;
}

export interface ResolvedProjectFileShareToken {
  shareId: string;
  tenantId: string;
  projectFileId: string;
}

/**
 * Resolve the token carried by /f/[token], the no-login link to one project
 * file.
 *
 * The note on app/api/production/projects/[id]/files/[fileId]/content
 * said the twin had no sanctioned tenant-resolution crossing for ProjectFile
 * and that the donor's no-login link would return when one landed. This is it,
 * and it is the same shape as every other crossing in this module: shape-check
 * the token, look it up on its unique column, and return only the coordinates
 * needed to re-enter tenant scope. Whether the link is still open, and what is
 * behind it, are read again inside that scope.
 */
export async function resolveProjectFileShareToken(
  token: string,
): Promise<ResolvedProjectFileShareToken | null> {
  if (!isProjectFileShareToken(token)) return null;
  const row = await prismaUnsafe.projectFileShare.findUnique({
    where: { token },
    select: { id: true, tenantId: true, projectFileId: true },
  });
  return row
    ? {
        shareId: row.id,
        tenantId: row.tenantId,
        projectFileId: row.projectFileId,
      }
    : null;
}

/**
 * Resolve the UUID carried by the session-less /d/[token] document surface.
 * This is deliberately an exact unique lookup returning only the coordinates
 * needed to re-enter tenant scope; document contents and lifecycle state are
 * always read again through the scoped client.
 */
export async function resolveDocumentToken(
  token: string,
): Promise<ResolvedDocumentToken | null> {
  if (!W9_TOKEN_RE.test(token)) return null;
  const row = await prismaUnsafe.document.findUnique({
    where: { token },
    select: { id: true, tenantId: true },
  });
  return row ? { documentId: row.id, tenantId: row.tenantId } : null;
}

export interface ResolvedInboundReply {
  messageId: string;
  tenantId: string;
  tenantStatus: TenantStatus;
  opportunityId: string;
  contactId: string | null;
  subject: string;
  toAddresses: string[];
  messageIdHeader: string | null;
}

export interface ResolvedCrewAvailabilityToken {
  requestId: string;
  tenantId: string;
  projectId: string;
  projectCrewId: string;
}

/**
 * Public /avail/[token] first-touch answer. Same rules as every resolver
 * above: shape-check, exact equality, minimum fields, then the caller enters
 * withTenant and reads the rest on the scoped client.
 */
export async function resolveCrewAvailabilityToken(
  token: string,
): Promise<ResolvedCrewAvailabilityToken | null> {
  if (!isPublicToken(token)) return null;
  const row = await prismaUnsafe.crewAvailabilityRequest.findUnique({
    where: { token },
    select: {
      id: true,
      tenantId: true,
      projectId: true,
      projectCrewId: true,
      revokedAt: true,
    },
  });
  if (!row || row.revokedAt) return null;
  return {
    requestId: row.id,
    tenantId: row.tenantId,
    projectId: row.projectId,
    projectCrewId: row.projectCrewId,
  };
}

export interface ResolvedCalendarSubscriptionToken {
  subscriptionId: string;
  tenantId: string;
  userId: string;
}

/**
 * A member's private calendar feed, polled by calendar apps with no session.
 * Resetting the link rotates the token in place, so an old token simply stops
 * matching. The caller re-checks the membership inside the tenant scope.
 */
export async function resolveCalendarSubscriptionToken(
  token: string,
): Promise<ResolvedCalendarSubscriptionToken | null> {
  if (!isPublicToken(token)) return null;
  const row = await prismaUnsafe.calendarSubscription.findUnique({
    where: { token },
    select: { id: true, tenantId: true, userId: true },
  });
  if (!row) return null;
  return { subscriptionId: row.id, tenantId: row.tenantId, userId: row.userId };
}

/**
 * Resolve the reply-to token on inbound opportunity mail.
 *
 * Outbound opportunity email carries `opp+<token>@<inbound domain>` and stores
 * that token on the OpportunityMessage row. When the prospect replies, the
 * token is the only thing that says which workspace the reply belongs to, so
 * the read cannot be tenant-scoped: it is the read that discovers the tenant.
 * Same rules as every resolver above. Shape-checked first, exact equality,
 * minimal fields, and everything after it inside withTenant.
 *
 * Several tokens are accepted because a threaded reply can quote more than one
 * address. Newest first: a token is minted per message, and the most recent
 * match is the message being answered.
 *
 * The tenant's status comes back with it. A suspended workspace is read-only,
 * and the caller must not write to it; making that a second unscoped read in
 * the route would put another prismaUnsafe outside this file.
 */
export async function resolveInboundReplyTokens(
  tokens: readonly string[],
): Promise<ResolvedInboundReply | null> {
  const valid = tokens.filter((token) => isPublicToken(token));
  if (valid.length === 0) return null;
  const row = await prismaUnsafe.opportunityMessage.findFirst({
    where: { inboundReplyToken: { in: valid } },
    orderBy: { createdAt: "desc" },
    select: {
      id: true,
      tenantId: true,
      opportunityId: true,
      contactId: true,
      subject: true,
      toAddresses: true,
      messageIdHeader: true,
    },
  });
  if (!row) return null;
  const tenant = await prismaUnsafe.tenant.findUnique({
    where: { id: row.tenantId },
    select: { status: true },
  });
  if (!tenant) return null;
  return {
    messageId: row.id,
    tenantId: row.tenantId,
    tenantStatus: tenant.status,
    opportunityId: row.opportunityId,
    contactId: row.contactId,
    subject: row.subject,
    toAddresses: row.toAddresses,
    messageIdHeader: row.messageIdHeader,
  };
}

/**
 * A call-sheet recipient, found by the provider's message id.
 *
 * The same crossing, for the same reason, as the inbound reply resolver above:
 * a delivery webhook carries no session and no workspace, and the workspace is
 * what the lookup is for. Both recipient tables index `emailProviderId` under a
 * comment naming this exact use.
 *
 * The id is shape-checked before any query, it is matched by exact equality on
 * an indexed column, and what comes back is the minimum needed to enter the
 * scope: which table, which row, whose workspace, and what the row says now.
 */
export interface ResolvedDeliveryRecipient {
  /** Which table the row is in. Crew call sheets and talent call sheets. */
  kind: "crew" | "talent";
  recipientId: string;
  tenantId: string;
  tenantStatus: TenantStatus;
  emailStatus: string;
}

export interface ResolvedReviewLinkRow {
  id: string;
  tenantId: string;
  deliverableId: string;
  label: string | null;
  passphraseHash: string | null;
  allowComments: boolean;
  allowDownload: boolean;
  publishedAt: Date | null;
  expiresAt: Date | null;
  revokedAt: Date | null;
}

/**
 * Resolve a public review-space token (/api/review/public/[token]). Same
 * rules as every resolver above: shape-check before any query, exact
 * equality lookup only, minimal fields back; everything else runs inside
 * withTenant({ tenantId }) on the scoped client.
 */
export async function resolveReviewLinkByToken(
  token: string,
): Promise<ResolvedReviewLinkRow | null> {
  if (!isPublicToken(token)) return null;
  return prismaUnsafe.reviewLink.findUnique({
    where: { token },
    select: {
      id: true,
      tenantId: true,
      deliverableId: true,
      label: true,
      passphraseHash: true,
      allowComments: true,
      allowDownload: true,
      publishedAt: true,
      expiresAt: true,
      revokedAt: true,
    },
  });
}

export async function resolveDeliveryRecipient(
  providerMessageId: string,
): Promise<ResolvedDeliveryRecipient | null> {
  if (!isProviderMessageId(providerMessageId)) return null;

  const crew = await prismaUnsafe.callSheetRecipient.findFirst({
    where: { emailProviderId: providerMessageId },
    select: { id: true, tenantId: true, emailStatus: true },
  });
  const found: {
    kind: "crew" | "talent";
    id: string;
    tenantId: string;
    emailStatus: string;
  } | null = crew
    ? {
        kind: "crew",
        id: crew.id,
        tenantId: crew.tenantId,
        emailStatus: crew.emailStatus,
      }
    : await (async () => {
        const talent = await prismaUnsafe.talentCallSheetRecipient.findFirst({
          where: { emailProviderId: providerMessageId },
          select: { id: true, tenantId: true, emailStatus: true },
        });
        return talent
          ? {
              kind: "talent" as const,
              id: talent.id,
              tenantId: talent.tenantId,
              emailStatus: talent.emailStatus,
            }
          : null;
      })();
  if (!found) return null;

  const tenant = await prismaUnsafe.tenant.findUnique({
    where: { id: found.tenantId },
    select: { status: true },
  });
  if (!tenant) return null;
  return {
    kind: found.kind,
    recipientId: found.id,
    tenantId: found.tenantId,
    tenantStatus: tenant.status,
    emailStatus: found.emailStatus,
  };
}

export interface ResolvedTimecardSignoffToken {
  id: string;
  tenantId: string;
  projectId: string;
  projectCrewId: string;
}

/**
 * Resolve a crew member's timecard sign-off link. Same rules as the other
 * resolvers here: shape-check before any query, exact-equality lookup, minimal
 * fields back; every later read and write runs inside withTenant.
 */
export async function resolveTimecardSignoffToken(
  token: string,
): Promise<ResolvedTimecardSignoffToken | null> {
  if (!isPublicToken(token)) return null;
  return prismaUnsafe.timecardSignoffLink.findUnique({
    where: { token },
    select: { id: true, tenantId: true, projectId: true, projectCrewId: true },
  });
}

export interface ResolvedCrewStartPacketToken {
  id: string;
  tenantId: string;
  projectId: string;
  projectCrewId: string;
}

/**
 * Resolve a crew member's start packet link. Same rules as
 * resolveTimecardSignoffToken: shape-check before any query, exact-equality
 * lookup, minimal fields back; every later read and write runs inside
 * withTenant.
 */
export async function resolveCrewStartPacketToken(
  token: string,
): Promise<ResolvedCrewStartPacketToken | null> {
  if (!isPublicToken(token)) return null;
  return prismaUnsafe.crewStartPacketLink.findUnique({
    where: { token },
    select: { id: true, tenantId: true, projectId: true, projectCrewId: true },
  });
}
