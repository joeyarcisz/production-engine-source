/**
 * Server-side data loader for the unified Person detail view at
 * /admin/people/[id]. Pulls Person identity + every role projection
 * + locked engagement data + activity log in a single coordinated
 * fetch, then projects the result into a typed shape the page and
 * its section components consume.
 *
 * Phase 2b: read-only. The loader never writes. Empty-state semantics
 * are honest: when a section has no underlying rows, the loader
 * returns an empty array or null and the section component renders
 * an empty state instead of a misleading zero.
 *
 * Spec: docs/architecture/people-domain-spec.md sections 3, 5, 6, 9, 10
 */
import { cache } from "react";
import { prisma } from "@/lib/prisma";
import {
  IMESSAGE_SNAPSHOT_IMPORT,
  IMESSAGE_TOUCH_ACTION,
  metadataRecord,
} from "@/lib/imessage-touchpoints";
import type { Prisma } from "@prisma/client";
import { findProposalSourceFile } from "@/lib/project-proposal-artifacts";

export interface PersonDetailData {
  /** Identity facts. */
  person: {
    id: string;
    displayName: string;
    legalName: string | null;
    preferredPronouns: string | null;
    primaryEmail: string | null;
    phoneMobile: string | null;
    phoneOffice: string | null;
    instagramHandle: string | null;
    linkedinUrl: string | null;
    website: string | null;
    /** Self-reported crew profile from the public /crew-profile form. */
    dayRateCents: number | null;
    kitFeeCents: number | null;
    gearNotes: string | null;
    city: string | null;
    state: string | null;
    country: string | null;
    createdAt: string;
    deletedAt: string | null;
    mergedIntoPersonId: string | null;
    /** RM Phase 1: Pocket (per-contact personal context). All optional. */
    pocketFamily: string | null;
    pocketInterests: string | null;
    pocketPrefs: string | null;
    pocketHook: string | null;
    /** RM Phase 2.D: lightweight vendor-contact flag. */
    isVendor: boolean;
    /** Lightweight GLM employee identity tag. */
    isGlmEmployee: boolean;
    /** Producer's "near the top" preference. Drives ranked surface order. */
    preferredTier: "standard" | "preferred" | "top";
  };

  /**
   * RM Phase 1: at-a-glance relationship signals rendered as chips in the
   * card header. All values are derived from the Activity log; the loader
   * never writes.
   */
  relationshipSignals: {
    /** ISO timestamp of the most recent activity, or null if never. */
    lastTouchAt: string | null;
    /** Whole days since lastTouchAt, null if never. */
    daysSinceLastTouch: number | null;
    /** Count of activities in the last 365 days. */
    touches12mo: number;
    /** ISO timestamp of the first known touch (min Activity.createdAt, falling back to Person.createdAt). */
    firstContactAt: string;
  };

  /** RM Phase 1: per-person follow-up reminders. */
  followUps: FollowUpEntry[];

  /**
   * Mockup-D header context: the producer-facing role descriptor that
   * goes UNDER the name. Crew/Talent get the most-recent CrewMember.role
   * or Talent.name; Client gets the most-recent Contact.company. Null when
   * the Person has no projection of that flavor. Both can be populated for
   * a multi-projection Person (e.g. someone who's both a client and crew);
   * the header chooses by primary projection.
   */
  primaryRoleLabel: string | null;
  primaryClientCompany: string | null;

  /** Role projection presence counts. Drives section rendering decisions. */
  projections: {
    contacts: number;
    crewMembers: number;
    castMembers: number;
    talent: number;
    vendorContacts: number;
  };

  /** Persistent identity tags (from CrewMember.tags / CastMember.tags free-text). */
  persistentTags: string[];

  /** Locked engagements: Booking rows + ProjectCast rows joined to projects. */
  lockedEngagements: LockedEngagement[];

  /** Active booking strip: most recent active engagement, if any. */
  activeBooking: ActiveBookingSnapshot | null;

  /** Double-booking signal: any held / confirmed bookings overlapping the active one. */
  doubleBookSignals: DoubleBookSignal[];

