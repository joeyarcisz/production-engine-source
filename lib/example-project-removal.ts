/**
 * Delete one tenant's guided example, completely, or refuse and say why.
 *
 * WHY THIS EXISTS
 * lib/example-project-seed.ts writes three fictional jobs across more than a
 * hundred tables into every workspace at signup. Marking those rows (components/admin/
 * ExampleRecordTag.tsx) tells a producer which records are not theirs. It does
 * not give them a workspace without invented people in it. This does.
 *
 * TWO RULES IT KEEPS
 *
 * 1. NEVER HALF-DELETE. Every delete runs inside one transaction. A foreign-key
 *    refusal anywhere rolls the whole thing back, so the outcome is always
 *    "the guided example is gone" or "the guided example is exactly as it was",
 *    never a project whose call sheet survived it.
 *
 * 2. NEVER DELETE REAL WORK. The seeded people, client, contact, location and
 *    document template are ordinary records a producer can attach to their own
 *    projects: booking Avery Brooks on a real job is a reasonable thing to do
 *    while learning the product. {@link previewExampleRemoval} looks for
 *    exactly those attachments and blocks the delete while any exist, naming
 *    them, rather than cascading through somebody's real booking.
 *
 * WHAT CLASSIFIES A ROW
 * Its own primary key, through `isExampleRecordId`. Same `pe-example-` prefix
 * the money exclusion, the guided-tour route and the onboarding checklist key
 * on, so this cannot disagree with them about what a fixture is.
 */
import { EXAMPLE_ID_PREFIX } from "./example-project";
import { prisma } from "./prisma";
import { withTenant } from "./tenant-context";

/**
 * Every model the example seeders write, in the exact REVERSE of the order
 * they first write them: lib/example-project-seed.ts, then
 * lib/example-calendar-seed.ts, then lib/example-job-seed.ts walking
 * EXAMPLE_JOB_MODEL_ORDER. The job models the walkthrough never wrote come
 * last in that order, so they head this list.
 *
 * Reverse creation order is correct by construction: the seeder cannot create a
 * child before its parent, so undoing it back-to-front never leaves a row
 * pointing at something already gone. That is also why this list is not sorted
 * or grouped for readability, and why it must not be.
 *
 * tests/platform/example-labeling.test.ts derives that order from all three
 * and fails when this list disagrees, so a model added to the fixture cannot quietly
 * survive removal.
 */
export const EXAMPLE_TEARDOWN_ORDER = [
  "billingReadinessSnapshot",
  "actualizationSummary",
  "payrollCloseout",
  "vendorCloseout",
  "clientProjectAccess",
  "clientUser",
  "clientAccessCode",
  "portalAsset",
  "actualizationEntry",
  "revenueLedgerEntry",
  "commitmentLedgerEntry",
  "hotCostSnapshot",
  "crewInvoice",
  "vendorPaymentStatus",
  "vendorInvoice",
  "purchaseOrder",
  "vendorCommitment",
  "vendorQuoteLineItem",
  "vendorQuote",
  "insuranceRequest",
  "permitRequirement",
  "reimbursableExpense",
  "costExposure",
  "scopeChange",
  "bidScenario",
  "deliverableMatrix",
  "scopeRisk",
  "scopeExclusion",
  "scopeAssumption",
  "scopeSnapshot",
  "estimateLineItem",
  "estimate",
  "expirationEvent",
  "rightsWindow",
  "deliveryReceipt",
  "trafficPackage",
  "qCPass",
  "versionVariant",
  "lodgingBooking",
  "brief",
  "safetyFile",
  "safetyCertification",
  "safetyEquipment",
  "talentCall",
  "talentCallSheet",
  "callSheetEmergencyContact",
  "booking",
  "locationAgreement",
  "locationPhoto",
  "influencerDeliverable",
  "vendorContact",
  "vendor",
  "personFollowUp",
  "locationListing",
  "vendorCategory",
  "networkResource",
  "companyDocument",
  "catalogItem",
  "gearItem",
  "opportunity",
  "archiveRecord",
  "learningCapture",
  "collectionNote",
  "openIssue",
  "wrapPacket",
  "portalTask",
  "clientPortalConfig",
  "projectDecision",
  "projectBlocker",
  "projectRisk",
  "projectAuditRun",
  "weatherEvent",
  "setIssue",
  "hotCostEntry",
  "dPRSetup",
  "dailyProductionReport",
  "calendarEvent",
  "cOIRecord",
  "hold",
  "permit",
  "document",
  "documentTemplate",
  "clientInvoicePayment",
  "clientInvoiceLineItem",
  "clientInvoice",
  "overageRequest",
  "changeOrder",
  "fundingMilestone",
  "fundingStatus",
  "budgetLineItem",
  "projectBudget",
  "budgetLine",
  "budget",
  "projectFile",
  "reviewNote",
  "deliverableVersion",
  "deliverable",
  "mediaDrive",
  "travelBooking",
  "cinematographyGearSuggestion",
  "cinematographyPlanAction",
  "cinematographyPlanVersion",
  "cinematographyPlan",
  "referenceItem",
  "script",
  "treatmentSlide",
  "treatment",
  "safetyRisk",
  "safetyPlan",
  "taskChecklistItem",
  "task",
  "taskBoard",
  "scheduleBlock",
  "shootDaySchedule",
  "shotCastAssignment",
  "shot",
  "shotList",
  "callSheetNote",
  "callSheetVehicle",
  "callSheetMeal",
  "callSheetCastCall",
  "callSheetKeyContact",
  "crewCall",
  "callSheet",
  "scheduleEquipmentAssignment",
  "scheduleCrewAssignment",
  "scheduleDay",
  "projectEquipment",
  "projectLocation",
  "location",
  "projectCast",
  "projectCrew",
  "projectMember",
  "project",
  "castMember",
  "crewMember",
  "contact",
  "person",
  "client",
] as const;

