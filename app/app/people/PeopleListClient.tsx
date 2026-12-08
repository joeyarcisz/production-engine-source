"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import PersonRoleBadges from "@/components/admin/PersonRoleBadges";
import StageTag from "@/components/admin/StageTag";
import {
  AdminPaperHeader,
  AdminPaperPage,
} from "@/components/admin/AdminPaper";
import AddContactsDialog, {
  type GoogleContactsConnection,
} from "@/components/admin/AddContactsDialog";
import { CONTACT_STAGES, CONTACT_STAGE_LABELS } from "@/lib/crm-types";
import { formatAdminDate } from "@/lib/dates";
import { PEOPLE_LOCAL_FILTER_VALUE } from "@/lib/people-locality";
import type { ContactAttentionState, SyncFreshness } from "@/lib/contact-focus";
import ContactFocusActions from "./ContactFocusActions";
import ContactFocusMembershipButton from "./ContactFocusMembershipButton";
import ExampleRecordTag from "@/components/admin/ExampleRecordTag";

// Phase 2a unified People list. URL is the source of truth for filter
// state so deep-links and back/forward work as producers expect. The
// server reads searchParams in app/app/people/page.tsx and re-queries.

export interface PersonListRow {
  id: string;
  displayName: string;
  primaryEmail: string | null;
  phoneMobile: string | null;
  /** Producer's "near the top" tier. Drives row sort + a small star prefix. */
  preferredTier: "standard" | "preferred" | "top";
  /** Lightweight GLM employee identity tag. */
  isGlmEmployee: boolean;
  createdAt: string;
  /** Primary Contact's CRM stage; null for Persons with no Client projection. */
  contactStage: string | null;
  /** Primary Contact's nextAction string; surfaced under name when present. */
  contactNextAction: string | null;
  isFocusMember: boolean;
  attentionState: ContactAttentionState | null;
  followUp: {
    id: string;
    title: string;
    dueAt: string;
    snoozeUntil: string | null;
  } | null;
  imessage: {
    channel: "imessage" | "sms";
    lastTouchAt: string;
    lastInboundAt: string | null;
    lastOutboundAt: string | null;
    handledThroughAt: string | null;
    curatedRank: number | null;
    sourceChatOrder: number | null;
    touchCount: number;
    importedSnapshot: boolean;
    live: boolean;
  } | null;
  counts: {
    contacts: number;
    crewMembers: number;
    castMembers: number;
    talent: number;
    vendorContacts: number;
  };
}

function PreferredStar({ tier }: { tier: PersonListRow["preferredTier"] }) {
  if (tier === "standard") return null;
  const colorClass = tier === "top" ? "text-amber-300" : "text-steel";
  return (
    <span
      aria-label={tier === "top" ? "Top pick" : "Preferred"}
      title={tier === "top" ? "Top pick" : "Preferred"}
      className={`mr-1.5 text-sm leading-none ${colorClass}`}
    >
      ★
    </span>
  );
}

// Section tabs replace the previous multi-select role pills. Each tab is
// mutually exclusive and corresponds to one of the three producer-facing
// contact buckets: clients, crew, cast & talent. The "all" tab clears the
// role filter and shows every Person (including untagged imports).
//
// The legacy `vendor` role is still accepted on the URL for compat with
// any old bookmarks, but it no longer has a top-level tab.
const SECTION_TABS = [
  { key: "all", label: "All", roleParam: null },
  { key: "client", label: "Clients", roleParam: "client" },
  { key: "crew", label: "Crew", roleParam: "crew" },
  { key: "talent", label: "Cast & Talent", roleParam: "talent" },
] as const;
type TabKey = (typeof SECTION_TABS)[number]["key"];
type RoleKey = "client" | "crew" | "talent" | "vendor";

function tabFromRoles(roles: RoleKey[]): TabKey {
  if (roles.length === 0) return "all";
  if (roles.includes("client")) return "client";
  if (roles.includes("crew")) return "crew";
  if (roles.includes("talent")) return "talent";
  return "all";
}

