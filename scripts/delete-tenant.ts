/**
 * Remove a workspace and everything in it. The counterpart to
 * scripts/provision-user.ts, which is the only other place a Tenant is made
 * outside signup.
 *
 *   tsx scripts/delete-tenant.ts --tenant-slug acme [--yes]
 *   tsx scripts/delete-tenant.ts --prune-orphaned-accounts [--yes]
 *
 * WHY THIS EXISTS. `prisma.tenant.delete()` on its own is not a workspace
 * delete. Until the migration that ships with this file, only 14 of the 240
 * tenant-scoped models had a foreign key to Tenant, so deleting the Tenant row
 * SUCCEEDED and left every project, client, estimate, call sheet and invoice
 * behind, carrying a tenantId that resolved to nothing. Those rows are
 * invisible to every scoped query, so nothing in the product could ever find
 * them again. A real deletion (a churned customer, a "delete my data" request)
 * would have looked complete and removed almost nothing.
 *
 * The migration wires the 64 ROOT models to Tenant with onDelete: Cascade.
 * Every other scoped model already hung off one of those roots through a
 * cascading relation it had all along, so that alone covers 240 of 240.
 *
 * WHY THE CASCADE IS NOT THE WHOLE ANSWER. Twenty-six relations between
 * scoped models are deliberately onDelete: Restrict, a Client with Estimates,
 * a CrewMember with CrewInvoices, a Vendor with VendorCommitments. Those
 * guards exist to stop somebody deleting a crew member who is owed money, and
 * they are correct. Turning them into Cascade to make workspace deletion work
 * would weaken a real invariant everywhere in order to serve one rare
 * operation. So they stay, and this function deletes in an order that gets
 * past them.
 *
 * HOW IT ORDERS. Not with a hand-written model list, which would rot the first
 * time somebody adds a model. It reads the tenant-scoped models out of the
 * Prisma DMMF and deletes from each in repeated passes: a delete blocked by a
 * Restrict edge throws, is left alone, and succeeds on a later pass once its
 * children are gone. Passes continue until nothing is left or a pass deletes
 * nothing. A model added next year is covered the day it is added.
 *
 * The FK cascade and this function are not redundant. The cascade guarantees
 * the database can never hold an orphan: after this migration a Tenant delete
 * either takes the workspace with it or fails loudly. This function is what
 * makes the delete succeed in the first place.
 *
 * WHAT THE CASCADE CANNOT REACH. Three [PLATFORM] models are unscoped on
 * purpose and so are invisible to everything above:
 *
 *   AuthUser            one login, any number of workspaces. Deleting a
 *                       workspace must not sign out someone who is also in
 *                       another one, so this deletes only the logins left with
 *                       no membership anywhere. PasswordResetToken cascades
 *                       from AuthUser and needs no separate handling.
 *   SignupRequest       carries an email and a password hash, and points at
 *                       the tenant it created through `createdTenantId`, a
 *                       back-reference deliberately not named `tenantId`, so
 *                       nothing scoped touches it.
 *   MarketingLead       public marketing capture, never tied to a workspace.
 *                       Left alone on purpose.
 *
 * Deleting the workspace and leaving a login behind is the failure this exists
 * to prevent: a credential that still authenticates and can never reach
 * anything, which is precisely what a "delete my data" request means to remove.
 *
 * That only holds from here on. A login orphaned by an EARLIER delete cannot be
 * reached this way, because there is no longer a tenant to delete it through:
 * `--prune-orphaned-accounts` is the sweep for those, asking the question from
 * the AuthUser side instead of from a workspace.
 */
import { Prisma } from "@prisma/client";
import { prismaUnsafe } from "../lib/prisma";

export interface DeleteTenantResult {
  /**
   * Rows this function deleted ITSELF, per model, for models that had any.
   *
   * It undercounts, and cannot do otherwise: a child removed by the database
   * through an onDelete: Cascade edge is already gone by the time its own
   * deleteMany runs, so it reports zero. Treat this as a report of the work
   * done, never as proof of what is left. The proof is that the Tenant delete
   * at the end succeeds: with the foreign keys in place, it cannot unless the
   * workspace is genuinely empty.
   */
  deleted: Record<string, number>;
  totalRows: number;
  passes: number;
  /**
   * Emails of the AuthUser logins removed because this workspace was their
   * last one, and of those kept because the person is still in another.
   */
  accountsDeleted: string[];
  accountsKept: string[];
  /** SignupRequest rows removed because the workspace they made is gone. */
  signupRequestsDeleted: number;
}

