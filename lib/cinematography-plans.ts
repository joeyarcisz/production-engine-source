import { randomBytes } from "crypto";
import type { Prisma } from "@prisma/client";
import { z } from "zod";
import { runStructuredModelCall } from "@/lib/ai/model-call";
import { logError } from "@/lib/logger";
import { prisma } from "@/lib/prisma";

const MODEL = "anthropic/claude-sonnet-4.6";
const MAX_SECTION_CHARS = 7000;
const GEAR_METADATA_PREFIX = "pe-cinematography-gear:";

export const CINEMATOGRAPHY_SHARE_TTL_DAYS = 30;

export const CINEMATOGRAPHY_PLAN_INCLUDE = {
  versions: { orderBy: { version: "desc" as const } },
  actions: { orderBy: { createdAt: "desc" as const } },
  gearSuggestions: { orderBy: { createdAt: "desc" as const } },
  notes: { orderBy: { createdAt: "desc" as const } },
} as const;

type PlanWithRelations = Prisma.CinematographyPlanGetPayload<{
  include: typeof CINEMATOGRAPHY_PLAN_INCLUDE;
}>;

type JsonRecord = Record<string, unknown>;

export type CinematographyPlanStatus = "draft" | "revised" | "approved";
export type CinematographyPlanAudience = "internal" | "client_safe";

export interface CinematographyPlanVersionContent extends JsonRecord {
  title?: string;
  look?: string;
  cameraAndLensing?: string;
  lighting?: string;
  rawOutput?: string;
  sourceMessageId?: string | null;
  createdById?: string | null;
  status?: CinematographyPlanStatus;
  audience?: CinematographyPlanAudience;
  needsDpConfirmation?: boolean;
  includedInProductionBook?: boolean;
}

export interface CinematographyGearMetadata extends JsonRecord {
  category: string | null;
  quantity: number;
  dailyRate: number | null;
  notes: string | null;
  projectEquipmentId: string | null;
  taskId: string | null;
}

const extractedActionSchema = z.object({
  category: z
    .enum(["gear", "lighting", "schedule", "crew", "dp_gaffer", "other"])
    .default("other"),
  title: z.string().min(2).max(140),
  detail: z.string().min(2).max(1200),
  targetRole: z.string().max(80).optional().nullable(),
  sourceText: z.string().max(1000).optional().nullable(),
});

const extractedGearSchema = z.object({
  itemName: z.string().min(2).max(140),
  category: z.string().max(80).optional().nullable(),
  quantity: z.number().int().min(1).max(99).default(1),
  dailyRate: z.number().min(0).optional().nullable(),
  notes: z.string().max(1200).optional().nullable(),
});

const extractionSchema = z.object({
  title: z.string().min(2).max(120).default("Cinematography Plan"),
  look: z.string().max(MAX_SECTION_CHARS).default(""),
  cameraAndLensing: z.string().max(MAX_SECTION_CHARS).default(""),
  lighting: z.string().max(MAX_SECTION_CHARS).default(""),
  actions: z.array(extractedActionSchema).max(18).default([]),
  gearSuggestions: z.array(extractedGearSchema).max(18).default([]),
});

export type CinematographyExtraction = z.infer<typeof extractionSchema>;

function jsonRecord(value: unknown): JsonRecord {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as JsonRecord)
    : {};
}

function stringField(record: JsonRecord, key: string, fallback = ""): string {
  return typeof record[key] === "string" ? record[key] : fallback;
}

function nullableStringField(record: JsonRecord, key: string): string | null {
  return typeof record[key] === "string" ? record[key] : null;
}

function planStatus(plan: PlanWithRelations, content: JsonRecord): CinematographyPlanStatus {
  if (content.status === "draft" || content.status === "revised" || content.status === "approved") {
    return content.status;
  }
  return plan.status === "DRAFT" ? "draft" : "revised";
}

export function currentPlanVersion<T extends { versions?: Array<{ version: number }> }>(
  plan: T,
): number {
  return plan.versions?.[0]?.version ?? 1;
}

