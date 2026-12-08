/**
 * Signs the caller out. POST-only so a prefetch can never log out.
 *
 * Clearing the cookie is what the browser sees; retiring the UserSession row
 * is what makes it true. Without the revoke, a copy of the token taken before
 * sign-out would keep working until it expired, and the workspace's session
 * list would still show that device as live.
 */
import { NextResponse } from "next/server";
import { SESSION_COOKIE } from "@/lib/session-auth";
import { getSession } from "@/lib/app-auth";
import { revokeSession } from "@/lib/session-registry";
import { withTenant } from "@/lib/tenant-context";
import { secureCookies } from "@/lib/cookie-security";

export async function POST() {
  const session = await getSession().catch(() => null);
  if (session) {
    // Best effort: a failed revoke must not strand the user in a signed-in
    // shell. The cookie is cleared either way.
    await withTenant({ tenantId: session.tid }, () =>
      revokeSession(session.sid, session.uid),
    ).catch(() => undefined);
  }
  const response = NextResponse.json({ ok: true, href: "/sign-in" });
  response.cookies.set({
    name: SESSION_COOKIE,
    value: "",
    httpOnly: true,
    secure: secureCookies(),
    sameSite: "lax",
    path: "/",
    maxAge: 0,
  });
  return response;
}
