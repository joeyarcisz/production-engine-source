import { getPageTenant } from "@/lib/app-auth";
import { prisma } from "@/lib/prisma";
import { getReadableProject } from "@/lib/project-utils";
import { isWrapReadOnly } from "@/lib/wrap-access";
import { withTenant } from "@/lib/tenant-context";
import { notFound, redirect } from "next/navigation";
import PermitForm from "@/components/admin/PermitForm";
import PermitStatusActions from "@/components/admin/PermitStatusActions";
import PermitRequirementList from "@/components/admin/PermitRequirementList";
import { AdminPaperPage } from "@/components/admin/AdminPaper";
import { EmptyState } from "@/components/app/EmptyState";

export const metadata = { title: "Project permits · Production Engine" };

export default async function ProjectPermitsPage({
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
      select: {
        id: true,
        deletedAt: true,
        projectLocations: {
          select: { location: { select: { id: true, name: true } } },
        },
      },
    });
    if (!project) notFound();
    const closed = isWrapReadOnly(project);
    const permits = await prisma.permit.findMany({
      where: { projectId: id },
      include: {
        location: { select: { id: true, name: true } },
        requirements: { orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }] },
      },
      orderBy: { createdAt: "desc" },
    });
    const locations = project.projectLocations.map((row) => ({
      id: row.location.id,
      name: row.location.name,
    }));
    return (
      <AdminPaperPage width="wide">
        <header className="mb-6">
          <h1 className="font-[family-name:var(--font-heading)] text-2xl uppercase tracking-widest text-steel">
            Pre-Pro: Permits
          </h1>
          <p className="mt-1 text-xs text-muted">
            Track film permits, location permits, variances, and their
            requirements.
          </p>
        </header>
        {!closed && (
          <section className="mb-8">
            <h2 className="mb-3 font-[family-name:var(--font-heading)] text-sm uppercase tracking-widest text-steel">
              Add permit
            </h2>
            <PermitForm projectId={id} locations={locations} />
          </section>
        )}
        <section>
          <h2 className="mb-3 font-[family-name:var(--font-heading)] text-sm uppercase tracking-widest text-steel">
            Permits ({permits.length})
          </h2>
          {!permits.length ? (
            <EmptyState
              title="No permits on file for this project."
              detail="A permit record holds the city or agency you filed with, the location it covers, the dates, and the approval once it lands, so the paperwork travels with the job instead of sitting in someone's inbox. Add permit above files the first, and the requirement list on this page says which of your locations are likely to need one."
            />
          ) : (
            <div className="flex flex-col gap-4">
              {permits.map((permit) => {
                const expired = Boolean(
                  permit.expiresAt && permit.expiresAt < new Date(),
                );
                const statusLabel = expired
                  ? "Expired"
                  : permit.approvedAt
                    ? "Approved"
                    : "Pending";
                const statusClass = expired
                  ? "bg-red-500/20 text-red-300"
                  : permit.approvedAt
                    ? "bg-steel text-black"
                    : "bg-yellow-500/20 text-yellow-300";
                return (
                  <div
                    key={permit.id}
                    className="flex flex-col gap-4 rounded-md border border-card-border bg-card p-4"
                  >
                    <div className="flex items-start justify-between gap-4">
                      <div>
                        <h3 className="font-[family-name:var(--font-heading)] text-sm uppercase tracking-widest text-steel">
                          {permit.name || permit.kind.replaceAll("_", " ")}
                        </h3>
                        <p className="mt-0.5 text-xs text-muted">
                          {permit.kind.replaceAll("_", " ")}
                          {permit.jurisdiction ? ` · ${permit.jurisdiction}` : ""}
                          {permit.location ? ` · ${permit.location.name}` : ""}
                        </p>
                        {permit.permitNumber && (
                          <p className="mt-0.5 font-mono text-xs text-muted">
                            #{permit.permitNumber}
                          </p>
                        )}
                      </div>
                      <span
                        className={`whitespace-nowrap rounded px-2 py-0.5 text-[10px] uppercase tracking-widest ${statusClass}`}
                      >
                        {statusLabel}
                      </span>
                    </div>
                    <dl className="grid grid-cols-2 gap-2 text-xs sm:grid-cols-4">
                      <div>
                        <dt className="uppercase tracking-widest text-chrome">
                          Submitted
                        </dt>
                        <dd className="mt-0.5 text-steel">
                          {permit.submittedAt?.toISOString().slice(0, 10) ??
                            "Not submitted"}
                        </dd>
                      </div>
                      <div>
                        <dt className="uppercase tracking-widest text-chrome">
                          Approved
                        </dt>
                        <dd className="mt-0.5 text-steel">
                          {permit.approvedAt?.toISOString().slice(0, 10) ??
                            "Pending"}
                        </dd>
                      </div>
                      <div>
                        <dt className="uppercase tracking-widest text-chrome">
                          Expires
                        </dt>
                        <dd className="mt-0.5 text-steel">
                          {permit.expiresAt?.toISOString().slice(0, 10) ??
                            "N/A"}
                        </dd>
                      </div>
                      {permit.feeCents != null && (
                        <div>
                          <dt className="uppercase tracking-widest text-chrome">
                            Fee
                          </dt>
                          <dd className="mt-0.5 text-steel">
                            {new Intl.NumberFormat("en-US", {
                              style: "currency",
                              currency: permit.currency,
                            }).format(permit.feeCents / 100)}
                          </dd>
                        </div>
                      )}
                    </dl>
                    <div>
                      <h4 className="mb-2 text-[10px] uppercase tracking-widest text-muted">
                        Requirements
                      </h4>
                      <PermitRequirementList
                        permitId={permit.id}
                        requirements={permit.requirements}
                      />
                    </div>
                    <PermitStatusActions
                      permitId={permit.id}
                      submittedAt={
                        permit.submittedAt?.toISOString().slice(0, 10) ?? null
                      }
                      approvedAt={
                        permit.approvedAt?.toISOString().slice(0, 10) ?? null
                      }
                      permitLabel={
                        permit.authority || permit.kind.replaceAll("_", " ")
                      }
                    />
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </AdminPaperPage>
    );
  });
}
