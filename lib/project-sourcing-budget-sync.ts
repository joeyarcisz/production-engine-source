import type { RateType } from "@prisma/client";
import { prisma } from "@/lib/prisma";

const SOURCE_NOTE_PREFIX = "Producer Assist source:";
const sourceNote = (source: string, detail?: string) =>
  [SOURCE_NOTE_PREFIX, source, detail].filter(Boolean).join(" ");

export async function ensureProjectSourcingBudget(projectId: string) {
  const project = await prisma.project.findFirst({
    where: { id: projectId, deletedAt: null },
    select: {
      id: true,
      tenantId: true,
      scheduleDays: { select: { id: true } },
    },
  });
  if (!project) return null;
  const budget = await prisma.projectBudget.upsert({
    where: { tenantId_projectId: { tenantId: project.tenantId, projectId } },
    create: {
      tenantId: project.tenantId,
      projectId,
      notes: "Created automatically when sourced production rows were added.",
    },
    update: {},
    select: { id: true },
  });
  return {
    id: budget.id,
    tenantId: project.tenantId,
    shootDays: Math.max(project.scheduleDays.length, 1),
  };
}

async function upsertSourceLine(input: {
  projectId: string;
  source: string;
  category: string;
  description: string;
  unitRateCents: number | null;
  rateType: RateType;
  quantity?: number;
  days?: number;
  notes?: string;
}) {
  if (!input.unitRateCents || input.unitRateCents <= 0) return null;
  const budget = await ensureProjectSourcingBudget(input.projectId);
  if (!budget) return null;
  const marker = sourceNote(input.source);
  const existing = await prisma.budgetLineItem.findFirst({
    where: { budgetId: budget.id, notes: { contains: marker } },
  });
  const data = {
    category: input.category,
    description: input.description,
    unitRateCents: input.unitRateCents,
    rateType: input.rateType,
    quantity: input.quantity ?? 1,
    days: input.days ?? budget.shootDays,
    notes: sourceNote(input.source, input.notes),
  };
  if (existing)
    return prisma.budgetLineItem.update({ where: { id: existing.id }, data });
  const maxSort = await prisma.budgetLineItem.aggregate({
    where: { budgetId: budget.id, category: input.category },
    _max: { sortOrder: true },
  });
  return prisma.budgetLineItem.create({
    data: {
      tenantId: budget.tenantId,
      budgetId: budget.id,
      ...data,
      sortOrder: (maxSort._max.sortOrder ?? -1) + 1,
    },
  });
}

export async function syncProjectCastToBudgetLine(projectCastId: string) {
  const cast = await prisma.projectCast.findFirst({
    where: { id: projectCastId },
    select: {
      id: true,
      projectId: true,
      roleType: true,
      totalFeeCents: true,
      dayRateCents: true,
      castMember: { select: { name: true } },
    },
  });
  if (!cast) return null;
  const flat =
    cast.totalFeeCents && cast.totalFeeCents > 0 ? cast.totalFeeCents : null;
  return upsertSourceLine({
    projectId: cast.projectId,
    source: `ProjectCast:${cast.id}`,
    category: "C",
    description: `${cast.roleType.replaceAll("_", " ")}: ${cast.castMember.name}`,
    unitRateCents: flat ?? cast.dayRateCents,
    rateType: flat ? "FLAT" : "DAY",
    days: flat ? 1 : undefined,
    notes: "Cast or talent row added from sourcing.",
  });
}

export async function syncProjectEquipmentToBudgetLine(
  projectEquipmentId: string,
) {
  const equipment = await prisma.projectEquipment.findFirst({
    where: { id: projectEquipmentId },
    select: {
      id: true,
      projectId: true,
      name: true,
      dailyRateCents: true,
      quantity: true,
      category: true,
    },
  });
  if (!equipment) return null;
  return upsertSourceLine({
    projectId: equipment.projectId,
    source: `ProjectEquipment:${equipment.id}`,
    category: "G",
    description: equipment.category
      ? `${equipment.category}: ${equipment.name}`
      : equipment.name,
    unitRateCents: equipment.dailyRateCents,
    rateType: "DAY",
    quantity: equipment.quantity,
    notes: "Equipment row added from sourcing.",
  });
}

export async function syncProjectLocationToBudgetLine(
  projectLocationId: string,
) {
  const projectLocation = await prisma.projectLocation.findFirst({
    where: { id: projectLocationId },
    select: {
      id: true,
      projectId: true,
      location: { select: { name: true, dayRateCents: true } },
    },
  });
  if (!projectLocation) return null;
  return upsertSourceLine({
    projectId: projectLocation.projectId,
    source: `ProjectLocation:${projectLocation.id}`,
    category: "F",
    description: `Location: ${projectLocation.location.name}`,
    unitRateCents: projectLocation.location.dayRateCents,
    rateType: "DAY",
    notes: "Location row added from sourcing.",
  });
}
