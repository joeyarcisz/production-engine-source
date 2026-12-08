import { getPageTenant } from "@/lib/app-auth";
import { getReadableProject } from "@/lib/project-utils";
import { withTenant } from "@/lib/tenant-context";
import { notFound, redirect } from "next/navigation";
import Link from "next/link";
import PrePoCockpitCards from "@/components/admin/PrePoCockpitCards";
import { AdminPaperPage } from "@/components/admin/AdminPaper";

export const metadata = { title: "Project pre-pro · Production Engine" };

export default async function PreProCockpit({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const page = await getPageTenant();
  if (!page) redirect("/sign-in");
  const { id } = await params;
  return withTenant(page.ctx, async () => {
    // Closed jobs still land here: this cockpit is all links and read-only
    // cards, so a closed job renders it exactly like an open one.
    const project = await getReadableProject(id, {
      where: { tenantId: page.ctx.tenantId },
      select: { id: true, name: true },
    });
    if (!project) notFound();
    return (
      <AdminPaperPage width="wide">
        <header className="mb-6">
          <h1 className="font-[family-name:var(--font-heading)] text-2xl uppercase tracking-widest text-steel">
            Pre-Pro
          </h1>
          <p className="mt-1 text-xs text-muted">
            Holds, bookings, paperwork, permits, COIs, and travel for this
            project.
          </p>
        </header>
        <section className="mb-8">
          <PrePoCockpitCards projectId={project.id} />
        </section>
        <nav className="grid grid-cols-2 gap-3 text-xs uppercase tracking-widest md:grid-cols-3">
          <Link
            href={`/app/production/projects/${id}/pre-pro/holds`}
            className="rounded-md border border-card-border p-3 text-steel hover:bg-white/5"
          >
            Holds
          </Link>
          <Link
            href={`/app/production/projects/${id}/pre-pro/permits`}
            className="rounded-md border border-card-border p-3 text-steel hover:bg-white/5"
          >
            Permits
          </Link>
          <Link
            href={`/app/production/projects/${id}/pre-pro/coi`}
            className="rounded-md border border-card-border p-3 text-steel hover:bg-white/5"
          >
            COIs
          </Link>
          <Link
            href={`/app/production/projects/${id}/pre-pro/startwork`}
            className="rounded-md border border-card-border p-3 text-steel hover:bg-white/5"
          >
            Start paperwork
          </Link>
        </nav>
      </AdminPaperPage>
    );
  });
}
