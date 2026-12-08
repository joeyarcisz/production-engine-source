/**
 * The shape every example job's record set is written in.
 *
 * WHY THIS EXISTS
 * A new workspace is given four example jobs: Northstar (the guided
 * walkthrough, lib/example-project-seed.ts), Harbor & Pine and Ridgeline (first
 * written only as Calendar holds by lib/example-calendar-seed.ts), and
 * Mesquite & Main, a job already delivered, paid and closed. An example
 * is there to show what a finished job looks like, so every tab, sub-page and
 * Production Book section of each one has to have something in it. Writing
 * that by hand for four jobs meant four copies of a thousand upserts, so the
 * three newer jobs, and the parts Northstar was missing, are DATA in
 * lib/example-jobs/*.ts, and lib/example-job-seed.ts writes them all the same
 * way.
 *
 * A spec is a function of {@link ExampleJobContext} that returns rows keyed by
 * Prisma model. It never talks to the database. The writer supplies
 * `tenantId`, upserts each row on its `id`, and walks the models in
 * {@link EXAMPLE_JOB_MODEL_ORDER}, so a spec lists rows in any order it likes
 * and a child is still written after its parent.
 *
 * RULES A SPEC KEEPS
 * - Every `id` comes from `ctx.id(key)`, so it carries the `pe-example-` prefix
 *   that lib/example-project.ts classifies on (money exclusion, the Example
 *   tag, removal). Keys are prefixed per job: `ns-`, `hp-`, `rl-`, `mm-`.
 * - Scalar foreign keys only (`projectId: ctx.id("...")`), never nested
 *   `connect` or `create`, which also keeps the default update branch valid.
 * - Rows of one model are written concurrently, so a row never points at
 *   another row of the SAME model.
 * - A row written by an older model in the order (Document, Hold, COIRecord,
 *   ShootDaySchedule and the rest of lib/example-project-seed.ts's models)
 *   never points at a row of a model this file adds. Removal deletes in the
 *   reverse of first-write order, so the newer row would go first and the
 *   delete would be refused.
 */
import type { Prisma } from "@prisma/client";

/** A create payload as a spec writes it: the writer adds `tenantId`. */
type Row<T> = Omit<T, "tenantId"> & { id: string };

