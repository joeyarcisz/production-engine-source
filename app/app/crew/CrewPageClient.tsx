"use client";

/**
 * The crew directory shell. Every control writes to the URL and the server
 * re-queries; nothing filters the `crew` prop, because that prop is one page
 * and a filter over one page would quietly search only the rows already on
 * screen. See app/app/crew/page.tsx for the whole argument.
 */
import { useEffect, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AdminPaperHeader,
  AdminPaperPage,
} from "@/components/admin/AdminPaper";
import CrewTable, { type CrewSortKey } from "@/components/admin/CrewTable";
import SlideOutPanel from "@/components/admin/SlideOutPanel";
import CrewQuickPanel from "@/components/admin/CrewQuickPanel";
import AddCrewDialog from "@/components/admin/AddCrewDialog";
import {
  CREW_ROLES,
  CREW_METROS,
  CREW_CANONICAL_DEPARTMENTS,
  CREW_PRIORITY_TIERS,
  type CRMCrewMember,
} from "@/lib/crm-types";

export interface CrewFilters {
  q: string;
  role: string;
  metro: string;
  dept: string;
  tier: string;
  contact: string;
  sort: string;
  dir: string;
}

const DEFAULTS: CrewFilters = {
  q: "",
  role: "",
  metro: "",
  dept: "",
  tier: "",
  contact: "any",
  sort: "name",
  dir: "asc",
};

function buildHref(filters: CrewFilters, page: number): string {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(filters)) {
    if (value && value !== DEFAULTS[key as keyof CrewFilters]) params.set(key, value);
  }
  if (page > 1) params.set("page", String(page));
  const query = params.toString();
  return query ? `/app/crew?${query}` : "/app/crew";
}

