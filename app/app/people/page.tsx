import { jevSearchEnabled, semanticSearchIds } from "@/lib/search/jev-search";
import ConnectPrompt from "@/components/integrations/ConnectPrompt";
import { MAX_SEARCH_CANDIDATES } from "@/lib/search/jev-contract";
export const dynamic = "force-dynamic";
import { prisma } from "@/lib/prisma";
import { getPageTenant } from "@/lib/app-auth";
import { withTenant } from "@/lib/tenant-context";
import Link from "next/link";
import PeopleListClient, { type PersonListRow } from "./PeopleListClient";
import type { Prisma } from "@prisma/client";
import { CONTACT_STAGES } from "@/lib/crm-types";
import { buildPeopleSearchClause } from "@/lib/people-search";
import {
  buildLocalCrewClause,
  parsePeopleLocalFilter,
} from "@/lib/people-locality";
import CrewIntakeBanner from "@/components/admin/CrewIntakeBanner";
import { countUnreviewedIntake } from "@/lib/crew-intake-review";
import {
  IMESSAGE_SNAPSHOT_IMPORT,
  IMESSAGE_TOUCH_ACTION,
  metadataNumber,
  metadataRecord,
} from "@/lib/imessage-touchpoints";
import {
  IMESSAGE_CHANNEL_STATE_ACTION,
  IMESSAGE_SYNC_HEARTBEAT_ACTION,
} from "@/lib/imessage-live-sync";
import {
  CONTACT_FOCUS_MEMBERSHIP_ACTION,
  contactFocusMembershipIncluded,
  selectContactFocus,
  syncFreshness,
  type ContactFocusCandidate,
} from "@/lib/contact-focus";
import { hasConnectedIntegration } from "@/lib/integrations/connection";

export const metadata = { title: "Contacts · Production Engine" };

// Onboarding wedge: lead the list with the "Bring your contacts in" prompt
// when the tenant has fewer than this many Persons AND no filters are
// active. Five (not zero) so a producer who's added a couple by hand
// still sees the affordance during their first session.
const ONBOARDING_PERSON_THRESHOLD = 5;

// Phase 2a: unified People list view.
//
// Reads paginated Person rows with role-projection counts derived from
// _count on each of the five role relations (contacts, crewMembers,
// castMembers, talent, vendorContacts). Auth gating is inherited from
// app/admin/layout.tsx (same pattern as /admin/contacts); tenant scoping
// is handled implicitly by the project's Prisma extension.
//
// Doctrine: the Person identity layer sits ABOVE existing role-specific
// tables. This route is additive; legacy /admin/contacts, /admin/crew,
// /admin/production/cast continue to function unchanged.

const PAGE_SIZE = 50;

// Phase 6 follow-up: Cast and Talent are merged into "talent" at the
// producer-facing level. The route still accepts a "cast" URL param
// for backwards-compat (alias to "talent"); legacy deep links continue
// to work.
const ALL_ROLES = ["client", "crew", "talent", "vendor"] as const;
type RoleKey = (typeof ALL_ROLES)[number];

interface ImessageSignal {
  lastTouchAt: Date;
  curatedRank: number | null;
  sourceChatOrder: number | null;
  touchCount: number;
  importedSnapshot: boolean;
  hasExactTouch: boolean;
  hasNewerExactTouch: boolean;
  channel: "imessage" | "sms";
  lastInboundAt: Date | null;
  lastOutboundAt: Date | null;
  handledThroughAt: Date | null;
  sourceUpdatedAt: Date | null;
  live: boolean;
}