/** Models carrying a tenantId, read from the schema rather than a list. */
export function tenantScopedModelNames(): string[] {
  return Prisma.dmmf.datamodel.models
    .filter((m) => m.fields.some((f) => f.name === "tenantId"))
    .map((m) => m.name);
}

/** The two operations this needs from any model delegate. */
interface ScopedDelegate {
  deleteMany(args: { where: { tenantId: string } }): Promise<{ count: number }>;
  count(args: { where: { tenantId: string } }): Promise<number>;
}

function delegateFor(model: string): Partial<ScopedDelegate> | undefined {
  const key = model.charAt(0).toLowerCase() + model.slice(1);
  return (prismaUnsafe as unknown as Record<string, Partial<ScopedDelegate>>)[key];
}

/** How a person is identified in a Membership row. */
interface MemberIdentity {
  email: string;
  /** AuthUser id. Native logins store it in Membership.clerkUserId. */
  userId: string;
}

/**
 * Who belonged to this workspace, read BEFORE it is deleted.
 *
 * Membership is the only link between a workspace and a login, and it cascades
 * away with the Tenant, so after the delete there is nothing left to ask.
 */
async function membersOf(tenantId: string): Promise<MemberIdentity[]> {
  const rows = await prismaUnsafe.membership.findMany({
    where: { tenantId },
    select: { email: true, clerkUserId: true },
  });
  return rows.map((r) => ({ email: r.email, userId: r.clerkUserId }));
}

/**
 * Remove the logins this workspace was the last one for.
 *
 * AuthUser is [PLATFORM] and deliberately unscoped: one person, one login, any
 * number of workspaces. So deleting a workspace must NOT delete everyone who
 * was in it: someone who also belongs to another workspace still needs to
 * sign in. It must delete the ones left with nowhere to go, because a login
 * with no membership can still authenticate and can never reach anything: dead
 * credentials that a "delete my data" request has every right to expect gone.
 *
 * Called AFTER the Tenant delete, so the membership counts below already
 * exclude this workspace.
 *
 * PasswordResetToken hangs off AuthUser with onDelete: Cascade, so an
 * outstanding recovery token dies with the account rather than outliving it.
 */
async function deleteOrphanedAccounts(
  members: MemberIdentity[],
): Promise<{ deleted: string[]; kept: string[] }> {
  const deleted: string[] = [];
  const kept: string[] = [];

  for (const member of members) {
    // Match on either column. Email is the stable identity (AuthUser.email is
    // unique), and clerkUserId carries the AuthUser id for native logins;
    // checking both means a row written through either path still counts.
    const elsewhere = await prismaUnsafe.membership.count({
      where: { OR: [{ email: member.email }, { clerkUserId: member.userId }] },
    });
    if (elsewhere > 0) {
      kept.push(member.email);
      continue;
    }
    // deleteMany, not delete: the membership may name someone who never
    // finished signing up, and a missing AuthUser is not an error here.
    const { count } = await prismaUnsafe.authUser.deleteMany({
      where: { OR: [{ email: member.email }, { id: member.userId }] },
    });
    if (count > 0) deleted.push(member.email);
  }

  return { deleted, kept };
}

/**
 * The database refused a delete because a child row still points at the parent.
 *
 * This is the ONLY error the pass loop is built to absorb, and it is not a
 * failure: it means that model's children have not been cleared yet, and a
 * later pass gets it once they are. Measured against PostgreSQL 17 with the
 * documented Restrict edges populated, clearing a workspace raises exactly
 * this and nothing else, five times in the first pass, and finishes in the
 * second.
 *
 * Two shapes, because the SQLSTATE depends on the server version:
 *
 *   P2003   PostgreSQL 16 and 17 raise 23503 foreign_key_violation, which
 *           Prisma maps to a known request error. CI and production see this.
 *   23001   PostgreSQL 18 raises restrict_violation instead for an explicit
 *           RESTRICT edge. Prisma 6 has no mapping for it, so it arrives as an
 *           UNKNOWN request error with the SQLSTATE only in the message. Not
 *           hypothetical: pglite embeds 18, so the local test database raises
 *           it today.
 *
 * Anything this returns false for is not part of the retry design, and is the
 * answer a human needs if the workspace then fails to delete.
 */
