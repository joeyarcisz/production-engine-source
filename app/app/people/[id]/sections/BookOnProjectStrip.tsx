import Link from "next/link";
import { prisma } from "@/lib/prisma";

const MAX_PROJECTS = 8;

async function BookOnProjectStripBody({
  projection,
}: {
  projection: "crew" | "cast";
}) {
  const projects = await prisma.project.findMany({
    where: {
      deletedAt: null,
      status: { in: ["pre_production", "production", "post_production"] },
    },
    orderBy: [{ startDate: "asc" }, { updatedAt: "desc" }],
    take: MAX_PROJECTS,
    select: { id: true, name: true },
  });

  if (projects.length === 0) return null;

  return (
    <section className="flex flex-wrap items-center gap-x-3 gap-y-1.5 rounded border border-card-border/60 bg-card/40 px-4 py-2">
      <span className="font-[family-name:var(--font-heading)] text-[10px] uppercase tracking-[0.18em] text-muted">
        Book on a project
      </span>
      {projects.map((project) => (
        <Link
          key={project.id}
          href={`/app/production/projects/${project.id}?tab=${projection}`}
          className="text-[11px] text-steel underline-offset-2 transition-colors hover:text-white hover:underline"
        >
          {project.name}
        </Link>
      ))}
    </section>
  );
}

export default async function BookOnProjectStrip(
  props: Parameters<typeof BookOnProjectStripBody>[0],
) {
  const { runPageInTenantScope } = await import("@/lib/page-tenant");
  return runPageInTenantScope(() => BookOnProjectStripBody(props));
}
