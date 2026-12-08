import type { Prisma } from "@prisma/client";

import {
  EXAMPLE_ID_PREFIX,
  EXCLUDE_EXAMPLE_PROJECT_WHERE,
} from "./example-project";
import { UNASSIGNED_CLIENT_NAME } from "./crm";
import { formatAdminDate } from "./dates";
import {
  ONBOARDING_VERSION,
  applyOnboardingMutation,
  buildOnboardingSnapshot,
  emptyStoredOnboardingProgress,
  normalizeStoredOnboardingProgress,
  onboardingVisibility,
  type OnboardingFocus,
  type OnboardingFocusEstimate,
  type OnboardingFocusProject,
  type OnboardingMutation,
  type OnboardingRole,
  type OnboardingSignals,
  type OnboardingSnapshot,
  type OnboardingVisibility,
  type StoredOnboardingProgress,
} from "./onboarding-contract";
import { prisma } from "./prisma";
import { readEstimatorRateSources } from "./rate-cards";
import { type AppSection } from "./section-permissions";
import { requireTenant } from "./tenant-context";

/**
 * Drop guided-example rows from a count on any model keyed by the seeder.
 *
 * One constant rather than the same inline `startsWith` at five call sites, so
 * a future stage added to the pipeline map cannot forget it.
 */
const EXCLUDE_EXAMPLE_ROW_WHERE = {
  id: { not: { startsWith: EXAMPLE_ID_PREFIX } },
} as const;

const DAY_MS = 24 * 60 * 60 * 1000;

/** The windows that decide which records are worth naming. */
const FOCUS_WINDOWS = {
  /** A draft untouched longer than this is an abandoned bid, not a to-do. */
  draftFreshDays: 14,
  /** A sent estimate is worth a follow-up after this long without an answer. */
  followUpAfterDays: 5,
  /** ...and not after this long, when the job has gone elsewhere. */
  followUpUntilDays: 30,
  /** A shoot further out than this does not need its call sheet yet. */
  sheetHorizonDays: 21,
  /** An undated project older than this is not the one being planned. */
  undatedProjectDays: 30,
} as const;

/** The project lifecycle values that mean "still being made". */
const OPEN_PROJECT_STATUSES = [
  "ACTIVE",
  "pre_production",
  "production",
] as const;

/** The values that mean the shooting is over and the money is next. */
const WRAPPED_PROJECT_STATUSES = ["COMPLETE", "wrap", "closed"] as const;

const FOCUS_ESTIMATE_SELECT = {
  id: true,
  estimateNumber: true,
  title: true,
  totalCents: true,
  updatedAt: true,
  clientRespondedAt: true,
  client: { select: { name: true } },
} as const;

type FocusEstimateRow = {
  id: string;
  estimateNumber: string | null;
  title: string;
  totalCents: number;
  updatedAt: Date;
  clientRespondedAt: Date | null;
  client: { name: string } | null;
};

function wholeDaysBetween(earlier: Date, later: Date): number {
  return Math.max(0, Math.floor((later.getTime() - earlier.getTime()) / DAY_MS));
}

function focusEstimate(
  row: FocusEstimateRow | null,
  since: "updatedAt" | "clientRespondedAt",
  now: Date,
): OnboardingFocusEstimate | null {
  if (!row) return null;
  const clientName = row.client?.name?.trim();
  return {
    id: row.id,
    estimateNumber: row.estimateNumber?.trim() || null,
    title: row.title.trim() || "Untitled estimate",
    clientName:
      clientName && clientName !== UNASSIGNED_CLIENT_NAME ? clientName : null,
    totalCents: row.totalCents,
    daysAgo: wholeDaysBetween(row[since] ?? row.updatedAt, now),
  };
}

function focusProject(
  row: { id: string; name: string; startDate: Date | null } | null,
  now: Date,
): OnboardingFocusProject | null {
  if (!row) return null;
  return {
    id: row.id,
    name: row.name.trim() || "Untitled project",
    startsOn: row.startDate
      ? formatAdminDate(row.startDate, { month: "short", day: "numeric" })
      : null,
    daysUntil: row.startDate
      ? Math.max(0, Math.ceil((row.startDate.getTime() - now.getTime()) / DAY_MS))
      : null,
  };
}

