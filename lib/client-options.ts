import type { EstimateStatus, RateType } from "@prisma/client";

import type {
  ApprovalOptionLine,
  ApprovalOptionScenario,
  ApprovalOptionsPageData,
} from "./approval-options";
import { getApprovalOptionsPageData } from "./approval-options";
import { generateViewToken, viewTokenDefaultExpiry } from "./estimate-portal";
import { isEstimateDateOnlyExpired } from "./estimate-shoot-window";
import { formatCents } from "./money";
import { PLATFORM_INTAKE_EMAIL } from "./platform/mail";
import { prisma } from "./prisma";
import { resolveEstimatePortalToken } from "./public-tokens";
import { OPEN_OFFER_STATUSES, optionsUrl, pickEntryViewToken } from "./scenario-options";
import { requireTenant, withTenant } from "./tenant-context";
import { getTenantTimeZone } from "./tenant-timezone";

const DEFAULT_COMPANY_NAME = "Production Engine";
const OPEN_STATUSES = new Set<EstimateStatus>(OPEN_OFFER_STATUSES);
const PERCENT_RATE_TYPES = new Set<RateType>([
  "PERCENT_OF_TOTAL",
  "PERCENT_OF_BTL",
  "PERCENT_OF_PAYROLL",
  "PERCENT_OF_LINE",
]);

export class ClientOptionsError extends Error {
  readonly code: "NOT_FOUND" | "NO_OPTIONS" | "NO_RECIPIENT";

  constructor(code: ClientOptionsError["code"], message: string) {
    super(message);
    this.name = "ClientOptionsError";
    this.code = code;
  }
}

export interface PreparedClientOptionsLink {
  briefId: string;
  briefTitle: string;
  entryToken: string;
  optionsUrl: string;
  count: number;
  deliveryState: "link_ready";
  recipient: { id: string; name: string; email: string } | null;
}

export interface ClientOptionScenario extends ApprovalOptionScenario {
  responseToken: string | null;
  estimateId?: string;
  status?: EstimateStatus;
  latestResponseAction?: "approve" | "revise" | "comment" | null;
  latestResponseMessage?: string | null;
}

export interface ClientOptionsPageData
  extends Omit<ApprovalOptionsPageData, "scenarios"> {
  kind: "canonical" | "legacy";
  projectId?: string | null;
  scenarios: ClientOptionScenario[];
}

/**
 * Mint/reuse the canonical view tokens for one brief's live option set.
 * This is link preparation only; delivery state is owned by the caller.
 */
