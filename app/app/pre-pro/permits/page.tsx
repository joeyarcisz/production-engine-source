import { prisma } from "@/lib/prisma";
import Link from "next/link";
import type { Permit } from "@prisma/client";
import { AdminPaperPage } from "@/components/admin/AdminPaper";
import { EmptyState } from "@/components/app/EmptyState";
import ExampleRecordTag from "@/components/admin/ExampleRecordTag";

export const metadata = { title: "Permits · Production Engine" };

type PermitStatusLabel = "Approved" | "Expired" | "Pending";

function permitStatusInfo(permit: Pick<Permit, "approvedAt" | "expiresAt">): {
  label: PermitStatusLabel;
  className: string;
} {
  const now = new Date();
  if (permit.approvedAt) {
    if (permit.expiresAt && permit.expiresAt < now) {
      return { label: "Expired", className: "bg-red-500/20 text-red-300" };
    }
    return { label: "Approved", className: "bg-steel text-black" };
  }
  return { label: "Pending", className: "bg-yellow-500/20 text-yellow-300" };
}

async function PermitsQueue() {
  const permits = await prisma.permit.findMany({
    where: { project: { deletedAt: null } },
    include: {
      project: { select: { id: true, name: true } },
    },
    orderBy: { updatedAt: "desc" },
    take: 100,
  });

  return (
    <AdminPaperPage width="wide">
      <header className="flex items-center justify-between mb-6">
        <div>
          <h1 className="font-[family-name:var(--font-heading)] text-2xl text-steel uppercase tracking-widest">
            Permits
          </h1>
          <p className="text-xs text-muted mt-1">
            Film permits, location permits, and variances across every active project.
          </p>
        </div>
        <nav className="flex gap-3 text-xs uppercase tracking-widest">
          <Link href="/app/pre-pro/holds" className="text-muted hover:text-steel">
            Holds
          </Link>
          <Link href="/app/pre-pro/bookings" className="text-muted hover:text-steel">
            Bookings
          </Link>
          <Link href="/app/pre-pro/coi" className="text-muted hover:text-steel">
            COIs
          </Link>
          <Link href="/app/pre-pro/travel" className="text-muted hover:text-steel">
            Travel
          </Link>
        </nav>
      </header>

      {permits.length === 0 ? (
        <EmptyState
          title="No permits on file."
          detail="A permit tracks one filing for one location and shoot date, with its own checklist of requirements to clear before the day: the certificate of insurance, the site letter, whatever the jurisdiction asks for. File one on a project's Pre-Pro tab under Permits."
          action={{ label: "Projects", href: "/app/production/projects" }}
        />
      ) : (
        <div className="border border-card-border rounded-md bg-card overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-chrome border-b border-card-border">
                <th scope="col" className="py-2 px-4">Project</th>
                <th scope="col" className="py-2">Kind</th>
                <th scope="col" className="py-2">Jurisdiction</th>
                <th scope="col" className="py-2">Name</th>
                <th scope="col" className="py-2">Status</th>
                <th scope="col" className="py-2 pr-4">Expires</th>
              </tr>
            </thead>
            <tbody>
              {permits.map((p) => {
                const status = permitStatusInfo(p);
                return (
                  <tr key={p.id} className="border-b border-card-border hover:bg-white/5">
                    <td className="py-2 px-4">
                      <Link
                        href={`/app/production/projects/${p.project.id}/pre-pro/permits`}
                        className="text-steel hover:underline"
                      >
                        {p.project.name}
                      </Link>
                      <ExampleRecordTag recordId={p.id} />
                    </td>
                    <td className="py-2 text-chrome">
                      {p.kind.replace(/_/g, " ")}
                    </td>
                    <td className="py-2">{p.jurisdiction}</td>
                    <td className="py-2">{p.name}</td>
                    <td className="py-2">
                      <span
                        className={`text-[10px] uppercase tracking-widest px-2 py-0.5 rounded whitespace-nowrap ${status.className}`}
                      >
                        {status.label}
                      </span>
                    </td>
                    <td className="py-2 text-muted pr-4">
                      {p.expiresAt ? p.expiresAt.toISOString().slice(0, 10) : ""}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </AdminPaperPage>
  );
}

export default async function Scoped(...args: Parameters<typeof PermitsQueue>) {
  const { runPageInTenantScope } = await import("@/lib/page-tenant");
  const rendered = await runPageInTenantScope(() => PermitsQueue(...args));
  if (rendered === null) {
    const { redirect } = await import("next/navigation");
    redirect("/sign-in");
  }
  return rendered;
}