/**
 * The specific rows the next step can name, read only where the viewer may
 * open them. Each read is a single `findFirst` on an indexed column, and none
 * runs for a viewer who could not follow the link it would produce.
 */
async function readFocus(
  visibility: OnboardingVisibility,
  now: Date,
): Promise<OnboardingFocus> {
  const { areas } = visibility;
  const daysBack = (days: number) => new Date(now.getTime() - days * DAY_MS);
  const projectBase = {
    ...EXCLUDE_EXAMPLE_PROJECT_WHERE,
    deletedAt: null,
  } satisfies Prisma.ProjectWhereInput;

  const [reply, draft, awaiting, datedSheetless, undatedSheetless, uninvoiced] =
    await Promise.all([
      areas.estimates
        ? prisma.estimate.findFirst({
            where: {
              ...EXCLUDE_EXAMPLE_ROW_WHERE,
              clientRespondedAt: { not: null },
              responseAcknowledged: false,
            },
            orderBy: { clientRespondedAt: "desc" },
            select: FOCUS_ESTIMATE_SELECT,
          })
        : null,
      areas.estimates
        ? prisma.estimate.findFirst({
            where: {
              ...EXCLUDE_EXAMPLE_ROW_WHERE,
              status: "DRAFT",
              totalCents: { gt: 0 },
              updatedAt: { gte: daysBack(FOCUS_WINDOWS.draftFreshDays) },
            },
            orderBy: { updatedAt: "desc" },
            select: FOCUS_ESTIMATE_SELECT,
          })
        : null,
      areas.estimates
        ? prisma.estimate.findFirst({
            where: {
              ...EXCLUDE_EXAMPLE_ROW_WHERE,
              status: "SENT",
              clientRespondedAt: null,
              updatedAt: {
                lte: daysBack(FOCUS_WINDOWS.followUpAfterDays),
                gte: daysBack(FOCUS_WINDOWS.followUpUntilDays),
              },
            },
            orderBy: { updatedAt: "asc" },
            select: FOCUS_ESTIMATE_SELECT,
          })
        : null,
      areas.production
        ? prisma.project.findFirst({
            where: {
              ...projectBase,
              status: { in: [...OPEN_PROJECT_STATUSES] },
              callSheets: { none: {} },
              startDate: {
                gte: daysBack(1),
                lte: new Date(now.getTime() + FOCUS_WINDOWS.sheetHorizonDays * DAY_MS),
              },
            },
            orderBy: { startDate: "asc" },
            select: { id: true, name: true, startDate: true },
          })
        : null,
      areas.production
        ? prisma.project.findFirst({
            where: {
              ...projectBase,
              status: { in: [...OPEN_PROJECT_STATUSES] },
              callSheets: { none: {} },
              startDate: null,
              createdAt: { gte: daysBack(FOCUS_WINDOWS.undatedProjectDays) },
            },
            orderBy: { createdAt: "desc" },
            select: { id: true, name: true, startDate: true },
          })
        : null,
      areas.production && areas.money
        ? prisma.project.findFirst({
            where: {
              ...projectBase,
              status: { in: [...WRAPPED_PROJECT_STATUSES] },
              clientInvoices: { none: {} },
            },
            orderBy: { updatedAt: "desc" },
            select: { id: true, name: true, startDate: true },
          })
        : null,
    ]);

  return {
    clientReply: focusEstimate(reply, "clientRespondedAt", now),
    draftToSend: focusEstimate(draft, "updatedAt", now),
    awaitingAnswer: focusEstimate(awaiting, "updatedAt", now),
    sheetlessProject: focusProject(datedSheetless ?? undatedSheetless, now),
    uninvoicedProject: focusProject(uninvoiced, now),
  };
}