export type ExampleModelKey = (typeof EXAMPLE_TEARDOWN_ORDER)[number];

/**
 * The categories a producer recognises, mapped to the models behind them.
 *
 * A removal screen that says "deletes 214 rows across 77 tables" is accurate
 * and useless. This is what the confirmation actually reads out. Every model in
 * {@link EXAMPLE_TEARDOWN_ORDER} is still deleted; grouping only affects how the
 * count is described.
 */
export const EXAMPLE_SUMMARY_GROUPS: ReadonlyArray<{
  label: string;
  models: readonly ExampleModelKey[];
}> = [
  { label: "Project", models: ["project"] },
  { label: "Client and contact", models: ["client", "contact", "clientUser"] },
  { label: "People", models: ["person", "personFollowUp"] },
  { label: "Crew and cast", models: ["crewMember", "castMember", "projectCrew", "projectCast", "booking", "influencerDeliverable"] },
  { label: "Locations", models: ["location", "projectLocation", "locationPhoto", "locationAgreement", "locationListing"] },
  { label: "Schedule and call sheets", models: ["scheduleDay", "callSheet", "shootDaySchedule", "scheduleBlock", "talentCallSheet"] },
  { label: "Shot lists and shots", models: ["shotList", "shot"] },
  { label: "Tasks", models: ["taskBoard", "task", "taskChecklistItem"] },
  { label: "Briefs and estimates", models: ["brief", "scopeSnapshot", "bidScenario", "estimate", "estimateLineItem"] },
  { label: "Creative documents", models: ["treatment", "script", "referenceItem", "cinematographyPlan"] },
  { label: "Deliverables", models: ["deliverable", "deliverableVersion", "reviewNote", "versionVariant", "rightsWindow", "expirationEvent", "deliveryReceipt"] },
  { label: "Budgets and money", models: ["budget", "projectBudget", "budgetLineItem", "clientInvoice", "changeOrder", "fundingStatus", "reimbursableExpense"] },
  { label: "Vendors and payables", models: ["vendor", "vendorQuote", "vendorCommitment", "purchaseOrder", "vendorInvoice", "crewInvoice"] },
  { label: "Paperwork", models: ["document", "documentTemplate", "permit", "cOIRecord", "hold", "insuranceRequest"] },
  { label: "Pipeline, gear, catalog and library", models: ["opportunity", "gearItem", "catalogItem", "companyDocument", "networkResource", "vendorCategory"] },
  { label: "Shoot day and wrap", models: ["dailyProductionReport", "hotCostEntry", "setIssue", "wrapPacket", "archiveRecord"] },
];

/**
 * One way a producer's own record can be tied to a seeded one.
 *
 * `count` reads NON-example rows pointing at example rows. A seeded row
 * pointing at another seeded row is the fixture referring to itself and is not
 * an attachment.
 */
interface AttachmentProbe {
  label: string;
  detail: string;
  count: () => Promise<number>;
}

const example = { startsWith: EXAMPLE_ID_PREFIX };
const notExample = { not: { startsWith: EXAMPLE_ID_PREFIX } };