export async function prepareClientOptionsLink(
  briefId: string,
  options: { requireEmailRecipient?: boolean } = {},
): Promise<PreparedClientOptionsLink> {
  const { tenantId } = requireTenant();
  const timeZone = await getTenantTimeZone();
  return prisma.$transaction(async (tx) => {
    const locked = await tx.$queryRaw<Array<{ id: string }>>`
      SELECT "id" FROM "Brief"
      WHERE "id" = ${briefId} AND "tenantId" = ${tenantId}
      FOR UPDATE
    `;
    if (locked[0]?.id !== briefId) {
      throw new ClientOptionsError("NOT_FOUND", "Brief not found");
    }
    const brief = await tx.brief.findFirst({
      where: { id: briefId },
      select: {
        id: true,
        title: true,
        contactId: true,
        contact: { select: { id: true, name: true, email: true } },
        bidScenarios: {
          orderBy: { label: "asc" },
          select: {
            label: true,
            estimate: {
              select: {
                id: true,
                status: true,
                viewToken: true,
                validUntil: true,
                contact: { select: { id: true, name: true, email: true } },
              },
            },
          },
        },
      },
    });
    if (!brief) {
      throw new ClientOptionsError("NOT_FOUND", "Brief not found");
    }

    const now = new Date();
    const liveScenarios = brief.bidScenarios.filter(
      (scenario) =>
        scenario.estimate &&
        (scenario.estimate.status === "DRAFT" || OPEN_STATUSES.has(scenario.estimate.status)) &&
        // A day, not an instant: a producer working the evening before a
        // "valid until" date was told they had no live scenarios to send.
        !isEstimateDateOnlyExpired(scenario.estimate.validUntil, { now, timeZone }),
    );
    if (liveScenarios.length === 0) {
      throw new ClientOptionsError(
        "NO_OPTIONS",
        "Generate at least one live scenario estimate first.",
      );
    }
    const liveEstimateIds = liveScenarios.map((scenario) => scenario.estimate!.id);
    const liveLabels = liveScenarios.map((scenario) => scenario.label);
    if (
      new Set(liveEstimateIds).size !== liveEstimateIds.length ||
      new Set(liveLabels).size !== liveLabels.length
    ) {
      throw new ClientOptionsError(
        "NO_OPTIONS",
        "This option set has duplicate scenario links and needs producer review.",
      );
    }

    const briefRecipient = brief.contact?.email
      ? { id: brief.contact.id, name: brief.contact.name, email: brief.contact.email }
      : null;
    const estimateRecipient = liveScenarios
      .map((scenario) => scenario.estimate?.contact)
      .find((contact): contact is { id: string; name: string; email: string } =>
        Boolean(contact?.email),
      );
    const recipient = briefRecipient ?? estimateRecipient ?? null;
    if (options.requireEmailRecipient && !recipient) {
      throw new ClientOptionsError(
        "NO_RECIPIENT",
        "Link a client contact with an email before sending.",
      );
    }

    const expiry = viewTokenDefaultExpiry();
    const tokenByLabel: Array<{ label: string; viewToken: string }> = [];
    for (const scenario of liveScenarios) {
      const estimate = scenario.estimate!;
      const viewToken = estimate.viewToken ?? generateViewToken();
      await tx.estimate.update({
        where: { id: estimate.id },
        data: {
          viewToken,
          viewTokenExpiresAt: expiry,
          ...(estimate.status === "DRAFT" ? { status: "SENT" as const } : {}),
        },
      });
      tokenByLabel.push({ label: scenario.label, viewToken });
    }

    const entryToken = pickEntryViewToken(tokenByLabel);
    if (!entryToken) {
      throw new ClientOptionsError("NO_OPTIONS", "Could not build the options link.");
    }

    return {
      briefId: brief.id,
      briefTitle: brief.title,
      entryToken,
      optionsUrl: optionsUrl(entryToken),
      count: liveScenarios.length,
      deliveryState: "link_ready",
      recipient,
    };
  });
}

function titleCaseToken(value: string): string {
  return value
    .toLowerCase()
    .split("_")
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
}

function scenarioLabel(label: string): string {
  if (label === "A") return "Lean path";
  if (label === "B") return "Recommended path";
  if (label === "C") return "Full path";
  return `Option ${label}`;
}

/**
 * `viewTokenExpiresAt` is an instant. `validUntil` is a date-only column and
 * is judged as a DAY in the workspace's zone, or the option set goes dark the
 * evening before the deadline the client was given.
 */
function isExpired(
  estimate: { viewTokenExpiresAt: Date | null; validUntil: Date | null },
  now: Date,
  timeZone: string,
) {
  return Boolean(
    (estimate.viewTokenExpiresAt && estimate.viewTokenExpiresAt <= now) ||
      isEstimateDateOnlyExpired(estimate.validUntil, { now, timeZone }),
  );
}

