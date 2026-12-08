/**
 * The page half of the workspace-admin requirement.
 *
 * It asks lib/section-permissions.ts rather than comparing role strings itself,
 * because that module is where the requirement is now DECLARED: every URL this
 * guard protects is listed in ADMIN_PATHS, and `check:sections` fails the build
 * if the two ever come apart in either direction. That is what makes the
 * sidebar's answer and this one the same answer: before, `filterAppNav` read
 * the section tables and this file read `page.ctx.role`, and a member granted
 * `system` was shown a System row they were redirected out of.
 *
 * Still a redirect to /app/account rather than the notFound() the section gate
 * uses. The member is a known member of the workspace, the screen they asked
 * for is one their colleagues use daily, and /app/account says so in a line of
 * its own body text. Nothing is being concealed here, so there is nothing to
 * gain from pretending the page does not exist.
 */
import { redirect } from "next/navigation";
import { getPageTenant } from "@/lib/app-auth";
import { holdsWorkspaceAdmin } from "@/lib/section-permissions";

export async function requireSystemPageAdmin() {
  const page = await getPageTenant();
  if (!page) redirect("/sign-in");
  if (!holdsWorkspaceAdmin(page.ctx.role)) {
    redirect("/app/account");
  }
  return page;
}
