import { prisma } from "@/lib/prisma";
import Link from "next/link";
import { redirect } from "next/navigation";
import { runPageInTenantScope } from "@/lib/page-tenant";
import { AdminPaperPage } from "@/components/admin/AdminPaper";
import ExampleRecordTag from "@/components/admin/ExampleRecordTag";
import { EmptyState } from "@/components/app/EmptyState";
import { formatCents } from "@/lib/money";
import { lodgingCostCents, modeLabel } from "@/lib/travel";

export const metadata = { title: "Travel and lodging · Production Engine" };

function fmtDate(date: Date | null | undefined): string { return date ? date.toISOString().slice(0, 10) : ""; }
function fmtCost(cents: number | null, currency: string): string { return cents == null ? "" : formatCents(cents, { currency }); }

export default async function TravelQueue() {
  const data = await runPageInTenantScope(() => Promise.all([
    prisma.travelBooking.findMany({ where: { project: { deletedAt: null } }, include: { project: { select: { id: true, name: true } }, crewMember: { select: { name: true } }, castMember: { select: { name: true } } }, orderBy: { departAt: "asc" }, take: 100 }),
    prisma.lodgingBooking.findMany({ where: { project: { deletedAt: null } }, include: { project: { select: { id: true, name: true } } }, orderBy: { checkInAt: "asc" }, take: 100 }),
  ]));
  if (!data) redirect("/sign-in");
  const [travelBookings, lodgingBookings] = data;
  const rows = [
    ...travelBookings.map((booking) => ({ key: booking.id, projectId: booking.project.id, projectTitle: booking.project.name, person: booking.travelerName ?? booking.crewMember?.name ?? booking.castMember?.name ?? "", type: modeLabel(booking.mode), confirmation: booking.confirmationNumber ?? "", dates: [fmtDate(booking.departAt), fmtDate(booking.arriveAt)].filter(Boolean).join(" to "), cost: fmtCost(booking.costCents, booking.currency) })),
    // A stay with only a nightly rate recorded used to render blank here, on a
    // page whose empty state promises "the costs you record there roll up
    // here". Same rule as the project's own Travel tab: an entered total wins,
    // otherwise the rate times the nights.
    ...lodgingBookings.map((booking) => ({ key: booking.id, projectId: booking.project.id, projectTitle: booking.project.name, person: booking.travelerName ?? "", type: `Lodging: ${booking.hotelName}`, confirmation: booking.confirmationNumber ?? "", dates: [fmtDate(booking.checkInAt), fmtDate(booking.checkOutAt)].filter(Boolean).join(" to "), cost: fmtCost(lodgingCostCents({ nightlyRateCents: booking.nightlyRateCents, totalCostCents: booking.totalCostCents, checkIn: booking.checkInAt, checkOut: booking.checkOutAt }).cents, booking.currency) })),
  ].sort((a, b) => a.dates.localeCompare(b.dates));

  return (
    <AdminPaperPage width="wide">
      <header className="flex items-center justify-between mb-6"><div><h1 className="font-[family-name:var(--font-heading)] text-2xl text-steel uppercase tracking-widest">Travel + Lodging</h1><p className="text-xs text-muted mt-1">All travel and lodging bookings across every active project.</p></div><nav className="flex gap-3 text-xs uppercase tracking-widest"><Link href="/app/pre-pro/holds" className="text-muted hover:text-steel">Holds</Link><Link href="/app/pre-pro/bookings" className="text-muted hover:text-steel">Bookings</Link><Link href="/app/pre-pro/permits" className="text-muted hover:text-steel">Permits</Link><Link href="/app/pre-pro/coi" className="text-muted hover:text-steel">COIs</Link></nav></header>
      {rows.length === 0 ? (
        <EmptyState
          title="No travel or lodging booked."
          detail="Flights, drives, and hotel stays for crew and cast, each tied to the person travelling. They are entered on a project's Travel tab, and the confirmation numbers and costs you record there roll up here across every project so you can see the whole week at once."
          action={{ label: "Projects", href: "/app/production/projects" }}
        />
      ) : (
        <div className="border border-card-border rounded-md bg-card overflow-x-auto"><table className="w-full text-sm"><thead><tr className="text-left text-chrome border-b border-card-border"><th scope="col" className="py-2 px-4">Project</th><th scope="col" className="py-2">Person</th><th scope="col" className="py-2">Type</th><th scope="col" className="py-2">Confirmation</th><th scope="col" className="py-2">Dates</th><th scope="col" className="py-2 pr-4">Cost</th></tr></thead><tbody>{rows.map((row) => <tr key={row.key} className="border-b border-card-border hover:bg-white/5"><td className="py-2 px-4"><Link href={`/app/production/projects/${row.projectId}/pre-pro`} className="text-steel hover:underline">{row.projectTitle}</Link><ExampleRecordTag recordId={row.key} /></td><td className="py-2">{row.person}</td><td className="py-2 text-chrome">{row.type}</td><td className="py-2 font-mono text-xs text-muted">{row.confirmation}</td><td className="py-2 text-muted">{row.dates}</td><td className="py-2 pr-4">{row.cost}</td></tr>)}</tbody></table></div>
      )}
    </AdminPaperPage>
  );
}
