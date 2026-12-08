/**
 * Storage and email caps, so the hosting a workspace costs is bounded by what
 * its plan pays for before it is spent.
 *
 * WHO GETS WHAT.
 *  - A workspace the owner comped by name in PE_AI_COMP_BUDGETS
 *    (lib/ai/spend-policy.ts) has no cap. Its storage is still counted, so the
 *    count is right if it later starts paying.
 *  - A Free workspace gets Free's storage and email from the plan catalog.
 *  - A paying workspace (a Stripe subscription on file and a live status:
 *    ACTIVE, PAST_DUE, or TRIALING on a plan chosen during the free trial) gets
 *    its plan's storage from the catalog. Its email is not counted.
 *  - Everyone else pays nothing (an unpaid trial, a granted founder, a beta or
 *    review workspace) and gets the trial allowance.
 * Keying the plan allowance off payment rather than off status is the point:
 * ACTIVE alone does not mean paying.
 *
 * STORAGE IS RESERVED, NOT MEASURED. Private blob pathnames do not carry the
 * workspace, so stored bytes cannot be listed per workspace. Instead each
 * upload declares its size, reserves it on Tenant.storageKibUsed (in KiB,
 * rounded up) in one conditional write, and is signed for no more than it
 * reserved (lib/private-blob-upload.ts). Two uploads cannot both take the last
 * room. A browser upload into the private store also records its reservation
 * in StorageReservation, and deleting that file gives it back
 * (lib/billing/storage-release.ts). Server-side writes and uploads that land
 * under a random suffix keep theirs, so the counter can read high, which costs
 * the workspace room, never the owner money.
 *
 * EMAIL IS COUNTED from the send ledger (EmailSend), by recipients, per UTC
 * calendar month. Platform mail (sign-in, billing and trial notices) sets
 * `platform: true` and is never counted (lib/resend-client.ts).
 */
import type { PlanTierKey, TenantStatus } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { withTenant } from "@/lib/tenant-context";
import { logWarn } from "@/lib/logger";
import { PLAN_CATALOG, SOLD_PLAN_KEYS, THE_PLAN } from "@/lib/billing/catalog";
import { parseCompBudgets } from "@/lib/ai/spend-policy";

export interface CapSubject {
  slug: string;
  status: TenantStatus;
  stripeSubscriptionId: string | null;
  planTier: PlanTierKey;
}

export interface UsageAllowance {
  /** null: counted, never refused (a comped workspace). */
  storageBytes: number | null;
  /** null: not counted (a paying or comped workspace). */
  monthlyEmails: number | null;
  label: "free" | "trial" | "plan" | "comp";
  /** The plan behind a "plan" allowance, for the refusal message. */
  planTier?: PlanTierKey;
}

/** Storage is counted in KiB, so an Int counter holds 2 TiB. */
export const KIB = 1024;

export function kibFor(bytes: number): number {
  return Math.ceil(bytes / KIB);
}

/** Unpaid trials, granted founders and other non-paying workspaces. */
export const TRIAL_STORAGE_BYTES = 1024 * 1024 * 1024;
export const TRIAL_MONTHLY_EMAILS = 300;

/** Statuses that, with a subscription on file, mean the workspace is paying. */
const PAYING_STATUSES: ReadonlySet<TenantStatus> = new Set(["ACTIVE", "PAST_DUE", "TRIALING"]);

export function usageAllowance(
  subject: CapSubject,
  compSlugs: ReadonlySet<string> | ReadonlyMap<string, unknown> = parseCompBudgets(
    process.env.PE_AI_COMP_BUDGETS,
  ),
): UsageAllowance {
  if (compSlugs.has(subject.slug)) return { storageBytes: null, monthlyEmails: null, label: "comp" };
  if (subject.status === "FREE") {
    const free = PLAN_CATALOG.FREE;
    return { storageBytes: free.storageBytes, monthlyEmails: free.monthlyEmails ?? 0, label: "free" };
  }
  if (subject.stripeSubscriptionId != null && PAYING_STATUSES.has(subject.status)) {
    if (subject.planTier !== "FREE") {
      return {
        storageBytes: PLAN_CATALOG[subject.planTier].storageBytes,
        monthlyEmails: null,
        label: "plan",
        planTier: subject.planTier,
      };
    }
    // A live subscription stored on the Free tier means its price matched no
    // plan (lib/billing/subscription-sync.ts warns there too). Hold it to the
    // trial allowance rather than Free's until the price is fixed.
    logWarn(
      { route: "usage-caps", tenantSlug: subject.slug },
      "Paying workspace has no plan tier; holding it to the trial storage allowance",
    );
  }
  return { storageBytes: TRIAL_STORAGE_BYTES, monthlyEmails: TRIAL_MONTHLY_EMAILS, label: "trial" };
}

