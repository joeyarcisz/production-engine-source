/**
 * Owner-provision a workspace login (native auth, no self-signup in beta).
 * Creates/updates: Tenant (+ minimal TenantConfig), AuthUser, and an OWNER (or
 * given-role) Membership linking them. Idempotent on email + tenant slug.
 *
 *   tsx scripts/provision-user.ts \
 *     --email joey@example.com --name "Joey" \
 *     --tenant-slug glm --tenant-name "Geared Like A Machine" \
 *     [--role OWNER] [--market DFW] [--doc-prefix GLM] [--password '...'] \
 *     [--billing-status CANCELED|ACTIVE] [--plan-tier STUDIO|PRODUCTION|AGENCY]
 *
 * Prints the password ONCE when one is generated. Uses the same scrypt hasher
 * as the login route.
 *
 * --billing-status applies whether the tenant is new or already exists. Omit it
 * and an existing tenant keeps the status it has (a new one starts CANCELED).
 *
 * --plan-tier behaves the same way, and is what decides how many people can
 * actually use the workspace. Seats come from the tier: Producer (STUDIO) is a
 * one-seat plan for a solo producer, Studio (PRODUCTION) holds five, Company
 * (AGENCY) fifteen. Omitting the flag leaves an existing tenant alone and gives
 * a new one the schema default, STUDIO.
 *
 * That default is the right one for the tier's named customer and the wrong one
 * for everybody else, because provisioning cannot know who is on the other end.
 * A production company onboarded without this flag gets a workspace that
 * refuses its second teammate, and the refusal is correct: the plan really does
 * hold one seat. Pass --plan-tier PRODUCTION when the workspace belongs to a
 * company rather than a person.
 */
import type { PlanTierKey } from "@prisma/client";

import { randomBytes } from "node:crypto";
import { PUBLIC_PLANS } from "../lib/billing/catalog";
import { prismaUnsafe } from "../lib/prisma";
import { hashPassword } from "../lib/session-auth";

function arg(name: string): string | null {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 && process.argv[i + 1] ? process.argv[i + 1] : null;
}

/** The CLI's accepted --plan-tier values, and the seat count each one buys. */
const PLAN_TIER_KEYS: readonly PlanTierKey[] = PUBLIC_PLANS.map((plan) => plan.key);

function seatsFor(key: PlanTierKey): number {
  return PUBLIC_PLANS.find((plan) => plan.key === key)?.includedSeats ?? 1;
}

export function generatePassword(): string {
  // 20 chars from an unambiguous alphabet.
  const alphabet = "ABCDEFGHJKMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789";
  const bytes = randomBytes(20);
  let out = "";
  for (const b of bytes) out += alphabet[b % alphabet.length];
  return out;
}

export interface ProvisionUserOptions {
  email: string;
  tenantSlug: string;
  tenantName: string;
  name?: string | null;
  role?: "OWNER" | "ADMIN" | "MEMBER";
  market?: string;
  docPrefix?: string;
  /** Omit to generate one; the caller gets it back on the result. */
  password?: string;
  billingStatus?: "CANCELED" | "ACTIVE";
  /** Seats come from the tier. Omit to leave an existing tenant untouched. */
  planTier?: PlanTierKey;
  /** Only the CLI's demo-account guard sets this. */
  forceDemoRotation?: boolean;
}

export interface ProvisionUserResult {
  tenantId: string;
  tenantSlug: string;
  tenantName: string;
  userId: string;
  email: string;
  role: "OWNER" | "ADMIN" | "MEMBER";
  billingStatus: "CANCELED" | "ACTIVE";
  planTier: PlanTierKey;
  password: string;
  /** True when `password` was generated here rather than supplied. */
  generated: boolean;
  /** True when the AuthUser row already existed before this call. */
  preexisting: boolean;
}

/**
 * The provisioning transaction itself, callable from other scripts (the CI
 * e2e tenant seed uses it) so there is exactly one path that creates a
 * Tenant + TenantConfig + AuthUser + Membership.
 */
