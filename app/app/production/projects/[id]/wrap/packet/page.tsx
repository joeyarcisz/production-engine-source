import { prisma } from "@/lib/prisma";
import { getWrapProject, isWrapReadOnly } from "@/lib/wrap-access";
import ClosedProjectBanner from "@/components/wrap/ClosedProjectBanner";
import { notFound } from "next/navigation";
import WrapPacketView from "@/components/admin/wrap/WrapPacketView";
import CompilePacketButton from "@/components/admin/wrap/CompilePacketButton";
import { AdminPaperPage } from "@/components/admin/AdminPaper";
import { getTenantTimeZone } from "@/lib/tenant-timezone";

export const metadata = { title: "Wrap packet · Production Engine" };

async function ProjectWrapPacketPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;

  // getWrapProject, NOT getActiveProject: closing a project writes `deletedAt`,
  // and getActiveProject filters on `deletedAt: null`, so this page used to 404
  // the instant the producer pressed Close. Wrap has to survive its own
  // terminal action, because these records are the artifacts OF closing.
  const project = await getWrapProject(id);
  if (!project) notFound();
  const readOnly = isWrapReadOnly(project);

  const latest = await prisma.wrapPacket.findFirst({
    where: { projectId: id },
    include: {
    },
    orderBy: { version: "desc" },
  });

  // Resolved here, inside the page's tenant scope: WrapPacketView renders
  // after that scope unwinds, so it cannot read the zone for itself.
  const timeZone = await getTenantTimeZone();

  return (
    <AdminPaperPage width="wide">
      {readOnly && (
        <ClosedProjectBanner
          projectId={project.id}
          closedAt={(project.closedAt ?? project.deletedAt)?.toISOString() ?? null}
        />
      )}
      <header className="mb-6 flex items-start justify-between gap-3 flex-wrap">
        <div>
          <h1 className="font-[family-name:var(--font-heading)] text-2xl text-steel uppercase tracking-widest">
            Wrap: Packet
          </h1>
          <p className="text-xs text-muted mt-1">
            The 10 standard wrap sections. Rebuild it any time to refresh.
          </p>
        </div>
        <CompilePacketButton projectId={project.id} />
      </header>

      {latest ? (
        <WrapPacketView packet={latest} timeZone={timeZone} />
      ) : (
        <div className="border border-card-border rounded-md p-6 bg-card text-center">
          <p className="text-sm text-steel">No wrap packet yet.</p>
          <p className="text-xs text-muted mt-2 max-w-xl mx-auto">
            Compile a packet once approvals, closeouts, and billing readiness
            are in place. You can re-compile as late updates land.
          </p>
          <div className="mt-4 inline-block">
            <CompilePacketButton
              projectId={project.id}
              label="Compile first packet"
            />
          </div>
        </div>
      )}
    </AdminPaperPage>
  );
}

export default async function ProjectWrapPacketPageScoped(
  ...args: Parameters<typeof ProjectWrapPacketPage>
) {
  const { runPageInTenantScope } = await import("@/lib/page-tenant");
  const rendered = await runPageInTenantScope(() =>
    ProjectWrapPacketPage(...args),
  );
  if (rendered === null) {
    const { redirect } = await import("next/navigation");
    redirect("/sign-in");
  }
  return rendered;
}