export type ExampleJobInputs = {
  // Workspace-level examples (lib/example-jobs/workspace.ts), not tied to one job.
  opportunity: Row<Prisma.OpportunityUncheckedCreateInput>;
  gearItem: Row<Prisma.GearItemUncheckedCreateInput>;
  catalogItem: Row<Prisma.CatalogItemUncheckedCreateInput>;
  companyDocument: Row<Prisma.CompanyDocumentUncheckedCreateInput>;
  networkResource: Row<Prisma.NetworkResourceUncheckedCreateInput>;
  vendorCategory: Row<Prisma.VendorCategoryUncheckedCreateInput>;
  locationListing: Row<Prisma.LocationListingUncheckedCreateInput>;
  person: Row<Prisma.PersonUncheckedCreateInput>;
  personFollowUp: Row<Prisma.PersonFollowUpUncheckedCreateInput>;
  crewMember: Row<Prisma.CrewMemberUncheckedCreateInput>;
  castMember: Row<Prisma.CastMemberUncheckedCreateInput>;
  contact: Row<Prisma.ContactUncheckedCreateInput>;
  vendor: Row<Prisma.VendorUncheckedCreateInput>;
  vendorContact: Row<Prisma.VendorContactUncheckedCreateInput>;
  project: Row<Prisma.ProjectUncheckedCreateInput>;
  projectMember: Row<Prisma.ProjectMemberUncheckedCreateInput>;
  projectCrew: Row<Prisma.ProjectCrewUncheckedCreateInput>;
  projectCast: Row<Prisma.ProjectCastUncheckedCreateInput>;
  influencerDeliverable: Row<Prisma.InfluencerDeliverableUncheckedCreateInput>;
  location: Row<Prisma.LocationUncheckedCreateInput>;
  locationPhoto: Row<Prisma.LocationPhotoUncheckedCreateInput>;
  locationAgreement: Row<Prisma.LocationAgreementUncheckedCreateInput>;
  projectLocation: Row<Prisma.ProjectLocationUncheckedCreateInput>;
  projectEquipment: Row<Prisma.ProjectEquipmentUncheckedCreateInput>;
  booking: Row<Prisma.BookingUncheckedCreateInput>;
  scheduleDay: Row<Prisma.ScheduleDayUncheckedCreateInput>;
  scheduleCrewAssignment: Row<Prisma.ScheduleCrewAssignmentUncheckedCreateInput>;
  scheduleEquipmentAssignment: Row<Prisma.ScheduleEquipmentAssignmentUncheckedCreateInput>;
  callSheet: Row<Prisma.CallSheetUncheckedCreateInput>;
  crewCall: Row<Prisma.CrewCallUncheckedCreateInput>;
  callSheetKeyContact: Row<Prisma.CallSheetKeyContactUncheckedCreateInput>;
  callSheetCastCall: Row<Prisma.CallSheetCastCallUncheckedCreateInput>;
  callSheetMeal: Row<Prisma.CallSheetMealUncheckedCreateInput>;
  callSheetVehicle: Row<Prisma.CallSheetVehicleUncheckedCreateInput>;
  callSheetNote: Row<Prisma.CallSheetNoteUncheckedCreateInput>;
  callSheetEmergencyContact: Row<Prisma.CallSheetEmergencyContactUncheckedCreateInput>;
  talentCallSheet: Row<Prisma.TalentCallSheetUncheckedCreateInput>;
  talentCall: Row<Prisma.TalentCallUncheckedCreateInput>;
  shotList: Row<Prisma.ShotListUncheckedCreateInput>;
  shot: Row<Prisma.ShotUncheckedCreateInput>;
  shotCastAssignment: Row<Prisma.ShotCastAssignmentUncheckedCreateInput>;
  shootDaySchedule: Row<Prisma.ShootDayScheduleUncheckedCreateInput>;
  scheduleBlock: Row<Prisma.ScheduleBlockUncheckedCreateInput>;
  taskBoard: Row<Prisma.TaskBoardUncheckedCreateInput>;
  task: Row<Prisma.TaskUncheckedCreateInput>;
  taskChecklistItem: Row<Prisma.TaskChecklistItemUncheckedCreateInput>;
  safetyPlan: Row<Prisma.SafetyPlanUncheckedCreateInput>;
  safetyRisk: Row<Prisma.SafetyRiskUncheckedCreateInput>;
  safetyEquipment: Row<Prisma.SafetyEquipmentUncheckedCreateInput>;
  safetyCertification: Row<Prisma.SafetyCertificationUncheckedCreateInput>;
  safetyFile: Row<Prisma.SafetyFileUncheckedCreateInput>;
  brief: Row<Prisma.BriefUncheckedCreateInput>;
  treatment: Row<Prisma.TreatmentUncheckedCreateInput>;
  treatmentSlide: Row<Prisma.TreatmentSlideUncheckedCreateInput>;
  script: Row<Prisma.ScriptUncheckedCreateInput>;
  referenceItem: Row<Prisma.ReferenceItemUncheckedCreateInput>;
  cinematographyPlan: Row<Prisma.CinematographyPlanUncheckedCreateInput>;
  cinematographyPlanVersion: Row<Prisma.CinematographyPlanVersionUncheckedCreateInput>;
  cinematographyPlanAction: Row<Prisma.CinematographyPlanActionUncheckedCreateInput>;
  cinematographyGearSuggestion: Row<Prisma.CinematographyGearSuggestionUncheckedCreateInput>;
  travelBooking: Row<Prisma.TravelBookingUncheckedCreateInput>;
  lodgingBooking: Row<Prisma.LodgingBookingUncheckedCreateInput>;
  mediaDrive: Row<Prisma.MediaDriveUncheckedCreateInput>;
  deliverable: Row<Prisma.DeliverableUncheckedCreateInput>;
  deliverableVersion: Row<Prisma.DeliverableVersionUncheckedCreateInput>;
  reviewNote: Row<Prisma.ReviewNoteUncheckedCreateInput>;
  versionVariant: Row<Prisma.VersionVariantUncheckedCreateInput>;
  qCPass: Row<Prisma.QCPassUncheckedCreateInput>;
  trafficPackage: Row<Prisma.TrafficPackageUncheckedCreateInput>;
  deliveryReceipt: Row<Prisma.DeliveryReceiptUncheckedCreateInput>;
  rightsWindow: Row<Prisma.RightsWindowUncheckedCreateInput>;
  expirationEvent: Row<Prisma.ExpirationEventUncheckedCreateInput>;
  projectFile: Row<Prisma.ProjectFileUncheckedCreateInput>;
  estimate: Row<Prisma.EstimateUncheckedCreateInput>;
  estimateLineItem: Row<Prisma.EstimateLineItemUncheckedCreateInput>;
  scopeSnapshot: Row<Prisma.ScopeSnapshotUncheckedCreateInput>;
  scopeAssumption: Row<Prisma.ScopeAssumptionUncheckedCreateInput>;
  scopeExclusion: Row<Prisma.ScopeExclusionUncheckedCreateInput>;
  scopeRisk: Row<Prisma.ScopeRiskUncheckedCreateInput>;
  deliverableMatrix: Row<Prisma.DeliverableMatrixUncheckedCreateInput>;
  bidScenario: Row<Prisma.BidScenarioUncheckedCreateInput>;
  budget: Row<Prisma.BudgetUncheckedCreateInput>;
  budgetLine: Row<Prisma.BudgetLineUncheckedCreateInput>;
  projectBudget: Row<Prisma.ProjectBudgetUncheckedCreateInput>;
  budgetLineItem: Row<Prisma.BudgetLineItemUncheckedCreateInput>;
  fundingStatus: Row<Prisma.FundingStatusUncheckedCreateInput>;
  fundingMilestone: Row<Prisma.FundingMilestoneUncheckedCreateInput>;
  changeOrder: Row<Prisma.ChangeOrderUncheckedCreateInput>;
  scopeChange: Row<Prisma.ScopeChangeUncheckedCreateInput>;
  costExposure: Row<Prisma.CostExposureUncheckedCreateInput>;
  overageRequest: Row<Prisma.OverageRequestUncheckedCreateInput>;
  clientInvoice: Row<Prisma.ClientInvoiceUncheckedCreateInput>;
  clientInvoiceLineItem: Row<Prisma.ClientInvoiceLineItemUncheckedCreateInput>;
  clientInvoicePayment: Row<Prisma.ClientInvoicePaymentUncheckedCreateInput>;
  reimbursableExpense: Row<Prisma.ReimbursableExpenseUncheckedCreateInput>;
  document: Row<Prisma.DocumentUncheckedCreateInput>;
  permit: Row<Prisma.PermitUncheckedCreateInput>;
  permitRequirement: Row<Prisma.PermitRequirementUncheckedCreateInput>;
  hold: Row<Prisma.HoldUncheckedCreateInput>;
  insuranceRequest: Row<Prisma.InsuranceRequestUncheckedCreateInput>;
  cOIRecord: Row<Prisma.COIRecordUncheckedCreateInput>;
  calendarEvent: Row<Prisma.CalendarEventUncheckedCreateInput>;
  vendorQuote: Row<Prisma.VendorQuoteUncheckedCreateInput>;
  vendorQuoteLineItem: Row<Prisma.VendorQuoteLineItemUncheckedCreateInput>;
  vendorCommitment: Row<Prisma.VendorCommitmentUncheckedCreateInput>;
  purchaseOrder: Row<Prisma.PurchaseOrderUncheckedCreateInput>;
  vendorInvoice: Row<Prisma.VendorInvoiceUncheckedCreateInput>;
  vendorPaymentStatus: Row<Prisma.VendorPaymentStatusUncheckedCreateInput>;
  crewInvoice: Row<Prisma.CrewInvoiceUncheckedCreateInput>;
  dailyProductionReport: Row<Prisma.DailyProductionReportUncheckedCreateInput>;
  dPRSetup: Row<Prisma.DPRSetupUncheckedCreateInput>;
  hotCostEntry: Row<Prisma.HotCostEntryUncheckedCreateInput>;
  setIssue: Row<Prisma.SetIssueUncheckedCreateInput>;
  weatherEvent: Row<Prisma.WeatherEventUncheckedCreateInput>;
  hotCostSnapshot: Row<Prisma.HotCostSnapshotUncheckedCreateInput>;
  commitmentLedgerEntry: Row<Prisma.CommitmentLedgerEntryUncheckedCreateInput>;
  revenueLedgerEntry: Row<Prisma.RevenueLedgerEntryUncheckedCreateInput>;
  actualizationEntry: Row<Prisma.ActualizationEntryUncheckedCreateInput>;
  projectAuditRun: Row<Prisma.ProjectAuditRunUncheckedCreateInput>;
  projectRisk: Row<Prisma.ProjectRiskUncheckedCreateInput>;
  projectBlocker: Row<Prisma.ProjectBlockerUncheckedCreateInput>;
  projectDecision: Row<Prisma.ProjectDecisionUncheckedCreateInput>;
  clientPortalConfig: Row<Prisma.ClientPortalConfigUncheckedCreateInput>;
  portalTask: Row<Prisma.PortalTaskUncheckedCreateInput>;
  portalAsset: Row<Prisma.PortalAssetUncheckedCreateInput>;
  clientAccessCode: Row<Prisma.ClientAccessCodeUncheckedCreateInput>;
  clientUser: Row<Prisma.ClientUserUncheckedCreateInput>;
  clientProjectAccess: Row<Prisma.ClientProjectAccessUncheckedCreateInput>;
  vendorCloseout: Row<Prisma.VendorCloseoutUncheckedCreateInput>;
  payrollCloseout: Row<Prisma.PayrollCloseoutUncheckedCreateInput>;
  wrapPacket: Row<Prisma.WrapPacketUncheckedCreateInput>;
  openIssue: Row<Prisma.OpenIssueUncheckedCreateInput>;
  collectionNote: Row<Prisma.CollectionNoteUncheckedCreateInput>;
  learningCapture: Row<Prisma.LearningCaptureUncheckedCreateInput>;
  archiveRecord: Row<Prisma.ArchiveRecordUncheckedCreateInput>;
};