export function serializeCinematographyPlan(plan: PlanWithRelations) {
  const latestContent = jsonRecord(plan.versions[0]?.content);
  return {
    ...plan,
    status: planStatus(plan, latestContent),
    audience:
      latestContent.audience === "client_safe" ? "client_safe" : "internal",
    needsDpConfirmation: latestContent.needsDpConfirmation === true,
    includedInProductionBook: latestContent.includedInProductionBook !== false,
    currentVersion: plan.versions[0]?.version ?? 0,
    versions: plan.versions.map((version) => {
      const content = jsonRecord(version.content);
      return {
        id: version.id,
        version: version.version,
        title: stringField(content, "title", `${plan.title} v${version.version}`),
        look: stringField(content, "look"),
        cameraAndLensing: stringField(content, "cameraAndLensing"),
        lighting: stringField(content, "lighting"),
        rawOutput: stringField(content, "rawOutput"),
        createdAt: version.createdAt,
      };
    }),
    actions: plan.actions.map((action) => {
      const payload = jsonRecord(action.payload);
      return {
        id: action.id,
        category: action.actionType,
        title: stringField(payload, "title", action.actionType),
        detail: stringField(payload, "detail"),
        targetRole: nullableStringField(payload, "targetRole"),
        status: action.status,
      };
    }),
    gearSuggestions: plan.gearSuggestions.map((suggestion) => {
      const metadata = decodeGearMetadata(suggestion.rationale);
      return {
        id: suggestion.id,
        itemName: suggestion.name,
        category: metadata.category,
        quantity: metadata.quantity,
        notes: metadata.notes,
        status: suggestion.status,
      };
    }),
    notes: plan.notes.map((note) => ({
      id: note.id,
      body: note.body,
      createdAt: note.createdAt,
    })),
  };
}

export function generateCinematographyShareToken(): string {
  return randomBytes(32).toString("hex");
}

function truncate(value: string, max = MAX_SECTION_CHARS): string {
  const text = value.trim();
  return text.length > max ? `${text.slice(0, max - 12).trim()}\n[truncated]` : text;
}

