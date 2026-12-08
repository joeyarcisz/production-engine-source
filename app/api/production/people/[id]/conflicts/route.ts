/**
 * Live conflict check for the BookPerson form. Advisory: the form surfaces the
 * result as a warning the producer may proceed past.
 *
 *   GET /api/production/people/[personId]/conflicts?start=&end=
 *   GET /api/production/people/[crewMemberId]/conflicts?by=crew&start=&end=
 *
 * `by=crew` reads the id as a CrewMember instead. Crew rows are bookable
 * without a Person (lib/people/crew-person-link.ts), and the pre-pro holds page
 * writes crew ids into Hold.resourceId, so without the crew-side read the form
 * answered "no conflicts" for someone who was already held.
 */
import { NextResponse } from "next/server";
import { requireAdminUser } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { withTenantRoute } from "@/lib/route-tenant";
import {
  findCrewMemberConflicts,
  LIVE_PROJECT_BOOKING,
  LIVE_PROJECT_HOLD,
} from "@/lib/people/crew-conflicts";

async function GET_inner(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireAdminUser(); if (auth instanceof NextResponse) return auth;
  const { id } = await params; const url = new URL(request.url); const start = url.searchParams.get("start");
  if (!start) return NextResponse.json({ conflicts: [] });
  const startsAt = new Date(`${start}T00:00:00.000Z`); const end = url.searchParams.get("end"); const endsAt = end ? new Date(`${end}T23:59:59.999Z`) : new Date(startsAt.getTime() + 86_400_000);

  if (url.searchParams.get("by") === "crew") {
    return NextResponse.json({ conflicts: await findCrewMemberConflicts(id, { startsAt, endsAt }) });
  }

  const [bookings, holds] = await Promise.all([
    prisma.booking.findMany({ where: { resourceType: "PERSON", resourceId: id, status: { not: "CANCELLED" }, startsAt: { lt: endsAt }, endsAt: { gt: startsAt }, AND: [LIVE_PROJECT_BOOKING] }, include: { project: { select: { id: true, name: true } } } }),
    prisma.hold.findMany({ where: { resourceType: "PERSON", resourceId: id, status: { in: ["pending", "confirmed"] }, startDate: { lt: endsAt }, endDate: { gt: startsAt }, AND: [LIVE_PROJECT_HOLD] } }),
  ]);
  const projectIds = Array.from(new Set(holds.flatMap((row) => row.projectId ? [row.projectId] : []))); const projects = await prisma.project.findMany({ where: { id: { in: projectIds }, deletedAt: null }, select: { id: true, name: true } }); const projectNames = new Map(projects.map((row) => [row.id, row.name]));
  return NextResponse.json({ conflicts: [
    ...bookings.map((row) => ({ id: row.id, source: "booking", projectId: row.projectId, projectTitle: row.project.name, startDate: row.startsAt, endDate: row.endsAt, rate: row.rateCents, status: row.status, projection: row.castMemberId ? "cast" : "crew" })),
    ...holds.map((row) => ({ id: row.id, source: "hold", projectId: row.projectId ?? "", projectTitle: row.projectId ? projectNames.get(row.projectId) ?? "Unassigned" : "Unassigned", startDate: row.startDate, endDate: row.endDate, status: row.status, projection: "crew" })),
  ] });
}

export const GET = withTenantRoute(GET_inner);
