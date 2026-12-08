/**
 * Detail read for the operational `Location` record.
 *
 * This is the record Booking, CallSheet, Hold, LocationAgreement and
 * ProjectLocation carry foreign keys to. The sibling listing detail in
 * page.tsx reads the separate imported `LocationListing` library.
 *
 * Money: `dayRateCents` is integer cents in the column and is converted to a
 * display string exactly once, here, by formatMoneyCents.
 */

import Link from "next/link";
import type {
  Location,
  LocationAgreement,
  LocationPhoto,
} from "@prisma/client";
import { AdminPaperPage } from "@/components/admin/AdminPaper";
import { formatMoneyCents } from "@/lib/resource-intelligence";
import { AGREEMENT_STATUS_DISPLAY, isAgreementStatus } from "@/lib/location-agreement-status";

function agreementStatusLabel(status: string): string {
  return isAgreementStatus(status) ? AGREEMENT_STATUS_DISPLAY[status].label : status;
}

type LocationRecord = Location & {
  photos: LocationPhoto[];
  agreements: LocationAgreement[];
};

function Fact({ label, value }: { label: string; value: string | null }) {
  if (!value) return null;
  return (
    <div className="grid grid-cols-[120px_minmax(0,1fr)] gap-3">
      <dt className="font-[family-name:var(--font-heading)] text-[10px] uppercase tracking-widest text-muted">
        {label}
      </dt>
      {/* break-words lets an email or URL with no spaces break inside the value
          column instead of running past it (a 26-character email pushed a 320px
          phone 16px sideways). Text that already fits is unaffected. */}
      <dd className="min-w-0 break-words text-sm text-chrome">{value}</dd>
    </div>
  );
}

export default function LocationRecordDetail({
  location,
}: {
  location: LocationRecord;
}) {
  const address =
    [location.address, location.city, location.state, location.zip]
      .filter(Boolean)
      .join(", ") || null;
  const dayRate = formatMoneyCents(location.dayRateCents);

  return (
    <AdminPaperPage width="wide">
      <div>
        <Link
          href="/app/locations"
          className="font-[family-name:var(--font-heading)] text-[10px] uppercase tracking-widest text-muted hover:text-steel"
        >
          All locations
        </Link>
      </div>

      <header className="border-b border-card-border/35 pb-6">
        <h1 className="font-[family-name:var(--font-heading)] text-3xl uppercase tracking-[0.12em] text-white">
          {location.name}
        </h1>
        <p className="mt-3 text-sm text-chrome">
          {address ?? "No address on file"}
        </p>
      </header>

      <section className="grid gap-8 lg:grid-cols-2">
        <div className="border-y border-card-border/35 py-6">
          <p className="font-[family-name:var(--font-heading)] text-[10px] uppercase tracking-widest text-muted">
            Location details
          </p>
          <dl className="mt-4 space-y-3">
            <Fact label="Status" value={location.status} />
            <Fact label="Market" value={location.region} />
            <Fact label="Day rate" value={dayRate ?? "Quote path"} />
            <Fact label="GPS" value={location.gps} />
            <Fact label="Source" value={location.source} />
          </dl>
        </div>

        <div className="border-y border-card-border/35 py-6">
          <p className="font-[family-name:var(--font-heading)] text-[10px] uppercase tracking-widest text-muted">
            Contact
          </p>
          <dl className="mt-4 space-y-3">
            <Fact label="Name" value={location.contactName} />
            <Fact label="Phone" value={location.contactPhone} />
            <Fact label="Email" value={location.contactEmail} />
          </dl>
          {!location.contactName &&
            !location.contactPhone &&
            !location.contactEmail && (
              <p className="mt-4 text-sm text-muted">No contact on file.</p>
            )}
        </div>
      </section>

      {location.description && (
        <section className="border-y border-card-border/35 py-6">
          <p className="font-[family-name:var(--font-heading)] text-[10px] uppercase tracking-widest text-muted">
            Description
          </p>
          <p className="mt-3 max-w-4xl whitespace-pre-line text-sm leading-relaxed text-chrome">
            {location.description}
          </p>
        </section>
      )}

      {location.notes && (
        <section className="border-y border-card-border/35 py-6">
          <p className="font-[family-name:var(--font-heading)] text-[10px] uppercase tracking-widest text-muted">
            Notes
          </p>
          <p className="mt-3 max-w-4xl whitespace-pre-line text-sm leading-relaxed text-chrome">
            {location.notes}
          </p>
        </section>
      )}

      {location.photos.length > 0 && (
        <section className="border-y border-card-border/35 py-6">
          <p className="font-[family-name:var(--font-heading)] text-[10px] uppercase tracking-widest text-muted">
            Photos
          </p>
          <div className="mt-4 grid grid-cols-2 gap-3 md:grid-cols-4">
            {location.photos.map((photo) => (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                key={photo.id}
                src={photo.url}
                alt={photo.caption ?? location.name}
                className="h-40 w-full rounded-sm object-cover"
              />
            ))}
          </div>
        </section>
      )}

      {location.agreements.length > 0 && (
        <section className="border-y border-card-border/35 py-6">
          <p className="font-[family-name:var(--font-heading)] text-[10px] uppercase tracking-widest text-muted">
            Agreements
          </p>
          <ul className="mt-4 divide-y divide-card-border/30">
            {location.agreements.map((agreement) => (
              <li
                key={agreement.id}
                className="flex items-center justify-between py-3 text-sm text-chrome"
              >
                <a
                  href={agreement.fileUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="truncate text-steel transition-colors hover:text-white"
                >
                  {agreement.fileName}
                </a>
                <span className="text-xs uppercase tracking-widest text-muted">
                  {agreementStatusLabel(agreement.status)}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </AdminPaperPage>
  );
}
