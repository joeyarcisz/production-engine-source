/**
 * Self-serve signup, in two halves separated by a verified email.
 *
 *   1. createSignupRequest() writes ONE SignupRequest row. No Tenant, no
 *      AuthUser, no Membership. An unverified signup therefore owns nothing,
 *      cannot sign in, cannot reach the product, and cannot spend a cent of
 *      AI budget. It is a row and an email.
 *
 *   2. consumeSignupRequest() is the only path that turns that row into a
 *      workspace. It mirrors scripts/provision-user.ts, the reference for
 *      what a correctly formed tenant needs, as one transaction:
 *      Tenant + TenantConfig + AuthUser + OWNER Membership + OnboardingProgress.
 *      Then, OUTSIDE that transaction, it seeds the workspace's own guided
 *      example project so the onboarding hub has something to teach from. See
 *      seedExampleForNewWorkspace for why that half is deliberately not
 *      transactional.
 *
 * TENANCY, THE RISKY PART
 * This is the code that CREATES tenants, so it is explicit about which client
 * sees what. Tenant is a [ROOT] model and AuthUser/SignupRequest are
 * [PLATFORM] models: all three are extension-exempt and are written before any
 * scope exists. TenantConfig, Membership, and OnboardingProgress are [SCOPED],
 * so they are created INSIDE runWithTenant for the tenant we just made, which
 * is what stamps their tenantId. Nothing here reads or writes across tenants,
 * and no id from the request body ever reaches a Prisma write: the only
 * client-supplied values are the strings the customer typed.
 */
import { createHash, randomBytes } from "node:crypto";
import { prisma } from "@/lib/prisma";
import { takeAdvisoryTransactionLock } from "@/lib/sequence-number";
import { seedExampleProjectForTenant } from "@/lib/example-project-seed";
import { logError } from "@/lib/logger";
import { withTenant } from "@/lib/tenant-context";
import { hashPassword } from "@/lib/session-auth";
import { sendEmail } from "@/lib/resend-client";
import { isBlockedTestEmail } from "@/lib/email-blocklist";
import { NO_EXPIRY } from "@/lib/link-expiry";
import {
  documentPrefixFrom,
  isReservedSlug,
  slugBaseFrom,
  slugCandidates,
  validateSignup,
  type SignupInput,
  type SignupValidationError,
} from "./policy";

import {
  decideReferralReward,
  FOUNDING_TRIAL_DAYS,
  foundingSpotsLeft,
  isFoundingTenant,
} from "@/lib/billing/founding";
import { planIntentLabel, withPlanIntent, type PlanIntent } from "@/lib/billing/plan-intent";
import { PLATFORM_REPLY_TO_EMAIL } from "@/lib/platform/mail";
import {
  normalizeSignupEmail,
  signupNetworkKey,
  SIGNUP_NETWORK_LIMIT,
  SIGNUP_NETWORK_WINDOW_DAYS,
} from "./limits";
import { formatPlanPrice, THE_PLAN } from "@/lib/billing/catalog";

const PLATFORM_MAIL_FROM =
  process.env.PE_MAIL_FROM ?? "Production Engine <no-reply@production-engine.com>";

/** Trial length in days. One env knob, safe default. */
export function trialDays(): number {
  const raw = Number(process.env.PE_TRIAL_DAYS);
  if (!Number.isFinite(raw) || raw <= 0) return 14;
  return Math.trunc(raw);
}

/**
 * How long after signup the one reminder falls due, when the address is still
 * unconfirmed. Stamped onto the row at creation (verifyReminderDueAt) so the
 * sweep in lib/signup/verify-reminder.ts reads a due date rather than
 * guessing one, and so rows written before the reminder existed have none.
 */
export const VERIFY_REMINDER_DELAY_MS = 24 * 60 * 60 * 1000;

/** A fresh one-time signup token: the raw value goes in the email, only its hash is stored. */
export function newSignupToken(): { rawToken: string; tokenHash: string } {
  const rawToken = randomBytes(32).toString("base64url");
  return { rawToken, tokenHash: hashSignupToken(rawToken) };
}

export function hashSignupToken(rawToken: string): string {
  return createHash("sha256").update(rawToken).digest("hex");
}

/** IPs are stored only as a hash: abuse forensics without keeping addresses. */
export function hashIp(ip: string): string {
  return createHash("sha256").update(ip).digest("hex");
}

