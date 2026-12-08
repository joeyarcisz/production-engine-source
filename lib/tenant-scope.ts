/**
 * The PURE arg transform at the heart of the Prisma scoping extension
 * (Layer B). Factored out of lib/prisma.ts so the isolation logic is
 * exhaustively unit-testable without a database
 * (tests/platform/tenant-scope.test.ts).
 *
 * Fail-closed posture:
 *  - Scoped model + no tenant context → throw.
 *  - Unregistered model → throw (registration is mandatory).
 *  - Unique-key ops (findUnique/update/delete/upsert) are AUTO-SCOPED: a
 *    bare unique where gets the context tenantId injected (extendedWhereUnique)
 *    so bare-id donor code is tenant-safe by construction; naming a FOREIGN
 *    tenantId throws.
 */
import { TenantContextError } from "./tenant-context";
import { ROOT_MODELS, SCOPED_MODELS, PLATFORM_MODELS } from "./model-registry";

export class TenantScopeError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "TenantScopeError";
  }
}

export interface ScopeContext {
  tenantId: string;
  /** null/undefined means full tenant access; an array is field-producer scope. */
  accessibleProjectIds?: string[] | null;
  /**
   * When explicitly false, every mutation on a scoped model throws
   * TenantScopeWriteError (402 semantics). Stamped from Tenant.status at the
   * auth seam; undefined = legacy wrapper-gated paths (no behavior change).
   */
  writable?: boolean;
}

/** Mutations blocked when the context says the tenant is not writable. */
const MUTATION_OPS = new Set([
  "create",
  "createMany",
  "createManyAndReturn",
  "update",
  "updateMany",
  "updateManyAndReturn",
  "upsert",
  "delete",
  "deleteMany",
]);

/** Client-level billing write gate (402). Name kept distinct from the seam's
 *  TenantNotWritableError to avoid an import cycle; API routes map either to
 *  the same 402 response. */
export class TenantScopeWriteError extends Error {
  readonly httpStatus = 402;
  constructor(model: string, operation: string) {
    super(
      `Write blocked: ${operation} on ${model}. This workspace is read-only ` +
        `(billing status). Reads still work; reactivate the plan to write.`
    );
    this.name = "TenantScopeWriteError";
  }
}

export interface ScopeParams {
  model: string;
  operation: string;
  args: Record<string, unknown>;
}

/** Writes whose data gets the tenantId stamped (caller values overridden). */
const STAMPED_OPS = new Set(["create", "createMany", "createManyAndReturn"]);

/** List/aggregate ops whose where clause gets AND-ed with { tenantId }. */
const FILTERED_OPS = new Set([
  "findMany",
  "findFirst",
  "findFirstOrThrow",
  "updateMany",
  "updateManyAndReturn",
  "deleteMany",
  "count",
  "aggregate",
  "groupBy",
]);

/** Unique-key ops that bypass where-injection, gated instead. */
const UNIQUE_GUARDED_OPS = new Set([
  "findUnique",
  "findUniqueOrThrow",
  "update",
  "delete",
  "upsert",
]);

/** Scoped models with their own projectId column. Kept explicit so adding a
 * project model without a scoping decision fails the parity audit visibly. */
