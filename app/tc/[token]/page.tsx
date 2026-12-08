import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { resolveTimecardSignoffToken } from "@/lib/public-tokens";
import { withTenant } from "@/lib/tenant-context";
import { brandPageMetadata, getWorkspaceBrand } from "@/lib/tenant-branding";
import { timecardHoursKey } from "@/lib/timecard-signoff";
import TimecardSignoffList, { type SignoffCard } from "./TimecardSignoffList";

export const dynamic = "force-dynamic";

const STATIC_METADATA = { robots: { index: false, follow: false } } as const;

export async function generateMetadata({
  params,
}: {
  params: Promise<{ token: string }>;
}): Promise<Metadata> {
  const { token } = await params;
  const resolved = await resolveTimecardSignoffToken(token);
  if (!resolved) return STATIC_METADATA;
  const brand = await withTenant({ tenantId: resolved.tenantId }, () => getWorkspaceBrand());
  return { ...brandPageMetadata(brand, "Your timecards"), ...STATIC_METADATA };
}

export default async function TimecardSignoffPage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;
  // PE seam: public page. The token resolves the tenant (lib/public-tokens);
  // every read below runs inside that tenant's scope.
  const link = await resolveTimecardSignoffToken(token);
  if (!link) notFound();
  const { brand, line, cards } = await withTenant({ tenantId: link.tenantId }, async () => {
    const [brand, line, cards] = await Promise.all([
      getWorkspaceBrand(),
      prisma.projectCrew.findFirst({
        where: { id: link.projectCrewId, projectId: link.projectId },
        select: { name: true, role: true, project: { select: { name: true } } },
      }),
      prisma.timecard.findMany({
        where: { projectId: link.projectId, projectCrewId: link.projectCrewId },
        orderBy: { workDate: "asc" },
      }),
    ]);
    return { brand, line, cards };
  });
  if (!line) notFound();

  const rows: SignoffCard[] = cards.map((card) => ({
    id: card.id,
    workDate: card.workDate.toISOString().slice(0, 10),
    callTime: card.callTime,
    mealOutTime: card.mealOutTime,
    mealInTime: card.mealInTime,
    wrapTime: card.wrapTime,
    workedTenths: card.workedTenths,
    straightTenths: card.straightTenths,
    overtimeTenths: card.overtimeTenths,
    doubleTimeTenths: card.doubleTimeTenths,
    totalCents: card.totalCents,
    approved: Boolean(card.approvedAt),
    signedName: card.crewSignedAt ? card.crewSignedName : null,
    flagNote: card.crewFlaggedAt ? card.crewFlagNote : null,
    hoursKey: timecardHoursKey(card),
  }));

  return (
    <main className="min-h-screen bg-black px-4 py-10 text-steel">
      <div className="mx-auto max-w-xl">
        <div className="mb-8">
          <div className="flex items-center gap-3">
            {brand.logoUrl ? <img src={brand.logoUrl} alt="" className="h-8 w-auto object-contain" /> : null}
            <span className="font-heading text-[11px] uppercase tracking-[0.16em] text-muted">
              {brand.companyName}
            </span>
          </div>
          {/* Decorative only: accentColor is a sanitized color token. */}
          {brand.accentColor ? (
            <span aria-hidden="true" className="mt-3 block h-[3px] w-12" style={{ backgroundColor: brand.accentColor }} />
          ) : null}
        </div>
        <section className="border border-card-border bg-card/40 p-5">
          <h1 className="font-heading text-xl uppercase tracking-widest text-white">Your timecards</h1>
          <p className="mt-2 text-sm text-chrome">
            {line.name}, {line.role} on {line.project.name}. Check each day. Sign it if the hours are right, or
            flag it and say what is wrong.
          </p>
          <TimecardSignoffList token={token} cards={rows} />
        </section>
      </div>
    </main>
  );
}