/** The hash stored on a SignupRequest for a request IP, or null if it names no network. */
function networkHash(ip: string | null | undefined): string | null {
  const key = signupNetworkKey(ip);
  return key ? hashIp(key) : null;
}

type DbReader = Pick<typeof prisma, "$queryRaw" | "signupRequest">;

/**
 * True when any login belongs to the same mailbox as this address, so
 * "dana+2@x.co" and "d.ana@gmail.com" are caught by "dana@x.co" and
 * "dana@gmail.com". Done in SQL with LIMIT 1 so no AuthUser rows reach JS. It
 * mirrors normalizeSignupEmail in lib/signup/limits.ts. The domain is compared
 * first, so the scan only does the local-part work on that domain's logins.
 */
export async function mailboxHasLogin(db: DbReader, email: string): Promise<boolean> {
  const normalized = normalizeSignupEmail(email);
  const at = normalized.indexOf("@");
  if (at < 0) return false;
  const local = normalized.slice(0, at);
  const domain = normalized.slice(at + 1);
  const rows = await db.$queryRaw<{ id: string }[]>`
    SELECT "id" FROM "AuthUser"
    WHERE (CASE WHEN substring(lower("email") from position('@' in "email") + 1) IN ('gmail.com', 'googlemail.com')
                THEN 'gmail.com'
                ELSE substring(lower("email") from position('@' in "email") + 1) END) = ${domain}
      AND (CASE WHEN substring(lower("email") from position('@' in "email") + 1) IN ('gmail.com', 'googlemail.com')
                THEN replace(split_part(substring(lower("email") for position('@' in "email") - 1), '+', 1), '.', '')
                ELSE split_part(substring(lower("email") for position('@' in "email") - 1), '+', 1) END) = ${local}
    LIMIT 1
  `;
  return rows.length > 0;
}

/**
 * True when this network already opened SIGNUP_NETWORK_LIMIT workspaces inside
 * the window. A null hash names no network and is never limited. `exceptId`
 * leaves out the request being checked.
 */
async function networkAtLimit(
  db: DbReader,
  ipHash: string | null,
  exceptId?: string,
): Promise<boolean> {
  if (!ipHash) return false;
  const since = new Date(Date.now() - SIGNUP_NETWORK_WINDOW_DAYS * 24 * 60 * 60 * 1000);
  const opened = await db.signupRequest.count({
    where: {
      ipHash,
      createdTenantId: { not: null },
      consumedAt: { gte: since },
      ...(exceptId ? { id: { not: exceptId } } : {}),
    },
  });
  return opened >= SIGNUP_NETWORK_LIMIT;
}

export type CreateSignupOutcome =
  | { status: "invalid"; error: SignupValidationError }
  /** A fresh request was written and a verification link should be sent. */
  | { status: "pending"; rawToken: string; email: string; companyName: string }
  /**
   * The address already has a login. No row is written and no workspace can be
   * created from this path, the caller still returns the SAME public response
   * as "pending", so the endpoint never confirms whether an email exists.
   */
  | { status: "existing_account"; email: string }
  /** This network already opened its share of workspaces. Nothing is written or sent. */
  | { status: "network_limit" };

/**
 * Step 1. Validate, then persist one unverified request.
 *
 * Re-submitting the same address supersedes any earlier unconsumed request, so
 * a customer who lost the first email just asks again rather than accumulating
 * live tokens.
 */
export async function createSignupRequest(
  input: SignupInput,
  context: { ip?: string } = {},
): Promise<CreateSignupOutcome> {
  const validated = validateSignup(input, { isBlockedEmail: isBlockedTestEmail });
  if (!validated.ok) return { status: "invalid", error: validated.error };
  const value = validated.value;

  // AuthUser is the global login identity. If one exists, this path stops:
  // signup must never touch an existing account's password, and must never
  // silently attach a new workspace to somebody else's login.
  // The check is by mailbox, so an alias of a login's address counts as it.
  if (await mailboxHasLogin(prisma, value.email)) {
    return { status: "existing_account", email: value.email };
  }

  const ipHash = networkHash(context.ip);
  if (await networkAtLimit(prisma, ipHash)) return { status: "network_limit" };

  const { rawToken, tokenHash } = newSignupToken();
  const passwordHash = await hashPassword(input.password);
  const now = new Date();

  await prisma.$transaction([
    prisma.signupRequest.updateMany({
      where: { email: value.email, consumedAt: null },
      data: { consumedAt: now },
    }),
    prisma.signupRequest.create({
      data: {
        email: value.email,
        companyName: value.companyName,
        fullName: value.fullName,
        passwordHash,
        tokenHash,
        homeMarket: value.homeMarket,
        ianaTimezone: value.ianaTimezone,
        companyWebsite: value.companyWebsite,
        heardAboutUs: value.heardAboutUs,
        referrerSlug: value.referrerSlug,
        ipHash,
        expiresAt: NO_EXPIRY,
        verifyReminderDueAt: new Date(now.getTime() + VERIFY_REMINDER_DELAY_MS),
      },
    }),
  ]);

  return {
    status: "pending",
    rawToken,
    email: value.email,
    companyName: value.companyName,
  };
}

