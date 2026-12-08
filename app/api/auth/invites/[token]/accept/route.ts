import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { getSession, tenantContextFromSession } from "@/lib/app-auth";
import { withTenant } from "@/lib/tenant-context";
import {
  hashPassword,
  SESSION_COOKIE,
  SESSION_TTL_SECONDS,
} from "@/lib/session-auth";
import { issueSession } from "@/lib/session-registry";
import { resolveMembershipInviteToken } from "@/lib/public-tokens";
import { assertSeatAvailableForWorkspace } from "@/lib/billing/capacity";
import { PlanLimitError } from "@/lib/billing/plan-tiers";
import { serializeSectionGrants } from "@/lib/section-permissions";
import { zodMessage } from "@/lib/zod-message";
import { secureCookies } from "@/lib/cookie-security";

const schema = z.object({
  name: z.string().trim().min(1).max(120).optional(),
  password: z.string().min(12).max(256).optional(),
});

export async function POST(
  request: Request,
  { params }: { params: Promise<{ token: string }> },
) {
  const { token } = await params;
  const resolved = await resolveMembershipInviteToken(token);
  if (!resolved)
    return NextResponse.json(
      { error: "Invitation is invalid or expired" },
      { status: 404 },
    );
  const parsed = schema.safeParse(await request.json());
  if (!parsed.success)
    return NextResponse.json(
      { error: zodMessage(parsed.error) },
      { status: 400 },
    );
  const session = await getSession();
  const currentContext = await tenantContextFromSession(session);
  const existing = await prisma.authUser.findUnique({
    where: { email: resolved.email },
    select: { id: true },
  });
  if (
    existing &&
    (!session ||
      !currentContext ||
      session.uid !== existing.id ||
      session.email.toLowerCase() !== resolved.email)
  ) {
    return NextResponse.json(
      { error: "Sign in with the invited email before accepting" },
      { status: 401 },
    );
  }
  if (!existing && (!parsed.data.name || !parsed.data.password)) {
    return NextResponse.json(
      { error: "Name and password are required" },
      { status: 400 },
    );
  }
  const passwordHash = existing
    ? null
    : await hashPassword(parsed.data.password!);
  try {
    const accepted = await withTenant({ tenantId: resolved.tenantId }, () =>
      prisma.$transaction(
        async (tx) => {
          const invite = await tx.membershipInvite.findFirst({
            where: {
              id: resolved.inviteId,
              acceptedAt: null,
              revokedAt: null,
              expiresAt: { gt: new Date() },
            },
          });
          if (!invite) throw new Error("INVITE_CONSUMED");
          await assertSeatAvailableForWorkspace(resolved.tenantId, {
            client: tx,
            excludeInviteId: invite.id,
          });
          const user =
            existing ??
            (await tx.authUser.create({
              data: {
                email: resolved.email,
                name: parsed.data.name!,
                passwordHash: passwordHash!,
              },
              select: { id: true },
            }));
          const created = await tx.membership.create({
            data: {
              tenantId: resolved.tenantId,
              clerkUserId: user.id,
              email: resolved.email,
              role: resolved.role,
              // The grants the owner chose when they wrote the invitation.
              // Without this the membership took the column's `{}` default and
              // the new teammate could open nothing but Getting Started, Help
              // and Account. Serialised on the way in for the same reason the
              // invite was: canonical order, no unknown key.
              permissions: serializeSectionGrants(resolved.sections),
            },
            select: { id: true, role: true },
          });
          await tx.membershipInvite.update({
            where: { id: invite.id },
            data: { acceptedAt: new Date() },
          });
          return { membership: created, userId: user.id };
        },
        { isolationLevel: "Serializable" },
      ),
    );
    // Everyone who reaches here is signed in to the inviting workspace. An
    // existing account proved itself with its session above. A new account
    // just presented the one-time invite token and chose its own password,
    // which is the same proof the signup confirmation link signs in on.
    // Sending that person to /sign-in to retype the password they set a
    // second ago was the only entry point that did not sign its user in.
    const response = NextResponse.json({
      membership: accepted.membership,
      signInRequired: false,
    });
    const user = await prisma.authUser.findUnique({
      where: { id: accepted.userId },
      select: { tokenVersion: true },
    });
    if (!user)
      return NextResponse.json(
        { error: "Account no longer exists" },
        { status: 409 },
      );
    // Accepting an invite switches the caller into the inviting workspace,
    // so it mints a session there rather than reusing the old workspace's.
    const { token: nextToken } = await issueSession({
      userId: accepted.userId,
      tenantId: resolved.tenantId,
      email: resolved.email,
      tokenVersion: user.tokenVersion,
      headers: request.headers,
    });
    response.cookies.set({
      name: SESSION_COOKIE,
      value: nextToken,
      httpOnly: true,
      secure: secureCookies(),
      sameSite: "lax",
      path: "/",
      maxAge: SESSION_TTL_SECONDS,
    });
    return response;
  } catch (error) {
    if (error instanceof PlanLimitError)
      return NextResponse.json(
        { error: error.message },
        { status: 409 },
      );
    if (error instanceof Error && error.message === "INVITE_CONSUMED")
      return NextResponse.json(
        { error: "Invitation is invalid or expired" },
        { status: 409 },
      );
    return NextResponse.json(
      { error: "Invitation could not be accepted" },
      { status: 409 },
    );
  }
}
