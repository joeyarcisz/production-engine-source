/**
 * Server-side platform-owner guard for /platform pages (native sessions since
 * 2026-07-09). Verifies the pe_session cookie, checks the AuthUser id against
 * the owner allowlist, and calls notFound() for everyone else, 404, not 403,
 * so the console's existence isn't advertised to non-owners.
 *
 * Returns the owner's AuthUser id on success so pages can log/attribute.
 * PLATFORM_OWNER_USER_IDS therefore holds AuthUser ids now.
 */
import { notFound } from "next/navigation";
import { NextResponse } from "next/server";
import { getSession, tenantContextFromSession } from "../app-auth";
import { isPlatformOwner } from "./access";

type PlatformSession = NonNullable<Awaited<ReturnType<typeof getSession>>>;

type PlatformOwnerGuardDependencies = {
  loadSession: () => Promise<PlatformSession | null>;
  loadCurrentContext: (session: PlatformSession) => Promise<unknown | null>;
  ownerCheck: (userId: string | null | undefined) => boolean;
  deny: () => never;
};

type PlatformOwnerApiGuardDependencies = Omit<
  PlatformOwnerGuardDependencies,
  "deny"
>;

export async function requirePlatformOwner(): Promise<string> {
  return requirePlatformOwnerWithDependencies({
    loadSession: () => getSession().catch(() => null),
    loadCurrentContext: (session) => tenantContextFromSession(session).catch(() => null),
    ownerCheck: isPlatformOwner,
    deny: notFound,
  });
}

export async function requirePlatformOwnerWithDependencies({
  loadSession,
  loadCurrentContext,
  ownerCheck,
  deny,
}: PlatformOwnerGuardDependencies): Promise<string> {
  const session = await loadSession().catch(() => null);
  if (!session) return deny();
  const currentContext = await loadCurrentContext(session).catch(() => null);
  if (!currentContext) return deny();
  if (!ownerCheck(session.uid)) return deny();
  return session.uid;
}

export async function requirePlatformOwnerOrApi404(): Promise<string | NextResponse> {
  return requirePlatformOwnerOrApi404WithDependencies({
    loadSession: () => getSession().catch(() => null),
    loadCurrentContext: (session) => tenantContextFromSession(session).catch(() => null),
    ownerCheck: isPlatformOwner,
  });
}

export async function requirePlatformOwnerOrApi404WithDependencies({
  loadSession,
  loadCurrentContext,
  ownerCheck,
}: PlatformOwnerApiGuardDependencies): Promise<string | NextResponse> {
  const denied = () => NextResponse.json({ error: "Not found" }, { status: 404 });
  const session = await loadSession().catch(() => null);
  if (!session) return denied();
  const currentContext = await loadCurrentContext(session).catch(() => null);
  if (!currentContext) return denied();
  if (!ownerCheck(session.uid)) return denied();
  return session.uid;
}