function displayLine(
  line: {
    name: string;
    category: string;
    department: string | null;
    rateType: RateType;
    quantity: number;
    days: number;
    unitRateCents: number;
    lineTotalCents: number;
    notes: string | null;
  },
  currency: string,
): ApprovalOptionLine {
  const isPercent = PERCENT_RATE_TYPES.has(line.rateType);
  const percent = isPercent
    ? `${Number.isInteger(line.unitRateCents / 100) ? (line.unitRateCents / 100).toFixed(0) : (line.unitRateCents / 100).toFixed(2)}%`
    : null;
  const displayUnitRateCents =
    line.rateType === "PER_MILE"
      ? Math.round(line.unitRateCents / 100)
      : line.unitRateCents;
  return {
    name: line.name,
    category: titleCaseToken(line.category),
    department: line.department ?? "",
    rateType: titleCaseToken(line.rateType),
    quantity: line.quantity,
    days: line.days,
    unitRate: isPercent ? "Calculated" : formatCents(displayUnitRateCents, { currency }),
    percent,
    total: formatCents(line.lineTotalCents, { currency }),
    totalCents: line.lineTotalCents,
    notes: line.notes,
    confidence: null,
    rateBasis: null,
  };
}

function unavailableCanonicalData(
  token: string,
  state: "not_found" | "expired" | "closed" = "not_found",
): ClientOptionsPageData {
  return {
    kind: "canonical",
    state,
    token,
    companyName: DEFAULT_COMPANY_NAME,
    replyToEmail: PLATFORM_INTAKE_EMAIL,
    scenarios: [],
  };
}

