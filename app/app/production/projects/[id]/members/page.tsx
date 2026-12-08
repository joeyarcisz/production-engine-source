import { getPageTenant } from "@/lib/app-auth";
import { prisma } from "@/lib/prisma";
import { getReadableProject } from "@/lib/project-utils";
import { withTenant } from "@/lib/tenant-context";
import { notFound, redirect } from "next/navigation";
import MembersClient from "./MembersClient";
import { AdminPaperPage } from "@/components/admin/AdminPaper";

export const metadata = {
  title: "Project members · Production Engine",
  robots: { index: false, follow: false },
};

export default async function ProjectMembersPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const page = await getPageTenant();
  if (!page) redirect("/sign-in");
  const { id } = await params;

  return withTenant(page.ctx, async () => {
    const project = await getReadableProject(id, {
      where: { tenantId: page.ctx.tenantId },
      select: { id: true, name: true },
    });
    if (!project) notFound();

    const [members, memberships] = await Promise.all([
      prisma.projectMember.findMany({
        where: { projectId: project.id },
        orderBy: { addedAt: "asc" },
      }),
      prisma.membership.findMany({
        where: { tenantId: page.ctx.tenantId, status: "ACTIVE" },
        orderBy: { email: "asc" },
        select: { clerkUserId: true, email: true, role: true },
      }),
    ]);

    const userIds = [
      ...new Set([
        ...members.map((member) => member.userId),
        ...members.flatMap((member) =>
          member.addedById ? [member.addedById] : [],
        ),
        ...memberships.map((membership) => membership.clerkUserId),
      ]),
    ];
    const authUsers = await prisma.authUser.findMany({
      where: { id: { in: userIds } },
      select: { id: true, name: true, email: true },
    });
    const authById = new Map(authUsers.map((user) => [user.id, user]));
    const membershipById = new Map(
      memberships.map((membership) => [membership.clerkUserId, membership]),
    );
    const shapeUser = (userId: string) => {
      const auth = authById.get(userId);
      const membership = membershipById.get(userId);
      const email = membership?.email ?? auth?.email ?? "Unknown user";
      return {
        id: userId,
        email,
        name: auth?.name ?? email.split("@")[0],
        role:
          membership?.role === "OWNER" || membership?.role === "ADMIN"
            ? "admin"
            : "producer",
      };
    };

    const memberUserIds = new Set(members.map((member) => member.userId));
    const availableUsers = memberships
      .filter((membership) => !memberUserIds.has(membership.clerkUserId))
      .map((membership) => shapeUser(membership.clerkUserId))
      .sort((a, b) => a.name.localeCompare(b.name));
    const isAdmin = page.ctx.role === "OWNER" || page.ctx.role === "ADMIN";

    return (
      <AdminPaperPage width="wide">
        <div className="space-y-8 pt-3">
          <div>
            <h1 className="font-[family-name:var(--font-heading)] text-2xl font-bold uppercase tracking-wide text-white">
              Producer Access
            </h1>
            <p className="mt-2 max-w-2xl text-sm text-muted">
              Field producers get scoped to a single project. Add a user here
              and they&apos;ll see only this project&apos;s data after their
              next login. Company admins and producers already see every
              project, so there is no need to add them.
            </p>
          </div>

          {!isAdmin ? (
            <div className="rounded-sm border border-card-border bg-card p-6 text-sm text-chrome">
              Only tenant admins can manage project membership. Ask your admin
              to invite a field producer.
            </div>
          ) : (
            <MembersClient
              projectId={project.id}
              projectTitle={project.name}
              initialMembers={members.map((member) => ({
                id: member.id,
                addedAt: member.addedAt.toISOString(),
                addedByName: member.addedById
                  ? shapeUser(member.addedById).name
                  : null,
                user: shapeUser(member.userId),
              }))}
              availableUsers={availableUsers}
            />
          )}
        </div>
      </AdminPaperPage>
    );
  });
}
