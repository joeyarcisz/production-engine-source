/**
 * Locations workspace page (Phase 1 root-level surface).
 *
 * Locations is a first-class operational system on every project, not a
 * sub-tab of Logistics or Schedule. This page renders the existing
 * LocationsTab client component inside the ProjectShell, with an
 * operational header strip that gives the producer at-a-glance state:
 * active count, permit linkage, shoot-day linkage, and the primary
 * location callout.
 *
 * Structural foundations only. Scout packets, map overlays, sun path,
 * drone airspace, weather snapshots, and restoration tracking are
 * deferred until each gets its own focused PR.
 */

import { notFound, redirect } from "next/navigation";
import { runPageInTenantScope } from "@/lib/page-tenant";
import { getReadableProject } from "@/lib/project-utils";
import LocationsTabClient from "./LocationsTabClient";
import { AdminPaperPage } from "@/components/admin/AdminPaper";

export const metadata = { title: "Project locations · Production Engine" };

const RELEASED_STATUS = "RELEASED";
const PRIMARY_ROLE = "Primary Location";
const CONFIRMED_STATUS = "CONFIRMED";

async function LocationsPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;

  const project = await getReadableProject(id, {
    where: { id },
    select: {
      id: true,
      name: true,
      clientName: true,
      projectType: true,
      phase: true,
      projectLocations: {
        select: {
          role: true,
          status: true,
          location: {
            select: {
              id: true,
              name: true,
              city: true,
              state: true,
              region: true,
              scheduleDays: {
                where: { projectId: id },
                select: { id: true },
              },
            },
          },
        },
      },
      permits: { select: { projectLocationId: true } },
    },
  });

  if (!project) notFound();

  const rows = project.projectLocations ?? [];
  const activeCount = rows.filter((row) => row.status !== RELEASED_STATUS).length;
  const permitLinkedCount = new Set(
    project.permits
      .map((permit) => permit.projectLocationId)
      .filter((value): value is string => Boolean(value)),
  ).size;
  const shootDayLinkedCount = rows.filter((row) => row.location.scheduleDays.length > 0).length;
  const totalCount = rows.length;

  const primaryRow =
    rows.find((row) => row.role?.trim() === PRIMARY_ROLE) ??
    rows.find((row) => row.status === CONFIRMED_STATUS) ??
    rows[0] ??
    null;

  const primary = primaryRow
    ? {
        name: primaryRow.location.name,
        roleLabel: primaryRow.role?.trim() || null,
        placeLabel:
          [primaryRow.location.city, primaryRow.location.state]
            .filter((part): part is string => Boolean(part))
            .join(", ") || primaryRow.location.region || null,
      }
    : null;

  return (
    <AdminPaperPage width="wide">
      <LocationsHeader
        activeCount={activeCount}
        totalCount={totalCount}
        permitLinkedCount={permitLinkedCount}
        shootDayLinkedCount={shootDayLinkedCount}
        primary={primary}
      />
      <LocationsTabClient projectId={project.id} />
    </AdminPaperPage>
  );
}

interface LocationsHeaderProps {
  activeCount: number;
  totalCount: number;
  permitLinkedCount: number;
  shootDayLinkedCount: number;
  primary: { name: string; roleLabel: string | null; placeLabel: string | null } | null;
}

function LocationsHeader({
  activeCount,
  totalCount,
  permitLinkedCount,
  shootDayLinkedCount,
  primary,
}: LocationsHeaderProps) {
  return (
    <header className="border-b border-card-border pb-9 pt-11">
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_auto] lg:items-start">
        <div className="min-w-0">
          <div className="inline-flex items-center gap-2 font-[family-name:var(--font-heading)] text-[10px] uppercase tracking-[0.28em] text-[#6DC3D6]">
            <span
              aria-hidden
              className="h-1.5 w-1.5 rounded-full bg-[#6DC3D6]"
              style={{ boxShadow: "0 0 8px rgba(109,195,214,0.6)" }}
            />
            Locations
          </div>

          <h1 className="mt-4 font-[family-name:var(--font-heading)] text-4xl font-bold uppercase leading-none tracking-[0.04em] text-steel sm:text-5xl">
            Location Operations
          </h1>

          {totalCount > 0 ? (
            <p className="mt-7 max-w-[720px] text-[13px] leading-7 text-chrome">
              {activeCount} active location{activeCount === 1 ? "" : "s"} on this project
              {permitLinkedCount > 0 ? `, ${permitLinkedCount} permit-linked` : ""}
              {shootDayLinkedCount > 0 ? `, ${shootDayLinkedCount} tied to shoot days` : ""}.
            </p>
          ) : (
            <p className="mt-7 max-w-[720px] text-[13px] leading-7 text-muted">
              No locations attached yet. Scout, link, and confirm locations below.
            </p>
          )}
        </div>

        {primary ? (
          <aside className="border-l-2 border-[#6DC3D6] pl-4 lg:min-w-[260px]">
            <div className="font-[family-name:var(--font-heading)] text-[9px] uppercase tracking-[0.22em] text-muted">
              {primary.roleLabel === PRIMARY_ROLE ? "Primary" : "Location"}
            </div>
            <div className="mt-1 font-[family-name:var(--font-heading)] text-[18px] font-bold uppercase leading-tight tracking-[0.04em] text-steel">
              {primary.name}
            </div>
            {primary.roleLabel ? (
              <div className="mt-1 font-[family-name:var(--font-heading)] text-[10px] uppercase tracking-[0.22em] text-[#6DC3D6]">
                {primary.roleLabel}
              </div>
            ) : null}
            {primary.placeLabel ? (
              <div className="mt-1 text-[12px] text-muted">{primary.placeLabel}</div>
            ) : null}
          </aside>
        ) : null}
      </div>
    </header>
  );
}

export default async function LocationsPageScoped(props: { params: Promise<{ id: string }> }) {
  const rendered = await runPageInTenantScope(() => LocationsPage(props));
  if (rendered === null) redirect("/sign-in");
  return rendered;
}