export type ConsumeSignupOutcome =
  | { status: "invalid" }
  | { status: "account_exists" }
  /** The request's network hit its limit since the link was sent. The token is left unused. */
  | { status: "network_limit" }
  | {
      status: "created";
      tenantId: string;
      /** The website given at signup, for the post-verify brand import. */
      companyWebsite: string | null;
      tenantSlug: string;
      tenantName: string;
      userId: string;
      email: string;
      tokenVersion: number;
      /**
       * The workspace's guided example, or null if seeding it failed. Null is
       * a degraded but usable workspace, never a failed signup: see
       * seedExampleForNewWorkspace below.
       */
      exampleProjectId: string | null;
      /**
       * Founding 100: the founder whose referral link this signup came
       * through, when it earned them a month. Null when no month moved.
       */
      referralCredit: ReferralCredit | null;
    };

export interface ReferralCredit {
  tenantId: string;
  tenantName: string;
  tenantSlug: string;
  freeUntil: Date;
}

type TxClient = Parameters<Parameters<typeof prisma.$transaction>[0]>[0];

/** Claim the first free slug. Tenant.slug is globally unique by design. */
async function claimSlug(tx: TxClient, base: string): Promise<string | null> {
  const candidates = slugCandidates(base);
  const taken = await tx.tenant.findMany({
    where: { slug: { in: candidates } },
    select: { slug: true },
  });
  const used = new Set(taken.map((row) => row.slug));
  return candidates.find((slug) => !used.has(slug)) ?? null;
}

/**
 * Step 2. Consume a verification token and build the workspace.
 *
 * Replay-safe: the token is consumed with a conditional updateMany, so two
 * clicks of the same link produce one workspace and one "invalid" result.
 */
export async function consumeSignupRequest(
  rawToken: string,
): Promise<ConsumeSignupOutcome> {
  const outcome = await createWorkspace(rawToken);
  if (outcome.status !== "created") return outcome;
  return {
    ...outcome,
    exampleProjectId: await seedExampleForNewWorkspace(outcome.tenantId),
  };
}

/**
 * Seed the workspace's guided example, AFTER the tenant transaction commits.
 *
 * Two constraints pull in opposite directions, and this is where the trade is
 * made:
 *
 *   A failed seed must not fail the signup. The fixture is ~60 rows across ~45
 *   models; inside the tenant transaction one bad write would roll back the
 *   Tenant, the AuthUser and the Membership, and a customer who already
 *   verified their email would be left with a consumed, single-use token and
 *   no account. Losing a training project is a bad first day; losing the
 *   workspace is losing the customer. So it runs outside the transaction, and
 *   the error is swallowed at this boundary and nowhere else.
 *
 *   A tenant with no example must not be invisible. Swallowing the error
 *   quietly is how the ORIGINAL defect survived: the onboarding hub degrades
 *   to "no guided example" with nothing on screen and nothing in the logs, so
 *   nobody could tell the difference between a tenant that opted out and a
 *   tenant that was silently short-changed. So the failure is reported through
 *   logError (which forwards to the error monitor) with the tenant id, and the
 *   outcome carries a null `exampleProjectId` rather than pretending.
 *
 * The seeder is idempotent, so the repair is simply
 * `npm run seed:example-project -- --tenant <slug>`.
 */
async function seedExampleForNewWorkspace(tenantId: string): Promise<string | null> {
  try {
    return await seedExampleProjectForTenant(tenantId);
  } catch (error) {
    logError(
      {
        route: "lib/signup/service.consumeSignupRequest",
        tenantId,
        repair: "npm run seed:example-project -- --tenant <slug>",
      },
      error,
    );
    return null;
  }
}

type CreatedWorkspace = Omit<
  Extract<ConsumeSignupOutcome, { status: "created" }>,
  "exampleProjectId"
>;