function attachmentProbes(): AttachmentProbe[] {
  return [
    {
      label: "Projects using an example client",
      detail:
        "One of your own projects is billed to an example client. Point it at a real client first.",
      count: () =>
        prisma.project.count({ where: { clientId: example, id: notExample } }),
    },
    {
      label: "Projects using the example contact",
      detail:
        "One of your own projects names Maya Chen as its client contact. Choose a real contact first.",
      count: () =>
        prisma.project.count({ where: { contactId: example, id: notExample } }),
    },
    {
      label: "Crew bookings on your own projects",
      detail:
        "You have booked one of the example crew members on a project of your own. Remove that booking first.",
      count: () =>
        prisma.projectCrew.count({
          where: { crewMemberId: example, id: notExample },
        }),
    },
    {
      label: "Crew calls and day assignments",
      detail:
        "An example crew member appears on a call sheet or shooting day that is not part of the guided example.",
      count: async () => {
        const [calls, assignments] = await Promise.all([
          prisma.crewCall.count({
            where: { crewMemberId: example, id: notExample },
          }),
          prisma.scheduleCrewAssignment.count({
            where: { crewMemberId: example, id: notExample },
          }),
        ]);
        return calls + assignments;
      },
    },
    {
      label: "Cast bookings on your own projects",
      detail:
        "Sofia Reyes is cast on a project of your own. Remove that casting first.",
      count: () =>
        prisma.projectCast.count({
          where: { castMemberId: example, id: notExample },
        }),
    },
    {
      label: "Your bookings of example crew, cast, vendors or locations",
      detail:
        "A booking on a project of your own is for one of the example crew, cast, vendors or locations. Cancel or rebook it first.",
      // Booking cascades from the cast member, vendor and location, so
      // removing the example would delete this booking of yours without a word.
      count: () =>
        prisma.booking.count({
          where: {
            id: notExample,
            projectId: notExample,
            OR: [
              { crewMemberId: example },
              { castMemberId: example },
              { vendorId: example },
              { locationId: example },
            ],
          },
        }),
    },
    {
      label: "Your records on an example deal",
      detail:
        "A brief, estimate or activity of your own is linked to one of the example deals. Link it to a real deal first.",
      // These links are SetNull: removal would quietly unlink your record.
      count: async () => {
        const [briefs, estimates, activities] = await Promise.all([
          prisma.brief.count({ where: { opportunityId: example, id: notExample } }),
          prisma.estimate.count({ where: { opportunityId: example, id: notExample } }),
          prisma.activity.count({ where: { opportunityId: example, id: notExample } }),
        ]);
        return briefs + estimates + activities;
      },
    },
    {
      label: "Your projects using example gear",
      detail:
        "A piece of the example owned gear is on a project, hold or booking of your own. Swap in your own gear first.",
      count: async () => {
        const [equipment, holds, bookings] = await Promise.all([
          prisma.projectEquipment.count({ where: { gearItemId: example, id: notExample } }),
          prisma.hold.count({ where: { gearItemId: example, id: notExample } }),
          prisma.booking.count({ where: { gearItemId: example, id: notExample } }),
        ]);
        return equipment + holds + bookings;
      },
    },
    {
      label: "Your estimate lines from the example catalog",
      detail:
        "An estimate of your own has a line priced from one of the example catalog items. Reprice it from your own catalog first.",
      count: () =>
        prisma.estimateLineItem.count({ where: { catalogItemId: example, id: notExample } }),
    },
    {
      label: "Your vendors in an example category",
      detail:
        "A vendor of your own is filed under one of the example vendor categories. Move it to a category of your own first.",
      count: () =>
        prisma.vendor.count({ where: { categoryId: example, id: notExample } }),
    },
    {
      label: "Your projects at the example location",
      detail:
        "North Loop Workshop (Example) is attached to a project of your own. Detach it, or save the location under your own record.",
      count: () =>
        prisma.projectLocation.count({
          where: { locationId: example, id: notExample },
        }),
    },
    {
      label: "Holds on example crew or the example location",
      detail:
        "A hold you created points at an example crew member or the example location.",
      count: () =>
        prisma.hold.count({
          where: {
            id: notExample,
            OR: [{ crewMemberId: example }, { locationId: example }],
          },
        }),
    },
    {
      label: "Documents from the example template",
      detail:
        "You have sent or drafted a document from the Example Location Release template. Deleting the template would take that record with it.",
      count: () =>
        prisma.document.count({ where: { templateId: example, id: notExample } }),
    },
    {
      label: "Invoices to the example contact",
      detail:
        "A client invoice of your own is addressed to Maya Chen. Reassign it before removing the guided example.",
      count: () =>
        prisma.clientInvoice.count({
          where: { contactId: example, id: notExample },
        }),
    },
    {
      label: "Crew invoices from example crew",
      detail:
        "A crew invoice on your books belongs to one of the example crew members.",
      // Only your own invoices: the example jobs carry crew invoices of their
      // own for example crew, and those are deleted with everything else.
      count: () =>
        prisma.crewInvoice.count({
          where: { crewMemberId: example, id: notExample },
        }),
    },
    {
      label: "Your records with an example vendor",
      detail:
        "A booking, purchase order, quote, invoice or contact of your own names one of the example vendors. Point it at a real vendor first.",
      count: async () => {
        const [commitments, invoices, quotes, contacts] = await Promise.all([
          prisma.vendorCommitment.count({ where: { vendorId: example, id: notExample } }),
          prisma.vendorInvoice.count({ where: { vendorId: example, id: notExample } }),
          prisma.vendorQuote.count({ where: { vendorId: example, id: notExample } }),
          prisma.vendorContact.count({ where: { vendorId: example, id: notExample } }),
        ]);
        return commitments + invoices + quotes + contacts;
      },
    },
    {
      label: "Your estimates or quotes on an example brief",
      detail:
        "An estimate or vendor quote of your own was started from one of the example briefs. Detach it from the brief first.",
      count: async () => {
        const [estimates, quotes] = await Promise.all([
          prisma.estimate.count({ where: { briefId: example, id: notExample } }),
          prisma.vendorQuote.count({ where: { briefId: example, id: notExample } }),
        ]);
        return estimates + quotes;
      },
    },
    {
      label: "Roles you added to the example people",
      detail:
        "You saved a contact, crew, or cast record against one of the example people. That record is yours, so the person stays.",
      count: async () => {
        const [contacts, crew, cast] = await Promise.all([
          prisma.contact.count({ where: { personId: example, id: notExample } }),
          prisma.crewMember.count({
            where: { personId: example, id: notExample },
          }),
          prisma.castMember.count({
            where: { personId: example, id: notExample },
          }),
        ]);
        return contacts + crew + cast;
      },
    },
  ];
}

