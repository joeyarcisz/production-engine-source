import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { NO_EXPIRY } from "@/lib/link-expiry";
import { withTenantRoute } from "@/lib/route-tenant";
import { requireSystemAdmin } from "@/lib/system-access";
import {
  hashMembershipInviteToken,
  inviteGrantIsSufficient,
  mintMembershipInviteToken,
  workspaceSeatState,
} from "@/lib/membership-invites";
import { assertSeatAvailableForWorkspace } from "@/lib/billing/capacity";
import { PlanLimitError } from "@/lib/billing/plan-tiers";
import {
  APP_SECTION_KEYS,
  grantedSections,
  roleHoldsAllSections,
  serializeSectionGrants,
  type AppSection,
  type MembershipRoleKey,
} from "@/lib/section-permissions";
import { sendMembershipInviteEmail } from "@/lib/membership-invite-notice";
import { logError } from "@/lib/logger";
import { zodMessage } from "@/lib/zod-message";

/**
 * AN INVITE THAT GRANTS NOTHING IS NOT AN INVITE.
 *
 * Before this, MembershipInvite carried a role and no sections, so every
 * accepted invitation created a membership with `permissions` at its `{}`
 * default. A new teammate signed in, landed on Getting Started, and read "Ask
 * the owner of this workspace for the sections you need" with no way to ask.
 * That was not an edge case: it was the first run for every non-admin the
 * product has ever invited.
 *
 * So the grant is chosen at the moment the invitation is written, and this
 * refuses to write one without it. ADMIN is the deliberate exception rather
 * than an oversight: `roleHoldsAllSections` is true for OWNER and ADMIN, so an
 * administrator holds every section implicitly and a stored list would be a
 * second, weaker answer to a question the role already settles. The refinement
 * asks the section layer that question instead of comparing role strings here.
 */
const schema = z
  .object({
    email: z.string().trim().toLowerCase().email(),
    role: z.enum(["ADMIN", "MEMBER", "FIELD_PRODUCER"]).default("MEMBER"),
    /**
     * Validated against the vocabulary, so an unknown key is a 400 rather than
     * a grant stored in the invite that no gate will ever honour.
     */
    sections: z
      .array(z.enum(APP_SECTION_KEYS as [AppSection, ...AppSection[]]))
      .default([]),
  })
  .refine(
    (value) => inviteGrantIsSufficient(value.role, value.sections),
    {
      path: ["sections"],
      message:
        "Choose at least one section. A member invited with none can sign in and open nothing.",
    },
  );

async function GETInner() {
  const auth = await requireSystemAdmin();
  if (auth instanceof NextResponse) return auth;
  const [invites, seats] = await Promise.all([
    prisma.membershipInvite.findMany({
      where: {
        acceptedAt: null,
        revokedAt: null,
        expiresAt: { gt: new Date() },
      },
      select: {
        id: true,
        email: true,
        role: true,
        permissions: true,
        expiresAt: true,
        createdAt: true,
      },
      orderBy: { createdAt: "desc" },
    }),
    workspaceSeatState(auth.tenantId),
  ]);
  return NextResponse.json({
    // Sent as a resolved section list rather than the raw column, so the list
    // an owner reads for a PENDING invite is computed the same way as the one
    // they read for an accepted member: role first, stored grants second.
    invites: invites.map(({ permissions, ...invite }) => ({
      ...invite,
      sections: grantedSections(invite.role, permissions),
    })),
    seats,
  });
}

async function POSTInner(request: Request) {
  const auth = await requireSystemAdmin();
  if (auth instanceof NextResponse) return auth;
  const parsed = schema.safeParse(await request.json());
  if (!parsed.success)
    return NextResponse.json(
      { error: zodMessage(parsed.error) },
      { status: 400 },
    );
  const { email, role } = parsed.data;
  // An administrator holds everything by role, so nothing is stored for one.
  // Keeping the column empty there means the row never disagrees with the role.
  const sections = roleHoldsAllSections(role) ? [] : parsed.data.sections;
  const actor = await prisma.membership.findFirst({
    where: { clerkUserId: auth.id },
    select: { role: true, tenant: { select: { name: true } } },
  });
  if (actor?.role === "ADMIN" && role === "ADMIN") {
    return NextResponse.json(
      { error: "Admins may invite members only" },
      { status: 403 },
    );
  }
  const token = mintMembershipInviteToken();
  const tokenHash = hashMembershipInviteToken(token)!;
  try {
    const invite = await prisma.$transaction(
      async (tx) => {
        const now = new Date();
        await tx.membershipInvite.updateMany({
          where: { acceptedAt: null, revokedAt: null, expiresAt: { lte: now } },
          data: { revokedAt: now },
        });
        if (
          await tx.membership.findFirst({
            where: { email },
            select: { id: true },
          })
        )
          throw new Error("MEMBER_EXISTS");
        if (
          await tx.membershipInvite.findFirst({
            where: { email, acceptedAt: null, revokedAt: null },
            select: { id: true },
          })
        )
          throw new Error("INVITE_EXISTS");
        await assertSeatAvailableForWorkspace(auth.tenantId, { client: tx });
        return tx.membershipInvite.create({
          data: {
            tenantId: auth.tenantId,
            email,
            role,
            // Through the serialiser, so the stored order is canonical and an
            // unknown key can never reach the column: the same write path the
            // membership itself uses.
            permissions: serializeSectionGrants(sections),
            tokenHash,
            expiresAt: NO_EXPIRY,
            invitedByUserId: auth.id,
          },
          select: {
            id: true,
            email: true,
            role: true,
            permissions: true,
            expiresAt: true,
          },
        });
      },
      { isolationLevel: "Serializable" },
    );
    // Sent AFTER the transaction commits, never inside it. This block runs at
    // Serializable, so a retry would replay everything in it, and a send in
    // there would mail the same invitation twice.
    //
    // A refusal cannot undo the invitation: the row is written and the link on
    // the owner's screen works. So the send is reported, not thrown, and the
    // owner reads `emailSent` to decide whether to pass the link on by hand.
    const invitedBy = await prisma.authUser
      .findUnique({ where: { id: auth.id }, select: { name: true } })
      .catch(() => null);
    const notice = await sendMembershipInviteEmail({
      to: invite.email,
      workspaceName: actor?.tenant?.name ?? "your workspace",
      invitedByName: invitedBy?.name ?? null,
      role: invite.role as MembershipRoleKey,
      sections,
      token,
    }).catch((error) => {
      logError({ route: "POST /api/system/invites (send)" }, error);
      return { accepted: false, result: null };
    });
    return NextResponse.json(
      { ...invite, acceptPath: `/join/${token}`, emailSent: notice.accepted },
      { status: 201 },
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : "";
    if (message === "MEMBER_EXISTS")
      return NextResponse.json(
        { error: "This user already belongs to the workspace" },
        { status: 409 },
      );
    if (message === "INVITE_EXISTS")
      return NextResponse.json(
        { error: "A live invitation already exists for this email" },
        { status: 409 },
      );
    if (error instanceof PlanLimitError)
      return NextResponse.json(
        { error: error.message },
        { status: 409 },
      );
    return NextResponse.json(
      { error: "Invitation conflicted with another seat change. Try again." },
      { status: 409 },
    );
  }
}

export const GET = withTenantRoute(GETInner);
export const POST = withTenantRoute(POSTInner);