function splitMarkdownSections(rawOutput: string) {
  const lines = rawOutput.split(/\r?\n/);
  const sections: Array<{ title: string; body: string }> = [];
  let currentTitle = "Plan";
  let current: string[] = [];

  const flush = () => {
    const body = current.join("\n").trim();
    if (body) sections.push({ title: currentTitle, body });
    current = [];
  };

  for (const line of lines) {
    const trimmed = line.trim();
    const markdownHeading = trimmed.match(/^#{1,4}\s+(.+)$/);
    const boldHeading = trimmed.match(/^\*\*([^*]{3,80})\*\*:?\s*$/);
    const plainHeading =
      /^[A-Z][A-Za-z0-9 &/+\-()]{3,80}:$/.test(trimmed) &&
      !trimmed.includes("|");

    if (markdownHeading || boldHeading || plainHeading) {
      flush();
      currentTitle =
        markdownHeading?.[1]?.trim() ??
        boldHeading?.[1]?.trim() ??
        trimmed.replace(/:$/, "");
      continue;
    }

    if (trimmed === "---") {
      flush();
      currentTitle = "Plan";
      continue;
    }

    current.push(line);
  }
  flush();
  return sections.length > 0 ? sections : [{ title: "Plan", body: rawOutput }];
}

export function heuristicPlanExtraction(rawOutput: string): CinematographyExtraction {
  const sections = splitMarkdownSections(rawOutput);
  const buckets = {
    look: [] as string[],
    cameraAndLensing: [] as string[],
    lighting: [] as string[],
  };

  for (const section of sections) {
    const title = section.title.toLowerCase();
    const combined = `${section.title}\n${section.body}`;
    if (/\b(light|lighting|grip|gaffer|power|dimmer|generator|practical|ambient)\b/.test(title)) {
      buckets.lighting.push(combined);
    } else if (/\b(camera|lens|lensing|movement|shot|sensor|frame|fps|gimbal|dolly|drone)\b/.test(title)) {
      buckets.cameraAndLensing.push(combined);
    } else {
      buckets.look.push(combined);
    }
  }

  if (buckets.look.length === 0) buckets.look.push(rawOutput);

  return {
    title: "Cinematography Plan",
    look: truncate(buckets.look.join("\n\n")),
    cameraAndLensing: truncate(buckets.cameraAndLensing.join("\n\n")),
    lighting: truncate(buckets.lighting.join("\n\n")),
    actions: [],
    gearSuggestions: [],
  };
}

export async function extractCinematographyPlan(
  rawOutput: string,
): Promise<CinematographyExtraction> {
  const fallback = heuristicPlanExtraction(rawOutput);
  try {
    const { data } = await runStructuredModelCall({
      name: "cinematography-plan-extraction",
      schema: extractionSchema,
      model: MODEL,
      maxRepairAttempts: 1,
      system: [
        "Extract a working cinematography project artifact from the assistant response.",
        "Do not summarize away substance. Redistribute the raw plan into look, camera and lensing, and lighting.",
        "Extract operational actions without framing them as replacements for the DP or gaffer.",
        "Gear suggestions must be concrete equipment line items.",
      ].join("\n"),
      prompt: rawOutput,
    });
    return {
      ...data,
      look: truncate(data.look || fallback.look),
      cameraAndLensing: truncate(data.cameraAndLensing || fallback.cameraAndLensing),
      lighting: truncate(data.lighting || fallback.lighting),
    };
  } catch (error) {
    logError({ route: "cinematography-plans.extract" }, error);
    return fallback;
  }
}

function versionContent(input: {
  title: string;
  rawOutput: string;
  extraction: CinematographyExtraction;
  sourceMessageId?: string | null;
  createdById?: string | null;
  status: CinematographyPlanStatus;
  prior?: JsonRecord;
}): CinematographyPlanVersionContent {
  return {
    ...(input.prior ?? {}),
    title: input.title,
    look: input.extraction.look,
    cameraAndLensing: input.extraction.cameraAndLensing,
    lighting: input.extraction.lighting,
    rawOutput: input.rawOutput,
    sourceMessageId: input.sourceMessageId ?? null,
    createdById: input.createdById ?? null,
    status: input.status,
    audience: input.prior?.audience === "client_safe" ? "client_safe" : "internal",
    needsDpConfirmation: input.prior?.needsDpConfirmation === true,
    includedInProductionBook: input.prior?.includedInProductionBook !== false,
  };
}

export async function saveCinematographyPlanVersion({
  tenantId,
  projectId,
  rawOutput,
  sourceMessageId,
  createdById,
  extraction,
}: {
  tenantId: string;
  projectId: string;
  rawOutput: string;
  sourceMessageId?: string | null;
  createdById?: string | null;
  extraction?: CinematographyExtraction;
}) {
  const parsed = extraction ?? heuristicPlanExtraction(rawOutput);
  const latest = await prisma.cinematographyPlan.findFirst({
    where: { tenantId, projectId },
    orderBy: { updatedAt: "desc" },
    include: { versions: { orderBy: { version: "desc" }, take: 1 } },
  });

  if (!latest) {
    const plan = await prisma.cinematographyPlan.create({
      data: {
        tenantId,
        projectId,
        title: parsed.title || "Cinematography Plan",
        status: "DRAFT",
      },
    });
    const version = await prisma.cinematographyPlanVersion.create({
      data: {
        tenantId,
        planId: plan.id,
        version: 1,
        content: versionContent({
          title: "Cinematography Plan v1",
          rawOutput,
          extraction: parsed,
          sourceMessageId,
          createdById,
          status: "draft",
        }) as Prisma.InputJsonValue,
      },
    });
    await prisma.cinematographyPlan.update({
      where: { id: plan.id },
      data: { activeVersionId: version.id },
    });
    return loadSerializedPlan(tenantId, projectId, plan.id);
  }

  const current = latest.versions[0];
  const nextVersion = (current?.version ?? 0) + 1;
  const version = await prisma.cinematographyPlanVersion.create({
    data: {
      tenantId,
      planId: latest.id,
      version: nextVersion,
      content: versionContent({
        title: `Cinematography Plan v${nextVersion}`,
        rawOutput,
        extraction: parsed,
        sourceMessageId,
        createdById,
        status: "revised",
        prior: jsonRecord(current?.content),
      }) as Prisma.InputJsonValue,
    },
  });
  await prisma.cinematographyPlan.update({
    where: { id: latest.id },
    data: {
      title: parsed.title || latest.title,
      status: "ACTIVE",
      activeVersionId: version.id,
    },
  });
  return loadSerializedPlan(tenantId, projectId, latest.id);
}

export async function loadSerializedPlan(
  tenantId: string,
  projectId: string,
  planId: string,
) {
  const plan = await prisma.cinematographyPlan.findFirstOrThrow({
    where: { id: planId, tenantId, projectId },
    include: CINEMATOGRAPHY_PLAN_INCLUDE,
  });
  return serializeCinematographyPlan(plan);
}

export async function createPlanVersion(
  tenantId: string,
  planId: string,
  content: unknown,
) {
  return prisma.$transaction(async (tx) => {
    const plan = await tx.cinematographyPlan.findFirst({
      where: { id: planId, tenantId },
      select: { id: true },
    });
    if (!plan) return null;
    const latest = await tx.cinematographyPlanVersion.aggregate({
      where: { tenantId, planId },
      _max: { version: true },
    });
    const row = await tx.cinematographyPlanVersion.create({
      data: {
        tenantId,
        planId,
        version: (latest._max.version ?? 0) + 1,
        content: jsonRecord(content) as Prisma.InputJsonValue,
      },
    });
    await tx.cinematographyPlan.update({
      where: { id: planId },
      data: { activeVersionId: row.id },
    });
    return row;
  });
}

export function decodeGearMetadata(value: string | null): CinematographyGearMetadata {
  const fallback: CinematographyGearMetadata = {
    category: null,
    quantity: 1,
    dailyRate: null,
    notes: value,
    projectEquipmentId: null,
    taskId: null,
  };
  if (!value?.startsWith(GEAR_METADATA_PREFIX)) return fallback;
  try {
    const parsed = jsonRecord(JSON.parse(value.slice(GEAR_METADATA_PREFIX.length)));
    return {
      category: nullableStringField(parsed, "category"),
      quantity:
        typeof parsed.quantity === "number" && Number.isInteger(parsed.quantity)
          ? Math.max(1, parsed.quantity)
          : 1,
      dailyRate:
        typeof parsed.dailyRate === "number" && parsed.dailyRate >= 0
          ? parsed.dailyRate
          : null,
      notes: nullableStringField(parsed, "notes"),
      projectEquipmentId: nullableStringField(parsed, "projectEquipmentId"),
      taskId: nullableStringField(parsed, "taskId"),
    };
  } catch {
    return fallback;
  }
}

export function encodeGearMetadata(
  metadata: Partial<CinematographyGearMetadata>,
): string {
  return `${GEAR_METADATA_PREFIX}${JSON.stringify({
    category: metadata.category ?? null,
    quantity: metadata.quantity ?? 1,
    dailyRate: metadata.dailyRate ?? null,
    notes: metadata.notes ?? null,
    projectEquipmentId: metadata.projectEquipmentId ?? null,
    taskId: metadata.taskId ?? null,
  })}`;
}

export async function ensureProjectTaskBoard(tenantId: string, projectId: string) {
  return prisma.taskBoard.upsert({
    where: { projectId },
    update: {},
    create: { tenantId, projectId },
  });
}

export function deterministicGearMatches(
  text: string,
  inventory: Array<{ id: string; name: string; category: string | null }>,
) {
  const terms = new Set(
    text
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter((term) => term.length > 2),
  );
  return inventory
    .map((item) => {
      const haystack = `${item.name} ${item.category ?? ""}`.toLowerCase();
      const score = [...terms].reduce(
        (sum, term) => sum + (haystack.includes(term) ? 1 : 0),
        0,
      );
      return { ...item, score };
    })
    .filter((item) => item.score > 0)
    .sort((a, b) => b.score - a.score || a.name.localeCompare(b.name));
}