export interface ExampleRemovalGroup {
  label: string;
  count: number;
}

export interface ExampleRemovalBlocker {
  label: string;
  detail: string;
  count: number;
}

export interface ExampleRemovalPreview {
  /** False when this workspace holds no guided example (already removed, or never seeded). */
  present: boolean;
  /** The example project's name, when one is present. */
  projectName: string | null;
  /** Total rows the delete would remove, across every seeded table. */
  totalRecords: number;
  /** Number of tables those rows sit in. */
  tableCount: number;
  /** Human-readable breakdown, in the order it should be read out. */
  groups: ExampleRemovalGroup[];
  /** Your own records that depend on seeded ones. Non-empty means blocked. */
  blockers: ExampleRemovalBlocker[];
  /** True when the delete can run right now. */
  removable: boolean;
}

/** Count one model's example rows. */
async function countExampleRows(model: ExampleModelKey): Promise<number> {
  // The delegate name is a compile-time literal from EXAMPLE_TEARDOWN_ORDER,
  // but Prisma's client type cannot narrow an indexed delegate, so the shape is
  // asserted here rather than at 77 call sites.
  const delegate = (prisma as unknown as Record<
    ExampleModelKey,
    { count: (args: unknown) => Promise<number> }
  >)[model];
  return delegate.count({ where: { id: example } });
}

/**
 * What removal would do, without doing any of it.
 *
 * Safe to call on every render of the removal screen: reads only.
 */