function metadataDate(
  metadata: Record<string, unknown> | null,
  key: string,
): Date | null {
  const value = metadata?.[key];
  if (typeof value !== "string") return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

function parseRoles(raw: string | undefined): RoleKey[] {
  if (!raw) return [];
  const parts = raw
    .split(",")
    .map((s) => s.trim().toLowerCase())
    .map((s) => (s === "cast" ? "talent" : s))
    .filter((s): s is RoleKey => (ALL_ROLES as readonly string[]).includes(s));
  return Array.from(new Set(parts));
}

function parseStages(raw: string | undefined): string[] {
  if (!raw) return [];
  const allowed = new Set<string>(CONTACT_STAGES);
  return Array.from(
    new Set(
      raw
        .split(",")
        .map((s) => s.trim().toLowerCase())
        .filter((s) => allowed.has(s)),
    ),
  );
}

async function loadImessageSignals(): Promise<Map<string, ImessageSignal>> {
  const latestSnapshot = await prisma.activity.findFirst({
    where: {
      action: IMESSAGE_TOUCH_ACTION,
      metadata: { path: ["importedFrom"], equals: IMESSAGE_SNAPSHOT_IMPORT },
    },
    orderBy: { createdAt: "desc" },
    select: { createdAt: true, metadata: true },
  });
  const latestSnapshotMetadata = metadataRecord(latestSnapshot?.metadata);
  const latestSnapshotSource =
    typeof latestSnapshotMetadata?.sourceGeneratedAt === "string"
      ? latestSnapshotMetadata.sourceGeneratedAt
      : null;

  const [snapshotActivities, activityCandidates] = await Promise.all([
    latestSnapshotSource
      ? prisma.activity.findMany({
          where: {
            action: IMESSAGE_TOUCH_ACTION,
            AND: [
              {
                metadata: {
                  path: ["importedFrom"],
                  equals: IMESSAGE_SNAPSHOT_IMPORT,
                },
              },
              {
                metadata: {
                  path: ["sourceGeneratedAt"],
                  equals: latestSnapshotSource,
                },
              },
            ],
          },
          select: { createdAt: true, metadata: true },
        })
      : Promise.resolve([]),
    prisma.activity.findMany({
      where: { action: IMESSAGE_TOUCH_ACTION },
      select: { createdAt: true, metadata: true },
    }),
  ]);
  const exactActivities = activityCandidates.filter(
    (activity) =>
      metadataRecord(activity.metadata)?.importedFrom !==
      IMESSAGE_SNAPSHOT_IMPORT,
  );
  const activities = [...snapshotActivities, ...exactActivities].sort(
    (a, b) => b.createdAt.getTime() - a.createdAt.getTime(),
  );

  const signals = new Map<string, ImessageSignal>();
  for (const activity of activities) {
    const metadata = metadataRecord(activity.metadata);
    const personId = metadata?.personId;
    if (typeof personId !== "string" || personId.trim().length === 0) continue;
    const importedSnapshot =
      metadata?.importedFrom === IMESSAGE_SNAPSHOT_IMPORT;

    const current = signals.get(personId);
    if (current) {
      if (importedSnapshot) {
        current.importedSnapshot = true;
        current.curatedRank ??= metadataNumber(metadata, "curatedRank");
        current.sourceChatOrder ??= metadataNumber(metadata, "sourceChatOrder");
      } else {
        current.touchCount += 1;
        if (!current.hasExactTouch) {
          current.lastTouchAt = activity.createdAt;
          current.hasExactTouch = true;
        }
        if (!latestSnapshot || activity.createdAt >= latestSnapshot.createdAt) {
          current.hasNewerExactTouch = true;
        }
      }
      continue;
    }

    signals.set(personId, {
      lastTouchAt: activity.createdAt,
      curatedRank: metadataNumber(metadata, "curatedRank"),
      sourceChatOrder: metadataNumber(metadata, "sourceChatOrder"),
      touchCount: importedSnapshot ? 0 : 1,
      importedSnapshot,
      hasExactTouch: !importedSnapshot,
      hasNewerExactTouch:
        !importedSnapshot &&
        (!latestSnapshot || activity.createdAt >= latestSnapshot.createdAt),
      channel: "imessage",
      lastInboundAt: null,
      lastOutboundAt: null,
      handledThroughAt: null,
      sourceUpdatedAt: null,
      live: false,
    });
  }
  return signals;
}

async function loadLiveMessageSignals(): Promise<Map<string, ImessageSignal>> {
  const activities = await prisma.activity.findMany({
    where: { action: IMESSAGE_CHANNEL_STATE_ACTION },
    orderBy: { createdAt: "desc" },
    select: { metadata: true },
  });
  const signals = new Map<string, ImessageSignal>();
  for (const activity of activities) {
    const metadata = metadataRecord(activity.metadata);
    const personId = metadata?.personId;
    const channel = metadata?.channel;
    const lastTouchAt = metadataDate(metadata, "lastTouchAt");
    if (
      typeof personId !== "string" ||
      (channel !== "imessage" && channel !== "sms") ||
      !lastTouchAt
    ) {
      continue;
    }
    const current = signals.get(personId);
    if (current && current.lastTouchAt >= lastTouchAt) continue;
    signals.set(personId, {
      lastTouchAt,
      curatedRank: null,
      sourceChatOrder: null,
      touchCount: 1,
      importedSnapshot: false,
      hasExactTouch: true,
      hasNewerExactTouch: true,
      channel,
      lastInboundAt: metadataDate(metadata, "lastInboundAt"),
      lastOutboundAt: metadataDate(metadata, "lastOutboundAt"),
      handledThroughAt: metadataDate(metadata, "handledThroughAt"),
      sourceUpdatedAt: metadataDate(metadata, "sourceUpdatedAt"),
      live: true,
    });
  }
  return signals;
}

async function loadMessagesSyncHeartbeat(): Promise<Date | null> {
  const heartbeat = await prisma.activity.findFirst({
    where: { action: IMESSAGE_SYNC_HEARTBEAT_ACTION },
    orderBy: { createdAt: "desc" },
    select: { metadata: true },
  });
  return metadataDate(metadataRecord(heartbeat?.metadata), "lastSyncedAt");
}

function clampPage(raw: string | undefined, totalPages: number): number {
  const parsed = Number.parseInt(raw ?? "1", 10);
  if (Number.isNaN(parsed) || parsed < 1) return 1;
  if (totalPages > 0 && parsed > totalPages) return totalPages;
  return parsed;
}

async function PeopleListPageInner(
  crewFormSlug: string,
  {
    searchParams,
  }: {
    searchParams: Promise<{
      page?: string;
      q?: string;
      roles?: string;
      stages?: string;
      focus?: string;
      local?: string;
    }>;
  },
) {
  const params = await searchParams;
  const q = (params.q ?? "").trim();
  const roles = parseRoles(params.roles);
  const stages = parseStages(params.stages);
  const focus = params.focus === "1";
  const local = parsePeopleLocalFilter(params.local);
  const now = new Date();
  const [
    snapshotSignals,
    liveSignals,
    syncLastSyncedAt,
    membershipActivities,
    activeFollowUps,
    tenantConfig,
  ] = await Promise.all([
    loadImessageSignals(),
    loadLiveMessageSignals(),
    loadMessagesSyncHeartbeat(),
    prisma.activity.findMany({
      where: { action: CONTACT_FOCUS_MEMBERSHIP_ACTION },
      orderBy: { createdAt: "desc" },
      select: { metadata: true },
    }),
    focus
      ? prisma.personFollowUp.findMany({
          where: { completedAt: null, deletedAt: null },
          orderBy: { dueAt: "asc" },
          select: {
            id: true,
            personId: true,
            title: true,
            dueAt: true,
            snoozeUntil: true,
          },
        })
      : Promise.resolve([]),
    // Always read, not only when the filter is on: the pill only appears when
    // the workspace HAS a market, so gating this on `local` would hide the
    // control that turns `local` on.
    prisma.tenantConfig.findFirst({ select: { homeMarket: true } }),
  ]);
  const tenantHomeMarket = tenantConfig?.homeMarket ?? null;
  const focusMembershipByPerson = new Map<string, boolean>();
  for (const activity of membershipActivities) {
    const metadata = metadataRecord(activity.metadata);
    const personId = metadata?.personId;
    if (
      typeof personId === "string" &&
      !focusMembershipByPerson.has(personId)
    ) {
      focusMembershipByPerson.set(
        personId,
        contactFocusMembershipIncluded(metadata),
      );
    }
  }
  const focusMemberIds = new Set(
    [...focusMembershipByPerson.entries()]
      .filter(([, included]) => included)
      .map(([personId]) => personId),
  );
  const imessageSignals = new Map(snapshotSignals);
  for (const [personId, live] of liveSignals) {
    const snapshot = snapshotSignals.get(personId);
    imessageSignals.set(personId, {
      ...live,
      curatedRank: snapshot?.curatedRank ?? null,
      sourceChatOrder: snapshot?.sourceChatOrder ?? null,
    });
  }
  const followUpByPerson = new Map<string, (typeof activeFollowUps)[number]>();
  for (const followUp of activeFollowUps) {
    if (!followUpByPerson.has(followUp.personId)) {
      followUpByPerson.set(followUp.personId, followUp);
    }
  }
  // CRM stage filter only narrows when the Client role is in scope; on any
  // other role filter it would silently filter out all non-Clients.
  const stageFilterActive = stages.length > 0 && roles.includes("client");

  // Build the where clause. Search and role filters are independent
  // (joined by AND); each filter is itself an OR across its own slots.
  //
  // Search matches name / email / phone for every contact, plus crew position
  // (role / headline / department) and location (city / state / market) via
  // the crew projection. See lib/people-search.ts. Crew fields only ever add
  // crew matches, so Clients and Cast & Talent search is unchanged; the Crew
  // tab's role filter keeps results crew-only (e.g. "dallas gaffer" -> the
  // Dallas gaffers).
  let searchClause: Prisma.PersonWhereInput | null =
    buildPeopleSearchClause(q);
  const focusClause: Prisma.PersonWhereInput | null = focus
    ? { id: { in: [...focusMemberIds] } }
    : null;
  // Local crew for THIS workspace's market, not a hard-coded metro. Null when
  // the market string yields nothing to match on, which leaves the list
  // unfiltered rather than empty (lib/people-locality.ts).
  const localClause: Prisma.PersonWhereInput | null = local
    ? buildLocalCrewClause(tenantHomeMarket)
    : null;

  const roleClause: Prisma.PersonWhereInput | null =
    roles.length > 0
      ? {
          OR: [
            ...(roles.includes("client")
              ? [
                  stageFilterActive
                    ? {
                        contacts: {
                          some: {
                            deletedAt: null,
                            stage: {
                              in: stages as Prisma.EnumContactStageFilter["in"],
                            },
                          },
                        },
                      }
                    : { contacts: { some: { deletedAt: null } } },
                ]
              : []),
            ...(roles.includes("crew")
              ? [{ crewMembers: { some: { deletedAt: null } } }]
              : []),
            // Talent matches BOTH talent and the legacy CastMember
            // projection. The two are merged at the producer level.
            ...(roles.includes("talent")
              ? [
                  { talent: { some: { deletedAt: null } } },
                  { castMembers: { some: { deletedAt: null } } },
                ]
              : []),
            ...(roles.includes("vendor")
              ? [{ vendorContacts: { some: { deletedAt: null } } }]
              : []),
          ],
        }
      : null;

  if (q && jevSearchEnabled()) {
    const candidates = await prisma.person.findMany({
      where: { deletedAt: null, ...(focus ? {} : { isShared: false }), AND: [roleClause, focusClause, localClause].filter((clause): clause is Prisma.PersonWhereInput => clause !== null) },
      select: { id: true, displayName: true, crewMembers: { where: { deletedAt: null }, select: { role: true, city: true, state: true }, take: 3 } },
      orderBy: { id: "asc" }, take: MAX_SEARCH_CANDIDATES,
    });
    const ids = await semanticSearchIds(q, candidates.map(row => ({ id: row.id, title: row.displayName, description: row.crewMembers.map(crew => [crew.role, crew.city, crew.state].filter(Boolean).join(" ")).join("; ") })));
    if (ids.length && searchClause) searchClause = { OR: [searchClause, { id: { in: ids } }] };
  }

  // Hide shared catalog rows by default. `isShared=true` Persons are the
  // KB-imported talent roster + the shared crew database that ship with
  // every tenant. They're catalog data, not the tenant's relationships,
  // and they overwhelm the Contacts list (2,200+ rows vs ~1,500 actual
  // contacts on GLM). The casting picker / crew picker UIs query the
  // role tables directly so this filter does not affect them; deep links
  // to /app/people/[id] for a shared Person still resolve because the
  // detail loader does not apply the filter.
  const where: Prisma.PersonWhereInput = {
    deletedAt: null,
    ...(focus ? {} : { isShared: false }),
    ...(searchClause || roleClause || focusClause || localClause
      ? {
          AND: [
            ...(searchClause ? [searchClause] : []),
            ...(roleClause ? [roleClause] : []),
            ...(focusClause ? [focusClause] : []),
            ...(localClause ? [localClause] : []),
          ],
        }
      : {}),
  };

  // Get total first so we can clamp page index defensively.
  const total = await prisma.person.count({ where });
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const page = clampPage(params.page, totalPages);
  const skip = (page - 1) * PAGE_SIZE;

  const persons = await prisma.person.findMany({
    where,
    // preferredTier is a Postgres enum declared standard -> preferred -> top,
    // so DESC gives top -> preferred -> standard via enum ordinal. Index
    // Person_tenantId_preferredTier_displayName_idx backs this sort.
    orderBy: [{ preferredTier: "desc" }, { displayName: "asc" }, { id: "asc" }],
    skip: focus ? 0 : skip,
    take: focus ? Math.max(total, 1) : PAGE_SIZE,
    select: {
      id: true,
      displayName: true,
      primaryEmail: true,
      phoneMobile: true,
      preferredTier: true,
      isOwnStaff: true,
      createdAt: true,
      contacts: {
        where: { deletedAt: null },
        orderBy: { updatedAt: "desc" },
        take: 1,
        select: { stage: true, nextAction: true },
      },
      _count: {
        select: {
          contacts: { where: { deletedAt: null } },
          crewMembers: { where: { deletedAt: null } },
          castMembers: { where: { deletedAt: null } },
          talent: { where: { deletedAt: null } },
          vendorContacts: { where: { deletedAt: null } },
        },
      },
    },
  });

  const focusCandidates: ContactFocusCandidate[] = persons.map((person) => {
    const signal = imessageSignals.get(person.id);
    const followUp = followUpByPerson.get(person.id);
    return {
      id: person.id,
      isFocusMember: focusMemberIds.has(person.id),
      preferredTier: person.preferredTier,
      followUp: followUp
        ? {
            id: followUp.id,
            title: followUp.title,
            dueAt: followUp.dueAt,
            snoozeUntil: followUp.snoozeUntil,
          }
        : null,
      imessage: signal
        ? {
            lastTouchAt: signal.lastTouchAt,
            lastInboundAt: signal.lastInboundAt,
            lastOutboundAt: signal.lastOutboundAt,
            handledThroughAt: signal.handledThroughAt,
          }
        : null,
    };
  });
  const selectedFocus = focus ? selectContactFocus(focusCandidates, now) : [];
  const focusById = new Map(selectedFocus.map((item) => [item.id, item]));
  const focusOrder = new Map(
    selectedFocus.map((item, index) => [item.id, index]),
  );
  const visiblePersons = focus
    ? [...persons]
        .filter((person) => focusOrder.has(person.id))
        .sort(
          (a, b) =>
            (focusOrder.get(a.id) ?? Number.MAX_SAFE_INTEGER) -
            (focusOrder.get(b.id) ?? Number.MAX_SAFE_INTEGER),
        )
        .slice(skip, skip + PAGE_SIZE)
    : persons;

  const rows: PersonListRow[] = visiblePersons.map((p) => {
    const imessageSignal = imessageSignals.get(p.id);
    const focusItem = focusById.get(p.id);
    const followUp = followUpByPerson.get(p.id);
    return {
      id: p.id,
      displayName: p.displayName,
      primaryEmail: p.primaryEmail,
      phoneMobile: p.phoneMobile,
      preferredTier: p.preferredTier,
      isGlmEmployee: p.isOwnStaff,
      createdAt: p.createdAt.toISOString(),
      contactStage: p.contacts[0]?.stage ?? null,
      contactNextAction: p.contacts[0]?.nextAction ?? null,
      isFocusMember: focusMemberIds.has(p.id),
      attentionState: focusItem?.attentionState ?? null,
      followUp: followUp
        ? {
            id: followUp.id,
            title: followUp.title,
            dueAt: followUp.dueAt.toISOString(),
            snoozeUntil: followUp.snoozeUntil?.toISOString() ?? null,
          }
        : null,
      imessage: imessageSignal
        ? {
            channel: imessageSignal.channel,
            lastTouchAt: imessageSignal.lastTouchAt.toISOString(),
            lastInboundAt: imessageSignal.lastInboundAt?.toISOString() ?? null,
            lastOutboundAt:
              imessageSignal.lastOutboundAt?.toISOString() ?? null,
            handledThroughAt:
              imessageSignal.handledThroughAt?.toISOString() ?? null,
            curatedRank: imessageSignal.curatedRank,
            sourceChatOrder: imessageSignal.sourceChatOrder,
            touchCount: imessageSignal.touchCount,
            importedSnapshot: imessageSignal.importedSnapshot,
            live: imessageSignal.live,
          }
        : null,
      counts: {
        contacts: p._count.contacts,
        crewMembers: p._count.crewMembers,
        castMembers: p._count.castMembers,
        talent: p._count.talent,
        vendorContacts: p._count.vendorContacts,
      },
    };
  });

  // Onboarding empty-state gate: render the import prompt
  // when this tenant is fresh AND not actively filtering. Counted on the
  // unfiltered tenant person set so a producer who's already narrowed
  // their list doesn't see the banner.
  const noFiltersActive =
    q.length === 0 && roles.length === 0 && stages.length === 0 && !focus;
  const [tenantPersonCount, googleContactsConnected] = await Promise.all([
    noFiltersActive
      ? prisma.person.count({ where: { deletedAt: null, isShared: false } })
      : Promise.resolve(ONBOARDING_PERSON_THRESHOLD),
    hasConnectedIntegration("google_people"),
  ]);
  const showImportPrompt = tenantPersonCount < ONBOARDING_PERSON_THRESHOLD;

  // Crew-intake notification: count submissions that haven't been reviewed
  // yet. The banner renders only when this is > 0 (NO-DASHBOARD-THEATER).
  const unreviewedIntakeCount = await countUnreviewedIntake();

  return (
    <>
      <ConnectPrompt provider="google_people" className="mb-4" />
      {unreviewedIntakeCount > 0 ? (
        <div className="mb-4">
          <CrewIntakeBanner count={unreviewedIntakeCount} />
        </div>
      ) : null}
      <PeopleListClient
        crewFormSlug={crewFormSlug}
        key={`${q}|${roles.join(",")}|${stages.join(",")}|${focus ? "focus" : ""}|${local ?? ""}`}
        rows={rows}
        total={total}
        page={page}
        pageSize={PAGE_SIZE}
        totalPages={totalPages}
        initialQuery={q}
        initialRoles={roles}
        initialStages={stages}
        initialFocus={focus}
        initialLocal={local !== null}
        homeMarketLabel={tenantHomeMarket}
        syncStatus={syncFreshness(syncLastSyncedAt, now)}
        syncLastSyncedAt={syncLastSyncedAt?.toISOString() ?? null}
        googleContacts={{
          connected: googleContactsConnected,
          oauthStartUrl:
            "/api/admin/integrations/mcp/google_people/oauth/start",
        }}
        showImportPrompt={showImportPrompt}
      />
    </>
  );
}

type PeopleSearchParams = Promise<{
  page?: string;
  q?: string;
  roles?: string;
  stages?: string;
  focus?: string;
}>;

/**
 * PE page seam: the donor RSC reads Prisma bare (its extension resolves the
 * tenant from the cookie). PE enters the tenant scope explicitly, stamps the
 * workspace timezone (lib/dates renders in it), then runs the donor page
 * body VERBATIM inside the scope.
 */
export default async function PeopleListPage(props: {
  searchParams: PeopleSearchParams;
}) {
  const page = await getPageTenant();
  if (!page) {
    return (
      <main style={{ minHeight: "100vh", padding: "80px 24px" }}>
        <Link href="/sign-in">Sign in</Link>
      </main>
    );
  }
  const base = {
    tenantId: page.ctx.tenantId,
    userId: page.ctx.userId,
    role: page.ctx.role,
    accessibleProjectIds: page.ctx.accessibleProjectIds,
  };
  return withTenant(base, async () => {
    const config = await prisma.tenantConfig.findFirst({
      select: { ianaTimezone: true },
    });
    const tenant = await prisma.tenant.findUnique({
      where: { id: page.ctx.tenantId },
      select: { slug: true },
    });
    return withTenant(
      { ...base, timezone: config?.ianaTimezone ?? undefined },
      () => PeopleListPageInner(tenant?.slug ?? "", props),
    );
  });
}