async function createWorkspace(
  rawToken: string,
): Promise<
  | { status: "invalid" }
  | { status: "account_exists" }
  | { status: "network_limit" }
  | CreatedWorkspace
> {
  if (!rawToken) return { status: "invalid" };
  const tokenHash = hashSignupToken(rawToken);
  const now = new Date();

  return prisma.$transaction(async (tx) => {
    // The sign-up rate limit lets someone collect links and use them later, so
    // the network limit is checked again here, BEFORE the token is claimed: a
    // refused link stays unused.
    const pending = await tx.signupRequest.findUnique({
      where: { tokenHash },
      select: { id: true, ipHash: true, consumedAt: true },
    });
    // Links from one network clicked at the same moment would each count the
    // others as not yet opened, so they take turns until this one commits.
    if (pending?.ipHash && !pending.consumedAt) {
      await takeAdvisoryTransactionLock(tx, `signup:network:${pending.ipHash}`);
    }
    if (pending && !pending.consumedAt && (await networkAtLimit(tx, pending.ipHash, pending.id))) {
      return { status: "network_limit" as const };
    }

    const claimed = await tx.signupRequest.updateMany({
      where: { tokenHash, consumedAt: null, expiresAt: { gt: now } },
      data: { consumedAt: now },
    });
    if (claimed.count !== 1) return { status: "invalid" as const };

    const request = await tx.signupRequest.findUnique({ where: { tokenHash } });
    if (!request) return { status: "invalid" as const };

    // Race guard: the address may have acquired a login between request and
    // click. Never overwrite an existing identity's password.
    // Checked by mailbox, so two aliases requested before either was consumed
    // cannot both open a workspace.
    if (await mailboxHasLogin(tx, request.email)) {
      return { status: "account_exists" as const };
    }

    const slug = await claimSlug(tx, slugBaseOf(request));
    if (!slug) return { status: "invalid" as const };

    // Every new account is a paid account (owner decision 2026-11-17). The
    // workspace opens read-only, AWAITING_PAYMENT, with no trial date, and the
    // confirm step sends its owner to Stripe Checkout; the subscription sync
    // makes it ACTIVE. Only an open Founding 100 spot (lib/billing/founding.ts,
    // closed since that date) still starts Studio on its 90-day trial.
    const founding = (await foundingSpotsLeft(tx)) > 0;
    const tenant = await tx.tenant.create({
      data: {
        slug,
        name: request.companyName,
        ...(founding
          ? {
              planTier: "PRODUCTION" as const,
              status: "TRIALING" as const,
              trialEndsAt: new Date(now.getTime() + FOUNDING_TRIAL_DAYS * 24 * 60 * 60 * 1000),
            }
          : { status: "AWAITING_PAYMENT" as const }),
      },
      select: { id: true, slug: true, name: true },
    });

    // Founding 100 referral: a company that takes a founding spot through a
    // founder's link adds a month to that founder's free run (capped at a year
    // from their signup). A trialing founder with no subscription gets it here,
    // and the write re-asserts the end date it read, so it cannot race the
    // nightly sweep into a double move. Two cases are left open for the nightly
    // pass in lib/billing/founding-referrals.ts: a founder on a trialing
    // subscription, whose trial end Stripe owns (a Stripe call does not belong
    // inside this transaction), and a write that lost that race. Every other
    // referral is settled here.
    let referralCredit: ReferralCredit | null = null;
    let rewardOpen = false;
    if (founding && request.referrerSlug && request.referrerSlug !== tenant.slug) {
      const referrer = await tx.tenant.findUnique({
        where: { slug: request.referrerSlug },
        select: {
          id: true,
          name: true,
          slug: true,
          status: true,
          createdAt: true,
          trialEndsAt: true,
          stripeSubscriptionId: true,
          subscriptionTrialEnd: true,
        },
      });
      if (referrer?.trialEndsAt && (await isFoundingTenant(referrer, tx))) {
        if (referrer.status === "TRIALING" && !referrer.stripeSubscriptionId) {
          const next = decideReferralReward({
            createdAt: referrer.createdAt,
            trialEndsAt: referrer.trialEndsAt,
            now,
          });
          if (next) {
            const moved = await tx.tenant.updateMany({
              where: {
                id: referrer.id,
                status: "TRIALING",
                stripeSubscriptionId: null,
                trialEndsAt: referrer.trialEndsAt,
              },
              data: { trialEndsAt: next },
            });
            if (moved.count === 1) {
              referralCredit = {
                tenantId: referrer.id,
                tenantName: referrer.name,
                tenantSlug: referrer.slug,
                freeUntil: next,
              };
            } else {
              rewardOpen = true;
            }
          }
        } else if (
          referrer.status === "ACTIVE" &&
          referrer.stripeSubscriptionId &&
          referrer.subscriptionTrialEnd &&
          referrer.subscriptionTrialEnd > now
        ) {
          rewardOpen = true;
        }
      }
    }

    const user = await tx.authUser.create({
      data: {
        email: request.email,
        name: request.fullName,
        passwordHash: request.passwordHash,
      },
      select: { id: true, email: true, tokenVersion: true },
    });

    // SCOPED rows. Created INSIDE the new tenant's scope: the scoping
    // extension re-stamps tenantId from the ambient context, and that value is
    // the authority. The explicit tenantId below satisfies the generated type
    // and documents intent (same pattern as lib/onboarding.ts); it cannot put
    // a row in a different workspace than the scope we just entered.
    await withTenant({ tenantId: tenant.id, writable: true }, async () => {
      await tx.tenantConfig.create({
        data: {
          tenantId: tenant.id,
          companyName: request.companyName,
          homeMarket: request.homeMarket,
          ianaTimezone: request.ianaTimezone,
          websiteUrl: request.companyWebsite,
          heardAboutUs: request.heardAboutUs,
          documentNumberPrefix: documentPrefixOf(request),
        },
      });
      await tx.membership.create({
        data: {
          tenantId: tenant.id,
          clerkUserId: user.id,
          email: user.email,
          role: "OWNER",
        },
      });
      await tx.onboardingProgress.create({
        data: { tenantId: tenant.id, userId: user.id },
      });
    });

    await tx.signupRequest.update({
      where: { tokenHash },
      data: {
        createdTenantId: tenant.id,
        ...(request.referrerSlug && !rewardOpen ? { rewardSettledAt: now } : {}),
      },
    });

    return {
      status: "created" as const,
      tenantId: tenant.id,
      companyWebsite: request.companyWebsite,
      tenantSlug: tenant.slug,
      tenantName: tenant.name,
      userId: user.id,
      email: user.email,
      tokenVersion: user.tokenVersion,
      referralCredit,
    };
  });
}