  /**
   * Financial rollup. Crew-side projected / committed / invoiced / owed stay
   * zero until the Phase-4 CommitmentLedgerEntry writers land. `paidCents` is
   * wired to the QuickBooks lifetime-paid figure now so Financial Continuity
   * reflects real money instead of contradicting the Client Spend panel (which
   * reads the same QuickBooks source three rows below it on the Overview tab).
   */
  financialRollup: {
    projectedCents: number;
    committedCents: number;
    invoicedCents: number;
    paidCents: number;
    owedCents: number;
    /** True when paidCents comes from QuickBooks lifetime-paid, not the crew ledger. */
    paidIsFromQuickBooks: boolean;
    /** ISO timestamp of the QuickBooks lifetime-paid sync, when QB-sourced. */
    paidSyncedAt: string | null;
  };

  /** Client spend signals (only meaningful for Contact-projecting Persons). */
  clientSpend: {
    /**
     * Lifetime paid, sourced from QuickBooks (sum of qbLifetimePaidCents
     * across the person's QB-linked contacts). Null = never synced from QB,
     * which the card renders as "not synced" rather than a misleading $0.
     */
    historicalPaidCents: number | null;
    /** When the QuickBooks lifetime-paid figure was last synced. */
    historicalPaidSyncedAt: string | null;
    historicalProjectCount: number;
    typicalMinCents: number | null;
    typicalMaxCents: number | null;
    typicalSampleSize: number;
    statedProjectionCents: number | null;
    statedProjectionLabel: string | null;
  };

  /** Project history for clients: locked totals per project. */
  projectHistory: ProjectHistoryEntry[];

  /**
   * CRM relationship surface for Client-projecting Persons. Null when the
   * Person carries no active Contact projection. Points at the most-recently-
   * updated Contact and the active opportunities tied to it; producers edit
   * stage / lastContact / nextAction / notes inline via /api/people/contacts/[id].
   */
  clientRelationship: ClientRelationship | null;

  /** Activity log entries across every linked surface. */
  activities: ActivityEntry[];
}

export interface LockedEngagement {
  /** Stable key for React lists. */
  key: string;
  source: "booking" | "project_cast";
  /** Concrete underlying record id (Booking.id or ProjectCast.id). */
  engagementId: string;
  projectId: string | null;
  projectTitle: string;
  startDate: string | null;
  endDate: string | null;
  lockedAmountCents: number | null;
  unitLabel: string | null;
  currency: string;
  status: string;
  cancelledAt: string | null;
  /**
   * Phase 6: producer-supplied rationale captured at booking cancel
   * time. Always null for ProjectCast rows (no equivalent column there
   * yet) and for active Bookings. The free-text reason renders inline
   * with the cancelled treatment so a producer can see why a past
   * Booking was killed without leaving the page.
   */
  cancellationReason: string | null;
  /**
   * Phase 4 variance snapshot. All three are null when no Standing card
   * was active at lock time, when the locked rate is not day-rate
   * comparable (e.g., FLAT_FEE ProjectCast), or when the snapshot has
   * not been backfilled yet on a pre-Phase-4 record.
   */
  standingDayRateCentsAtLock: number | null;
  varianceCents: number | null;
  rateVarianceRationale: string | null;
}

export interface ActiveBookingSnapshot {
  bookingId: string;
  projectTitle: string;
  startDate: string | null;
  endDate: string | null;
  lockedAmountCents: number | null;
  currency: string;
  /** Position in the lifecycle for the state strip. */
  stage: "held" | "confirmed" | "worked" | "invoiced" | "wrapped";
}

export interface DoubleBookSignal {
  bookingId: string;
  projectTitle: string;
  startDate: string | null;
  endDate: string | null;
  stage: "held" | "confirmed" | "active";
}

export interface ProjectHistoryEntry {
  projectId: string;
  projectTitle: string;
  status: string;
  lockedTotalCents: number;
  paidCents: number;
  year: number;
  proposalHref: string | null;
}

export interface ActivityEntry {
  id: string;
  type: string;
  action: string | null;
  description: string;
  metadata: Record<string, unknown> | null;
  createdAt: string;
}

export interface FollowUpEntry {
  id: string;
  title: string;
  type: string;
  dueAt: string;
  snoozeUntil: string | null;
  completedAt: string | null;
  recurringDays: number | null;
  createdAt: string;
}