export function isConstraintBlock(error: unknown): boolean {
  if (error instanceof Prisma.PrismaClientKnownRequestError) {
    return error.code === "P2003";
  }
  if (error instanceof Prisma.PrismaClientUnknownRequestError) {
    return /code: "(?:23001|23503)"/.test(error.message);
  }
  return false;
}

/**
 * One readable line for an error going into a message.
 *
 * A Prisma error message runs to many lines, most of them a rendered copy of
 * the failing query. The last non-empty line carries the reason, and the code
 * is worth keeping because it is what a reader searches for.
 */
function describeError(error: unknown): string {
  if (!(error instanceof Error)) return String(error);
  const reason =
    error.message
      .split("\n")
      .map((line) => line.trim())
      .filter(Boolean)
      .pop() ?? error.message;
  const code = (error as { code?: unknown }).code;
  return typeof code === "string" ? `${code} ${reason}` : reason;
}

/**
 * Delete every row belonging to `tenantId`, the Tenant itself, and the logins
 * left with no workspace afterwards.
 *
 * Safe to run against a tenant that is already partly gone: it is a delete of
 * whatever remains, not a transaction that assumes a starting state. Returns
 * what it removed so a caller can report or assert on it.
 */
export async function deleteTenant(tenantId: string): Promise<DeleteTenantResult> {
  if (!tenantId?.trim()) throw new Error("deleteTenant requires a tenant id.");

  // Read the membership list first: it cascades away with the Tenant, and it
  // is the only record of who this workspace belonged to.
  const members = await membersOf(tenantId);

  const deleted: Record<string, number> = {};
  const remaining = new Set(tenantScopedModelNames());
  let passes = 0;

  // The first error that was NOT a Restrict block, kept for the throw below.
  // A block is expected and says nothing. Anything else usually IS the story,
  // and the Tenant delete that ends up reporting the failure is downstream of
  // it.
  let firstUnexpected: { model: string; error: unknown } | undefined;

  // Bounded so a genuine cycle cannot spin forever. The deepest chain in the
  // schema is far shorter than this; the loop exits on "no progress" first.
  const MAX_PASSES = 20;
  while (remaining.size > 0 && passes < MAX_PASSES) {
    passes += 1;
    let deletedThisPass = 0;

    for (const model of [...remaining]) {
      const delegate = delegateFor(model);
      if (!delegate?.deleteMany || !delegate.count) {
        remaining.delete(model);
        continue;
      }
      try {
        const { count } = await delegate.deleteMany({ where: { tenantId } });
        if (count > 0) {
          deleted[model] = (deleted[model] ?? 0) + count;
          deletedThisPass += count;
        }
        const left = await delegate.count({ where: { tenantId } });
        if (left === 0) remaining.delete(model);
      } catch (error) {
        // Blocked by a Restrict edge whose children are still present. Leave
        // it in `remaining` and try again once this pass has cleared them.
        //
        // Anything else is still not worth aborting a workspace delete over:
        // a later pass may get past it, and the foreign keys mean the Tenant
        // delete below cannot succeed on a workspace that is not empty, so
        // nothing can pass silently. But it must not be thrown away, because
        // it is what a human needs when that delete does fail. Keep the first.
        if (!isConstraintBlock(error)) {
          firstUnexpected ??= { model, error };
        }
      }
    }

    // No progress and rows still present means an edge nothing can get past.
    // Stop rather than spin; the Tenant delete below then fails loudly with
    // the constraint name, which is the information a human needs.
    if (deletedThisPass === 0) break;
  }

  try {
    await prismaUnsafe.tenant.delete({ where: { id: tenantId } });
  } catch (error) {
    // Where a failure SURFACES is rarely where it STARTED. Every delete above
    // runs under one catch, so a dropped connection, a missing permission or a
    // model that no longer matches the schema is absorbed once per remaining
    // model and then reported here as whatever the last statement happened to
    // hit. Lead with the first real error, and keep this one too: on a healthy
    // connection it is the constraint name that says what is actually stuck.
    if (firstUnexpected) {
      throw new Error(
        `deleteTenant(${tenantId}) could not remove the workspace. The first ` +
          `unexpected error was on ${firstUnexpected.model}: ` +
          `${describeError(firstUnexpected.error)}. The Tenant delete then ` +
          `failed with: ${describeError(error)}`,
        { cause: firstUnexpected.error },
      );
    }
    throw error;
  }

  const accounts = await deleteOrphanedAccounts(members);

  // The signup that made this workspace. SignupRequest is [PLATFORM] and its
  // back-reference is deliberately NOT called tenantId, so nothing above
  // touches it, and it holds an email and a password hash for a workspace
  // that no longer exists, which is exactly what a deletion is asked to remove.
  const { count: signupRequestsDeleted } = await prismaUnsafe.signupRequest.deleteMany({
    where: { createdTenantId: tenantId },
  });

  return {
    deleted,
    totalRows: Object.values(deleted).reduce((sum, n) => sum + n, 0),
    passes,
    accountsDeleted: accounts.deleted,
    accountsKept: accounts.kept,
    signupRequestsDeleted,
  };
}

