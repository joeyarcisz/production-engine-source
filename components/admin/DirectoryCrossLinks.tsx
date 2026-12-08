import Link from "next/link";

/**
 * One compact line naming the other people directories.
 *
 * Production Engine has four directories of humans, over four different Prisma models with
 * four different record counts:
 *
 *   /app/people            Person       the relationship system of record
 *   /app/crew              CrewMember   the staffing roster
 *   /app/production/cast   CastMember   on-camera talent
 *   /app/network           NetworkResource  external partners
 *
 * They are NOT four views of one dataset. A prior pass measured 3,727 of 3,867
 * CrewMember rows with no linked Person at all, so merging them would delete
 * access to most of the crew roster rather than simplify anything. What was
 * missing was any way to tell them apart, and any way to get from one to the
 * next: Crew and Cast had no inbound link from outside their own section.
 *
 * This renders as one muted line of text, not a card. Rule 1 of
 * NO-DASHBOARD-THEATER: a section with no data is a strip, and this section has
 * no data at all, only wayfinding.
 */

export type DirectoryKey = "contacts" | "crew" | "cast" | "network";

const DIRECTORIES: Record<
  DirectoryKey,
  { href: string; label: string; holds: string }
> = {
  contacts: {
    href: "/app/people",
    label: "Contacts",
    holds: "clients, crew, cast, and vendors as one relationship record",
  },
  crew: {
    href: "/app/crew",
    label: "Crew",
    holds: "the staffing roster, with rates and departments",
  },
  cast: {
    href: "/app/production/cast",
    label: "Cast & Talent",
    holds: "on-camera talent",
  },
  network: {
    href: "/app/network",
    label: "Network",
    holds: "external partners the estimator draws on",
  },
};

const ORDER: DirectoryKey[] = ["contacts", "crew", "cast", "network"];

export default function DirectoryCrossLinks({
  current,
}: {
  current: DirectoryKey;
}) {
  const others = ORDER.filter((key) => key !== current);

  return (
    <p className="text-xs leading-6 text-muted">
      <span className="font-[family-name:var(--font-heading)] uppercase tracking-widest">
        Other directories:
      </span>{" "}
      {others.map((key, i) => {
        const entry = DIRECTORIES[key];
        return (
          <span key={key}>
            {i > 0 ? " · " : ""}
            <Link href={entry.href} className="text-steel hover:underline">
              {entry.label}
            </Link>{" "}
            <span className="text-muted">({entry.holds})</span>
          </span>
        );
      })}
    </p>
  );
}