export interface ClientRelationshipOpportunity {
  id: string;
  title: string;
  stage: string;
  estimatedValueLow: number | null;
  estimatedValueHigh: number | null;
  nextAction: string | null;
  lastTouch: string | null;
  updatedAt: string;
  /** Recent email thread rows for this opportunity, surfaced on People. */
  messages: ClientRelationshipMessage[];
}

export interface ClientRelationshipMessage {
  id: string;
  direction: "outbound" | "inbound";
  status: string;
  subject: string;
  bodyText: string;
  fromAddress: string;
  toAddresses: string[];
  sentAt: string | null;
  receivedAt: string | null;
  createdAt: string;
}

export interface ClientRelationship {
  /** The Contact id producers edit through. Primary = most-recently-updated. */
  contactId: string;
  contactName: string;
  contactCompany: string | null;
  stage: string;
  lastContact: string | null;
  nextAction: string | null;
  notes: string | null;
  billingStreet: string | null;
  billingCity: string | null;
  billingState: string | null;
  billingZip: string | null;
  /** Active opportunities tied to the primary Contact. */
  opportunities: ClientRelationshipOpportunity[];
}

/**
 * Parse the free-text `tags` column from a role projection into a
 * deduped, trimmed list. Phase 3 will introduce a structured tag
 * system; until then, role projections store tags as comma- or
 * pipe-separated strings.
 */
function parseTags(...rawTagFields: Array<string | null | undefined>): string[] {
  const set = new Set<string>();
  for (const raw of rawTagFields) {
    if (!raw) continue;
    for (const part of raw.split(/[,|]/)) {
      const trimmed = part.trim();
      if (trimmed) set.add(trimmed);
    }
  }
  return Array.from(set);
}

/**
 * Map ProjectCast.bookingStatus to a strip stage. ProjectCast carries
 * its own status enum (SCOUTED / CONTACTED / NEGOTIATING / BOOKED /
 * CONFIRMED / CANCELLED). We collapse it onto the spec's stage names.
 */
function projectCastStageFor(
  status: string,
  cancelledAt: Date | null,
): ActiveBookingSnapshot["stage"] | null {
  if (cancelledAt) return null;
  switch (status) {
    case "SCOUTED":
    case "CONTACTED":
    case "NEGOTIATING":
      return "held";
    case "BOOKED":
    case "CONFIRMED":
      return "confirmed";
    case "CANCELLED":
      return null;
    default:
      return "confirmed";
  }
}

/** Same shape for Booking rows. Booking has only cancelledAt, no enum, so default to confirmed. */
function bookingStageFor(
  cancelledAt: Date | null,
): ActiveBookingSnapshot["stage"] | null {
  if (cancelledAt) return null;
  return "confirmed";
}

/**
 * Load the full unified Person detail data set.
 *
 * Returns null when the Person does not exist or has been soft-deleted.
 *
 * Wrapped in React.cache() so a single request that calls this from both
 * the layout (for the header / tab strip) AND the page (for body sections)
 * dedupes to one Prisma query. The cache scope is per-request; data is
 * not shared across requests.
 */
