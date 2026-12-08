import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { AdminPaperPage } from "@/components/admin/AdminPaper";
import { runPageInTenantScope } from "@/lib/page-tenant";
import { baselineEnabledFor, resolveHybrid } from "@/lib/reference-data";
import {
  formatMoneyCents,
  locationBudgetLabel,
  locationFallbackImage,
  locationMarket,
  locationProductionFits,
  locationScoutRecommendation,
  locationStrengths,
  locationWatchItems,
  simplifyLocationType,
} from "@/lib/resource-intelligence";
import LocationRecordDetail from "./LocationRecordDetail";

export const metadata = { title: "Location · Production Engine" };

// Same three buckets as the source filter on the scout list
// (LocationListingsPageClient.tsx), so a listing's raw `tier` number never
// reaches the screen unlabeled.
const LOCATION_SOURCE_TIER_LABELS: Record<number, string> = {
  1: "Vetted local",
  2: "Regional",
  3: "National",
};

type Image = {
  url: string;
  caption: string | null;
  isHero: boolean;
  width: number | null;
  height: number | null;
};

async function LocationListingDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const decodedId = decodeURIComponent(id);

  // The operational `Location` record wins the id space. Only when the id is
  // not an operational record do we fall through to the imported
  // `LocationListing` library below. Tenant-scoped bare-id lookup, so
  // findFirst, never findUnique.
  const record = await prisma.location.findFirst({
    where: { id: decodedId, isEnabled: true },
    include: {
      photos: { orderBy: { sortOrder: "asc" } },
      agreements: { orderBy: { createdAt: "desc" } },
    },
  });
  if (record) return <LocationRecordDetail location={record} />;

  const rows = await resolveHybrid(
    () =>
      prisma.locationListing.findMany({
        where: { id: decodedId, isEnabled: true },
      }),
    { baselineEnabled: await baselineEnabledFor("locations") },
  );
  const rawListing = rows.find((row) => row.id === decodedId);
  if (!rawListing) notFound();
  const listing = {
    ...rawListing,
    title: rawListing.title ?? rawListing.name,
  };

  const images = Array.isArray(listing.images) ? (listing.images as unknown as Image[]) : [];
  const hero = images.find((img) => img.isHero) ?? images[0] ?? null;
  const gallery = images.filter((img) => img !== hero).slice(0, 8);
  const heroSrc = hero?.url ?? locationFallbackImage(listing.id);

  const hourly = formatMoneyCents(listing.hourlyCents);
  const daily = formatMoneyCents(listing.dailyCents);
  const halfDay = formatMoneyCents(listing.halfDayCents);
  const cleaning = formatMoneyCents(listing.cleaningFeeCents);
  const addressLine = [listing.street, listing.city, listing.state, listing.zip]
    .filter(Boolean)
    .join(", ");

  const environment = simplifyLocationType(listing);
  const market = locationMarket(listing);
  const fits = locationProductionFits(listing);
  const strengths = locationStrengths(listing);
  const watch = locationWatchItems(listing);
  const budget = locationBudgetLabel(listing);
  const recommendation = locationScoutRecommendation(listing);

  const contactPath = listing.email || listing.phone || listing.website || listing.sourceUrl || listing.shareableListingUrl;

  return (
    <AdminPaperPage width="wide">
        <div>
          <Link
            href="/app/locations"
            className="text-[10px] uppercase tracking-widest text-muted hover:text-steel font-[family-name:var(--font-heading)]"
          >
            All locations
          </Link>
        </div>

        <section className="grid gap-6 lg:grid-cols-[minmax(0,1.35fr)_minmax(340px,0.65fr)]">
          <div className="overflow-hidden rounded-sm border border-card-border/40 bg-card">
            {/* The photo stays crisp. The paper theme turns black into cream,
                so a gradient over it washed the picture out. */}
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={heroSrc} alt={hero?.caption ?? listing.title} className="aspect-[16/9] w-full object-cover" />
            <div className="p-5 sm:p-7">
              <div className="mb-4 flex flex-wrap gap-2">
                <Chip>{environment}</Chip>
                <Chip>{market}</Chip>
                <Chip>{budget}</Chip>
              </div>
              <h1 className="max-w-4xl font-[family-name:var(--font-heading)] text-3xl uppercase tracking-[0.1em] text-white sm:text-4xl">
                {listing.title}
              </h1>
              <p className="mt-3 max-w-3xl text-sm leading-relaxed text-chrome">
                {recommendation}
              </p>
            </div>
          </div>

          <aside className="space-y-5">
            <section className="border-y border-card-border/35 py-5">
              <p className="text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)]">
                Fit
              </p>
              <div className="mt-4 grid gap-4">
                <Signal title="Good For" items={fits} />
                <Signal title="Strong" items={strengths} />
                <Signal title="Watch" items={watch} tone="text-amber-300" />
              </div>
            </section>

            <section className="border-y border-card-border/35 py-5">
              <p className="text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)]">
                Scout Operations
              </p>
              <div className="mt-4 space-y-3 text-xs leading-relaxed">
                <OperationLine title="Shortlist" detail="Add to client selects only after creative fit and access path are confirmed." />
                <OperationLine title="Permit" detail={listing.addressIsExact === false ? "Confirm jurisdiction and exact address before hold." : "Run jurisdiction and permit timing before commitment."} />
                <OperationLine title="Backup" detail="Pair with one lower-cost or easier-load-in option before presenting." />
              </div>
            </section>
          </aside>
        </section>

        <section className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_360px]">
          <div className="space-y-8">
            {listing.description && (
              <section className="border-y border-card-border/35 py-6">
                <p className="text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)]">
                  Description
                </p>
                <p className="mt-3 max-w-4xl text-sm leading-relaxed text-chrome whitespace-pre-line">
                  {listing.description}
                </p>
              </section>
            )}

            {gallery.length > 0 && (
              <section>
                <div className="mb-3 flex items-end justify-between">
                  <div>
                    <p className="text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)]">
                      Visual Reference
                    </p>
                    <h2 className="mt-2 font-[family-name:var(--font-heading)] text-lg uppercase tracking-[0.12em] text-steel">
                      Scout Frames
                    </h2>
                  </div>
                  <span className="text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)]">
                    {images.length} image{images.length === 1 ? "" : "s"}
                  </span>
                </div>
                <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
                  {gallery.map((img, index) => (
                    /* eslint-disable-next-line @next/next/no-img-element */
                    <img
                      key={`${img.url}-${index}`}
                      src={img.url}
                      alt={img.caption ?? `${listing.title} scout frame ${index + 2}`}
                      className="aspect-[4/3] w-full rounded-sm border border-card-border/40 object-cover"
                    />
                  ))}
                </div>
              </section>
            )}

            {listing.amenities.length > 0 && (
              <details className="border-y border-card-border/35 py-5">
                <summary className="cursor-pointer list-none text-[10px] uppercase tracking-widest text-muted transition-colors hover:text-steel font-[family-name:var(--font-heading)]">
                  Amenities
                </summary>
                <div className="mt-4 flex flex-wrap gap-2">
                  {listing.amenities.map((amenity) => (
                    <span key={amenity} className="rounded-sm border border-card-border/45 px-2 py-1 text-xs text-chrome">
                      {amenity.replace(/_/g, " ")}
                    </span>
                  ))}
                </div>
              </details>
            )}
          </div>

          <aside className="space-y-6 lg:sticky lg:top-6 lg:self-start">
            <section className="border-y border-card-border/35 py-5">
              <p className="text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)]">
                Location Details
              </p>
              <div className="mt-4 space-y-3">
                <Fact label="Rate" value={[daily && `${daily}/day`, halfDay && `${halfDay}/half`, hourly && `${hourly}/hr`].filter(Boolean).join(" / ") || "Quote required"} />
                {cleaning && <Fact label="Cleaning" value={cleaning} />}
                {listing.minimumHours !== null && <Fact label="Minimum" value={`${listing.minimumHours} hr`} />}
                {listing.squareFeet !== null && <Fact label="Footprint" value={`${listing.squareFeet.toLocaleString()} sq ft`} />}
                {listing.maxAttendees !== null && <Fact label="Capacity" value={`${listing.maxAttendees} people`} />}
                {listing.ceilingHeightFt !== null && <Fact label="Ceiling" value={`${listing.ceilingHeightFt} ft`} />}
                <Fact label="Commercial" value={listing.commercialFilmAllowed ? "Film confirmed" : listing.commercialPhotoAllowed ? "Photo confirmed" : "Needs confirmation"} />
              </div>
            </section>

            <section className="border-y border-card-border/35 py-5">
              <p className="text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)]">
                How to Book
              </p>
              <div className="mt-4 space-y-3">
                {listing.hostName && <Fact label="Host" value={listing.hostName} />}
                {listing.hostCompany && <Fact label="Company" value={listing.hostCompany} />}
                {listing.phone && <Fact label="Phone" value={listing.phone} />}
                {listing.email && <Fact label="Email" value={listing.email} />}
                {!contactPath && <p className="text-xs leading-relaxed text-muted">Build the inquiry path before quoting this location to a client.</p>}
              </div>
            </section>

            <details className="border-y border-card-border/35 py-5">
              <summary className="cursor-pointer list-none text-[10px] uppercase tracking-widest text-muted transition-colors hover:text-steel font-[family-name:var(--font-heading)]">
                Source Details
              </summary>
              <dl className="mt-4 space-y-3 text-sm">
                <Fact label="Source" value={listing.source} />
                <Fact label="Source type" value={listing.tier == null ? "Not set" : LOCATION_SOURCE_TIER_LABELS[listing.tier] ?? `Tier ${listing.tier}`} />
                {listing.locationType && <Fact label="Internal type" value={listing.locationType} />}
                {addressLine && <Fact label="Address" value={addressLine} />}
                {listing.county && <Fact label="County" value={listing.county} />}
                {listing.scrapedAt && <Fact label="Scraped" value={listing.scrapedAt.toLocaleDateString()} />}
                <Fact label="Imported" value={listing.importedAt.toLocaleDateString()} />
              </dl>
            </details>
          </aside>
        </section>
    </AdminPaperPage>
  );
}

