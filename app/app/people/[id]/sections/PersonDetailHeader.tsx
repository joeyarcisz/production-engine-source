import Link from "next/link";
import PersonRoleBadges from "@/components/admin/PersonRoleBadges";
import { formatCents } from "@/lib/people/format";
import type { PersonDetailData } from "@/lib/people/detail-loader";
import PersonEditForm from "../PersonEditForm";
import PersonArchiveAction from "../PersonArchiveAction";
import AddRoleProjectionAction from "../AddRoleProjectionAction";
import PreferredTierToggle from "../PreferredTierToggle";
import PushToQbAction from "../PushToQbAction";

/**
 * Pick the "primary" projection for header copy decisions. Mockup convention:
 *   - Crew/Talent wins if present (worker-flavored: subtitle is role,
 *     stats are wrapped/active bookings, primary action is "+ New booking").
 *   - Client wins next (relationship-flavored: subtitle is company,
 *     stats are projects/wrapped, primary action is "+ Log activity").
 *   - Vendor is a flag (subtitle: vendor contact, stats: hidden).
 * A Person who's both client AND crew picks crew because mockup 1 (the
 * crew template) is the more information-dense surface.
 */
type PrimaryProjection = "crew" | "talent" | "client" | "vendor" | "none";

function pickPrimary(
  projections: PersonDetailData["projections"],
  isVendor: boolean,
): PrimaryProjection {
  if (projections.crewMembers > 0) return "crew";
  if (projections.talent > 0 || projections.castMembers > 0) return "talent";
  if (projections.contacts > 0) return "client";
  if (projections.vendorContacts > 0 || isVendor) return "vendor";
  return "none";
}

/**
 * Person detail page header. Identity row + role-context badges +
 * persistent tags. Phase 6 added the producer-facing mutation
 * affordances (Edit, Archive, Add role projection) inline on the
 * right side; each defaults to a small button and expands to the
 * actual form on demand.
 */