export class UsageCapError extends Error {
  readonly httpStatus = 402;
  readonly code = "usage_cap";
  constructor(message: string) {
    super(message);
    this.name = "UsageCapError";
  }
}

function formatBytes(bytes: number): string {
  const mb = bytes / (1024 * 1024);
  return mb >= 1024 ? `${Math.round((mb / 1024) * 10) / 10} GB` : `${Math.round(mb)} MB`;
}

function formatKib(kib: number): string {
  return kib < KIB ? `${kib} KB` : formatBytes(kib * KIB);
}

/** "1.2 GB of 5 GB" for Plan & Billing. A comped workspace has no ceiling to show. */
export function storageUsageLine(allowance: UsageAllowance, kibUsed: number): string {
  const used = formatKib(kibUsed);
  return allowance.storageBytes == null ? `${used} used` : `${used} of ${formatBytes(allowance.storageBytes)}`;
}

export function storageCapMessage(allowance: UsageAllowance): string {
  const room = formatBytes(allowance.storageBytes ?? 0);
  if (allowance.label === "plan" && allowance.planTier) {
    const plan = PLAN_CATALOG[allowance.planTier].name;
    // Only point to a bigger plan when one is actually sold. The one sold plan
    // and every retired tier have nowhere to move up to.
    const biggerSold = SOLD_PLAN_KEYS.some(
      (key) => PLAN_CATALOG[key].storageBytes > PLAN_CATALOG[allowance.planTier!].storageBytes,
    );
    const next = biggerSold
      ? `Delete files you no longer need, or choose the ${THE_PLAN.name} plan in Plan & Billing.`
      : "Delete files you no longer need to make room.";
    return `This upload would pass the ${room} of file storage on ${plan}. ${next}`;
  }
  return `This upload would pass this workspace's ${room} of file storage. Choose the ${THE_PLAN.name} plan in Plan & Billing to upload more.`;
}

export function emailCapMessage(allowance: UsageAllowance): string {
  return `This workspace has reached its limit of ${allowance.monthlyEmails} emails this month. Choose the ${THE_PLAN.name} plan in Plan & Billing to send more.`;
}

/** Tenant is the root model, so this lookup needs no workspace scope. */
export async function loadCapSubject(tenantId: string): Promise<CapSubject | null> {
  return prisma.tenant.findUnique({
    where: { id: tenantId },
    select: { slug: true, status: true, stripeSubscriptionId: true, planTier: true },
  });
}

export function startOfUtcMonth(now: Date = new Date()): Date {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
}

/** Recipients the workspace has emailed since the first instant of this UTC month. */
export async function monthlyEmailCount(tenantId: string, now: Date = new Date()): Promise<number> {
  // EmailSend is a platform model (the shared send ledger), keyed by sender.
  const sum = await prisma.emailSend.aggregate({
    where: { senderTenantId: tenantId, sentAt: { gte: startOfUtcMonth(now) } },
    _sum: { recipientCount: true },
  });
  return sum._sum.recipientCount ?? 0;
}

/**
 * Reserve `recipients` emails against this month's allowance before the send,
 * or throw UsageCapError. A workspace whose email is not counted (a paying or
 * comped one) returns before anything is written. Each reservation is one
 * conditional update on the workspace's own counter, so parallel sends cannot
 * pass the cap together. The first capped
 * send of a month starts the counter from what the send ledger already holds
 * for that month. A send the provider then refuses keeps its reservation, so
 * the counter can read high, never low.
 */
export async function reserveEmailRecipients(
  tenantId: string,
  recipients: number,
  now: Date = new Date(),
): Promise<void> {
  const subject = await loadCapSubject(tenantId);
  if (!subject) return;
  const allowance = usageAllowance(subject);
  const limit = allowance.monthlyEmails;
  if (limit == null) return;
  if (recipients > limit) throw new UsageCapError(emailCapMessage(allowance));
  const month = startOfUtcMonth(now);
  const reserveInMonth = () =>
    prisma.tenant.updateMany({
      where: { id: tenantId, emailCapMonth: month, emailCapCount: { lte: limit - recipients } },
      data: { emailCapCount: { increment: recipients } },
    });
  if ((await reserveInMonth()).count === 1) return;
  const already = await monthlyEmailCount(tenantId, now);
  if (already + recipients <= limit) {
    const started = await prisma.tenant.updateMany({
      where: { id: tenantId, OR: [{ emailCapMonth: null }, { emailCapMonth: { lt: month } }] },
      data: { emailCapMonth: month, emailCapCount: already + recipients },
    });
    if (started.count === 1) return;
    // A parallel send started the month first; reserve against its counter.
    if ((await reserveInMonth()).count === 1) return;
  }
  throw new UsageCapError(emailCapMessage(allowance));
}