export const loadPersonDetail = cache(
  async (personId: string): Promise<PersonDetailData | null> => {
  const person = await prisma.person.findFirst({
    where: { id: personId, deletedAt: null },
    include: {
      contacts: {
        where: { deletedAt: null },
        orderBy: { updatedAt: "desc" },
        select: {
          id: true,
          name: true,
          company: true,
          stage: true,
          lastContact: true,
          nextAction: true,
          notes: true,
          billingStreet: true,
          billingCity: true,
          billingState: true,
          billingZip: true,
          updatedAt: true,
          qbLifetimePaidCents: true,
          qbLifetimePaidSyncedAt: true,
          projects: {
            // Soft-deleted projects must not appear in Person detail
            // clientHistory; the Person page renders `proposalHref` links
            // into each project and a soft-deleted target 404s when the
            // producer clicks through, AND the page shows projects the
            // tenant has already archived as if they're live work. Filter
            // at the relation include so the projection itself is clean.
            where: { deletedAt: null },
            select: {
              id: true,
              // PE seam: donor Project.title is Project.name here (module 3
              // reconciles the full donor Project shape).
              name: true,
              status: true,
              createdAt: true,
              projectFiles: {
                select: {
                  id: true,
                  fileName: true,
                  fileType: true,
                  blobUrl: true,
                  notes: true,
                  uploadedBy: true,
                },
              },
            },
          },
          opportunities: {
            where: { deletedAt: null },
            orderBy: { updatedAt: "desc" },
            select: {
              id: true,
              title: true,
              stage: true,
              // PE seam (C2): donor Float dollars are integer cents here.
              valueLowCents: true,
              valueHighCents: true,
              nextAction: true,
              lastTouch: true,
              updatedAt: true,
              messages: {
                orderBy: { createdAt: "asc" },
                take: 20,
                select: {
                  id: true,
                  direction: true,
                  status: true,
                  subject: true,
                  bodyText: true,
                  fromAddress: true,
                  toAddresses: true,
                  sentAt: true,
                  receivedAt: true,
                  createdAt: true,
                },
              },
            },
          },
        },
      },
      crewMembers: {
        where: { deletedAt: null },
        select: {
          id: true,
          name: true,
          role: true,
          headlinePosition: true,
          // PE seam (C2): donor Float dollars are integer cents here.
          dayRateCents: true,
          kitFeeCents: true,
          dayRateLowCents: true,
          dayRateHighCents: true,
          metroArea: true,
          priorityTier: true,
          tags: true,
        },
      },
      castMembers: {
        where: { deletedAt: null },
        select: {
          id: true,
          name: true,
          unionStatus: true,
          influencerTier: true,
          agentName: true,
          agentEmail: true,
          tags: true,
          projectCasts: {
            select: {
              id: true,
              bookingStatus: true,
              dayRateCents: true,
              totalFeeCents: true,
              paymentStructure: true,
              standingDayRateCentsAtLock: true,
              rateVarianceRationale: true,
              project: { select: { id: true, name: true, status: true } },
            },
          },
        },
      },
      talent: {
        where: { deletedAt: null },
        select: {
          id: true,
          name: true,
          primaryMarket: true,
          tier: true,
          unionStatus: true,
          agencyName: true,
          commercialSessionFloorCents: true,
          theatricalDayFloorCents: true,
          rateNote: true,
        },
      },
      vendorContacts: {
        where: { deletedAt: null },
        select: {
          id: true,
          roleLabel: true,
          isPrimary: true,
          vendor: { select: { id: true, name: true, category: true } },
        },
      },
    },
  });

  if (!person) return null;

  const crewMemberIds = person.crewMembers.map((row) => row.id);
  const castMemberIds = person.castMembers.map((row) => row.id);
  const bookingRows =
    crewMemberIds.length === 0 && castMemberIds.length === 0
      ? []
      : await prisma.booking.findMany({
          where: {
            OR: [
              ...(crewMemberIds.length
                ? [{ crewMemberId: { in: crewMemberIds } }]
                : []),
              ...(castMemberIds.length
                ? [{ castMemberId: { in: castMemberIds } }]
                : []),
            ],
          },
          orderBy: { startsAt: "desc" },
          select: {
            id: true,
            startsAt: true,
            endsAt: true,
            rateCents: true,
            currency: true,
            cancelledAt: true,
            cancellationReason: true,
            standingDayRateCentsAtLock: true,
            rateVarianceRationale: true,
            project: { select: { id: true, name: true } },
          },
        });

  // Persistent tags: aggregate from any role projection that carries tags.
  const crewTagSources = person.crewMembers.map((c) => c.tags);
  const castTagSources = person.castMembers.map((c) => c.tags);
  const persistentTags = parseTags(...crewTagSources, ...castTagSources);

  // Locked engagements: collect Booking rows (crew + cast) plus ProjectCast
  // rows. Sort newest first by startDate.
  // Phase 4: each engagement carries the standing snapshot + variance.
  // Variance is computed only when both sides are day-rate-comparable
  // (Booking.rate is a day rate; ProjectCast.dayRateCents is the day
  // rate side, totalFeeCents is a flat fee with no day-rate compare).
  const lockedEngagements: LockedEngagement[] = [];
  for (const booking of bookingRows) {
    const variance =
      booking.standingDayRateCentsAtLock != null && booking.rateCents != null
        ? booking.rateCents - booking.standingDayRateCentsAtLock
        : null;
    lockedEngagements.push({
      key: `booking:${booking.id}`,
      source: "booking",
      engagementId: booking.id,
      projectId: booking.project?.id ?? null,
      projectTitle: booking.project?.name ?? "Untitled project",
      startDate: booking.startsAt?.toISOString() ?? null,
      endDate: booking.endsAt?.toISOString() ?? null,
      lockedAmountCents: booking.rateCents,
      unitLabel: "day rate",
      currency: booking.currency,
      status: booking.cancelledAt ? "cancelled" : "active",
      cancelledAt: booking.cancelledAt?.toISOString() ?? null,
      cancellationReason: booking.cancellationReason,
      standingDayRateCentsAtLock: booking.standingDayRateCentsAtLock,
      varianceCents: variance,
      rateVarianceRationale: booking.rateVarianceRationale,
    });
  }
  for (const castMember of person.castMembers) {
    for (const projectCast of castMember.projectCasts) {
      const variance =
        projectCast.standingDayRateCentsAtLock != null &&
        projectCast.dayRateCents != null
          ? projectCast.dayRateCents - projectCast.standingDayRateCentsAtLock
          : null;
      lockedEngagements.push({
        key: `projectCast:${projectCast.id}`,
        source: "project_cast",
        engagementId: projectCast.id,
        projectId: projectCast.project?.id ?? null,
        projectTitle: projectCast.project?.name ?? "Untitled project",
        startDate: null,
        endDate: null,
        lockedAmountCents:
          projectCast.totalFeeCents ?? projectCast.dayRateCents ?? null,
        unitLabel: projectCast.totalFeeCents
          ? "total fee"
          : projectCast.dayRateCents
            ? "day rate"
            : null,
        currency: "USD",
        status: projectCast.bookingStatus.toString().toLowerCase(),
        cancelledAt: null,
        cancellationReason: null,
        standingDayRateCentsAtLock: projectCast.standingDayRateCentsAtLock,
        varianceCents: variance,
        rateVarianceRationale: projectCast.rateVarianceRationale,
      });
    }
  }
  lockedEngagements.sort((a, b) =>
    (b.startDate ?? "0000").localeCompare(a.startDate ?? "0000"),
  );

  // Active booking snapshot: the most recent non-cancelled engagement.
  let activeBooking: ActiveBookingSnapshot | null = null;
  const activeRow = bookingRows.find((row) => bookingStageFor(row.cancelledAt));
  if (activeRow) {
    activeBooking = {
      bookingId: activeRow.id,
      projectTitle: activeRow.project?.name ?? "Untitled project",
      startDate: activeRow.startsAt?.toISOString() ?? null,
      endDate: activeRow.endsAt?.toISOString() ?? null,
      lockedAmountCents: activeRow.rateCents,
      currency: activeRow.currency,
      stage: "confirmed",
    };
  }
  if (!activeBooking) {
    for (const castMember of person.castMembers) {
      for (const projectCast of castMember.projectCasts) {
        const stage = projectCastStageFor(
          projectCast.bookingStatus.toString(),
          null,
        );
        if (!stage) continue;
        activeBooking = {
          bookingId: projectCast.id,
          projectTitle: projectCast.project?.name ?? "Untitled project",
          startDate: null,
          endDate: null,
          lockedAmountCents:
            projectCast.totalFeeCents ?? projectCast.dayRateCents ?? null,
          currency: "USD",
          stage,
        };
        break;
      }
      if (activeBooking) break;
    }
  }

  // Project history for clients (Contact projection): collect linked
  // projects + direct proposal links. Phase 2b doesn't yet have
  // RevenueLedgerEntry rows; lockedTotalCents = 0 until the ledger gets
  // populated.
  const projectHistory: ProjectHistoryEntry[] = [];
  for (const c of person.contacts) {
    for (const proj of c.projects) {
      const proposalSource = findProposalSourceFile(proj.projectFiles);
      projectHistory.push({
        projectId: proj.id,
        // PE seam: donor Project.title is Project.name here (module 3).
        projectTitle: proj.name,
        status: proj.status,
        lockedTotalCents: 0,
        paidCents: 0,
        year: proj.createdAt.getFullYear(),
        proposalHref: proposalSource
          ? `/app/production/projects/${proj.id}/proposal`
          : null,
      });
    }
  }
  projectHistory.sort((a, b) => b.year - a.year);

  // Lifetime paid is sourced from QuickBooks (Contact.qbLifetimePaidCents),
  // populated by the QB read-sync. Sum across the person's QB-linked contacts.
  // If no contact has ever been synced, stay null so the card shows "not
  // synced" instead of a misleading $0: the cash lives in QuickBooks, not
  // GLM's (often empty / voided) ClientInvoice ledger. The synced-at stamp is
  // the most recent across those contacts.
  let qbLifetimePaidCents: number | null = null;
  let qbLifetimePaidSyncedAt: Date | null = null;
  for (const c of person.contacts) {
    if (c.qbLifetimePaidCents != null) {
      qbLifetimePaidCents = (qbLifetimePaidCents ?? 0) + c.qbLifetimePaidCents;
    }
    if (
      c.qbLifetimePaidSyncedAt != null &&
      (qbLifetimePaidSyncedAt == null ||
        c.qbLifetimePaidSyncedAt > qbLifetimePaidSyncedAt)
    ) {
      qbLifetimePaidSyncedAt = c.qbLifetimePaidSyncedAt;
    }
  }

  // Activity log: pull activities linked through any of the person's
  // role projections (crew, cast, contact). Limit to most recent 50.
  const contactIds = person.contacts.map((c) => c.id);

  const orClauses: Prisma.ActivityWhereInput[] = [];
  if (contactIds.length > 0) orClauses.push({ contactId: { in: contactIds } });
  if (crewMemberIds.length > 0) orClauses.push({ crewMemberId: { in: crewMemberIds } });
  if (castMemberIds.length > 0) orClauses.push({ castMemberId: { in: castMemberIds } });
  orClauses.push({ metadata: { path: ["personId"], equals: person.id } });

  // Curated recent-contact imports are ranked snapshot markers, not
  // timestamped communication events. Resolve their IDs first, then use an
  // ordinary relational exclusion so JSON rows without importedFrom remain
  // eligible as real communication activity.
  const snapshotRows = await prisma.activity.findMany({
    where: {
      AND: [
        { OR: orClauses },
        { action: IMESSAGE_TOUCH_ACTION },
        {
          metadata: {
            path: ["importedFrom"],
            equals: IMESSAGE_SNAPSHOT_IMPORT,
          },
        },
      ],
    },
    select: { id: true },
  });
  const snapshotIds = snapshotRows.map((row) => row.id);
  const communicationActivityWhere: Prisma.ActivityWhereInput = {
    OR: orClauses,
    ...(snapshotIds.length > 0 ? { id: { notIn: snapshotIds } } : {}),
  };

  const activityRows =
    orClauses.length === 0
      ? []
      : await prisma.activity.findMany({
          where: communicationActivityWhere,
          orderBy: { createdAt: "desc" },
          take: 50,
          select: {
            id: true,
            type: true,
            action: true,
            description: true,
            metadata: true,
            createdAt: true,
          },
        });

  const activities: ActivityEntry[] = activityRows.map((a) => ({
    id: a.id,
    type: a.type,
    action: a.action,
    description: a.description,
    metadata: metadataRecord(a.metadata),
    createdAt: a.createdAt.toISOString(),
  }));

  // RM Phase 1: relationship signals. Last-touch and 12mo-touch counts
  // come from the same Activity feed the timeline already shows; both use
  // the same OR-clause set, so the numbers always reconcile.
  const oneYearAgo = new Date(Date.now() - 365 * 24 * 60 * 60 * 1000);
  const touches12mo =
    orClauses.length === 0
      ? 0
      : await prisma.activity.count({
          where: {
            AND: [communicationActivityWhere, { createdAt: { gte: oneYearAgo } }],
          },
        });
  const lastTouchAt = activityRows[0]?.createdAt ?? null;
  const daysSinceLastTouch =
    lastTouchAt === null
      ? null
      : Math.max(
          0,
          Math.floor(
            (Date.now() - lastTouchAt.getTime()) / (1000 * 60 * 60 * 24),
          ),
        );
  // First-contact: prefer the oldest activity if any; fall back to when the
  // Person row was first stored. Tail-loaded with a separate findFirst so we
  // don't blow up the top-50 activity payload.
  const oldestActivity =
    orClauses.length === 0
      ? null
      : await prisma.activity.findFirst({
          where: communicationActivityWhere,
          orderBy: { createdAt: "asc" },
          select: { createdAt: true },
        });
  const firstContactAt = (
    oldestActivity?.createdAt ?? person.createdAt
  ).toISOString();

  // RM Phase 1: pull active follow-ups for this Person. Soft-deleted and
  // completed-and-stale rows are filtered out by the where clause; the UI
  // shows completed rows only as a small "X done in last 30 days" footer.
  const followUpRows = await prisma.personFollowUp.findMany({
    where: { personId: person.id, deletedAt: null },
    orderBy: [{ completedAt: "asc" }, { dueAt: "asc" }],
    take: 50,
    select: {
      id: true,
      title: true,
      type: true,
      dueAt: true,
      snoozeUntil: true,
      completedAt: true,
      recurringDays: true,
      createdAt: true,
    },
  });
  const followUps: FollowUpEntry[] = followUpRows.map((f) => ({
    id: f.id,
    title: f.title,
    type: f.type,
    dueAt: f.dueAt.toISOString(),
    snoozeUntil: f.snoozeUntil?.toISOString() ?? null,
    completedAt: f.completedAt?.toISOString() ?? null,
    recurringDays: f.recurringDays,
    createdAt: f.createdAt.toISOString(),
  }));

  return {
    person: {
      id: person.id,
      displayName: person.displayName,
      legalName: person.legalName,
      preferredPronouns: person.preferredPronouns,
      primaryEmail: person.primaryEmail,
      phoneMobile: person.phoneMobile,
      phoneOffice: person.phoneOffice,
      instagramHandle: person.instagramHandle,
      linkedinUrl: person.linkedinUrl,
      website: person.website,
      dayRateCents: person.dayRateCents,
      kitFeeCents: person.kitFeeCents,
      gearNotes: person.gearNotes,
      city: person.city,
      state: person.state,
      country: person.country,
      createdAt: person.createdAt.toISOString(),
      deletedAt: person.deletedAt?.toISOString() ?? null,
      mergedIntoPersonId: person.mergedIntoPersonId,
      pocketFamily: person.pocketFamily,
      pocketInterests: person.pocketInterests,
      pocketPrefs: person.pocketPrefs,
      pocketHook: person.pocketHook,
      isVendor: person.isVendor,
      isGlmEmployee: person.isOwnStaff,
      preferredTier: person.preferredTier,
    },
    relationshipSignals: {
      lastTouchAt: lastTouchAt?.toISOString() ?? null,
      daysSinceLastTouch,
      touches12mo,
      firstContactAt,
    },
    followUps,
    // Mockup-D header context. First non-empty role string wins for crew/
    // talent ("Director of Photography", "Bobby Reyes"); first non-empty
    // company string wins for client. Null when none of the projections
    // carry that info.
    primaryRoleLabel:
      person.crewMembers.find((c) => c.role && c.role.trim().length > 0)
        ?.role ??
      person.talent.find((t) => t.name && t.name.trim().length > 0)?.name ??
      null,
    primaryClientCompany:
      person.contacts.find((c) => c.company && c.company.trim().length > 0)
        ?.company ?? null,
    projections: {
      contacts: person.contacts.length,
      crewMembers: person.crewMembers.length,
      castMembers: person.castMembers.length,
      talent: person.talent.length,
      vendorContacts: person.vendorContacts.length,
    },
    persistentTags,
    lockedEngagements,
    activeBooking,
    doubleBookSignals: [],
    financialRollup: {
      projectedCents: 0,
      committedCents: 0,
      invoicedCents: 0,
      // Wire QuickBooks lifetime-paid in so Financial Continuity shows real
      // money instead of "ledger empty" while Client Spend (same QB source)
      // shows the figure. Crew-side cells stay zero until Phase 4.
      paidCents: qbLifetimePaidCents ?? 0,
      owedCents: 0,
      paidIsFromQuickBooks:
        qbLifetimePaidCents != null && qbLifetimePaidCents > 0,
      paidSyncedAt: qbLifetimePaidSyncedAt
        ? qbLifetimePaidSyncedAt.toISOString()
        : null,
    },
    clientSpend: {
      historicalPaidCents: qbLifetimePaidCents,
      historicalPaidSyncedAt: qbLifetimePaidSyncedAt
        ? qbLifetimePaidSyncedAt.toISOString()
        : null,
      historicalProjectCount: projectHistory.length,
      typicalMinCents: null,
      typicalMaxCents: null,
      typicalSampleSize: 0,
      statedProjectionCents: null,
      statedProjectionLabel: null,
    },
    projectHistory,
    activities,
    clientRelationship: buildClientRelationship(person.contacts),
  };
});

