import type { ScheduleBlockType } from "@prisma/client";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { withTenant } from "@/lib/tenant-context";
import { resolveShootDayScheduleToken } from "@/lib/public-tokens";
import { isShareExpired } from "@/lib/share-tokens";
import {
  PrintDocShell,
  PrintTitle,
  PrintMetaGrid,
  PrintSection,
  PrintTh,
  PrintTd,
  PrintExpiredState,
  formatShootDate,
} from "@/components/shared/PrintDocShell";
import {
  BLOCK_LABELS,
  formatTime,
  shotSummary,
} from "@/lib/printable-helpers";
import { getWorkspaceBrand } from "@/lib/tenant-branding";
import { getTenantTimeZone } from "@/lib/tenant-timezone";

export const dynamic = "force-dynamic";
export const metadata = {
  title: "Shoot Day Schedule",
  robots: { index: false, follow: false },
};

async function ShootDaySchedulePublicPageInner({
  scheduleId,
  timeZone,
}: {
  scheduleId: string;
  timeZone: string;
}) {
  // A closed or deleted job's link 404s (the job's deletedAt, stamped by Close
  // and by Delete). The token is left alone, so reopening the job serves it again.
  const schedule = await prisma.shootDaySchedule.findFirst({
    where: { id: scheduleId, project: { deletedAt: null } },
    include: {
      project: { select: { name: true, clientName: true } },
      scheduleDay: { select: { date: true } },
      blocks: {
        orderBy: [{ startTime: "asc" }, { sortOrder: "asc" }],
        include: {
          location: { select: { name: true } },
          // The producer's editor shows the shot on every block it is set on.
          shot: {
            select: {
              shotNumber: true,
              size: true,
              lens: true,
              movement: true,
            },
          },
        },
      },
    },
  });
  if (!schedule) notFound();

  const brand = await getWorkspaceBrand();
  const sentWithFrom = brand.showPoweredByOnPublicPages ? "sds" : null;

  if (isShareExpired(schedule.shareExpiresAt)) {
    return <PrintExpiredState label="Schedule" brand={brand} />;
  }

  const production = schedule.blocks.filter((block) => block.track === "PRODUCTION");
  const talent = schedule.blocks.filter((block) => block.track === "TALENT");
  const meals = schedule.blocks.filter((block) => block.blockType === "MEAL_BREAK");
  // The workspace's wall-clock day, not the UTC one. Shoot dates are stored at
  // noon UTC, so a UTC render is already tomorrow for a workspace far enough
  // east, and crew plan their travel off this line.
  const date = schedule.scheduleDay?.date
    ? formatShootDate(schedule.scheduleDay.date, timeZone)
    : null;

  return (
    <PrintDocShell brand={brand} sentWithFrom={sentWithFrom}>
      <PrintTitle title="Shoot Day Schedule" />
      <PrintMetaGrid
        cells={[
          { label: "Production", value: schedule.project.name },
          { label: "Title", value: schedule.title },
          { label: "Date", value: date },
          { label: "Blocks", value: `${schedule.blocks.length}` },
        ]}
      />

      {meals.length > 0 ? (
        <PrintSection title="Meal Breaks">
          <div className="flex flex-wrap gap-2 text-xs">
            {meals.map((meal) => (
              <span
                key={meal.id}
                className="border border-gray-300 bg-gray-50 px-3 py-1 font-heading uppercase tracking-[0.08em] text-[11px] text-black"
              >
                {formatTime(meal.startTime)} - {formatTime(meal.endTime)} · {meal.title}
              </span>
            ))}
          </div>
        </PrintSection>
      ) : null}

      <ScheduleTrack title="Production Track" blocks={production} showLocation />
      {talent.length > 0 ? <ScheduleTrack title="Talent Track" blocks={talent} /> : null}

      {schedule.notes ? (
        <PrintSection title="Notes">
          <div className="border border-gray-300 p-3 text-xs leading-relaxed text-black whitespace-pre-wrap">
            {schedule.notes}
          </div>
        </PrintSection>
      ) : null}
    </PrintDocShell>
  );
}

type ScheduleBlock = {
  id: string;
  startTime: string;
  endTime: string;
  blockType: ScheduleBlockType;
  shot: {
    shotNumber: string;
    size: string | null;
    lens: string | null;
    movement: string | null;
  } | null;
  title: string;
  description: string | null;
  location: { name: string } | null;
};

function ScheduleTrack({
  title,
  blocks,
  showLocation = false,
}: {
  title: string;
  blocks: ScheduleBlock[];
  showLocation?: boolean;
}) {
  return (
    <PrintSection title={title}>
      {blocks.length === 0 ? (
        <p className="max-w-2xl text-xs leading-relaxed text-gray-600">
          Nothing has been scheduled into this track yet. This page reads the
          current schedule every time it is opened, so blocks appear here as
          they are added. A printed copy is a snapshot of the moment it was
          printed. If you were expecting a call time, ask whoever sent you this
          link.
        </p>
      ) : (
        <table className="w-full border border-gray-300 text-xs">
          <thead>
            <tr className="bg-gray-100">
              <PrintTh className="w-32">Time</PrintTh>
              <PrintTh className="w-32">Type</PrintTh>
              <PrintTh>Description</PrintTh>
              {showLocation ? (
                <PrintTh className="hidden w-32 sm:table-cell">Location</PrintTh>
              ) : null}
            </tr>
          </thead>
          <tbody>
            {blocks.map((block) => (
              <tr key={block.id} className="border-t border-gray-200">
                <PrintTd className="font-semibold tabular-nums whitespace-nowrap">
                  {formatTime(block.startTime)} - {formatTime(block.endTime)}
                </PrintTd>
                <PrintTd className="font-heading text-[11px] font-semibold uppercase tracking-[0.06em]">
                  {BLOCK_LABELS[block.blockType] ?? block.blockType}
                </PrintTd>
                <PrintTd>
                  <div className="font-medium">{block.title}</div>
                  {shotSummary(block.shot) ? (
                    <div className="mt-0.5 text-gray-700">
                      Shot {shotSummary(block.shot)}
                    </div>
                  ) : null}
                  {block.description ? (
                    <div className="mt-0.5 text-gray-700">{block.description}</div>
                  ) : null}
                </PrintTd>
                {showLocation ? (
                  <PrintTd className="hidden text-gray-700 sm:table-cell">
                    {block.location?.name ?? ""}
                  </PrintTd>
                ) : null}
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </PrintSection>
  );
}

export default async function ShootDaySchedulePublicPage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;
  const resolved = await resolveShootDayScheduleToken(token);
  if (!resolved) notFound();
  // No session on a public token page, so nothing stamped a timezone. Resolve
  // the workspace's own zone and carry it into the render scope.
  const timeZone = await withTenant({ tenantId: resolved.tenantId }, () =>
    getTenantTimeZone(),
  );
  return withTenant({ tenantId: resolved.tenantId, timezone: timeZone }, () =>
    ShootDaySchedulePublicPageInner({ scheduleId: resolved.scheduleId, timeZone }),
  );
}
