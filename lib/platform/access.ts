/**
 * Platform-owner gate for the cross-tenant command center (/platform).
 *
 * Access is an explicit allowlist of AuthUser ids in PLATFORM_OWNER_USER_IDS
 * (native auth, 2026-07-09: the login user id, matched against session.uid).
 * SECURE DEFAULT: with nothing configured, nobody is an owner. The console
 * is inaccessible until you name yourself. This is deliberately separate from
 * tenant Membership roles: being an admin of your own company grants no
 * cross-tenant visibility.
 *
 * Future: replace/augment the env list with a PlatformStaff table carrying
 * per-area scopes (support sees tickets, finance sees billing, etc.). The
 * call sites only depend on isPlatformOwner, so that swap is localized here.
 */
type EnvLike = Record<string, string | undefined>;

export function platformOwnerIds(env: EnvLike = process.env): Set<string> {
  const raw = env.PLATFORM_OWNER_USER_IDS ?? "";
  return new Set(
    raw
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean)
  );
}

export function isPlatformOwner(
  userId: string | null | undefined,
  env: EnvLike = process.env
): boolean {
  if (!userId) return false;
  return platformOwnerIds(env).has(userId);
}