export class MarketBaselineChoiceUnavailableError extends Error {
  readonly code = "HOME_MARKET_REQUIRED" as const;
  readonly httpStatus = 409 as const;

  constructor() {
    super("Choose a workspace home market before using a market baseline.");
    this.name = "MarketBaselineChoiceUnavailableError";
  }
}

function normalizeRole(role: string | undefined): OnboardingRole {
  if (role === "OWNER" || role === "ADMIN" || role === "FIELD_PRODUCER") {
    return role;
  }
  return "MEMBER";
}

function stringArray(value: Prisma.JsonValue | null | undefined): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is string => typeof item === "string");
}

function storedProgress(
  row:
    | {
        version: number;
        completedSteps: Prisma.JsonValue;
        dismissedAt: Date | null;
      }
    | null,
): StoredOnboardingProgress {
  if (!row) return emptyStoredOnboardingProgress();
  return normalizeStoredOnboardingProgress({
    version: row.version,
    completedSteps: stringArray(row.completedSteps),
    dismissedAt: row.dismissedAt?.toISOString() ?? null,
  });
}

function currentIdentity(
  userId?: string,
  role?: string,
  sections?: readonly AppSection[] | null,
) {
  const context = requireTenant();
  const resolvedUserId = userId ?? context.userId;
  if (!resolvedUserId) {
    throw new Error("Onboarding state requires an authenticated user id.");
  }
  return {
    tenantId: context.tenantId,
    userId: resolvedUserId,
    role: normalizeRole(role ?? context.role),
    /**
     * The section grants the auth seam resolved off this membership, carried
     * on the ambient tenant context (lib/tenant-context.ts).
     *
     * Undefined is NOT "everything". It reads as no grants, and the role
     * bypass inside `onboardingVisibility` is what keeps an owner whole. A
     * script or test that enters a scope by hand without grants therefore gets
     * an owner's full snapshot or a member's empty one, never a member's
     * snapshot with an owner's numbers in it.
     */
    sections: sections ?? context.sections ?? null,
  };
}

/**
 * Every number the hub could print, read ONLY where the viewer may have it.
 *
 * The visibility record is the same one `buildOnboardingSnapshot` computes from
 * the same (role, grants) pair, so a count skipped here is a count the contract
 * emits as null. That is why the placeholder zeros below are safe: nothing
 * downstream can print one. Skipping is not only defence in depth, it is the
 * point: a query the viewer is not entitled to should not run against their
 * workspace at all, and a restricted member's page now does a fraction of the
 * database work an owner's does.
 */