export type ExampleJobModel = keyof ExampleJobInputs;

/**
 * The order the writer walks, parents before children.
 *
 * lib/example-project-removal.ts deletes in the reverse of FIRST-write order
 * across the Northstar seeder, the Calendar seeder and this list, and
 * tests/platform/example-labeling.test.ts derives that order from all three,
 * so a model added here has to be added to the teardown order too.
 */
/**
 * The workspace's own example rows: a pipeline, owned gear, a rate catalog, a
 * company library, a network directory and vendor categories. They belong to
 * no one job, so lib/example-jobs/workspace.ts writes them once, BEFORE the
 * jobs, and a job may point at them (a vendor's category, a piece of owned
 * gear on a project, the deal a brief came from).
 */
export const EXAMPLE_WORKSPACE_MODEL_ORDER = [
  "opportunity",
  "gearItem",
  "catalogItem",
  "companyDocument",
  "networkResource",
  "vendorCategory",
  "locationListing",
] as const satisfies readonly ExampleJobModel[];

export const EXAMPLE_JOB_MODEL_ORDER = [
  ...EXAMPLE_WORKSPACE_MODEL_ORDER,
  "person",
  "personFollowUp",
  "crewMember",
  "castMember",
  "contact",
  "vendor",
  "vendorContact",
  "project",
  "projectMember",
  "projectCrew",
  "projectCast",
  "influencerDeliverable",
  "location",
  "locationPhoto",
  "locationAgreement",
  "projectLocation",
  "projectEquipment",
  "booking",
  "scheduleDay",
  "scheduleCrewAssignment",
  "scheduleEquipmentAssignment",
  "callSheet",
  "crewCall",
  "callSheetKeyContact",
  "callSheetCastCall",
  "callSheetMeal",
  "callSheetVehicle",
  "callSheetNote",
  "callSheetEmergencyContact",
  "talentCallSheet",
  "talentCall",
  "shotList",
  "shot",
  "shotCastAssignment",
  "shootDaySchedule",
  "scheduleBlock",
  "taskBoard",
  "task",
  "taskChecklistItem",
  "safetyPlan",
  "safetyRisk",
  "safetyEquipment",
  "safetyCertification",
  "safetyFile",
  "brief",
  "treatment",
  "treatmentSlide",
  "script",
  "referenceItem",
  "cinematographyPlan",
  "cinematographyPlanVersion",
  "cinematographyPlanAction",
  "cinematographyGearSuggestion",
  "travelBooking",
  "lodgingBooking",
  "mediaDrive",
  "deliverable",
  "deliverableVersion",
  "reviewNote",
  "versionVariant",
  "qCPass",
  "trafficPackage",
  "deliveryReceipt",
  "rightsWindow",
  "expirationEvent",
  "projectFile",
  "estimate",
  "estimateLineItem",
  "scopeSnapshot",
  "scopeAssumption",
  "scopeExclusion",
  "scopeRisk",
  "deliverableMatrix",
  "bidScenario",
  "budget",
  "budgetLine",
  "projectBudget",
  "budgetLineItem",
  "fundingStatus",
  "fundingMilestone",
  "changeOrder",
  "scopeChange",
  "costExposure",
  "overageRequest",
  "clientInvoice",
  "clientInvoiceLineItem",
  "clientInvoicePayment",
  "reimbursableExpense",
  "document",
  "permit",
  "permitRequirement",
  "hold",
  "insuranceRequest",
  "cOIRecord",
  "calendarEvent",
  "vendorQuote",
  "vendorQuoteLineItem",
  "vendorCommitment",
  "purchaseOrder",
  "vendorInvoice",
  "vendorPaymentStatus",
  "crewInvoice",
  "dailyProductionReport",
  "dPRSetup",
  "hotCostEntry",
  "setIssue",
  "weatherEvent",
  "hotCostSnapshot",
  "commitmentLedgerEntry",
  "revenueLedgerEntry",
  "actualizationEntry",
  "projectAuditRun",
  "projectRisk",
  "projectBlocker",
  "projectDecision",
  "clientPortalConfig",
  "portalTask",
  "portalAsset",
  "clientAccessCode",
  "clientUser",
  "clientProjectAccess",
  "vendorCloseout",
  "payrollCloseout",
  "wrapPacket",
  "openIssue",
  "collectionNote",
  "learningCapture",
  "archiveRecord",
] as const satisfies readonly ExampleJobModel[];

