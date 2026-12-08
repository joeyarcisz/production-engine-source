import { getPageTenant } from "@/lib/app-auth";
import { prisma } from "@/lib/prisma";
import { withTenant } from "@/lib/tenant-context";
import Link from "next/link";
import { redirect } from "next/navigation";
import { AdminPaperPage } from "@/components/admin/AdminPaper";

export const metadata = { title: "Pre-Pro · Production Engine" };

const SECTIONS = [
  {
    href: "/app/pre-pro/bookings",
    title: "Bookings",
    description: "Confirmed resource bookings across active projects.",
    countKey: "bookings",
  },
  {
    href: "/app/pre-pro/holds",
    title: "Holds",
    description: "Crew, cast, vendor, location, and gear holds.",
    countKey: "holds",
  },
  {
    href: "/app/pre-pro/permits",
    title: "Permits",
    description: "Filming permits and city / venue paperwork.",
    countKey: "permits",
  },
  {
    href: "/app/pre-pro/coi",
    title: "COIs",
    // Counts InsuranceRequest rows, so the description names requests. It said
    // "requests and renewals" while counting only the former.
    description:
      "Insurance requests and the certificates received against them.",
    countKey: "coi",
  },
  {
    href: "/app/pre-pro/travel",
    title: "Travel",
    description: "Crew and cast travel itineraries by project.",
    countKey: "travel",
  },
] as const;

export default async function PreProHub() {
  const page = await getPageTenant();
  if (!page) redirect("/sign-in");

  return withTenant(page.ctx, async () => {
    const safeCount = async (label: string, query: Promise<number>) => {
      try {
        return await query;
      } catch (error) {
        console.error(`[pre-pro:count:${label}]`, error);
        return null;
      }
    };
    const [bookings, holds, permits, coi, travel] = await Promise.all([
      safeCount(
        "bookings",
        prisma.booking.count({ where: { project: { deletedAt: null } } }),
      ),
      safeCount(
        "holds",
        prisma.hold.count({ where: { project: { deletedAt: null } } }),
      ),
      safeCount(
        "permits",
        prisma.permit.count({ where: { project: { deletedAt: null } } }),
      ),
      safeCount(
        "coi",
        // The list at /app/pre-pro/coi is driven by InsuranceRequest, so the
        // tile counts requests, not COIRecord rows. It counted records, which
        // is why the tile read 1 while the list read 0.
        //
        // COIRecord.insuranceRequestId is nullable, so a certificate can exist
        // with no request behind it. Those are added here and listed there, so
        // a zero tile and an empty list always mean the same thing.
        Promise.all([
          prisma.insuranceRequest.count({
            where: { project: { deletedAt: null } },
          }),
          prisma.cOIRecord.count({
            where: { insuranceRequestId: null, project: { deletedAt: null } },
          }),
        ]).then(([requests, standaloneRecords]) => requests + standaloneRecords),
      ),
      safeCount(
        "travel",
        prisma.travelBooking.count({
          where: { project: { deletedAt: null } },
        }),
      ),
    ]);
    const counts: Record<(typeof SECTIONS)[number]["countKey"], number | null> =
      { bookings, holds, permits, coi, travel };

    return (
      <AdminPaperPage width="wide">
        <header className="mb-8">
          <h1 className="font-[family-name:var(--font-heading)] text-2xl uppercase tracking-widest text-steel">
            Pre-Pro
          </h1>
          <p className="mt-1 text-xs text-muted">
            Pre-pro across every job: bookings, holds, permits, COIs, and
            travel in one place.
          </p>
        </header>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {SECTIONS.map((section) => (
            <Link
              key={section.href}
              href={section.href}
              className="group rounded-sm border border-card-border bg-card p-5 transition-colors hover:border-steel"
            >
              <div className="mb-2 flex items-baseline justify-between">
                <h2 className="font-[family-name:var(--font-heading)] text-sm uppercase tracking-widest text-steel transition-colors group-hover:text-white">
                  {section.title}
                </h2>
                {counts[section.countKey] === null ? (
                  <span className="font-[family-name:var(--font-heading)] text-[10px] uppercase tracking-[0.18em] text-muted">
                    Unavailable
                  </span>
                ) : (
                  <span className="font-[family-name:var(--font-heading)] text-xl tabular-nums text-chrome">
                    {counts[section.countKey]}
                  </span>
                )}
              </div>
              <p className="text-xs leading-relaxed text-muted">
                {section.description}
              </p>
            </Link>
          ))}
        </div>
      </AdminPaperPage>
    );
  });
}