const PROJECT_ID_MODELS = new Set([
  "Activity",
  "ActualizationEntry",
  "ActualizationSummary",
  "ApprovalChain",
  "ApprovalHold",
  "ArchiveRecord",
  "AssistantMessage",
  "AssistantRun",
  "BillingMilestoneDeliverable",
  "BillingReadinessSnapshot",
  "Board",
  "Booking",
  "Brief",
  "Budget",
  "BudgetScenario",
  "COIRecord",
  "CalendarEvent",
  "CallSheet",
  "ChangeOrder",
  "CinematographyPlan",
  "ClientAccessCode",
  "ClientInvoice",
  "ClientPortalConfig",
  "ClientProjectAccess",
  "ClientSession",
  "CollectionNote",
  "CommitmentLedgerEntry",
  "CrewAvailabilityRequest",
  "DailyProductionReport",
  "Deliverable",
  "Document",
  "EFCSnapshot",
  "Estimate",
  "ExternalLink",
  "ExtraApproval",
  "FundingStatus",
  "Hold",
  "HotCostEntry",
  "HotCostSnapshot",
  "InsuranceRequest",
  "LearningCapture",
  "LocationVisit",
  "LodgingBooking",
  "MediaDrive",
  "OpenIssue",
  "OverageRequest",
  "Packet",
  "PayrollPacket",
  "PayrollCloseout",
  "Permit",
  // Bank transactions coded to a project (lib/plaid-finance-db.ts).
  "PlaidTransactionReview",
  "PortalAsset",
  "PortalNotification",
  "PortalTask",
  "ProjectAccuracyIssue",
  "ProjectAuditRun",
  "ProjectAutomationDraft",
  "ProjectBlocker",
  "ProjectBudget",
  "ProjectCast",
  "ProjectCrew",
  "ProjectDecision",
  "ProjectDependencyChain",
  "ProjectEquipment",
  "ProjectFile",
  "ProjectLocation",
  "ProjectMember",
  "ProjectPhaseGateOverride",
  "ProjectReadinessSnapshot",
  "ProjectRisk",
  "PurchaseOrder",
  "ReferenceItem",
  "ReimbursableExpense",
  "RevenueLedgerEntry",
  "RightsWindow",
  "SafetyPlan",
  "ScheduleDay",
  "Script",
  "SetIssue",
  "ShootDaySchedule",
  "ShotList",
  "StartworkPacket",
  "TalentCallSheet",
  "TaskBoard",
  "Timecard",
  "TimecardSignoffLink",
  "CrewStartPacketLink",
  "TravelBooking",
  "Treatment",
  "VendorCommitment",
  "VendorQuote",
  "VersionVariant",
  "WeatherEvent",
  "WrapPacket",
]);

/** Donor models intentionally hidden from project-scoped field producers. */
const FIELD_PRODUCER_BLOCKED_MODELS = new Set([
  "Contact",
  "Opportunity",
  "EstimateLineItem",
  "BudgetLineItem",
  "IntakeStaging",
  "IntakeExtractionRun",
]);

function projectScopeFilter(
  model: string,
  accessibleProjectIds: string[] | null,
): Record<string, unknown> | null {
  if (accessibleProjectIds === null) return null;
  if (FIELD_PRODUCER_BLOCKED_MODELS.has(model)) return { id: { in: [] } };
  if (model === "Project") return { id: { in: accessibleProjectIds } };
  if (PROJECT_ID_MODELS.has(model)) {
    return { projectId: { in: accessibleProjectIds } };
  }
  return null;
}

function assertFieldProducerCreateAllowed(
  model: string,
  data: unknown,
  accessibleProjectIds: string[] | null,
): void {
  if (accessibleProjectIds === null) return;
  if (model === "Project" || FIELD_PRODUCER_BLOCKED_MODELS.has(model)) {
    throw new TenantScopeError(`Field producer cannot create ${model} records.`);
  }
  if (!PROJECT_ID_MODELS.has(model)) return;
  const rows = Array.isArray(data) ? data : [data];
  for (const row of rows) {
    const projectId = (row as Record<string, unknown> | null)?.projectId;
    if (typeof projectId !== "string" || !accessibleProjectIds.includes(projectId)) {
      throw new TenantScopeError(
        `Field producer cannot create ${model} outside an assigned project.`,
      );
    }
  }
}

function andProjectScope(
  where: unknown,
  filter: Record<string, unknown> | null,
): Record<string, unknown> {
  const record = (where ?? {}) as Record<string, unknown>;
  if (!filter) return record;
  const existingAnd = record.AND;
  const prior = Array.isArray(existingAnd)
    ? existingAnd
    : existingAnd
      ? [existingAnd]
      : [];
  return { ...record, AND: [...prior, filter] };
}

/** True when ANY tenantId key anywhere in the where names a foreign tenant. */
function whereNamesForeignTenant(where: unknown, tenantId: string): boolean {
  if (!where || typeof where !== "object") return false;
  for (const [key, value] of Object.entries(where as Record<string, unknown>)) {
    if (key === "tenantId" && typeof value === "string" && value !== tenantId) return true;
    if (value && typeof value === "object" && whereNamesForeignTenant(value, tenantId)) return true;
  }
  return false;
}