export default function PersonDetailHeader({
  data,
}: {
  data: PersonDetailData;
}) {
  const {
    person,
    projections,
    persistentTags,
    relationshipSignals,
    primaryRoleLabel,
    primaryClientCompany,
    lockedEngagements,
    projectHistory,
  } = data;

  const totalProjections =
    projections.contacts +
    projections.crewMembers +
    projections.castMembers +
    projections.talent +
    projections.vendorContacts;

  const primary = pickPrimary(projections, person.isVendor);
  const locationLabel = [person.city, person.state]
    .filter(Boolean)
    .join(", ");

  // Subtitle that goes under the name. Mockup-style:
  //   crew/talent: "Director of Photography · DFW · Owns RED Komodo"
  //   client:      "Brand Marketing Lead, Bloom · Austin TX"
  //   vendor/none: existing fallback ("location not on file")
  const subtitleParts: string[] = [];
  if (primary === "crew" || primary === "talent") {
    if (primaryRoleLabel) subtitleParts.push(primaryRoleLabel);
    if (locationLabel) subtitleParts.push(locationLabel);
    const featureTag = persistentTags.find(
      (t) => /owns|package|kit|red|alexa|sony/i.test(t),
    );
    if (featureTag) subtitleParts.push(featureTag);
  } else if (primary === "client") {
    if (primaryClientCompany) subtitleParts.push(primaryClientCompany);
    if (locationLabel) subtitleParts.push(locationLabel);
  } else if (primary === "vendor") {
    subtitleParts.push("Vendor contact");
    if (locationLabel) subtitleParts.push(locationLabel);
  } else if (locationLabel) {
    subtitleParts.push(locationLabel);
  }
  const subtitle =
    subtitleParts.length > 0 ? subtitleParts.join(" · ") : "location not on file";

  // Mockup stats strip ("3 wrapped · 1 active" for crew, "5 projects · 4 wrapped"
  // for client). Derived from existing PersonDetailData arrays so no new query.
  let statsLine: string | null = null;
  if (primary === "crew" || primary === "talent") {
    // LockedEngagement carries status strings the loader assigned via
    // bookingStageFor / projectCastStageFor. "wrapped" comes through as
    // exactly that token; everything non-cancelled and non-wrapped counts
    // as active for header purposes.
    const live = lockedEngagements.filter((e) => e.cancelledAt == null);
    const wrapped = live.filter(
      (e) => e.status === "wrapped" || e.status === "worked",
    ).length;
    const active = live.length - wrapped;
    const bits: string[] = [];
    if (wrapped > 0) bits.push(`${wrapped} wrapped`);
    if (active > 0) bits.push(`${active} active`);
    statsLine = bits.length > 0 ? bits.join(" · ") : null;
  } else if (primary === "client") {
    const total = projectHistory.length;
    const wrapped = projectHistory.filter(
      (p) => p.status === "closed" || p.status === "wrap",
    ).length;
    if (total > 0) {
      const projectsLabel = `${total} project${total === 1 ? "" : "s"}`;
      statsLine =
        wrapped > 0
          ? `${projectsLabel} · ${wrapped} wrapped`
          : projectsLabel;
    }
  }

  // Primary action button per mockup. Crew → + New booking (engagements tab);
  // Client → + Log activity (activity tab); others → omit.
  const primaryAction =
    primary === "crew" || primary === "talent"
      ? {
          label: "+ New booking",
          href: `/app/people/${person.id}/engagements`,
        }
      : primary === "client"
        ? {
            label: "+ Log activity",
            href: `/app/people/${person.id}/activity`,
          }
        : null;

  return (
    <div className="space-y-4">
      <div className="flex items-start justify-between gap-4 flex-wrap">
        <div className="space-y-2">
          <h1 className="text-xs uppercase tracking-widest text-white font-[family-name:var(--font-heading)]">
            {person.displayName}
          </h1>

          <div className="space-y-1">
            <span className="block text-lg font-[family-name:var(--font-heading)] font-bold tracking-wide uppercase text-white">
              {person.displayName}
            </span>
            <span className="block text-chrome text-sm">{subtitle}</span>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <PersonRoleBadges
              counts={projections}
              isGlmEmployee={person.isGlmEmployee}
              isVendor={person.isVendor}
            />
            <AddRoleProjectionAction
              personId={person.id}
              existingProjections={{
                contacts: projections.contacts,
                crewMembers: projections.crewMembers,
                castMembers: projections.castMembers,
                talent: projections.talent,
                vendorContacts: projections.vendorContacts,
              }}
            />
          </div>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          {statsLine ? (
            <span className="text-muted text-[10px] uppercase tracking-widest font-[family-name:var(--font-heading)]">
              {statsLine}
            </span>
          ) : (
            <span className="text-muted text-[10px] uppercase tracking-widest font-[family-name:var(--font-heading)]">
              {totalProjections} {totalProjections === 1 ? "role" : "roles"}
            </span>
          )}
          <PreferredTierToggle
            personId={person.id}
            initialTier={person.preferredTier}
          />
          <PersonEditForm
            personId={person.id}
            initial={{
              displayName: person.displayName,
              primaryEmail: person.primaryEmail,
              phoneMobile: person.phoneMobile,
              phoneOffice: person.phoneOffice,
              instagramHandle: person.instagramHandle,
              website: person.website,
              city: person.city,
              state: person.state,
              country: person.country,
              isGlmEmployee: person.isGlmEmployee,
              isVendor: person.isVendor,
              company: primaryClientCompany,
              dayRateCents: person.dayRateCents,
              kitFeeCents: person.kitFeeCents,
              gearNotes: person.gearNotes,
            }}
            currentRoles={{
              client: projections.contacts > 0,
              crew: projections.crewMembers > 0,
              talent: projections.castMembers > 0 || projections.talent > 0,
              vendor: projections.vendorContacts > 0,
            }}
          />
          <PersonArchiveAction personId={person.id} />
          {projections.crewMembers > 0 ? (
            <PushToQbAction personId={person.id} />
          ) : null}
          {primaryAction ? (
            <Link
              href={primaryAction.href}
              className="inline-flex items-center justify-center text-[10px] uppercase tracking-widest bg-steel text-black px-3 py-1.5 rounded-sm hover:bg-white font-[family-name:var(--font-heading)] transition-colors"
            >
              {primaryAction.label}
            </Link>
          ) : null}
          <Link
            href="/app/people"
            className="text-[10px] uppercase tracking-widest text-muted hover:text-steel font-[family-name:var(--font-heading)] transition-colors"
          >
            {"← Back"}
          </Link>
        </div>
      </div>

      {/* Contact row. Phase 6 follow-up: email and phone fields are
          actionable links (mailto / tel) so a producer can launch a
          new email or phone call straight from the header. Instagram
          and website are also linked when present. */}
      <div className="flex flex-wrap gap-x-6 gap-y-1 text-xs text-muted">
        <ContactField label="email" value={person.primaryEmail} href={person.primaryEmail ? `mailto:${person.primaryEmail}` : null} />
        <ContactField label="mobile" value={person.phoneMobile} href={person.phoneMobile ? `tel:${person.phoneMobile.replace(/[^+\d]/g, "")}` : null} />
        <ContactField label="office" value={person.phoneOffice} href={person.phoneOffice ? `tel:${person.phoneOffice.replace(/[^+\d]/g, "")}` : null} />
        {person.instagramHandle ? (
          <ContactField
            label="instagram"
            value={`@${person.instagramHandle.replace(/^@/, "")}`}
            href={`https://instagram.com/${person.instagramHandle.replace(/^@/, "")}`}
          />
        ) : null}
        {person.website ? (
          <ContactField
            label="web"
            value={person.website}
            href={
              person.website.startsWith("http")
                ? person.website
                : `https://${person.website}`
            }
          />
        ) : null}
      </div>

      {/* Crew profile (self-reported via /crew-profile). Rendered only when a
          value exists, per No-Dashboard-Theater Rule 5. Money is integer
          cents; formatCents divides by 100 for display. */}
      {person.dayRateCents != null || person.kitFeeCents != null ? (
        <div className="flex flex-wrap gap-x-6 gap-y-1 text-xs text-muted">
          {person.dayRateCents != null ? (
            <ContactField label="day rate" value={formatCents(person.dayRateCents)} />
          ) : null}
          {person.kitFeeCents != null ? (
            <ContactField label="kit fee" value={formatCents(person.kitFeeCents)} />
          ) : null}
        </div>
      ) : null}
      {person.gearNotes ? (
        <div className="flex items-baseline gap-2 text-xs text-muted">
          <span className="text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)] shrink-0">
            gear
          </span>
          <span className="text-steel text-sm whitespace-pre-wrap">
            {person.gearNotes}
          </span>
        </div>
      ) : null}

      {/* Persistent tags */}
      {persistentTags.length > 0 ? (
        <div className="flex flex-wrap gap-1.5">
          {persistentTags.map((tag) => (
            <span
              key={tag}
              className="text-[10px] uppercase tracking-widest px-2 py-0.5 border rounded-sm border-card-border text-chrome font-[family-name:var(--font-heading)]"
            >
              {tag}
            </span>
          ))}
        </div>
      ) : null}

      <RelationshipSignals signals={relationshipSignals} />
    </div>
  );
}