/**
 * Models no spec writes, because each row is a verdict over the job's other
 * records (the actuals rollup and the billing readiness check).
 * lib/example-job-seed.ts computes them after every job row is in, so they
 * are the last models written and the first removal deletes.
 */
export const EXAMPLE_JOB_DERIVED_MODELS = ["actualizationSummary", "billingReadinessSnapshot"] as const;

/** Fails to compile when a model has an input type but no place in the order. */
type Unordered = Exclude<ExampleJobModel, (typeof EXAMPLE_JOB_MODEL_ORDER)[number]>;
export const EXAMPLE_JOB_ORDER_IS_COMPLETE: [Unordered] extends [never] ? true : Unordered = true;

export type ExampleJobRow<M extends ExampleJobModel> = {
  create: ExampleJobInputs[M];
  /**
   * What a reseed re-asserts on a row that already exists. Omitted, it is
   * every field in `create`: an example is ours, not the producer's, so a
   * reseed puts it back the way it ships, and a date-relative job is re-dated
   * to the week the reseed runs in.
   */
  update?: Partial<ExampleJobInputs[M]>;
};

export type ExampleJobRows = {
  [M in ExampleJobModel]?: Array<ExampleJobRow<M>>;
};

export const DEFAULT_TEMPLATE_SLUGS = [
  "nda",
  "independent-contractor-agreement",
  "crew-deal-memo",
  "crew-invoice",
  "client-invoice",
  "talent-release",
  "location-release",
] as const;

