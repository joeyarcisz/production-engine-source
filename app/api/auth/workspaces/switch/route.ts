import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { getSession, tenantContextFromSession } from "@/lib/app-auth";
import { findActiveWorkspaces } from "@/lib/auth-login";
import { SESSION_COOKIE, SESSION_TTL_SECONDS } from "@/lib/session-auth";
import { issueSession, revokeSession } from "@/lib/session-registry";
import { withTenant } from "@/lib/tenant-context";
import { secureCookies } from "@/lib/cookie-security";

const schema = z.object({ tenantId: z.string().min(1) });
export async function POST(request: Request) {
  const session = await getSession();
  if (!session || !(await tenantContextFromSession(session)))
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const parsed = schema.safeParse(await request.json());
  if (!parsed.success)
    return NextResponse.json({ error: "Invalid workspace" }, { status: 400 });
  const memberships = await findActiveWorkspaces(session.uid);
  if (!memberships.some((row) => row.tenantId === parsed.data.tenantId))
    return NextResponse.json({ error: "Workspace not found" }, { status: 404 });
  const user = await prisma.authUser.findUnique({
    where: { id: session.uid },
    select: { tokenVersion: true },
  });
  if (!user)
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  // A session belongs to ONE workspace, so switching mints a new row in the
  // destination and closes the one being left behind. Without the revoke the
  // outgoing row would linger as "live" in a list nobody can act on.
  const { token } = await issueSession({
    userId: session.uid,
    tenantId: parsed.data.tenantId,
    email: session.email,
    tokenVersion: user.tokenVersion,
    headers: request.headers,
  });
  await withTenant({ tenantId: session.tid }, () =>
    revokeSession(session.sid, session.uid),
  ).catch(() => undefined);
  const response = NextResponse.json({ ok: true, href: "/app" });
  response.cookies.set({
    name: SESSION_COOKIE,
    value: token,
    httpOnly: true,
    secure: secureCookies(),
    sameSite: "lax",
    path: "/",
    maxAge: SESSION_TTL_SECONDS,
  });
  return response;
}