/**
 * RM Phase 1: at-a-glance relationship chips. Three values, single line,
 * sub-12px height. Hidden entirely when the person has zero history
 * (lastTouchAt null AND touches12mo zero) to honor No-Dashboard-Theater
 * Rule 5.
 */
function RelationshipSignals({
  signals,
}: {
  signals: PersonDetailData["relationshipSignals"];
}) {
  const { lastTouchAt, daysSinceLastTouch, touches12mo, firstContactAt } =
    signals;
  if (!lastTouchAt && touches12mo === 0) return null;

  const lastTouchLabel =
    daysSinceLastTouch === null
      ? "never"
      : daysSinceLastTouch === 0
        ? "today"
        : daysSinceLastTouch === 1
          ? "1d ago"
          : `${daysSinceLastTouch}d ago`;

  const sinceLabel = new Date(firstContactAt).toLocaleDateString("en-US", {
    year: "numeric",
    month: "short",
  });

  return (
    <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1 text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)]">
      <SignalChip label="last touch" value={lastTouchLabel} />
      <SignalChip
        label="12mo"
        value={`${touches12mo} ${touches12mo === 1 ? "touch" : "touches"}`}
      />
      <SignalChip label="since" value={sinceLabel} />
    </div>
  );
}

function SignalChip({ label, value }: { label: string; value: string }) {
  return (
    <span className="flex items-baseline gap-1.5">
      <span className="text-muted">{label}</span>
      <span className="text-steel">{value}</span>
    </span>
  );
}

function ContactField({
  label,
  value,
  href,
}: {
  label: string;
  value: string | null;
  href?: string | null;
}) {
  if (!value) return null;
  const isExternal = href?.startsWith("http") ?? false;
  return (
    <span className="flex items-baseline gap-2">
      <span className="text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)]">
        {label}
      </span>
      {href ? (
        <a
          href={href}
          target={isExternal ? "_blank" : undefined}
          rel={isExternal ? "noopener noreferrer" : undefined}
          className="text-steel text-sm hover:text-white underline-offset-2 hover:underline transition-colors"
        >
          {value}
        </a>
      ) : (
        <span className="text-steel text-sm">{value}</span>
      )}
    </span>
  );
}