/**
 * Derived at consume time rather than stored, so the slug rules can change
 * without stale rows carrying an old shape.
 */
function slugBaseOf(request: { companyName: string }): string {
  const base = slugBaseFrom(request.companyName);
  return isReservedSlug(base) ? `${base}-workspace` : base;
}

function documentPrefixOf(request: { companyName: string }): string {
  return documentPrefixFrom(request.companyName);
}

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

export async function sendSignupVerificationEmail(
  args: {
    email: string;
    companyName: string;
    rawToken: string;
    baseUrl: string;
    /** A plan picked on /pricing. The link carries it so checkout can open after confirming. */
    plan?: PlanIntent | null;
    /**
     * The one follow-up sent about a day later to an address that never
     * confirmed (lib/signup/verify-reminder.ts). Same link shape, same sender;
     * the copy says it is a second ask and that this link replaces the first.
     */
    reminder?: boolean;
  },
  deps: { send?: typeof sendEmail } = {},
) {
  const send = deps.send ?? sendEmail;
  const reminder = args.reminder === true;
  const plan = args.plan ?? null;
  const url = withPlanIntent(
    `${args.baseUrl}/signup/verify/${encodeURIComponent(args.rawToken)}`,
    plan,
  );
  // With a plan, confirming goes on to checkout, so the email names the plan
  // and its button says what the page's button says.
  const intro = reminder
    ? `You asked for a ${escapeHtml(args.companyName)} workspace on Production Engine, and this address is not confirmed yet. Nothing is set up until it is. Confirm it to open the workspace and choose its plan.`
    : plan
      ? `Confirm this address to open the ${escapeHtml(args.companyName)} workspace, then checkout opens for ${escapeHtml(planIntentLabel(plan))}.`
      : `Confirm this address to open the ${escapeHtml(args.companyName)} workspace and choose its plan.`;
  const action = plan ? "Confirm and go to checkout" : "Confirm and open workspace";
  // Founding 100: the import bonus is fulfilled by hand, so the email says how
  // to claim it, and replies land in the platform inbox. A plan picker is on
  // the way to checkout for the plan they chose, so like the /signup page this
  // email leaves the founding offer out, and with it the reply-to it invites.
  const founding = !plan && (await foundingSpotsLeft().catch(() => 0)) > 0;
  const foundingNote = founding
    ? `<p style="line-height:1.6;border-left:2px solid #e0e0e0;padding-left:12px"><strong>You are claiming a Founding 100 spot:</strong> Production Engine free until a client pays you through it (at least ${FOUNDING_TRIAL_DAYS} days, up to a year), then ${formatPlanPrice(THE_PLAN.monthlyCents)} a month for your whole team. AI estimates run on credits you buy, and the bank feed starts with that first payment. Want your last 3 jobs imported? Reply to this email with the budgets, crew lists and schedules (any format) and we will load them into your workspace.</p>`
    : "";
  const html =
    `<!doctype html><html><body style="font-family:Helvetica,Arial,sans-serif;background:#0a0a0a;color:#e0e0e0;margin:0;padding:32px">` +
    `<div style="max-width:560px;margin:0 auto;background:#0f0f0f;border:1px solid #303030;padding:32px">` +
    `<div style="font-size:11px;letter-spacing:3px;text-transform:uppercase;color:#999;margin-bottom:16px">Production Engine</div>` +
    `<h1 style="font-size:24px;text-transform:uppercase;color:#fff;margin:0 0 24px">${reminder ? "Your workspace is waiting" : "Confirm your workspace"}</h1>` +
    `<p style="line-height:1.6">${intro}</p>` +
    foundingNote +
    `<div style="margin:32px 0"><a href="${escapeHtml(url)}" style="display:inline-block;background:#e0e0e0;color:#000;padding:14px 28px;text-decoration:none;font-weight:bold;text-transform:uppercase;letter-spacing:2px;font-size:13px">${action}</a></div>` +
    `<p style="font-size:13px;color:#999;line-height:1.6">${
      reminder
        ? "This link works once and replaces the one in our first email. If you did not request a Production Engine workspace, ignore this email: nothing was created, and we will not write again."
        : "This link works once. If you did not request a Production Engine workspace, ignore this email: nothing was created."
    }</p>` +
    `</div></body></html>`;
  return send(
    {
      from: PLATFORM_MAIL_FROM,
      to: args.email,
      ...(founding ? { replyTo: PLATFORM_REPLY_TO_EMAIL } : {}),
      subject: reminder
        ? "Your Production Engine workspace is waiting"
        : "Confirm your Production Engine workspace",
      html,
    },
    {
      route: reminder
        ? "lib/signup/verify-reminder.runVerifyReminderSweep"
        : "lib/signup/service.sendSignupVerificationEmail",
      platform: true,
    },
  );
}