/**
 * Default minimum age for a prune, in hours.
 *
 * A login with no membership is not always rubbish. scripts/provision-user.ts
 * writes the AuthUser and the Membership as two separate statements rather than
 * one transaction, so between them an account genuinely exists with nowhere to
 * belong. Signup (lib/signup/service.ts) and invite acceptance both do it in
 * one transaction and have no such window, but one caller having it is enough.
 *
 * A day is far longer than that window and far shorter than a leftover is
 * likely to matter, so a prune cannot race a provision, and an account
 * abandoned by a provision that died halfway is still swept up tomorrow.
 */
export const DEFAULT_PRUNE_MIN_AGE_HOURS = 24;

export interface PruneResult {
  /** Emails that were removed, or would be when `dryRun` is false. */
  orphaned: string[];
  /** False only when the accounts were actually deleted. */
  dryRun: boolean;
  /** Accounts newer than the cutoff, held back rather than pruned. */
  tooRecent: number;
}

/**
 * Remove logins that belong to no workspace at all.
 *
 * deleteTenant() takes the login with its last workspace, but only from that
 * point on. It cannot reach an account orphaned by an earlier delete, because
 * there is no longer a tenant to delete it through. This is the sweep for
 * those: it asks the question from the other side, starting at AuthUser rather
 * than at a workspace.
 *
 * Dry by default. It reports what it would remove and changes nothing unless
 * asked, because "delete every account that looks unused" is not a command
 * anybody should be able to give by accident.
 */
export async function pruneOrphanedAccounts(
  options: { olderThanHours?: number; dryRun?: boolean; now?: Date } = {},
): Promise<PruneResult> {
  const {
    olderThanHours = DEFAULT_PRUNE_MIN_AGE_HOURS,
    dryRun = true,
    now = new Date(),
  } = options;

  const cutoff = new Date(now.getTime() - olderThanHours * 60 * 60 * 1000);

  // Every membership identity in one read, rather than a count per account.
  // Membership has no relation to AuthUser to traverse: it carries the email
  // and the id as plain columns, so the join has to happen here.
  const memberships = await prismaUnsafe.membership.findMany({
    select: { email: true, clerkUserId: true },
  });
  const claimedEmails = new Set(memberships.map((m) => m.email));
  const claimedIds = new Set(memberships.map((m) => m.clerkUserId));

  const accounts = await prismaUnsafe.authUser.findMany({
    select: { id: true, email: true, createdAt: true },
  });

  const orphaned: string[] = [];
  let tooRecent = 0;
  for (const account of accounts) {
    if (claimedEmails.has(account.email) || claimedIds.has(account.id)) continue;
    if (account.createdAt > cutoff) {
      tooRecent += 1;
      continue;
    }
    orphaned.push(account.email);
  }

  if (!dryRun && orphaned.length > 0) {
    await prismaUnsafe.authUser.deleteMany({ where: { email: { in: orphaned } } });
  }

  return { orphaned: orphaned.sort(), dryRun, tooRecent };
}