export async function previewExampleRemoval(
  tenantId: string,
): Promise<ExampleRemovalPreview> {
  return withTenant({ tenantId }, async () => {
    const project = await prisma.project.findFirst({
      where: { id: example },
      select: { id: true, name: true },
      orderBy: { createdAt: "asc" },
    });

    const counts = new Map<ExampleModelKey, number>();
    await Promise.all(
      EXAMPLE_TEARDOWN_ORDER.map(async (model) => {
        counts.set(model, await countExampleRows(model));
      }),
    );

    const totalRecords = [...counts.values()].reduce((sum, n) => sum + n, 0);
    const tableCount = [...counts.values()].filter((n) => n > 0).length;

    if (totalRecords === 0) {
      return {
        present: false,
        projectName: null,
        totalRecords: 0,
        tableCount: 0,
        groups: [],
        blockers: [],
        removable: false,
      };
    }

    const grouped = EXAMPLE_SUMMARY_GROUPS.map((group) => ({
      label: group.label,
      count: group.models.reduce(
        (sum, model) => sum + (counts.get(model) ?? 0),
        0,
      ),
    })).filter((group) => group.count > 0);

    // "Everything else" keeps the readout honest: the groups above cover the
    // records a producer recognises, and this is the remainder, so the numbers
    // on screen add up to the number in the confirmation sentence.
    const groupedTotal = grouped.reduce((sum, group) => sum + group.count, 0);
    const groups =
      totalRecords > groupedTotal
        ? [
            ...grouped,
            {
              label: "Supporting records",
              count: totalRecords - groupedTotal,
            },
          ]
        : grouped;

    const blockers: ExampleRemovalBlocker[] = [];
    for (const probe of attachmentProbes()) {
      const count = await probe.count();
      if (count > 0) {
        blockers.push({ label: probe.label, detail: probe.detail, count });
      }
    }

    return {
      present: true,
      projectName: project?.name ?? null,
      totalRecords,
      tableCount,
      groups,
      blockers,
      removable: blockers.length === 0,
    };
  });
}

export class ExampleRemovalBlockedError extends Error {
  readonly blockers: ExampleRemovalBlocker[];
  constructor(blockers: ExampleRemovalBlocker[]) {
    super(
      "The guided example is still attached to records of your own, so nothing was deleted.",
    );
    this.name = "ExampleRemovalBlockedError";
    this.blockers = blockers;
  }
}

export interface ExampleRemovalResult {
  deletedRecords: number;
  deletedTables: number;
}

/**
 * Delete the guided example. All of it, or none of it.
 *
 * Re-checks the attachments INSIDE the transaction rather than trusting the
 * preview the screen was rendered from, so a booking made between the two calls
 * still stops the delete.
 */
export async function removeExampleProject(
  tenantId: string,
): Promise<ExampleRemovalResult> {
  const preview = await previewExampleRemoval(tenantId);
  if (!preview.present) return { deletedRecords: 0, deletedTables: 0 };
  if (!preview.removable) throw new ExampleRemovalBlockedError(preview.blockers);

  return withTenant({ tenantId, writable: true }, async () =>
    prisma.$transaction(async (tx) => {
      const scoped = tx as unknown as Record<
        ExampleModelKey,
        {
          deleteMany: (args: unknown) => Promise<{ count: number }>;
          updateMany: (args: unknown) => Promise<{ count: number }>;
        }
      >;

      // CinematographyPlan.activeVersionId is a bare String, not a foreign key,
      // so nothing enforces it. Cleared first anyway: a pointer left aimed at a
      // deleted version is the kind of debris a partial delete leaves behind,
      // and this function's whole promise is that it leaves none. On `tx`, not
      // on `prisma`, or it would run outside the rollback boundary.
      await scoped.cinematographyPlan.updateMany({
        where: { id: example },
        data: { activeVersionId: null },
      });
      // The one real foreign key that runs backwards against write order: a
      // working budget is written before the estimate it was accepted from,
      // then linked to it, and the link is Restrict. Cleared inside the same
      // transaction so the estimate can go first.
      await scoped.projectBudget.updateMany({
        where: { id: example },
        data: { acceptedEstimateId: null },
      });
      // Two more run backwards, both optional and Cascade: a hold placed with
      // an example vendor, and a certificate filed against an example
      // insurance request. Nothing would fail, but the parent's delete would
      // take the child with it uncounted, and the count shown after removal
      // would stop matching the preview. Unlinked first so each row is
      // counted by its own table.
      await scoped.hold.updateMany({
        where: { id: example, vendorId: { not: null } },
        data: { vendorId: null },
      });
      await scoped.cOIRecord.updateMany({
        where: { id: example, insuranceRequestId: { not: null } },
        data: { insuranceRequestId: null },
      });

      let deletedRecords = 0;
      let deletedTables = 0;
      for (const model of EXAMPLE_TEARDOWN_ORDER) {
        const { count } = await scoped[model].deleteMany({
          where: { id: example },
        });
        if (count > 0) {
          deletedRecords += count;
          deletedTables += 1;
        }
      }
      return { deletedRecords, deletedTables };
    }),
  );
}