async function readSignalsAndProgress(
  tenantId: string,
  userId: string,
  visibility: OnboardingVisibility,
): Promise<{
  signals: OnboardingSignals;
  progress: StoredOnboardingProgress;
}> {
  const { areas } = visibility;
  // Started beside the counts rather than after them, and awaited below so a
  // failure still fails the snapshot. The no-op catch only stops a rejection
  // that lands while the counts are still pending from being reported as
  // unhandled; the await rethrows it.
  const focusPromise = readFocus(visibility, new Date());
  focusPromise.catch(() => {});
  const [
    tenant,
    config,
    briefCount,
    estimateCount,
    acceptedEstimateCount,
    personCount,
    projectCount,
    callSheetCount,
    shootDayCount,
    wrapPacketCount,
    invoiceCount,
    projectBudgetCount,
    activeMemberCount,
    estimatorRateSources,
    enabledIntegrationCount,
    exampleProject,
    progressRow,
  ] = await Promise.all([
    // The trial, read from the tenant row rather than inferred.
    //
    // The arrival note tells a producer their workspace is on a trial and names
    // the day it ends, so both halves have to come from the record that decides
    // it. `findUnique` is safe here and check:tenancy agrees: Tenant carries no
    // tenantId column, so it is not a scoped model and there is no
    // where-injection to bypass. The id is the one the surrounding tenant scope
    // resolved, so this can only ever read the caller's own workspace.
    //
    // The trial and the workspace identity are the `workspace` area: they are
    // read on /app/system/workspace, they are what the arrival note and three
    // setup errands are about, and a member who cannot open that page is not
    // told their employer's billing status.
    areas.workspace
      ? prisma.tenant.findUnique({
          where: { id: tenantId },
          select: { status: true, trialEndsAt: true },
        })
      : null,
    areas.workspace
      ? prisma.tenantConfig.findFirst({
          select: {
            companyName: true,
            homeMarket: true,
            documentNumberPrefix: true,
          },
        })
      : null,
    areas.briefs ? prisma.brief.count({ where: EXCLUDE_EXAMPLE_ROW_WHERE }) : null,
    areas.estimates ? prisma.estimate.count({ where: EXCLUDE_EXAMPLE_ROW_WHERE }) : null,
    // The award, counted. Accepting an estimate is the transition that creates
    // the project (app/api/estimates/[id]/convert), so this is the number that
    // proves a workspace has crossed the middle of the pipeline map.
    areas.estimates
      ? prisma.estimate.count({
          where: { status: "ACCEPTED", ...EXCLUDE_EXAMPLE_ROW_WHERE },
        })
      : null,
    // The fixture's own people and project must not complete a setup step.
    //
    // These two counts drive "Add the client contact" and "Move awarded work
    // into production". The guided example seeds five Person rows and one
    // Project, so counting them tells a customer who has done nothing that two
    // setup steps are already COMPLETE, on the first screen they ever see.
    // That was previously invisible because only one workspace in the database
    // held the fixture; seeding it per tenant would have made the lie
    // universal. Fixture rows carry the `pe-example-` id prefix, and a real row
    // gets a cuid, so neither filter can reach a customer's own records.
    areas.contacts
      ? prisma.person.count({ where: EXCLUDE_EXAMPLE_ROW_WHERE })
      : null,
    areas.production
      ? prisma.project.count({ where: EXCLUDE_EXAMPLE_PROJECT_WHERE })
      : null,
    // The counts the pipeline map needs for pre-pro, shoot, wrap, and money,
    // each with the guided example excluded for the reason directly above: the
    // fixture seeds a call sheet, a shoot day, a wrap packet, a budget, and a
    // paid client invoice into EVERY workspace at signup
    // (lib/example-project-seed.ts). Counting them unfiltered would tell a
    // producer who has done nothing that four more stages of the map are
    // already populated with their work, which is the same lie this file
    // already had to remove twice.
    //
    // The id-prefix test is the classifier the seeder guarantees: every row it
    // writes gets a deterministic `pe-example-` key, and a real row's
    // `@default(cuid())` cannot produce that prefix. isExampleRecordId in
    // lib/example-project.ts owns the rule and states that it holds on any
    // model, in any tenant, which is why one predicate covers every table here.
    //
    // Call sheets and shoot days are `production`, not `pre_pro` and not
    // `shoot`, because both are only ever opened from inside a project.
    // ONBOARDING_DATA_AREAS states the rule and the pre-pro stage carries the
    // note: a coordinator keeps the stage and its door, and is told no total.
    areas.production
      ? prisma.callSheet.count({ where: EXCLUDE_EXAMPLE_ROW_WHERE })
      : null,
    areas.production
      ? prisma.scheduleDay.count({ where: EXCLUDE_EXAMPLE_ROW_WHERE })
      : null,
    areas.wrap
      ? prisma.wrapPacket.count({ where: EXCLUDE_EXAMPLE_ROW_WHERE })
      : null,
    areas.money
      ? prisma.clientInvoice.count({ where: EXCLUDE_EXAMPLE_ROW_WHERE })
      : null,
    areas.money
      ? prisma.projectBudget.count({ where: EXCLUDE_EXAMPLE_ROW_WHERE })
      : null,
    areas.workspace
      ? prisma.membership.count({ where: { status: "ACTIVE" } })
      : null,
    // "Verify the rate catalog" completes on PRICED rates, from the table the
    // step actually links to.
    //
    // Same class of bug as the fixture people and project above: a row that
    // exists is not a decision the customer made. Two things were wrong here.
    //
    // The count read RateCardEntry while the step sends the owner to
    // /app/estimates/catalog, which reads and writes CatalogItem. Nothing in
    // the product writes RateCardEntry from the UI at all (only
    // scripts/seed-owner-rate-card.ts does), so an owner could price the whole
    // catalog by hand and watch the step stay incomplete forever.
    //
    // And an unqualified count treats a placeholder as a price. A CatalogItem
    // at 0 is indistinguishable from "no rate yet" because the column is a
    // non-null Int, and a POLICY-category RateCardEntry carries rateCents 0 by
    // design because it renders a rule, not a rate. Neither should tell a
    // customer their rates are verified. countPricedRates owns that
    // definition.
    //
    // It does NOT answer the estimator's question. This comment used to end
    // "so the estimator applies the identical test", and that was wrong: the
    // count spans the whole workspace while the prompt renders the priced rows
    // of ONE RateCard. A workspace that priced its catalog and nothing else
    // scores above zero here and still hands the model no rate of its own.
    // readEstimatorRateSources returns both numbers so the hub can tell the
    // two questions apart, which is why this reads it rather than the count.
    areas.estimates ? readEstimatorRateSources() : null,
    areas.workspace
      ? prisma.tenantIntegration.count({ where: { enabled: true } })
      : null,
    // The tenant's OWN guided example, found by the column rather than by a
    // literal id. `Project.id` is a global primary key, so the old
    // `{ id: EXAMPLE_PROJECT_ID }` lookup could only ever match in the single
    // workspace that happened to hold that row; everybody else silently got
    // `exampleProjectId: null` and an onboarding hub with no worked example.
    // `deletedAt: null` because the guided-tour route resolves the project
    // through getActiveProject: linking to a soft-deleted one would 404.
    areas.production
      ? prisma.project.findFirst({
          where: { isExample: true, deletedAt: null },
          select: { id: true },
          orderBy: { createdAt: "asc" },
        })
      : null,
    prisma.onboardingProgress.findFirst({
      where: { userId },
      select: {
        version: true,
        completedSteps: true,
        dismissedAt: true,
      },
    }),
  ]);

  /* ZERO HERE MEANS "NOT READ", AND IT NEVER REACHES A SCREEN.
     `buildOnboardingSnapshot` runs the same visibility record over the same
     signals and emits null for every area it says is closed, so a placeholder
     can only be consumed by a branch that is itself filtered out. The signals
     type stays plain numbers so the fifty-odd call sites that build one by hand
     keep compiling; the entitlement lives in one place, not in every field. */
  const unread = 0;
  const focus = await focusPromise;
  return {
    signals: {
      workspaceConfigured: Boolean(
        config?.companyName.trim() &&
          config.homeMarket.trim() &&
          config.documentNumberPrefix.trim(),
      ),
      briefCount: briefCount ?? unread,
      estimateCount: estimateCount ?? unread,
      acceptedEstimateCount: acceptedEstimateCount ?? unread,
      personCount: personCount ?? unread,
      projectCount: projectCount ?? unread,
      callSheetCount: callSheetCount ?? unread,
      shootDayCount: shootDayCount ?? unread,
      wrapPacketCount: wrapPacketCount ?? unread,
      invoiceCount: invoiceCount ?? unread,
      projectBudgetCount: projectBudgetCount ?? unread,
      activeMemberCount: activeMemberCount ?? unread,
      rateEntryCount: estimatorRateSources?.workspaceRates ?? unread,
      estimatorRateCardCount: estimatorRateSources?.rateCardRates ?? unread,
      homeMarket: config?.homeMarket,
      enabledIntegrationCount: enabledIntegrationCount ?? unread,
      exampleProjectId: exampleProject?.id ?? null,
      // What signup wrote in the owner's name, for the arrival note. Passed
      // through as-is: the contract decides whether there is anything worth
      // saying, and a missing config row leaves all of it undefined rather
      // than substituting a guess.
      companyName: config?.companyName,
      documentNumberPrefix: config?.documentNumberPrefix,
      tenantStatus: tenant?.status,
      workspaceWritable: requireTenant().writable === true,
      trialEndsAt: tenant?.trialEndsAt?.toISOString() ?? null,
      focus,
    },
    progress: storedProgress(progressRow),
  };
}