export default function CrewPageClient({
  crew,
  total,
  page,
  pageSize,
  totalPages,
  filters,
  crewFormSlug,
}: {
  /** Tenant slug for the workspace's own public crew-form link. */
  crewFormSlug: string;
  crew: CRMCrewMember[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
  filters: CrewFilters;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [selected, setSelected] = useState<CRMCrewMember | null>(null);
  const [query, setQuery] = useState(filters.q);
  const [addOpen, setAddOpen] = useState(false);

  // Search is server-side, so it travels through the URL. Debounced, so a
  // twelve-character name is one query and not twelve. The page re-keys this
  // component on the committed filters, which is how the box re-initializes
  // after a navigation. Same shape as app/app/people/PeopleListClient.tsx.
  useEffect(() => {
    if (query === filters.q) return;
    const timer = setTimeout(() => {
      router.replace(buildHref({ ...filters, q: query }, 1), { scroll: false });
    }, 300);
    return () => clearTimeout(timer);
    // Only the typed query re-arms the debounce: a filter click rebuilds the
    // URL on its own and must not schedule a second navigation.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query]);

  function go(next: Partial<CrewFilters>) {
    startTransition(() => router.push(buildHref({ ...filters, ...next }, 1)));
  }

  function sortBy(key: CrewSortKey) {
    const dir = filters.sort === key && filters.dir === "asc" ? "desc" : "asc";
    startTransition(() => router.push(buildHref({ ...filters, sort: key, dir }, 1)));
  }

  const control =
    "bg-black/60 border border-card-border text-white text-sm px-4 py-2.5 focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60 focus:border-steel transition-colors";
  const first = total === 0 ? 0 : (page - 1) * pageSize + 1;
  const last = Math.min(page * pageSize, total);

  return (
    <AdminPaperPage>
      <AdminPaperHeader
        title="Crew"
        meta={total === 0 ? "No crew" : `${first}-${last} of ${total}`}
        action={
          <button
            type="button"
            onClick={() => setAddOpen(true)}
            className="inline-flex min-h-9 shrink-0 items-center justify-center rounded-sm bg-steel px-4 py-1.5 text-[11px] uppercase tracking-widest font-[family-name:var(--font-heading)] text-[#0A0A0A] transition-colors hover:bg-white"
          >
            Add crew
          </button>
        }
      />
      <AddCrewDialog
        open={addOpen}
        onClose={() => setAddOpen(false)}
        crewFormSlug={crewFormSlug}
      />
      {/* Search gets its own line, as on Contacts. Sharing a wrapping row with
          five selects broke the bar into two ragged lines. */}
      <input
        aria-label="Search name, role, city, email..."
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        placeholder="Search name, role, city, email..."
        className={`${control} w-full max-w-md`}
      />
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
        <Filter
          value={filters.metro}
          onChange={(metro) => go({ metro })}
          label="All Metros"
          options={CREW_METROS}
          classes={`${control} w-full min-w-0`}
        />
        <Filter
          value={filters.dept}
          onChange={(dept) => go({ dept })}
          label="All Departments"
          options={CREW_CANONICAL_DEPARTMENTS}
          classes={`${control} w-full min-w-0`}
        />
        <Filter
          value={filters.tier}
          onChange={(tier) => go({ tier })}
          label="All Tiers"
          options={CREW_PRIORITY_TIERS}
          classes={`${control} w-full min-w-0`}
        />
        <Filter
          value={filters.role}
          onChange={(role) => go({ role })}
          label="All Roles"
          options={CREW_ROLES}
          classes={`${control} w-full min-w-0`}
        />
        <select
          value={filters.contact}
          onChange={(e) => go({ contact: e.target.value })}
          className={`${control} w-full min-w-0`}
          aria-label="Contact detail"
        >
          <option value="any">Any contact</option>
          <option value="direct">Direct contact only</option>
          <option value="none">No contact info</option>
        </select>
      </div>
      <CrewTable
        crew={crew}
        sort={filters.sort as CrewSortKey}
        dir={filters.dir === "desc" ? "desc" : "asc"}
        onSort={sortBy}
        onSelectCrew={setSelected}
        busy={pending}
      />
      <nav
        aria-label="Crew pages"
        className="flex items-center justify-between gap-4 pt-1"
      >
        <p className="text-muted text-[10px] uppercase tracking-widest font-[family-name:var(--font-heading)]">
          {total === 0
            ? "No crew members match these filters"
            : `Showing ${first}-${last} of ${total}, page ${page} of ${totalPages}`}
        </p>
        <div className="flex items-center gap-2">
          <PageLink
            href={buildHref(filters, page - 1)}
            label="Previous"
            disabled={page <= 1}
          />
          <PageLink
            href={buildHref(filters, page + 1)}
            label="Next"
            disabled={page >= totalPages}
          />
        </div>
      </nav>
      <SlideOutPanel open={!!selected} onClose={() => setSelected(null)}>
        {selected ? (
          <CrewQuickPanel
            key={selected.id}
            crew={selected}
            onClose={() => setSelected(null)}
          />
        ) : null}
      </SlideOutPanel>
    </AdminPaperPage>
  );
}

function PageLink({
  href,
  label,
  disabled,
}: {
  href: string;
  label: string;
  disabled: boolean;
}) {
  const classes =
    "text-[10px] uppercase tracking-widest font-[family-name:var(--font-heading)] px-3 py-1.5 border rounded transition-colors";
  if (disabled) {
    return (
      <span
        aria-disabled="true"
        className={`${classes} border-card-border paper-inert`}
      >
        {label}
      </span>
    );
  }
  return (
    <Link
      href={href}
      className={`${classes} border-card-border text-chrome hover:text-white hover:border-steel`}
    >
      {label}
    </Link>
  );
}

function Filter({
  value,
  onChange,
  label,
  options,
  classes,
}: {
  value: string;
  onChange: (value: string) => void;
  label: string;
  options: readonly string[];
  classes: string;
}) {
  return (
    <select
      value={value}
      onChange={(e) => onChange(e.target.value)}
      className={classes}
      aria-label={label}
    >
      <option value="">{label}</option>
      {options.map((option) => (
        <option key={option} value={option}>
          {option}
        </option>
      ))}
    </select>
  );
}
