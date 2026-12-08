import { redirect } from "next/navigation";
import { firstOpenAppHref } from "@/lib/app-nav";
import { getPageTenant } from "@/lib/app-auth";
import { isWritable } from "@/lib/billing/enforcement";
import { getOnboardingSnapshot } from "@/lib/onboarding";
import { decidePathAccess } from "@/lib/section-permissions";
import { runWithTenant } from "@/lib/tenant-context";

/**
 * First-run entry. Existing/activated workspaces keep the Projects landing.
 *
 * THE FRONT DOOR HAS TO OPEN ONTO SOMETHING THE CALLER HOLDS. `/app` is
 * ungated, so everyone arrives; the page it forwarded to is not. Every
 * membership without `production` was redirected into a 404 by the product's
 * own entry point, and there were two ways to reach it: dismissing Getting
 * Started, and a failed snapshot read falling through the catch below. The
 * Projects landing is unchanged for everybody who can open Projects, which is
 * every owner, every admin, and most members; the fallback only runs when it
 * would otherwise have been a dead end. lib/app-nav.ts owns the choice.
 */
export default async function AppEntryPage() {
  const page = await getPageTenant();
  if (!page) redirect("/sign-in");

  // Both halves of the question, in the shape `decidePathAccess` answers it.
  // The ROLE is not decoration here: `sections` is optional on the context, and
  // an owner whose grants failed to resolve must not be sent somewhere smaller
  // than their own workspace. Substituting "every section" for that owner would
  // have covered it and quietly got the other half wrong, since ADMIN_PATHS
  // requires a workspace admin on top of the grant for several pages a landing
  // could otherwise pick.
  const authority = { role: page.ctx.role, sections: page.ctx.sections };

  let showGettingStarted = false;
  try {
    const snapshot = await runWithTenant(
      {
        tenantId: page.ctx.tenantId,
        userId: page.ctx.userId,
        role: page.ctx.role,
        accessibleProjectIds: page.ctx.accessibleProjectIds,
        writable: isWritable(page.ctx.status),
        // The snapshot is grant-filtered, so it needs the grants. Without them
        // a restricted member reads as "not activated" and lands on Getting
        // Started, which is the safer of the two answers but not the true one.
        sections: page.ctx.sections,
      },
      () => getOnboardingSnapshot(),
    );
    showGettingStarted = !snapshot.activated && !snapshot.dismissed;
  } catch {
    // A progress outage must not block an existing operator from Projects.
    // It must not drop a restricted one on a 404 either, which is what the
    // grant check below is for: this path reaches it too.
  }

  if (showGettingStarted) redirect("/app/getting-started");
  if (decidePathAccess("/app/production/projects", authority).allow) {
    redirect("/app/production/projects");
  }
  redirect(firstOpenAppHref(authority));
}