/** What this member is allowed to be told, resolved once per snapshot. */
type OnboardingIdentity = ReturnType<typeof currentIdentity>;

function visibilityFor(identity: OnboardingIdentity): OnboardingVisibility {
  return onboardingVisibility(identity.role, identity.sections);
}

export async function getOnboardingSnapshot(options: {
  userId?: string;
  role?: string;
  /** Overrides the grants on the ambient context. Scripts and tests only. */
  sections?: readonly AppSection[] | null;
} = {}): Promise<OnboardingSnapshot> {
  const identity = currentIdentity(
    options.userId,
    options.role,
    options.sections,
  );
  const { signals, progress } = await readSignalsAndProgress(
    identity.tenantId,
    identity.userId,
    visibilityFor(identity),
  );
  return buildOnboardingSnapshot(
    signals,
    progress,
    identity.role,
    identity.sections,
  );
}

export async function mutateOnboardingProgress(
  mutation: OnboardingMutation,
  options: {
    userId?: string;
    role?: string;
    sections?: readonly AppSection[] | null;
  } = {},
): Promise<OnboardingSnapshot> {
  const identity = currentIdentity(
    options.userId,
    options.role,
    options.sections,
  );
  const { signals, progress } = await readSignalsAndProgress(
    identity.tenantId,
    identity.userId,
    visibilityFor(identity),
  );
  if (
    mutation.action === "acknowledge_market_baseline" &&
    !signals.homeMarket?.trim()
  ) {
    throw new MarketBaselineChoiceUnavailableError();
  }
  const next = applyOnboardingMutation(progress, mutation);

  await prisma.onboardingProgress.upsert({
    where: {
      tenantId_userId: {
        tenantId: identity.tenantId,
        userId: identity.userId,
      },
    },
    create: {
      tenantId: identity.tenantId,
      userId: identity.userId,
      version: ONBOARDING_VERSION,
      completedSteps: next.completedSteps,
      dismissedAt: next.dismissedAt ? new Date(next.dismissedAt) : null,
    },
    update: {
      version: ONBOARDING_VERSION,
      completedSteps: next.completedSteps,
      dismissedAt: next.dismissedAt ? new Date(next.dismissedAt) : null,
    },
  });

  return buildOnboardingSnapshot(
    signals,
    next,
    identity.role,
    identity.sections,
  );
}

/**
 * The next step for the one-line strip the app shell carries, or null.
 *
 * Two cheap reads decide whether the full snapshot is worth building at all:
 * a producer who dismissed Getting Started, or whose workspace already holds a
 * real project, is past the first run, and every established workspace stops
 * here without paying for the counts. Only a workspace still on its way to its
 * first project reads the snapshot, and it is the same snapshot Getting
 * Started renders, so the strip and the hub cannot disagree.
 */
export async function getFirstRunNextStep(): Promise<{
  headline: string;
  label: string;
  href: string;
} | null> {
  const identity = currentIdentity();
  const visibility = visibilityFor(identity);
  const [progress, realProject] = await Promise.all([
    prisma.onboardingProgress.findFirst({
      where: { userId: identity.userId },
      select: { dismissedAt: true },
    }),
    visibility.areas.production
      ? prisma.project.findFirst({
          where: EXCLUDE_EXAMPLE_PROJECT_WHERE,
          select: { id: true },
        })
      : null,
  ]);
  if (progress?.dismissedAt || realProject) return null;

  const snapshot = await getOnboardingSnapshot();
  if (!snapshot.journeyActive) return null;
  const { headline, label, href } = snapshot.nextAction;
  return { headline, label, href };
}