async function getCanonicalOptionsPageData(
  token: string,
  resolved: { tenantId: string; estimateId: string },
  now: Date,
): Promise<ClientOptionsPageData> {
  return withTenant({ tenantId: resolved.tenantId }, async () => {
    // A "valid until" day is judged in the workspace's zone, and this re-entry
    // stamps none. See lib/estimate-shoot-window.ts.
    const timeZone = await getTenantTimeZone();
    const entryEstimate = await prisma.estimate.findFirst({
      where: { id: resolved.estimateId, viewToken: token },
      select: {
        id: true,
        status: true,
        viewTokenExpiresAt: true,
        validUntil: true,
        bidScenarios: { select: { briefId: true } },
      },
    });
    if (!entryEstimate) return unavailableCanonicalData(token);
    if (entryEstimate.status === "EXPIRED") {
      return unavailableCanonicalData(token, "expired");
    }
    if (isExpired(entryEstimate, now, timeZone))
      return unavailableCanonicalData(token, "expired");
    if (
      entryEstimate.status === "DRAFT" ||
      entryEstimate.status === "ARCHIVED" ||
      entryEstimate.status === "APPROVED"
    ) {
      return unavailableCanonicalData(token, "closed");
    }
    const briefId = entryEstimate.bidScenarios[0]?.briefId;
    if (!briefId) return unavailableCanonicalData(token);

    const [brief, tenantConfig] = await Promise.all([
      prisma.brief.findFirst({
        where: { id: briefId },
        select: {
          id: true,
          title: true,
          projectId: true,
          updatedAt: true,
          bidScenarios: {
            orderBy: { label: "asc" },
            select: {
              label: true,
              title: true,
              description: true,
              estimate: {
                select: {
                  id: true,
                  status: true,
                  currency: true,
                  totalCents: true,
                  viewToken: true,
                  viewTokenExpiresAt: true,
                  validUntil: true,
                  createdAt: true,
                  updatedAt: true,
                  projectId: true,
                  shootStartDate: true,
                  shootEndDate: true,
                  clientMessage: true,
                  lineItems: { orderBy: { sortOrder: "asc" } },
                  snapshots: {
                    where: {
                      reason: {
                        in: [
                          "CLIENT_APPROVED",
                          "CLIENT_REVISION_REQUESTED",
                          "CLIENT_COMMENTED",
                        ],
                      },
                    },
                    orderBy: { version: "desc" },
                    take: 1,
                    select: { reason: true },
                  },
                },
              },
            },
          },
        },
      }),
      prisma.tenantConfig.findFirst({
        select: { companyName: true, replyToEmail: true },
      }),
    ]);
    if (!brief) return unavailableCanonicalData(token);

    const linkedScenarios = brief.bidScenarios.filter((scenario) => scenario.estimate);
    const linkedEstimateIds = linkedScenarios.map((scenario) => scenario.estimate!.id);
    const linkedLabels = linkedScenarios.map((scenario) => scenario.label);
    if (
      new Set(linkedEstimateIds).size !== linkedEstimateIds.length ||
      new Set(linkedLabels).size !== linkedLabels.length
    ) {
      return unavailableCanonicalData(token, "closed");
    }

    const acceptedScenarios = brief.bidScenarios.filter(
      (scenario) => scenario.estimate?.status === "ACCEPTED",
    );
    if (acceptedScenarios.length > 1) {
      return unavailableCanonicalData(token, "closed");
    }
    const accepted = acceptedScenarios[0];
    const state = accepted
      ? "approved"
      : brief.bidScenarios.some((scenario) =>
          scenario.estimate ? OPEN_STATUSES.has(scenario.estimate.status) : false,
        )
        ? "pending"
        : "closed";
    const visible = brief.bidScenarios.filter((scenario) => {
      const estimate = scenario.estimate;
      if (!estimate?.viewToken || isExpired(estimate, now, timeZone)) return false;
      if (accepted) return estimate.status === "ACCEPTED";
      return OPEN_STATUSES.has(estimate.status);
    });
    const representative = accepted?.estimate ?? visible[0]?.estimate;

    return {
      kind: "canonical",
      state,
      token,
      companyName: tenantConfig?.companyName ?? DEFAULT_COMPANY_NAME,
      replyToEmail: tenantConfig?.replyToEmail ?? PLATFORM_INTAKE_EMAIL,
      approvedScenarioKey: accepted?.label ?? null,
      projectId: accepted?.estimate?.projectId ?? brief.projectId,
      estimate: representative
        ? {
            id: representative.id,
            title: brief.title,
            status: representative.status,
            currency: representative.currency,
            createdAt: representative.createdAt,
            updatedAt: representative.updatedAt,
            shootStartDate: representative.shootStartDate,
            shootEndDate: representative.shootEndDate,
          }
        : undefined,
      scenarios: visible.map((scenario) => {
        const estimate = scenario.estimate!;
        const latestReason = estimate.snapshots[0]?.reason;
        const latestResponseAction =
          latestReason === "CLIENT_APPROVED"
            ? "approve"
            : latestReason === "CLIENT_REVISION_REQUESTED"
              ? "revise"
              : latestReason === "CLIENT_COMMENTED"
                ? "comment"
                : null;
        const subtotalCents = estimate.lineItems
          .filter((line) => !PERCENT_RATE_TYPES.has(line.rateType))
          .reduce((sum, line) => sum + line.lineTotalCents, 0);
        return {
          key: scenario.label,
          name: scenario.title,
          label: scenarioLabel(scenario.label),
          subtotal: formatCents(subtotalCents, { currency: estimate.currency }),
          total: formatCents(estimate.totalCents, { currency: estimate.currency }),
          totalCents: estimate.totalCents,
          assumptions: scenario.description ? [scenario.description] : [],
          warnings: [],
          lines: estimate.lineItems.map((line) => displayLine(line, estimate.currency)),
          responseToken: estimate.viewToken,
          estimateId: estimate.id,
          status: estimate.status,
          latestResponseAction,
          latestResponseMessage: estimate.clientMessage,
        };
      }),
    };
  });
}

/** Canonical viewToken first, legacy ApprovalToken only as compatibility. */
export async function getClientOptionsPageData(
  token: string,
  now = new Date(),
): Promise<ClientOptionsPageData> {
  const resolved = await resolveEstimatePortalToken(token);
  if (resolved?.matched === "viewToken") {
    return getCanonicalOptionsPageData(token, resolved, now);
  }

  const legacy = await getApprovalOptionsPageData(token, now);
  return {
    ...legacy,
    kind: "legacy",
    scenarios: legacy.scenarios.map((scenario) => ({
      ...scenario,
      responseToken: null,
    })),
  };
}
