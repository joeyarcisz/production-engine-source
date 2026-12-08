import type { ApprovalTokenStatus, EstimateStatus } from "@prisma/client";
import { formatCents } from "./money";
import { PLATFORM_INTAKE_EMAIL } from "./platform/mail";
import { prisma } from "./prisma";
import { resolveApprovalToken } from "./public-tokens";
import { withTenant } from "./tenant-context";
import type { NormalizedLineItem } from "./line-item";

export type ApprovalPageState = "not_found" | "pending" | "approved" | "expired" | "closed";

export interface ApprovalOptionLine {
  name: string;
  category: string;
  department: string;
  rateType: string;
  quantity: number;
  days: number;
  unitRate: string;
  percent: string | null;
  total: string;
  totalCents: number;
  notes: string | null;
  confidence: string | null;
  rateBasis: string | null;
}

export interface ApprovalOptionScenario {
  key: string;
  name: string;
  label: string;
  subtotal: string;
  total: string;
  totalCents: number;
  assumptions: string[];
  warnings: string[];
  lines: ApprovalOptionLine[];
}

export interface ApprovalOptionsPageData {
  state: ApprovalPageState;
  token: string;
  companyName: string;
  replyToEmail: string;
  approvalStatus?: ApprovalTokenStatus;
  approvedAt?: Date | null;
  approvedScenarioKey?: string | null;
  expiresAt?: Date | null;
  estimate?: {
    id: string;
    title: string;
    status: EstimateStatus;
    currency: string;
    createdAt: Date;
    updatedAt: Date;
    // Date-only columns. Render through lib/estimate-shoot-window.ts, which
    // resolves them in UTC; a tenant-zone conversion misdates them by a day.
    shootStartDate?: Date | null;
    shootEndDate?: Date | null;
  };
  scenarios: ApprovalOptionScenario[];
}

const DEFAULT_REPLY_TO = PLATFORM_INTAKE_EMAIL;

function asStringList(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is string => typeof item === "string" && item.trim() !== "");
}

function getNormalizedLines(value: unknown): NormalizedLineItem[] {
  if (!value || typeof value !== "object") return [];
  const normalized = (value as { normalized?: unknown }).normalized;
  if (!Array.isArray(normalized)) return [];
  return normalized as NormalizedLineItem[];
}

function titleCaseToken(token: string): string {
  return token
    .toLowerCase()
    .split("_")
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
}

function scenarioLabel(key: string, name: string, index: number): string {
  const text = `${key} ${name}`.toLowerCase();
  if (text.includes("recommend") || text.includes("base")) return "Recommended path";
  if (text.includes("lean") || text.includes("low")) return "Lean path";
  if (text.includes("high") || text.includes("full")) return "Full path";
  return index === 0 ? "Option A" : index === 1 ? "Option B" : `Option ${index + 1}`;
}

function formatPercent(bps: number | null): string | null {
  if (bps == null) return null;
  const percent = bps / 100;
  return `${Number.isInteger(percent) ? percent.toFixed(0) : percent.toFixed(2)}%`;
}

function toDisplayLine(line: NormalizedLineItem, currency: string): ApprovalOptionLine {
  return {
    name: line.name,
    category: titleCaseToken(line.category),
    department: line.department,
    rateType: titleCaseToken(line.rateType),
    quantity: line.quantity,
    days: line.days,
    unitRate:
      line.percentBps == null ? formatCents(line.unitRateCents, { currency }) : "Calculated",
    percent: formatPercent(line.percentBps),
    total: formatCents(line.lineTotalCents, { currency }),
    totalCents: line.lineTotalCents,
    notes: line.notes,
    confidence: line.confidence ?? null,
    rateBasis: line.rateBasis ?? null,
  };
}

function toState(
  status: ApprovalTokenStatus,
  expiresAt: Date | null,
  now: Date
): ApprovalPageState {
  if (status === "APPROVED") return "approved";
  if (status === "PENDING" && expiresAt && expiresAt < now) return "expired";
  if (status === "PENDING") return "pending";
  if (status === "EXPIRED") return "expired";
  return "closed";
}

export async function getApprovalOptionsPageData(
  token: string,
  now = new Date()
): Promise<ApprovalOptionsPageData> {
  const resolved = await resolveApprovalToken(token);
  if (!resolved) {
    return {
      state: "not_found",
      token,
      companyName: "Production Engine",
      replyToEmail: DEFAULT_REPLY_TO,
      scenarios: [],
    };
  }

  return await withTenant({ tenantId: resolved.tenantId }, async () => {
    const approvalToken = await prisma.approvalToken.findFirst({
      where: { id: resolved.approvalTokenId },
    });
    const estimate = await prisma.estimate.findFirst({
      where: { id: resolved.estimateId },
      include: { scenarios: { orderBy: { key: "asc" } } },
    });
    const tenantConfig = await prisma.tenantConfig.findFirst();

    const companyName = tenantConfig?.companyName ?? "Production Engine";
    const replyToEmail = tenantConfig?.replyToEmail ?? DEFAULT_REPLY_TO;

    if (!approvalToken || !estimate) {
      return {
        state: "not_found",
        token,
        companyName,
        replyToEmail,
        scenarios: [],
      };
    }

    const currency = estimate.currency || "USD";
    const scenarios = estimate.scenarios.map((scenario, index) => {
      const lines = getNormalizedLines(scenario.lineItems).map((line) =>
        toDisplayLine(line, currency)
      );
      return {
        key: scenario.key,
        name: scenario.name,
        label: scenarioLabel(scenario.key, scenario.name, index),
        subtotal: formatCents(scenario.subtotalCents, { currency }),
        total: formatCents(scenario.totalCents, { currency }),
        totalCents: scenario.totalCents,
        assumptions: asStringList(scenario.assumptions),
        warnings: asStringList(scenario.warnings),
        lines,
      };
    });

    return {
      state: toState(approvalToken.status, approvalToken.expiresAt, now),
      token,
      companyName,
      replyToEmail,
      approvalStatus: approvalToken.status,
      approvedAt: approvalToken.approvedAt,
      approvedScenarioKey: approvalToken.approvedScenarioKey,
      expiresAt: approvalToken.expiresAt,
      estimate: {
        id: estimate.id,
        title: estimate.title,
        status: estimate.status,
        currency,
        createdAt: estimate.createdAt,
        updatedAt: estimate.updatedAt,
        shootStartDate: estimate.shootStartDate,
        shootEndDate: estimate.shootEndDate,
      },
      scenarios,
    };
  });
}
