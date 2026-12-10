import { prisma, prismaUnsafe } from "./prisma";
import { cookies } from "next/headers";
import { randomBytes } from "crypto";
import bcrypt from "bcryptjs";
import type { PortalSession } from "./portal-types";
import { enterTenantScope } from "./tenant-context";
import { logWarn } from "./logger";

const SESSION_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000; // 30 days
const IDLE_TIMEOUT_MS = 7 * 24 * 60 * 60 * 1000; // 7 days

/**
 * Get the current client session from the cookie.
 * Returns user session, code session, or null.
 */
export async function getClientSession(): Promise<PortalSession> {
  const cookieStore = await cookies();
  const token = cookieStore.get("pe_client_token")?.value;
  if (!token) return null;

  const session = await prismaUnsafe.clientSession.findUnique({
    where: { token },
    include: {
      clientUser: {
        select: { id: true, email: true, name: true, company: true },
      },
    },
  });
  if (!session) return null;

  enterTenantScope({
    tenantId: session.tenantId,
    role: "CLIENT",
    writable: false,
  });

  const now = new Date();

  if (session.expiresAt < now) {
    await prismaUnsafe.clientSession.delete({ where: { token } }).catch((e) => logWarn({ route: "client-auth:session-lifecycle" }, e));
    return null;
  }

  if (now.getTime() - session.lastActive.getTime() > IDLE_TIMEOUT_MS) {
    await prismaUnsafe.clientSession.delete({ where: { token } }).catch((e) => logWarn({ route: "client-auth:session-lifecycle" }, e));
    return null;
  }

  // Update lastActive (fire-and-forget)
  prismaUnsafe.clientSession
    .update({ where: { token }, data: { lastActive: now } })
    .catch((e) => logWarn({ route: "client-auth:session-lifecycle" }, e));

  // Account-based session
  if (session.clientUser) {
    const access = await prismaUnsafe.clientProjectAccess.findMany({
      where: { tenantId: session.tenantId, clientUserId: session.clientUser.id },
      select: { projectId: true },
    });
    return {
      type: "user",
      tenantId: session.tenantId,
      user: session.clientUser,
      projects: access.map((a) => a.projectId),
    };
  }

  // Code-based session
  if (session.projectId) {
    return {
      type: "code",
      tenantId: session.tenantId,
      projectId: session.projectId,
    };
  }

  return null;
}

/**
 * Look up the tenantId for a given projectId via raw SQL.
 *
 * Uses raw SQL to bypass the Prisma extension's tenant-scoping (which
 * would short-circuit a portal lookup since portal sessions have no
 * tenant context yet). This is the bootstrap query that resolves which
 * tenant the request belongs to.
 *
 * Returns null if the project doesn't exist.
 */
async function getTenantIdForProject(
  projectId: string,
): Promise<string | null> {
  const rows = await prisma.$queryRaw<{ tenantId: string }[]>`
    SELECT "tenantId" FROM "Project" WHERE id = ${projectId} LIMIT 1
  `;
  return rows[0]?.tenantId ?? null;
}

/**
 * Check if the current client has access to a specific project.
 *
 * SIDE EFFECT: when access is granted, resolves the project's tenantId
 * and calls `setTenantContext`. This ensures all subsequent Prisma
 * queries in the portal route are auto-scoped by the Prisma extension,
 * matching the admin auth flow (`requireAdminUser` / `getSessionUser`).
 *
 * Without this, portal queries reach the extension with no tenant
 * context and fall back to unscoped reads, relying solely on the
 * route's `where: { projectId }` filter for safety.
 */
export async function hasProjectAccess(projectId: string): Promise<boolean> {
  const session = await getClientSession();
  if (!session) return false;

  let allowed = false;
  if (session.type === "user") {
    allowed = session.projects.includes(projectId);
  } else if (session.type === "code") {
    allowed = session.projectId === projectId;
  }

  if (!allowed) return false;

  // A project only counts if it belongs to the workspace the session was
  // issued in. An access row is stamped with its workspace, but its projectId
  // is a plain reference, so a row pointing at another workspace's project
  // must not open that project.
  const tenantId = await getTenantIdForProject(projectId);
  if (!tenantId || tenantId !== session.tenantId) return false;

  // Portal sessions never carry a userId or accessibleProjectIds:
  // access is per-project, validated above.
  enterTenantScope({ tenantId, role: "CLIENT", writable: false });
  return true;
}

/**
 * Authenticate a client by email + password.
 */
export async function authenticateClient(
  email: string,
  password: string
): Promise<{ id: string; name: string; company: string | null } | null> {
  // Email is unique only per tenant, so several rows can share it. Check
  // every candidate's hash instead of trusting an arbitrary first row. Oldest
  // first, so rows added later for the same address cannot crowd out the
  // original one under the cap.
  const users = await prismaUnsafe.clientUser.findMany({
    where: { email: email.toLowerCase().trim() },
    select: { id: true, name: true, company: true, passwordHash: true },
    orderBy: { createdAt: "asc" },
    take: 10,
  });

  for (const user of users) {
    if (!user.passwordHash) continue;
    const valid = await bcrypt.compare(password, user.passwordHash);
    if (!valid) continue;

    // Update lastLoginAt
    prismaUnsafe.clientUser
      .update({ where: { id: user.id }, data: { lastLoginAt: new Date() } })
      .catch((e) => logWarn({ route: "client-auth:session-lifecycle" }, e));

    return { id: user.id, name: user.name, company: user.company };
  }
  return null;
}