interface PeopleListClientProps {
  /** PE seam: tenant slug for the workspace's own public crew-form link. */
  crewFormSlug: string;
  rows: PersonListRow[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
  initialQuery: string;
  initialRoles: RoleKey[];
  initialStages: string[];
  initialFocus: boolean;
  initialLocal: boolean;
  /** TenantConfig.homeMarket, or null when the workspace never set one. */
  homeMarketLabel: string | null;
  syncStatus: SyncFreshness;
  syncLastSyncedAt: string | null;
  googleContacts: GoogleContactsConnection;
  /** True while the workspace is nearly empty and no filter is on: the list
   *  leads with an import prompt instead of the toolbar button. */
  showImportPrompt: boolean;
}

const addContactsClasses =
  "inline-flex min-h-9 shrink-0 items-center justify-center rounded-sm bg-steel px-4 py-1.5 text-[11px] uppercase tracking-widest font-[family-name:var(--font-heading)] text-[#0A0A0A] transition-colors hover:bg-white";

function buildHref(opts: {
  pathname: string;
  page: number;
  query: string;
  roles: RoleKey[];
  stages: string[];
  focus: boolean;
  local?: boolean;
}): string {
  const params = new URLSearchParams();
  if (opts.page > 1) params.set("page", String(opts.page));
  if (opts.query) params.set("q", opts.query);
  if (opts.roles.length > 0) params.set("roles", opts.roles.join(","));
  if (opts.focus) params.set("focus", "1");
  // Locality is a crew question. Off the Crew tab the server would still
  // apply it, so it only rides along when crew is in scope.
  if (opts.local && opts.roles.includes("crew")) {
    params.set("local", PEOPLE_LOCAL_FILTER_VALUE);
  }
  // Stage filter only meaningful when Client is in scope; drop it otherwise
  // so the URL stays clean and doesn't carry a silently-ignored param.
  if (opts.stages.length > 0 && opts.roles.includes("client")) {
    params.set("stages", opts.stages.join(","));
  }
  const qs = params.toString();
  return qs ? `${opts.pathname}?${qs}` : opts.pathname;
}

// Uses `lib/dates.ts` `formatAdminDate` (UTC-pinned via Intl.DateTimeFormat
// cache). Pre-fix this was an inline `toLocaleDateString` that defaulted to
// the runtime timezone, producing different output on the Vercel Function
// (UTC) vs the user's browser (CT, etc.), which fired React error #418
// hydration mismatches on every reload of /app/people.
function formatDate(iso: string): string {
  return formatAdminDate(iso) || "-";
}

export default function PeopleListClient({
  crewFormSlug,
  rows,
  total,
  page,
  pageSize,
  totalPages,
  initialQuery,
  initialRoles,
  initialStages,
  initialFocus,
  initialLocal,
  homeMarketLabel,
  syncStatus,
  syncLastSyncedAt,
  googleContacts,
  showImportPrompt,
}: PeopleListClientProps) {
  const router = useRouter();
  const currentPathname = usePathname();
  const pathname = currentPathname ?? "/app/people";

  const [query, setQuery] = useState(initialQuery);
  const [roles, setRoles] = useState<RoleKey[]>(initialRoles);
  const [stages, setStages] = useState<string[]>(initialStages);
  const [focusFilter, setFocusFilter] = useState(initialFocus);
  const [localFilter, setLocalFilter] = useState(initialLocal);
  const [addOpen, setAddOpen] = useState(false);
  const [clock, setClock] = useState(() => Date.now());

  // Debounce the search box, then push to the URL. Filter pills push
  // immediately because they are discrete clicks, not typing.
  useEffect(() => {
    if (query === initialQuery) return;
    const handle = setTimeout(() => {
      router.replace(
        buildHref({
          pathname,
          page: 1,
          query,
          roles,
          stages,
          focus: focusFilter,
          local: localFilter,
        }),
        { scroll: false },
      );
    }, 300);
    return () => clearTimeout(handle);
    // pathname / router / roles / stages deliberately excluded from deps:
    // the debounce should fire only when the user types, not when the URL
    // changes via filter toggles.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query]);

  useEffect(() => {
    if (!focusFilter) return;
    const handle = setInterval(() => {
      setClock(Date.now());
      router.refresh();
    }, 60_000);
    return () => clearInterval(handle);
  }, [focusFilter, router]);

  const selectTab = useCallback(
    (tab: TabKey) => {
      const def = SECTION_TABS.find((t) => t.key === tab);
      const next: RoleKey[] = def?.roleParam ? [def.roleParam as RoleKey] : [];
      setRoles(next);
      // Drop stage filter when leaving the Client tab; it would otherwise
      // sit on the URL doing nothing.
      const nextStages = next.includes("client") ? stages : [];
      if (nextStages !== stages) setStages(nextStages);
      // Locality is a crew question; leaving the Crew tab drops it so the pill
      // is not left lit over a list it no longer filters.
      const nextLocal = next.includes("crew") ? localFilter : false;
      if (nextLocal !== localFilter) setLocalFilter(nextLocal);
      router.replace(
        buildHref({
          pathname,
          page: 1,
          query,
          roles: next,
          stages: nextStages,
          focus: focusFilter,
          local: nextLocal,
        }),
        { scroll: false },
      );
    },
    [pathname, query, stages, focusFilter, localFilter, router],
  );

  const toggleStage = useCallback(
    (stage: string) => {
      const next = stages.includes(stage)
        ? stages.filter((s) => s !== stage)
        : [...stages, stage];
      setStages(next);
      router.replace(
        buildHref({
          pathname,
          page: 1,
          query,
          roles,
          stages: next,
          focus: focusFilter,
          local: localFilter,
        }),
        { scroll: false },
      );
    },
    [
      pathname,
      query,
      roles,
      stages,
      focusFilter,
      localFilter,
      router,
    ],
  );

  const toggleFocus = useCallback(() => {
    const next = !focusFilter;
    setFocusFilter(next);
    router.replace(
      buildHref({
        pathname,
        page: 1,
        query,
        roles,
        stages,
        focus: next,
        local: localFilter,
      }),
      { scroll: false },
    );
  }, [
    pathname,
    query,
    roles,
    stages,
    focusFilter,
    localFilter,
    router,
  ]);

  // One click puts the producer on the Crew tab, filtered to their own market.
  // Booking local is the default question at the top of every crew search, and
  // it was previously only answerable by typing a city into the search box.
  const toggleLocalCrew = useCallback(() => {
    const next = !localFilter;
    const nextRoles: RoleKey[] = next ? ["crew"] : roles;
    setLocalFilter(next);
    setRoles(nextRoles);
    if (next) setStages([]);
    router.replace(
      buildHref({
        pathname,
        page: 1,
        query,
        roles: nextRoles,
        stages: next ? [] : stages,
        focus: focusFilter,
        local: next,
      }),
      { scroll: false },
    );
  }, [
    pathname,
    query,
    roles,
    stages,
    focusFilter,
    localFilter,
    router,
  ]);

  const clearFilters = useCallback(() => {
    setQuery("");
    setRoles([]);
    setStages([]);
    setFocusFilter(false);
    setLocalFilter(false);
    router.replace(pathname, { scroll: false });
  }, [pathname, router]);

  const activeTab = tabFromRoles(roles);
  const hasFilters =
    query.length > 0 ||
    activeTab !== "all" ||
    stages.length > 0 ||
    focusFilter ||
    localFilter;
  const showingFrom = total === 0 ? 0 : (page - 1) * pageSize + 1;
  const showingTo = Math.min(page * pageSize, total);
  const stageFilterVisible = activeTab === "client";
  // The pill is only offered when the workspace has a market to be local to.
  const localFilterVisible = Boolean(homeMarketLabel?.trim());

  const prevHref = useMemo(
    () =>
      page > 1
        ? buildHref({
            pathname,
            page: page - 1,
            query,
            roles,
            stages,
            focus: focusFilter,
            local: localFilter,
          })
        : null,
    [
      page,
      pathname,
      query,
      roles,
      stages,
      focusFilter,
      localFilter,
    ],
  );
  const nextHref = useMemo(
    () =>
      page < totalPages
        ? buildHref({
            pathname,
            page: page + 1,
            query,
            roles,
            stages,
            focus: focusFilter,
            local: localFilter,
          })
        : null,
    [
      page,
      totalPages,
      pathname,
      query,
      roles,
      stages,
      focusFilter,
      localFilter,
    ],
  );

  const syncAge = syncLastSyncedAt
    ? Math.max(0, clock - new Date(syncLastSyncedAt).getTime())
    : null;
  const syncLabel =
    syncStatus === "unavailable" || syncAge === null
      ? "Sync unavailable"
      : syncStatus === "stale"
        ? `Sync stale · ${Math.max(1, Math.floor(syncAge / 60_000))}m ago`
        : syncAge < 60_000
          ? "Live · under 1m ago"
          : `Live · ${Math.floor(syncAge / 60_000)}m ago`;

  const inputClasses =
    "w-full bg-black/60 border border-card-border text-white text-sm px-4 py-2.5 focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60 focus:border-steel transition-colors placeholder:text-muted";

  return (
    <AdminPaperPage>
      <AdminPaperHeader
        title="Contacts"
        meta={
          total === 0 ? "0 of 0" : `${showingFrom}–${showingTo} of ${total}`
        }
        action={
          hasFilters ? (
            <button
              type="button"
              onClick={clearFilters}
              className="text-[10px] uppercase tracking-widest text-muted hover:text-steel font-[family-name:var(--font-heading)] transition-colors"
            >
              Clear filters
            </button>
          ) : null
        }
      />

      {/* Section tab strip. Mutually exclusive: clicking one swaps the
          role filter (which the server reads from the `roles` query
          param). The tab strip is bottom-bordered so the active tab
          reads as a section header, not a button. */}
      <div className="flex flex-wrap items-end gap-6 border-b border-card-border">
        {SECTION_TABS.map((t) => {
          const active = activeTab === t.key;
          return (
            <button
              key={t.key}
              type="button"
              onClick={() => selectTab(t.key)}
              aria-pressed={active}
              className={`relative pb-2 text-xs sm:text-sm uppercase tracking-widest font-[family-name:var(--font-heading)] transition-colors ${
                active ? "text-white" : "text-muted hover:text-steel"
              }`}
            >
              {t.label}
              {active ? (
                <span className="absolute left-0 right-0 -bottom-px h-px bg-white" />
              ) : null}
            </button>
          );
        })}
        {localFilterVisible ? (
          <button
            type="button"
            onClick={toggleLocalCrew}
            aria-pressed={localFilter}
            title={`Crew with a ${homeMarketLabel} address, metro, or state on file`}
            className={`ml-auto mb-1 inline-flex items-center justify-center rounded-md border px-3 py-1.5 text-[10px] uppercase tracking-widest font-[family-name:var(--font-heading)] transition-colors ${
              localFilter
                ? "border-steel bg-steel text-black"
                : "border-card-border text-muted hover:border-steel hover:text-steel"
            }`}
          >
            Local crew
          </button>
        ) : null}
      </div>

      {/* One door in. Every way to add people (Google, Apple, a file, the
          crew form, typing one) lives in the sheet this opens, so the toolbar
          holds a single write action next to the view controls. */}
      {showImportPrompt ? (
        <div className="flex flex-wrap items-center justify-between gap-4 border border-card-border bg-card px-5 py-4">
          <div className="min-w-0">
            <p className="font-[family-name:var(--font-heading)] text-sm font-semibold uppercase tracking-widest text-white">
              Bring your contacts in
            </p>
            <p className="mt-1 text-[13px] text-muted">
              From Google, Apple Contacts, Outlook, or any .vcf or .csv file. It
              takes about a minute.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setAddOpen(true)}
            className={addContactsClasses}
          >
            Import contacts
          </button>
        </div>
      ) : null}
      <AddContactsDialog
        open={addOpen}
        onClose={() => setAddOpen(false)}
        google={googleContacts}
        crewFormSlug={crewFormSlug}
      />
      <div className="flex flex-wrap items-center gap-3">
        {showImportPrompt ? null : (
          <button
            type="button"
            onClick={() => setAddOpen(true)}
            className={addContactsClasses}
          >
            Add contacts
          </button>
        )}
        <button
          type="button"
          onClick={toggleFocus}
          aria-pressed={focusFilter}
          className={`inline-flex items-center justify-center rounded-md border px-3 py-1.5 text-xs uppercase tracking-widest font-[family-name:var(--font-heading)] transition-colors ${
            focusFilter
              ? "border-steel bg-steel text-white"
              : "border-card-border text-muted hover:text-steel hover:border-steel"
          }`}
        >
          Focus
        </button>
        {/* The label reports the messages sync that feeds Focus. A workspace
            that never set it up read "Sync unavailable" beside the import
            button, as if importing were broken, so it shows only when there
            is a sync to report on. */}
        {syncStatus === "unavailable" || syncAge === null ? null : (
          <span
            aria-live="polite"
            className={`text-[10px] uppercase tracking-widest font-[family-name:var(--font-heading)] ${
              syncStatus === "live"
                ? "text-[#3b654d]"
                : syncStatus === "stale"
                  ? "text-amber-300"
                  : "text-muted"
            }`}
          >
            {syncLabel}
          </span>
        )}
        <Link
          href="/app/people/find"
          className="inline-flex items-center justify-center rounded-md border border-card-border px-3 py-1.5 text-xs uppercase tracking-widest font-[family-name:var(--font-heading)] text-muted transition-colors hover:text-steel hover:border-steel"
        >
          Find crew
        </Link>
      </div>

      {/* Filter row: search + (conditional) stage sub-filter under Clients */}
      <div className="space-y-3">
        <input
          type="text"
          placeholder={
            activeTab === "crew"
              ? "Search name, role, city, state..."
              : "Search name, email, or phone..."
          }
          aria-label="Search contacts"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          className={`${inputClasses} max-w-md`}
        />
        {stageFilterVisible ? (
          <div className="flex flex-wrap gap-1.5">
            <span className="text-[9px] uppercase tracking-[0.22em] text-muted font-[family-name:var(--font-heading)] self-center pr-1">
              Stage:
            </span>
            {CONTACT_STAGES.map((s) => {
              const active = stages.includes(s);
              return (
                <button
                  key={s}
                  type="button"
                  onClick={() => toggleStage(s)}
                  className={`text-[10px] uppercase tracking-widest px-2.5 py-1 border rounded-sm transition-colors font-[family-name:var(--font-heading)] ${
                    active
                      ? "border-[#3b654d]/40 text-[#3b654d] bg-[#3b654d]/12"
                      : "border-card-border text-muted hover:text-white"
                  }`}
                >
                  {CONTACT_STAGE_LABELS[s] ?? s}
                </button>
              );
            })}
          </div>
        ) : null}
      </div>

      {/* Table */}
      <div className="border border-card-border overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-card-border">
              <th
                scope="col"
                className="text-left px-4 py-3 text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)]"
              >
                Name
              </th>
              <th
                scope="col"
                className="text-left px-4 py-3 text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)]"
              >
                Email
              </th>
              <th
                scope="col"
                className="text-left px-4 py-3 text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)]"
              >
                Phone
              </th>
              <th
                scope="col"
                className="text-left px-4 py-3 text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)]"
              >
                Roles
              </th>
              <th
                scope="col"
                className="text-left px-4 py-3 text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)]"
              >
                Created
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 ? (
              <tr>
                <td
                  colSpan={5}
                  className="px-4 py-8 text-center text-muted text-xs uppercase tracking-widest font-[family-name:var(--font-heading)]"
                >
                  No contacts match these filters.
                </td>
              </tr>
            ) : (
              rows.map((r) => (
                <tr
                  key={r.id}
                  className="border-b border-card-border hover:bg-graphite/50 transition-colors"
                >
                  <td className="px-4 py-3">
                    <PreferredStar tier={r.preferredTier} />
                    <Link
                      href={`/app/people/${r.id}`}
                      className="text-steel hover:text-white transition-colors"
                    >
                      {r.displayName}
                    </Link>
                    <ExampleRecordTag recordId={r.id} />
                    {r.contactNextAction ? (
                      <p className="mt-0.5 text-[11px] text-muted truncate max-w-xs">
                        Next: {r.contactNextAction}
                      </p>
                    ) : null}
                    {r.imessage ? (
                      <p className="mt-1 text-[10px] uppercase tracking-widest text-[#2f6b7a] font-[family-name:var(--font-heading)]">
                        {r.imessage.channel === "sms" ? "SMS" : "iMessage"} ·{" "}
                        {r.imessage.live
                          ? `${r.imessage.lastInboundAt === r.imessage.lastTouchAt ? "Them" : "You"} · ${formatDate(r.imessage.lastTouchAt)}`
                          : r.imessage.touchCount > 0
                            ? formatDate(r.imessage.lastTouchAt)
                            : "Recent list"}
                        {r.imessage.importedSnapshot &&
                        r.imessage.touchCount > 0
                          ? " · Recent list"
                          : ""}
                        {r.imessage.curatedRank
                          ? ` · #${r.imessage.curatedRank}`
                          : ""}
                      </p>
                    ) : null}
                    {focusFilter ? (
                      <ContactFocusActions
                        personId={r.id}
                        attentionState={r.attentionState}
                        channel={r.imessage?.channel ?? null}
                        live={r.imessage?.live ?? false}
                        followUp={r.followUp}
                      />
                    ) : null}
                    <ContactFocusMembershipButton
                      personId={r.id}
                      included={r.isFocusMember}
                    />
                  </td>
                  <td className="px-4 py-3 text-chrome">
                    {r.primaryEmail ? (
                      <div className="space-y-0.5">
                        <a
                          href={`mailto:${r.primaryEmail}`}
                          className="text-chrome hover:text-white transition-colors"
                        >
                          {r.primaryEmail}
                        </a>
                        {r.counts.contacts > 0 ? (
                          <Link
                            href={`/app/people/${r.id}#client-communication`}
                            className="block text-[10px] uppercase tracking-widest text-muted hover:text-steel font-[family-name:var(--font-heading)] transition-colors"
                          >
                            communication
                          </Link>
                        ) : null}
                      </div>
                    ) : (
                      "-"
                    )}
                  </td>
                  <td className="px-4 py-3 text-chrome">
                    {r.phoneMobile ?? "-"}
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <PersonRoleBadges
                        counts={r.counts}
                        isGlmEmployee={r.isGlmEmployee}
                      />
                      {r.contactStage ? (
                        <StageTag stage={r.contactStage} type="contact" />
                      ) : null}
                    </div>
                  </td>
                  <td className="px-4 py-3 text-muted text-xs">
                    {formatDate(r.createdAt)}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {/* Pagination */}
      <div className="flex items-center justify-between">
        <span className="text-muted text-[10px] uppercase tracking-widest font-[family-name:var(--font-heading)]">
          {total === 0
            ? "no results"
            : `page ${page} of ${totalPages} · ${total} ${total === 1 ? "contact" : "contacts"}`}
        </span>
        <div className="flex items-center gap-3">
          {prevHref ? (
            <Link
              href={prevHref}
              scroll={false}
              className="text-[10px] uppercase tracking-widest text-muted hover:text-steel font-[family-name:var(--font-heading)] transition-colors"
            >
              ← Prev
            </Link>
          ) : (
            <span className="text-[10px] uppercase tracking-widest paper-inert font-[family-name:var(--font-heading)]">
              ← Prev
            </span>
          )}
          {nextHref ? (
            <Link
              href={nextHref}
              scroll={false}
              className="text-[10px] uppercase tracking-widest text-muted hover:text-steel font-[family-name:var(--font-heading)] transition-colors"
            >
              Next →
            </Link>
          ) : (
            <span className="text-[10px] uppercase tracking-widest paper-inert font-[family-name:var(--font-heading)]">
              Next →
            </span>
          )}
        </div>
      </div>
    </AdminPaperPage>
  );
}