/**
 * Reserve storage for one upload and return the most it may be signed for.
 * The upload must declare its size, except in a comped workspace, which may
 * still upload undeclared and uncounted with the route's grant. The
 * reservation is one conditional increment, so concurrent uploads cannot
 * overshoot the allowance, and the caller signs for exactly what was
 * reserved, so a declared size smaller than the file is refused by Blob.
 *
 * With `pathname` (a browser upload into the private store), the reservation
 * is also recorded in StorageReservation in the same transaction, so deleting
 * that file gives it back. A retried request for the same pathname is not
 * charged twice: it is signed for no more than the first one reserved.
 */
export async function reserveUploadBytes(args: {
  tenantId: string;
  declaredBytes: number | null;
  routeGrantBytes: number | undefined;
  pathname?: string;
}): Promise<number | undefined> {
  const subject = await loadCapSubject(args.tenantId);
  if (!subject) return args.routeGrantBytes;
  const allowance = usageAllowance(subject);

  const declared = args.declaredBytes;
  if (declared == null || !Number.isFinite(declared) || declared <= 0) {
    if (allowance.storageBytes == null) return args.routeGrantBytes;
    throw new UsageCapError("The upload did not say how large it is. Refresh the page and try again.");
  }
  // Never more than the route allows: a file over the route's limit is refused
  // by Blob either way, and signing for the smaller of the two means a client
  // cannot declare a huge size to skip the reservation and send a real file.
  const bytes = Math.min(Math.ceil(declared), args.routeGrantBytes ?? Number.POSITIVE_INFINITY);
  const kib = kibFor(bytes);
  const capKib = allowance.storageBytes == null ? null : Math.floor(allowance.storageBytes / KIB);
  if (capKib != null && kib > capKib) throw new UsageCapError(storageCapMessage(allowance));

  type CounterClient = Pick<typeof prisma, "tenant">;
  const charge = (client: CounterClient) =>
    client.tenant.updateMany({
      where: capKib == null ? { id: args.tenantId } : { id: args.tenantId, storageKibUsed: { lte: capKib - kib } },
      data: { storageKibUsed: { increment: kib } },
    });

  const pathname = args.pathname;
  if (!pathname) {
    if ((await charge(prisma)).count === 0) throw new UsageCapError(storageCapMessage(allowance));
    return bytes;
  }
  return withTenant({ tenantId: args.tenantId }, () =>
    prisma.$transaction(async (tx) => {
      const recorded = await tx.storageReservation.createMany({
        data: [{ tenantId: args.tenantId, pathname, kib }],
        skipDuplicates: true,
      });
      if (recorded.count === 0) {
        const earlier = await tx.storageReservation.findFirst({
          where: { tenantId: args.tenantId, pathname },
          select: { kib: true },
        });
        if (!earlier) throw new UsageCapError("The upload could not be reserved. Please try again.");
        return Math.min(bytes, earlier.kib * KIB);
      }
      // Thrown inside the transaction, so the ledger row above rolls back with it.
      if ((await charge(tx)).count === 0) throw new UsageCapError(storageCapMessage(allowance));
      return bytes;
    }),
  );
}

/**
 * Reserve storage for a file the server writes itself, before the write.
 * Throws UsageCapError when it would pass the allowance. Every server-side
 * blob write a workspace can cause calls this or goes through
 * handlePrivateUpload; tests/platform/storage-cap-coverage.test.ts fails when
 * a new write site does neither.
 */
export async function reserveStoredBytes(tenantId: string, bytes: number): Promise<void> {
  if (bytes <= 0) return;
  await reserveUploadBytes({ tenantId, declaredBytes: bytes, routeGrantBytes: bytes });
}

/** The size the shared upload client declares (lib/private-blob-upload-client.ts). */
export const UPLOAD_BYTES_KEY = "__uploadBytes";

export function declaredUploadBytes(clientPayload: string | null): number | null {
  if (!clientPayload) return null;
  try {
    const parsed: unknown = JSON.parse(clientPayload);
    if (parsed && typeof parsed === "object" && UPLOAD_BYTES_KEY in parsed) {
      const value = (parsed as Record<string, unknown>)[UPLOAD_BYTES_KEY];
      return typeof value === "number" ? value : null;
    }
  } catch {
    return null;
  }
  return null;
}
