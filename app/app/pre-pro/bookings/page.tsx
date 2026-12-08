import { prisma } from "@/lib/prisma";
import { bookingResourceTypeLabel } from "@/lib/booking-resource";
import Link from "next/link";
import { redirect } from "next/navigation";
import { runPageInTenantScope } from "@/lib/page-tenant";
import { AdminPaperPage } from "@/components/admin/AdminPaper";
import { EmptyState } from "@/components/app/EmptyState";
import ExampleRecordTag from "@/components/admin/ExampleRecordTag";

export const metadata = { title: "Bookings · Production Engine" };

function fmtDate(date: Date | null | undefined): string { return date ? date.toISOString().slice(0, 10) : ""; }
function fmtRate(cents: number | null, currency: string): string { return cents == null ? "" : (cents / 100).toLocaleString("en-US", { style: "currency", currency }); }
/** The booked person, vendor or place by name. A raw resource id means nothing to a producer. */
function bookedName(booking: { crewMember: { name: string } | null; castMember: { name: string } | null; vendor: { name: string } | null; location: { name: string } | null }): string | null {
  return booking.crewMember?.name ?? booking.castMember?.name ?? booking.vendor?.name ?? booking.location?.name ?? null;
}

export default async function BookingsQueue() {
  const bookings = await runPageInTenantScope(() => prisma.booking.findMany({
    where: { project: { deletedAt: null } },
    include: {
      project: { select: { id: true, name: true } },
      crewMember: { select: { name: true } },
      castMember: { select: { name: true } },
      vendor: { select: { name: true } },
      location: { select: { name: true } },
    },
    orderBy: { updatedAt: "desc" },
    take: 100,
  }));
  if (!bookings) redirect("/sign-in");

  return (
    <AdminPaperPage width="wide">
      <header className="flex items-center justify-between mb-6"><div><h1 className="font-[family-name:var(--font-heading)] text-2xl text-steel uppercase tracking-widest">Bookings</h1><p className="text-xs text-muted mt-1">Confirmed resource bookings across every active project.</p></div><nav className="flex gap-3 text-xs uppercase tracking-widest"><Link href="/app/pre-pro/holds" className="text-muted hover:text-steel">Holds</Link><Link href="/app/pre-pro/permits" className="text-muted hover:text-steel">Permits</Link><Link href="/app/pre-pro/coi" className="text-muted hover:text-steel">COIs</Link><Link href="/app/pre-pro/travel" className="text-muted hover:text-steel">Travel</Link></nav></header>
      {bookings.length === 0 ? (
        <EmptyState
          title="No bookings yet."
          detail="A booking is a confirmed resource on confirmed dates, at an agreed rate. Two things make one: confirming a hold on a project's Pre-Pro tab, or booking a person straight onto the project from its Crew tab. This page reads across projects and cannot book anything itself."
          action={{ label: "Projects", href: "/app/production/projects" }}
          secondary={{ label: "Holds", href: "/app/pre-pro/holds" }}
        />
      ) : (
        <div className="border border-card-border rounded-md bg-card overflow-x-auto"><table className="w-full text-sm"><thead><tr className="text-left text-chrome border-b border-card-border"><th scope="col" className="py-2 px-4">Project</th><th scope="col" className="py-2">Who / what</th><th scope="col" className="py-2">Dates</th><th scope="col" className="py-2">Rate</th><th scope="col" className="py-2 pr-4">Status</th></tr></thead><tbody>
          {bookings.map((booking) => <tr key={booking.id} className="border-b border-card-border hover:bg-white/5"><td className="py-2 px-4"><Link href={`/app/production/projects/${booking.project.id}/pre-pro`} className="text-steel hover:underline">{booking.project.name}</Link></td><td className="py-2">{bookingResourceTypeLabel(booking.resourceType)}{bookedName(booking) ? ` · ${bookedName(booking)}` : ""} <ExampleRecordTag recordId={booking.id} /></td><td className="py-2 text-muted">{fmtDate(booking.startsAt)} to {fmtDate(booking.endsAt)}</td><td className="py-2">{fmtRate(booking.rateCents, booking.currency)}</td><td className="py-2 pr-4"><span className={`text-[10px] uppercase tracking-widest px-2 py-0.5 rounded whitespace-nowrap ${booking.status === "CANCELLED" ? "bg-red-500/20 text-red-300" : "bg-steel text-black"}`}>{booking.status === "CANCELLED" ? "Cancelled" : "Active"}</span></td></tr>)}
        </tbody></table></div>
      )}
    </AdminPaperPage>
  );
}
