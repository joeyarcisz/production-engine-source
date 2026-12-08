import { NextResponse } from "next/server";
import { assertProjectTenant, requireAdminUser } from "@/lib/admin-auth";
import {
  decodeGearMetadata,
  encodeGearMetadata,
  ensureProjectTaskBoard,
  loadSerializedPlan,
} from "@/lib/cinematography-plans";
import { logError } from "@/lib/logger";
import { prisma } from "@/lib/prisma";
import { syncProjectEquipmentToBudgetLine } from "@/lib/project-sourcing-budget-sync";
import { withTenantRoute } from "@/lib/route-tenant";

type GearOperation = "add_to_equipment" | "send_to_gearbot" | "ignore" | "hold";

async function createGearReviewTask(input: {
  tenantId: string;
  projectId: string;
  itemName: string;
  notes: string | null;
}) {
  const board = await ensureProjectTaskBoard(input.tenantId, input.projectId);
  const status = "To Do";
  const maxPosition = await prisma.task.aggregate({
    where: { tenantId: input.tenantId, boardId: board.id, status },
    _max: { position: true },
  });
  return prisma.task.create({
    data: {
      tenantId: input.tenantId,
      boardId: board.id,
      title: `GearBot review: ${input.itemName}`,
      description: input.notes ?? "Review this Cinematography AI gear suggestion.",
      status,
      position: (maxPosition._max.position ?? -1) + 1,
      priority: "medium",
      category: "Equipment",
      notes: "Created from Cinematography AI gear suggestion.",
    },
  });
}

async function PATCHInner(
  request: Request,
  { params }: { params: Promise<{ id: string; suggestionId: string }> },
) {
  const auth = await requireAdminUser();
  if (auth instanceof NextResponse) return auth;
  const { id: projectId, suggestionId } = await params;
  const denied = await assertProjectTenant(projectId, auth.tenantId);
  if (denied) return denied;

  try {
    const existing = await prisma.cinematographyGearSuggestion.findFirst({
      where: {
        id: suggestionId,
        tenantId: auth.tenantId,
        plan: { projectId },
      },
      include: { plan: { select: { id: true } } },
    });
    if (!existing) {
      return NextResponse.json(
        { error: "Gear suggestion not found" },
        { status: 404 },
      );
    }

    const body = await request.json().catch(() => ({}));
    const operation = body.operation as GearOperation | undefined;
    if (
      operation !== "add_to_equipment" &&
      operation !== "send_to_gearbot" &&
      operation !== "ignore" &&
      operation !== "hold"
    ) {
      return NextResponse.json(
        { error: "Valid operation is required" },
        { status: 400 },
      );
    }

    const metadata = decodeGearMetadata(existing.rationale);
    let status = existing.status;
    let gearItemId = existing.gearItemId;

    if (operation === "add_to_equipment") {
      const equipment = await prisma.projectEquipment.create({
        data: {
          tenantId: auth.tenantId,
          projectId,
          gearItemId,
          name: existing.name,
          category: metadata.category,
          dailyRateCents:
            metadata.dailyRate === null
              ? null
              : Math.round(metadata.dailyRate * 100),
          quantity: metadata.quantity,
          notes: metadata.notes
            ? `Cinematography AI suggestion: ${metadata.notes}`
            : "Cinematography AI suggestion",
        },
      });
      metadata.projectEquipmentId = equipment.id;
      status = "added_to_equipment";
      await syncProjectEquipmentToBudgetLine(equipment.id).catch((error) =>
        logError(
          {
            route:
              "PATCH /api/production/projects/[id]/cinematography/gear-suggestions/[suggestionId]",
            step: "budget-sync",
          },
          error,
        ),
      );
    }

    if (operation === "send_to_gearbot") {
      const task = await createGearReviewTask({
        tenantId: auth.tenantId,
        projectId,
        itemName: existing.name,
        notes: metadata.notes,
      });
      metadata.taskId = task.id;
      status = "sent_to_gearbot";
    }

    if (operation === "ignore") status = "ignored";

    if (operation === "hold") {
      gearItemId =
        typeof body.gearItemId === "string" ? body.gearItemId.trim() : "";
      if (!gearItemId) {
        return NextResponse.json(
          { error: "gearItemId is required to place a hold" },
          { status: 400 },
        );
      }
      const gearItem = await prisma.gearItem.findFirst({
        where: { id: gearItemId, tenantId: auth.tenantId, active: true },
        select: { id: true, name: true },
      });
      if (!gearItem) {
        return NextResponse.json({ error: "Gear item not found" }, { status: 400 });
      }

      const existingHold = await prisma.hold.findFirst({
        where: {
          tenantId: auth.tenantId,
          projectId,
          gearItemId,
          status: { in: ["pending", "confirmed"] },
        },
        select: { id: true },
      });
      if (!existingHold) {
        const project = await prisma.project.findFirstOrThrow({
          where: { id: projectId, tenantId: auth.tenantId },
          select: { startDate: true, endDate: true },
        });
        const startsAt = project.startDate ?? new Date();
        const endsAt =
          project.endDate && project.endDate > startsAt
            ? project.endDate
            : new Date(startsAt.getTime() + 24 * 60 * 60 * 1000);
        await prisma.hold.create({
          data: {
            tenantId: auth.tenantId,
            projectId,
            gearItemId,
            resourceType: "EQUIPMENT",
            resourceId: gearItemId,
            status: "pending",
            startDate: startsAt,
            endDate: endsAt,
            reason: `Cinematography AI gear: ${existing.name}`,
          },
        });
      }
      status = "on_hold";
    }

    const suggestion = await prisma.cinematographyGearSuggestion.update({
      where: { id: suggestionId },
      data: {
        status,
        gearItemId,
        rationale: encodeGearMetadata(metadata),
      },
    });
    const plan = await loadSerializedPlan(
      auth.tenantId,
      projectId,
      existing.plan.id,
    );
    return NextResponse.json({ suggestion, plan });
  } catch (error) {
    logError(
      {
        route:
          "PATCH /api/production/projects/[id]/cinematography/gear-suggestions/[suggestionId]",
      },
      error,
    );
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

export const PATCH = withTenantRoute(PATCHInner);