/**
 * Sent when someone tries to sign up with an address that already has a login.
 * Keeps the public response identical for both cases while still telling the
 * real owner of the mailbox what happened.
 */
export async function sendExistingAccountEmail(args: {
  email: string;
  baseUrl: string;
  /** A plan picked on /pricing. Sign-in carries it on to checkout. */
  plan?: PlanIntent | null;
}) {
  const signInUrl = withPlanIntent(`${args.baseUrl}/sign-in`, args.plan ?? null);
  const html =
    `<!doctype html><html><body style="font-family:Helvetica,Arial,sans-serif;background:#0a0a0a;color:#e0e0e0;margin:0;padding:32px">` +
    `<div style="max-width:560px;margin:0 auto;background:#0f0f0f;border:1px solid #303030;padding:32px">` +
    `<div style="font-size:11px;letter-spacing:3px;text-transform:uppercase;color:#999;margin-bottom:16px">Production Engine</div>` +
    `<h1 style="font-size:24px;text-transform:uppercase;color:#fff;margin:0 0 24px">You already have an account</h1>` +
    `<p style="line-height:1.6">Someone asked to create a Production Engine workspace with this address, and this mailbox already has a login. No new workspace was created and nothing changed.</p>` +
    `<div style="margin:32px 0"><a href="${escapeHtml(signInUrl)}" style="display:inline-block;background:#e0e0e0;color:#000;padding:14px 28px;text-decoration:none;font-weight:bold;text-transform:uppercase;letter-spacing:2px;font-size:13px">Sign in</a></div>` +
    `<p style="font-size:13px;color:#999;line-height:1.6">Forgot the password? Use the reset link on the sign-in page.</p>` +
    `</div></body></html>`;
  return sendEmail(
    {
      from: PLATFORM_MAIL_FROM,
      to: args.email,
      subject: "Your Production Engine account already exists",
      html,
    },
    { route: "lib/signup/service.sendExistingAccountEmail", platform: true },
  );
}