export async function provisionUser(
  options: ProvisionUserOptions
): Promise<ProvisionUserResult> {
  const email = options.email.trim().toLowerCase();
  const tenantSlug = options.tenantSlug.trim();
  const tenantName = options.tenantName.trim();
  if (!email || !tenantSlug || !tenantName) {
    throw new Error("provisionUser requires email, tenantSlug, and tenantName");
  }
  const name = options.name?.trim() || null;
  const role = options.role ?? "OWNER";
  const market = options.market?.trim() || "DFW";
  const docPrefix = options.docPrefix?.trim() || tenantSlug.toUpperCase();
  const generated = !options.password;
  const password = options.password ?? generatePassword();
  // Owner order 2026-07-14: demo@'s password is Joey's saved credential.
  // Rotating it locked him out three times. Agent sessions provision a
  // throwaway account instead (and delete it after).
  if (!generated && email === "demo@production-engine.com" && !options.forceDemoRotation) {
    throw new Error(
      "Refusing to change the password for demo@production-engine.com (owner order 2026-07-14: it is Joey's saved login). " +
        "Provision a throwaway claude-verify-<slug> account for verification/screenshots and delete it afterward. " +
        "Pass --force-demo-rotation only on Joey's explicit ask."
    );
  }
  // Asked-for vs defaulted matters on an EXISTING tenant. Writing the resolved
  // value unconditionally would demote a live TRIALING (self-serve signup, see
  // lib/signup/service.ts) or ACTIVE workspace to CANCELED on every re-provision
  // that omitted the flag. So: the default seeds `create`, and only an explicit
  // billingStatus writes `update`.
  const billingStatusRequested = options.billingStatus !== undefined;
  const billingStatus = options.billingStatus ?? "CANCELED";
  if (billingStatus !== "CANCELED" && billingStatus !== "ACTIVE") {
    throw new Error("billingStatus must be CANCELED or ACTIVE");
  }

  // Same asked-for vs defaulted rule as billingStatus above, for the same
  // reason: writing the resolved value unconditionally would silently demote a
  // five-seat workspace to one seat on any re-provision that omitted the flag,
  // and the first symptom would be a teammate who can no longer sign in.
  const planTierRequested = options.planTier !== undefined;
  const planTier = options.planTier;

  const tenant = await prismaUnsafe.tenant.upsert({
    where: { slug: tenantSlug },
    create: {
      slug: tenantSlug,
      name: tenantName,
      status: billingStatus,
      // Omitted rather than defaulted here, so the schema default stays the one
      // place STUDIO is written down.
      ...(planTier ? { planTier } : {}),
    },
    update: {
      name: tenantName,
      ...(billingStatusRequested ? { status: billingStatus } : {}),
      ...(planTierRequested && planTier ? { planTier } : {}),
    },
  });

  await prismaUnsafe.tenantConfig.upsert({
    where: { tenantId: tenant.id },
    create: {
      tenantId: tenant.id,
      companyName: tenantName,
      homeMarket: market,
      documentNumberPrefix: docPrefix,
    },
    update: {},
  });

  const passwordHash = await hashPassword(password);
  const before = await prismaUnsafe.authUser.findUnique({
    where: { email },
    select: { id: true },
  });
  const user = await prismaUnsafe.authUser.upsert({
    where: { email },
    create: { email, name, passwordHash },
    // Re-running with --password rotates it; without, keeps the old hash.
    update: generated
      ? { ...(name ? { name } : {}) }
      : { passwordHash, tokenVersion: { increment: 1 }, ...(name ? { name } : {}) },
  });

  await prismaUnsafe.membership.upsert({
    where: { tenantId_clerkUserId: { tenantId: tenant.id, clerkUserId: user.id } },
    create: { tenantId: tenant.id, clerkUserId: user.id, email, role },
    update: { role },
  });

  return {
    tenantId: tenant.id,
    tenantSlug: tenant.slug,
    tenantName: tenant.name,
    userId: user.id,
    email,
    role,
    billingStatus: tenant.status as "CANCELED" | "ACTIVE",
    planTier: tenant.planTier,
    password,
    generated,
    preexisting: Boolean(before),
  };
}

async function main() {
  const email = arg("email")?.trim().toLowerCase();
  const tenantSlug = arg("tenant-slug")?.trim();
  const tenantName = arg("tenant-name")?.trim();
  if (!email || !tenantSlug || !tenantName) {
    throw new Error(
      "Usage: --email <email> --tenant-slug <slug> --tenant-name <name> [--name] [--role] [--market] [--doc-prefix] [--password] [--billing-status CANCELED|ACTIVE] [--plan-tier STUDIO|PRODUCTION|AGENCY]"
    );
  }
  const billingStatusArg = arg("billing-status")?.toUpperCase();
  if (billingStatusArg && billingStatusArg !== "CANCELED" && billingStatusArg !== "ACTIVE") {
    throw new Error("--billing-status must be CANCELED or ACTIVE");
  }

  const planTierArg = arg("plan-tier")?.toUpperCase();
  if (planTierArg && !PLAN_TIER_KEYS.includes(planTierArg as PlanTierKey)) {
    throw new Error(`--plan-tier must be one of ${PLAN_TIER_KEYS.join(", ")}`);
  }

  const result = await provisionUser({
    email,
    tenantSlug,
    tenantName,
    name: arg("name"),
    role: (arg("role")?.toUpperCase() ?? "OWNER") as "OWNER" | "ADMIN" | "MEMBER",
    market: arg("market") ?? undefined,
    docPrefix: arg("doc-prefix") ?? undefined,
    password: arg("password") ?? undefined,
    // Undefined, not "CANCELED", when the flag is absent: a new tenant still
    // gets CANCELED from the create default, and an existing one keeps the
    // status it already has.
    billingStatus: billingStatusArg as "CANCELED" | "ACTIVE" | undefined,
    planTier: planTierArg as PlanTierKey | undefined,
    forceDemoRotation: process.argv.includes("--force-demo-rotation"),
  });

  console.log(`Workspace : ${result.tenantName} (${result.tenantSlug})`);
  console.log(`User      : ${result.email} (${result.role})`);
  console.log(`Billing   : ${result.billingStatus}`);
  const seats = seatsFor(result.planTier);
  console.log(`Plan      : ${result.planTier} (${seats} seat${seats === 1 ? "" : "s"})`);
  if (result.generated) {
    if (result.preexisting) {
      console.log("Password  : unchanged (account already existed; use --password to rotate)");
    } else {
      console.log(`Password  : ${result.password}  <- SAVE THIS NOW (newly generated)`);
    }
  } else {
    console.log("Password  : set from --password");
  }
}

// Only run the CLI when this file is the entrypoint; the e2e seed imports
// provisionUser() from here.
const invokedDirectly = process.argv[1]?.replace(/\\/g, "/").endsWith("scripts/provision-user.ts");
if (invokedDirectly) {
  main()
    .then(() => prismaUnsafe.$disconnect())
    .catch(async (err) => {
      console.error(err);
      await prismaUnsafe.$disconnect();
      process.exit(1);
    });
}