/**
 * Create a session for an authenticated client user.
 */
export async function createClientSession(clientUserId: string): Promise<string> {
  const token = randomBytes(32).toString("hex");
  const expiresAt = new Date(Date.now() + SESSION_MAX_AGE_MS);

  const clientUser = await prismaUnsafe.clientUser.findFirst({
    where: { id: clientUserId },
    select: { tenantId: true },
  });
  if (!clientUser) throw new Error("Client user not found");
  await prismaUnsafe.clientSession.create({
    data: { tenantId: clientUser.tenantId, token, clientUserId, expiresAt, lastActive: new Date() },
  });

  cleanupExpiredClientSessions();
  return token;
}

/**
 * Create a session for an access code.
 */
export async function createCodeSession(
  accessCodeId: string,
  projectId: string
): Promise<string> {
  const token = randomBytes(32).toString("hex");
  const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000); // 24 hours for code sessions

  const accessCode = await prismaUnsafe.clientAccessCode.findFirst({
    where: { id: accessCodeId, projectId },
    select: { tenantId: true },
  });
  if (!accessCode) throw new Error("Access code not found");

  await prismaUnsafe.clientSession.create({
    data: { tenantId: accessCode.tenantId, token, accessCodeId, projectId, expiresAt, lastActive: new Date() },
  });

  return token;
}

/**
 * Delete a client session.
 */
export async function deleteClientSession(token: string): Promise<void> {
  await prismaUnsafe.clientSession.delete({ where: { token } }).catch((e) => logWarn({ route: "client-auth:session-lifecycle" }, e));
}

/**
 * Validate an access code. Returns project info or null.
 */
export async function validateAccessCode(
  code: string
): Promise<{ codeId: string; projectId: string; projectTitle: string } | null> {
  const accessCode = await prismaUnsafe.clientAccessCode.findUnique({
    where: { code: code.toUpperCase().trim() },
    include: { project: { select: { id: true, name: true } } },
  });

  if (!accessCode) return null;

  enterTenantScope({
    tenantId: accessCode.tenantId,
    role: "CLIENT",
    writable: false,
  });

  // Check expiry
  if (accessCode.expiresAt && accessCode.expiresAt < new Date()) return null;

  // Check max uses
  if (accessCode.maxUses && accessCode.useCount >= accessCode.maxUses) return null;

  // Increment use count
  await prismaUnsafe.clientAccessCode.update({
    where: { id: accessCode.id },
    data: { useCount: { increment: 1 } },
  });

  return {
    codeId: accessCode.id,
    projectId: accessCode.project.id,
    projectTitle: accessCode.project.name,
  };
}

/**
 * Generate a setup token for a new client user.
 */
export async function generateSetupToken(clientUserId: string): Promise<string> {
  const setupToken = randomBytes(32).toString("hex");
  const setupTokenExpiresAt = null; // open until used

  await prisma.clientUser.update({
    where: { id: clientUserId },
    data: { setupToken, setupTokenExpiresAt },
  });

  return setupToken;
}

export async function setupClientAccount(
  token: string,
  password: string,
): Promise<
  | { ok: true; sessionToken: string; user: { name: string; company: string | null } }
  | { ok: false; reason: "invalid" | "expired" }
> {
  const user = await prismaUnsafe.clientUser.findUnique({
    where: { setupToken: token },
    select: {
      id: true,
      tenantId: true,
      name: true,
      company: true,
      setupTokenExpiresAt: true,
    },
  });
  if (!user) return { ok: false, reason: "invalid" };
  if (user.setupTokenExpiresAt && user.setupTokenExpiresAt < new Date()) {
    return { ok: false, reason: "expired" };
  }
  const passwordHash = await bcrypt.hash(password, 12);
  await prismaUnsafe.clientUser.update({
    where: { id: user.id },
    data: {
      passwordHash,
      setupToken: null,
      setupTokenExpiresAt: null,
      lastLoginAt: new Date(),
    },
  });
  const sessionToken = await createClientSession(user.id);
  return {
    ok: true,
    sessionToken,
    user: { name: user.name, company: user.company },
  };
}

/**
 * Generate an 8-character alphanumeric access code (uppercase, no ambiguous chars).
 */
export function generateAccessCode(): string {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // no 0/O, 1/I/L
  let code = "";
  const bytes = randomBytes(8);
  for (let i = 0; i < 8; i++) {
    code += chars[bytes[i] % chars.length];
  }
  return code;
}

function cleanupExpiredClientSessions(): void {
  const now = new Date();
  const idleCutoff = new Date(now.getTime() - IDLE_TIMEOUT_MS);

  prismaUnsafe.clientSession
    .deleteMany({
      where: {
        OR: [{ expiresAt: { lt: now } }, { lastActive: { lt: idleCutoff } }],
      },
    })
    .catch((e) => logWarn({ route: "client-auth:session-lifecycle" }, e));
}