function arg(name: string): string | null {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 && process.argv[i + 1] ? process.argv[i + 1] : null;
}

/** `--prune-orphaned-accounts [--older-than-hours N] [--yes]` */
async function prune(): Promise<void> {
  const hoursArg = arg("older-than-hours");
  const olderThanHours = hoursArg === null ? DEFAULT_PRUNE_MIN_AGE_HOURS : Number(hoursArg);
  if (!Number.isFinite(olderThanHours) || olderThanHours < 0) {
    console.error(`--older-than-hours must be a non-negative number, got "${hoursArg}".`);
    process.exit(1);
  }

  const dryRun = !process.argv.includes("--yes");
  const result = await pruneOrphanedAccounts({ olderThanHours, dryRun });

  if (result.orphaned.length === 0) {
    console.log(
      `No login is orphaned${
        result.tooRecent > 0 ? ` (${result.tooRecent} too recent to judge)` : ""
      }.`,
    );
    return;
  }

  const held = result.tooRecent > 0 ? ` ${result.tooRecent} held back as too recent.` : "";
  if (dryRun) {
    console.log(
      `${result.orphaned.length} login(s) belong to no workspace and are older ` +
        `than ${olderThanHours}h:\n  ${result.orphaned.join("\n  ")}\n` +
        `Nothing was deleted. Re-run with --yes to remove them.${held}`,
    );
    return;
  }
  console.log(`Removed ${result.orphaned.length} login(s): ${result.orphaned.join(", ")}.${held}`);
}

async function main(): Promise<void> {
  if (process.argv.includes("--prune-orphaned-accounts")) return prune();

  const slug = arg("tenant-slug");
  const id = arg("tenant-id");
  if (!slug && !id) {
    console.error(
      "Usage: tsx scripts/delete-tenant.ts --tenant-slug <slug> [--yes]\n" +
        "       tsx scripts/delete-tenant.ts --prune-orphaned-accounts " +
        `[--older-than-hours ${DEFAULT_PRUNE_MIN_AGE_HOURS}] [--yes]`,
    );
    process.exit(1);
  }

  const tenant = await prismaUnsafe.tenant.findFirst({
    where: slug ? { slug } : { id: id! },
    select: { id: true, slug: true, name: true, status: true },
  });
  if (!tenant) {
    console.error(`No tenant matching ${slug ? `slug ${slug}` : `id ${id}`}.`);
    process.exit(1);
  }

  if (!process.argv.includes("--yes")) {
    // Name the people, not just the workspace. Losing a login is the part of
    // this a human is most likely to regret, so it belongs in the prompt
    // rather than in the summary printed once it is already done.
    const members = await membersOf(tenant.id);
    const losing: string[] = [];
    for (const member of members) {
      const elsewhere = await prismaUnsafe.membership.count({
        where: {
          tenantId: { not: tenant.id },
          OR: [{ email: member.email }, { clerkUserId: member.userId }],
        },
      });
      if (elsewhere === 0) losing.push(member.email);
    }
    console.error(
      `Refusing to delete "${tenant.name}" (${tenant.slug}, ${tenant.status}) without --yes.\n` +
        "This removes the workspace and every row in it. There is no undo.\n" +
        (losing.length
          ? `It also removes ${losing.length} login(s) with no other workspace: ${losing.join(", ")}.`
          : "No login loses its last workspace."),
    );
    process.exit(1);
  }

  const result = await deleteTenant(tenant.id);
  console.log(
    `Deleted ${tenant.name} (${tenant.slug}): ${result.totalRows} rows across ` +
      `${Object.keys(result.deleted).length} models in ${result.passes} pass(es).\n` +
      `Accounts removed: ${result.accountsDeleted.join(", ") || "none"}.\n` +
      `Accounts kept (still in another workspace): ${result.accountsKept.join(", ") || "none"}.\n` +
      `Signup requests removed: ${result.signupRequestsDeleted}.`,
  );
}

// Only run the CLI when invoked directly, so importers (tests) do not trigger it.
if (process.argv[1]?.endsWith("delete-tenant.ts")) {
  main()
    .catch((error) => {
      console.error(error);
      process.exit(1);
    })
    .finally(() => prismaUnsafe.$disconnect());
}
