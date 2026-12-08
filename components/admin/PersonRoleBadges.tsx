/**
 * Renders the small role-context chips that decorate each row of the
 * unified People list. Each chip indicates that the Person has at
 * least one non-soft-deleted projection in the named role table.
 *
 * Visual contract: matches components/admin/StageTag.tsx (10px Rajdhani
 * uppercase, rounded-sm, semantic color families). Phase 2a only.
 */

type RoleCounts = {
  contacts: number;
  crewMembers: number;
  castMembers: number;
  talent: number;
  vendorContacts: number;
};

interface PersonRoleBadgesProps {
  counts: RoleCounts;
  /** Hide the entire row when no projections exist; useful in tight layouts. */
  hideWhenEmpty?: boolean;
  /** Lightweight identity tag for workspace employees. Not a role projection. */
  isGlmEmployee?: boolean;
  /**
   * RM Phase 2.D: lightweight "is a vendor contact" flag stored directly
   * on Person. Adds a Vendor pill alongside the projection-derived ones.
   */
  isVendor?: boolean;
}

const BADGE_CLASS =
  "text-[10px] uppercase tracking-widest px-2 py-0.5 border rounded-sm inline-block";

export default function PersonRoleBadges({
  counts,
  hideWhenEmpty = false,
  isGlmEmployee = false,
  isVendor = false,
}: PersonRoleBadgesProps) {
  const badges: { label: string; className: string }[] = [];

  if (isGlmEmployee) {
    badges.push({
      label: "Team",
      className: `${BADGE_CLASS} border-[#3b654d]/40 text-[#3b654d]`,
    });
  }
  if (counts.contacts > 0) {
    badges.push({
      label: "Client",
      className: `${BADGE_CLASS} border-steel/40 text-steel`,
    });
  }
  if (counts.crewMembers > 0) {
    badges.push({
      label: "Crew",
      className: `${BADGE_CLASS} border-amber-500/40 text-amber-400`,
    });
  }
  // Cast and Talent are merged at the producer-facing level (Phase 6
  // follow-up). Either projection renders a single "Talent" badge.
  if (counts.castMembers > 0 || counts.talent > 0) {
    badges.push({
      label: "Talent",
      className: `${BADGE_CLASS} border-[#5b4a6b]/40 text-[#5b4a6b]`,
    });
  }
  if (counts.vendorContacts > 0 || isVendor) {
    badges.push({
      label: "Vendor",
      className: `${BADGE_CLASS} border-[#2f6b7a]/40 text-[#2f6b7a]`,
    });
  }

  if (badges.length === 0) {
    if (hideWhenEmpty) return null;
    return (
      <span className="text-muted text-[10px] uppercase tracking-widest font-[family-name:var(--font-heading)]">
        no roles
      </span>
    );
  }

  return (
    <span className="flex flex-wrap gap-1 font-[family-name:var(--font-heading)]">
      {badges.map((b) => (
        <span key={b.label} className={b.className}>
          {b.label}
        </span>
      ))}
    </span>
  );
}