/**
 * Pick the most-recently-updated active Contact (the loader pre-sorts via
 * orderBy: updatedAt desc) and project its CRM fields + active opportunities
 * for the Person detail's ClientRelationshipSection.
 *
 * A Person can technically carry multiple Contact projections; in practice
 * this is rare. The most-recent one is the producer's working surface; any
 * historical Contact rows still appear in /admin/people search but their
 * stage no longer drives the active relationship view.
 */
function buildClientRelationship(
  contacts: Array<{
    id: string;
    name: string;
    company: string | null;
    stage: string;
    lastContact: Date | null;
    nextAction: string | null;
    notes: string | null;
    billingStreet: string | null;
    billingCity: string | null;
    billingState: string | null;
    billingZip: string | null;
    opportunities: Array<{
      id: string;
      title: string;
      stage: string;
      // PE seam (C2): integer cents, not donor Float dollars.
      valueLowCents: number | null;
      valueHighCents: number | null;
      nextAction: string | null;
      lastTouch: Date | null;
      updatedAt: Date;
      messages: Array<{
        id: string;
        direction: string;
        status: string;
        subject: string;
        bodyText: string;
        fromAddress: string;
        toAddresses: string[];
        sentAt: Date | null;
        receivedAt: Date | null;
        createdAt: Date;
      }>;
    }>;
  }>,
): ClientRelationship | null {
  if (contacts.length === 0) return null;
  const primary = contacts[0];
  return {
    contactId: primary.id,
    contactName: primary.name,
    contactCompany: primary.company,
    stage: primary.stage,
    lastContact: primary.lastContact ? primary.lastContact.toISOString() : null,
    nextAction: primary.nextAction,
    notes: primary.notes,
    billingStreet: primary.billingStreet,
    billingCity: primary.billingCity,
    billingState: primary.billingState,
    billingZip: primary.billingZip,
    opportunities: primary.opportunities.map((o) => ({
      id: o.id,
      title: o.title,
      stage: o.stage,
      // PE seam (C2): cents pass through; sections format cents directly.
      estimatedValueLow: o.valueLowCents,
      estimatedValueHigh: o.valueHighCents,
      nextAction: o.nextAction,
      lastTouch: o.lastTouch ? o.lastTouch.toISOString() : null,
      updatedAt: o.updatedAt.toISOString(),
      messages: o.messages.map((message) => ({
        id: message.id,
        direction:
          message.direction === "inbound" ? "inbound" : "outbound",
        status: message.status,
        subject: message.subject,
        bodyText: message.bodyText,
        fromAddress: message.fromAddress,
        toAddresses: message.toAddresses,
        sentAt: message.sentAt?.toISOString() ?? null,
        receivedAt: message.receivedAt?.toISOString() ?? null,
        createdAt: message.createdAt.toISOString(),
      })),
    })),
  };
}

/** Format a cents-encoded amount as a USD currency string. */
// formatCents / formatShortDate moved to lib/people/format.ts so client
// components can import without dragging Prisma into the bundle.
export { formatCents, formatShortDate } from "./format";