export type DefaultTemplateSlug = (typeof DEFAULT_TEMPLATE_SLUGS)[number];

export type ExampleJobContext = {
  /** Deterministic, tenant-namespaced example id for a key. */
  id: (key: string) => string;
  /** The workspace's first active member (an AuthUser id), for audit stamps. */
  userId: string;
  /**
   * When the seed runs. For a surface that reads a rolling window ("delivered
   * in the last 7 days", "ends in the next 30"), which a date fixed to the
   * week's Monday would fall out of on a Sunday.
   */
  now: Date;
  /** Monday 00:00 UTC of the week the seed runs in, the Calendar ladder's anchor. */
  weekStart: Date;
  /** Noon UTC, `offset` days after weekStart. Negative is the past. */
  day: (offset: number) => Date;
  /** `offset` days after weekStart at wall-clock UTC `hhmm` ("07:30"). */
  at: (offset: number, hhmm: string) => Date;
  /**
   * This workspace's built-in document templates (lib/document-templates.ts),
   * by slug. They are the workspace's own, not example rows, so a job's
   * crew invoice or deal memo is written against the same template a producer
   * would use, and removing the example leaves the templates in place.
   */
  templateIds: Readonly<Record<DefaultTemplateSlug, string>>;
  /** The clients each example project is billed to, as they exist in this workspace. */
  clientIds: { northstar: string; harborPine: string; ridgeline: string; mesquiteMain: string };
  /**
   * When each example project was first created in this workspace. A brief's
   * `createdAt`/`updatedAt` are pinned to it: the Production Book flags an
   * originating brief touched more than a minute after its project was
   * promoted (briefChangedSincePromotion), and a reseed or a job seeded into
   * an older workspace would otherwise wear that flag forever.
   */
  projectCreatedAt: { northstar: Date; harborPine: Date; ridgeline: Date; mesquiteMain: Date };
  /**
   * A fresh client portal access code, from the generator real codes use.
   * ClientAccessCode.code is unique across EVERY workspace, so a literal
   * would seed the first tenant and fail every signup after it. The writer
   * never rewrites a code on reseed (see NEVER_REWRITTEN in
   * lib/example-job-seed.ts), so a code a producer has tried keeps working.
   */
  accessCode: () => string;
  /**
   * A fresh public link token, from the generators real links use: a client
   * estimate link (`viewToken`) and a share link (`shareToken`, for a brief
   * or a team estimate review). Each column is unique across every
   * workspace, so they follow the same rule as `accessCode`: never a
   * literal, and never rewritten on reseed.
   */
  viewToken: () => string;
  shareToken: () => string;
  /**
   * The workspace's own Internal task board (lib/internal-board.ts). The
   * Tasks page takes the first board with no project as THE internal board,
   * so an example board would capture the producer's real tasks and take
   * them along on removal. Example internal tasks go on the real board
   * instead; removal deletes only the tasks.
   */
  internalBoardId: string;
};

export type ExampleJobSpec = (ctx: ExampleJobContext) => ExampleJobRows;