function whereCarriesTenant(where: unknown, tenantId: string): boolean {
  if (!where || typeof where !== "object") return false;
  for (const [key, value] of Object.entries(where as Record<string, unknown>)) {
    if (key === "tenantId" && value === tenantId) return true;
    if (value && typeof value === "object" && whereCarriesTenant(value, tenantId)) return true;
  }
  return false;
}

function stamp(data: unknown, tenantId: string): unknown {
  if (Array.isArray(data)) return data.map((d) => ({ ...(d as object), tenantId }));
  return { ...(data as object), tenantId };
}

function stripTenantId(data: unknown): unknown {
  if (!data || typeof data !== "object") return data;
  const rest = { ...(data as Record<string, unknown>) };
  delete rest.tenantId;
  return rest;
}

export function applyTenantScope(
  params: ScopeParams,
  ctx: ScopeContext | undefined
): Record<string, unknown> {
  const { model, operation, args } = params;

  // Platform + root models pass through untouched, no context required.
  if (PLATFORM_MODELS.has(model) || ROOT_MODELS.has(model)) return args;

  if (!SCOPED_MODELS.has(model)) {
    throw new TenantScopeError(
      `Model "${model}" is not registered in lib/model-registry.ts. ` +
        `Every model must be classified (SCOPED by default; PLATFORM needs a documented exemption).`
    );
  }

  if (ctx && ctx.writable === false && MUTATION_OPS.has(operation)) {
    throw new TenantScopeWriteError(model, operation);
  }

  if (!ctx) {
    throw new TenantContextError(
      `Query on scoped model "${model}" outside a tenant scope. ` +
        `Authenticated routes get one from withAppTenant; scripts use runWithTenant(); ` +
        `deliberate cross-tenant access uses prismaUnsafe (platform-admin only). ` +
        `If this fired despite runWithTenant: Prisma queries are LAZY, they execute ` +
        `on await, so await them INSIDE the scope (don't return an un-awaited query out of it).`
    );
  }
  const { tenantId } = ctx;
  const accessibleProjectIds = ctx.accessibleProjectIds ?? null;
  const projectFilter = projectScopeFilter(model, accessibleProjectIds);

  if (STAMPED_OPS.has(operation)) {
    assertFieldProducerCreateAllowed(model, args.data, accessibleProjectIds);
    return { ...args, data: stamp(args.data, tenantId) };
  }

  if (FILTERED_OPS.has(operation)) {
    return {
      ...args,
      where: { AND: [args.where ?? {}, { tenantId }, ...(projectFilter ? [projectFilter] : [])] },
    };
  }

  if (UNIQUE_GUARDED_OPS.has(operation)) {
    // AUTO-SCOPE (hardened 2026-07-10, clone module 1): a bare unique where
    // (e.g. { id }) gets the context tenantId INJECTED (Prisma
    // extendedWhereUnique: extra non-unique fields filter the unique hit),
    // so donor code's bare-id reads/writes are tenant-safe by construction
    // instead of 500ing. A where that names a DIFFERENT tenantId is still an
    // explicit cross-tenant attempt and throws.
    const where = (args.where ?? {}) as Record<string, unknown>;
    let scoped = args;
    if (!whereCarriesTenant(args.where, tenantId)) {
      if (whereNamesForeignTenant(args.where, tenantId)) {
        throw new TenantScopeError(
          `${model}.${operation} names a tenantId that is not the active scope ` +
            `"${tenantId}". Explicit cross-tenant unique ops are forbidden.`
        );
      }
      scoped = { ...args, where: { ...where, tenantId } };
    }
    if (projectFilter) {
      scoped = {
        ...scoped,
        where: andProjectScope(scoped.where, projectFilter),
      };
    }
    if (operation === "upsert") {
      assertFieldProducerCreateAllowed(model, scoped.create, accessibleProjectIds);
      return {
        ...scoped,
        create: stamp(scoped.create, tenantId),
        // The update side may never move a row across tenants.
        update: stripTenantId(scoped.update),
      };
    }
    if (operation === "update") {
      return { ...scoped, data: stripTenantId(scoped.data) };
    }
    return scoped;
  }

  throw new TenantScopeError(
    `Unsupported operation "${operation}" on scoped model "${model}": ` +
      `add it to lib/tenant-scope.ts with an explicit scoping strategy before use.`
  );
}
