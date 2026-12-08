import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { withTenantRoute } from "@/lib/route-tenant";
import { requireSystemAdmin } from "@/lib/system-access";
import { assertSeatAvailableForWorkspace } from "@/lib/billing/capacity";
import { PlanLimitError } from "@/lib/billing/plan-tiers";
import {
  APP_SECTION_KEYS,
  serializeSectionGrants,
  type AppSection,
} from "@/lib/section-permissions";
import { revokeSessionsForUser } from "@/lib/session-registry";
import { zodMessage } from "@/lib/zod-message";

const patchSchema = z
  .object({
    role: z.enum(["OWNER", "ADMIN", "MEMBER", "FIELD_PRODUCER"]).optional(),
    status: z.enum(["ACTIVE", "SUSPENDED"]).optional(),
    /**
     * Section grants for THIS membership. Validated against the vocabulary, so
     * an unknown key is a 400 rather than a silently stored grant that no gate
     * will ever honour. An empty array is a legitimate value: it means this
     * member can open nothing beyond the shared surfaces.
     */
    sections: z.array(z.enum(APP_SECTION_KEYS as [AppSection, ...AppSection[]])).optional(),
  })
  .refine(
    (value) =>
      value.role !== undefined ||
      value.status !== undefined ||
      value.sections !== undefined,
    { message: "No changes supplied" },
  );
type Context = { params: Promise<{ id: string }> };

async function PATCHInner(request: Request, { params }: Context) {
  const auth = await requireSystemAdmin({ ownerOnly: true });
  if (auth instanceof NextResponse) return auth;
  const { id } = await params;
  const parsed = patchSchema.safeParse(await request.json());
  if (!parsed.success)
    return NextResponse.json(
      { error: zodMessage(parsed.error) },
      { status: 400 },
    );
  try {
    const updated = await prisma.$transaction(
      async (tx) => {
        const target = await tx.membership.findFirst({
          where: { id },
          select: { id: true, role: true, status: true, billable: true },
        });
        if (!target) throw new Error("NOT_FOUND");
        const removesActiveOwner =
          target.role === "OWNER" &&
          target.status === "ACTIVE" &&
          ((parsed.data.role !== undefined && parsed.data.role !== "OWNER") ||
            parsed.data.status === "SUSPENDED");
        if (removesActiveOwner) {
          const owners = await tx.membership.count({
            where: { role: "OWNER", status: "ACTIVE" },
          });
          if (owners <= 1) throw new Error("LAST_OWNER");
        }
        const reactivatesBillable =
          target.billable &&
          target.status === "SUSPENDED" &&
          parsed.data.status === "ACTIVE";
        if (reactivatesBillable) {
          await assertSeatAvailableForWorkspace(auth.tenantId, { client: tx });
        }
        const { sections, ...rest } = parsed.data;
        return tx.membership.update({
          where: { id },
          data: {
            ...rest,
            // Written through the serialiser so the stored order is canonical
            // and an unknown key can never reach the column.
            ...(sections === undefined
              ? {}
              : { permissions: serializeSectionGrants(sections) }),
          },
        });
      },
      { isolationLevel: "Serializable" },
    );
    // Suspending a member already locks them out on their next request (the
    // membership re-check in lib/app-auth.ts filters on status ACTIVE). Ending
    // their sessions as well means the workspace's session list stops showing
    // them as signed in, so what an owner reads matches what is true.
    //
    // A SECTION change deliberately does NOT revoke: grants are read from the
    // membership row on every request, so a narrowed grant takes effect on the
    // next one without signing anyone out.
    if (parsed.data.status === "SUSPENDED") {
      await revokeSessionsForUser(updated.clerkUserId, auth.id).catch(
        () => undefined,
      );
    }
    return NextResponse.json(updated);
  } catch (error) {
    if (error instanceof Error && error.message === "NOT_FOUND")
      return NextResponse.json({ error: "User not found" }, { status: 404 });
    if (error instanceof Error && error.message === "LAST_OWNER")
      return NextResponse.json(
        { error: "The last owner cannot be demoted" },
        { status: 409 },
      );
    if (error instanceof PlanLimitError)
      return NextResponse.json(
        { error: error.message },
        { status: 409 },
      );
    return NextResponse.json(
      { error: "User access could not be updated" },
      { status: 409 },
    );
  }
}

async function DELETEInner(_request: Request, { params }: Context) {
  const auth = await requireSystemAdmin({ ownerOnly: true });
  if (auth instanceof NextResponse) return auth;
  const { id } = await params;
  let removedUserId: string | null = null;
  try {
    await prisma.$transaction(
      async (tx) => {
        const target = await tx.membership.findFirst({
          where: { id },
          select: { id: true, role: true, status: true, clerkUserId: true },
        });
        if (!target) throw new Error("NOT_FOUND");
        if (target.clerkUserId === auth.id) throw new Error("SELF");
        if (target.role === "OWNER" && target.status === "ACTIVE") {
          const owners = await tx.membership.count({
            where: { role: "OWNER", status: "ACTIVE" },
          });
          if (owners <= 1) throw new Error("LAST_OWNER");
        }
        await tx.membership.delete({ where: { id } });
        removedUserId = target.clerkUserId;
      },
      { isolationLevel: "Serializable" },
    );
    // Removing the membership already ends their access on the next request.
    // Retiring the session rows keeps the workspace's session list honest,
    // and only this workspace's rows are touched, so a person who also belongs
    // to another workspace stays signed in there.
    if (removedUserId) {
      await revokeSessionsForUser(removedUserId, auth.id).catch(() => undefined);
    }
    return new NextResponse(null, { status: 204 });
  } catch (error) {
    if (error instanceof Error && error.message === "NOT_FOUND")
      return NextResponse.json({ error: "User not found" }, { status: 404 });
    if (error instanceof Error && error.message === "SELF")
      return NextResponse.json(
        { error: "You cannot remove your own access" },
        { status: 409 },
      );
    if (error instanceof Error && error.message === "LAST_OWNER")
      return NextResponse.json(
        { error: "The last owner cannot be removed" },
        { status: 409 },
      );
    return NextResponse.json(
      { error: "User access could not be removed" },
      { status: 409 },
    );
  }
}

export const PATCH = withTenantRoute(PATCHInner);
export const DELETE = withTenantRoute(DELETEInner);