function Signal({ title, items, tone = "text-steel" }: { title: string; items: string[]; tone?: string }) {
  return (
    <div>
      <p className="text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)]">
        {title}
      </p>
      <div className="mt-2 flex flex-wrap gap-2">
        {items.map((item) => (
          <span key={item} className={`rounded-sm border border-card-border/45 px-2 py-1 text-xs ${tone}`}>
            {item}
          </span>
        ))}
      </div>
    </div>
  );
}

function Fact({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="grid grid-cols-[96px_minmax(0,1fr)] gap-3">
      <dt className="text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)]">{label}</dt>
      <dd className="min-w-0 text-right text-sm text-chrome">{value}</dd>
    </div>
  );
}

function Chip({ children }: { children: React.ReactNode }) {
  return (
    <span className="rounded-sm border border-white/20 bg-black/45 px-2 py-1 text-[10px] uppercase tracking-widest text-white/80 font-[family-name:var(--font-heading)]">
      {children}
    </span>
  );
}

function OperationLine({ title, detail }: { title: string; detail: string }) {
  return (
    <div className="grid grid-cols-[80px_minmax(0,1fr)] gap-3 border-l border-card-border/40 pl-3">
      <p className="text-[10px] uppercase tracking-widest text-steel font-[family-name:var(--font-heading)]">{title}</p>
      <p className="text-muted">{detail}</p>
    </div>
  );
}

export default async function LocationListingDetailPageScoped(props: { params: Promise<{ id: string }> }) {
  const rendered = await runPageInTenantScope(() => LocationListingDetailPage(props));
  if (rendered === null) redirect("/sign-in");
  return rendered;
}
