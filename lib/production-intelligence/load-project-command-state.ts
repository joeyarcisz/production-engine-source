import { prisma } from "@/lib/prisma";
import { attachTaskAssignees } from "@/lib/task-assignees";
import type { ProjectCommandState } from "./types";

export class ProjectCommandStateNotFoundError extends Error {
  constructor(projectId: string) {
    super(`Project not found: ${projectId}`);
    this.name = "ProjectCommandStateNotFoundError";
  }
}

/** Load the complete locally available command graph. Amounts cross from the
 * cents-native Module 4 schema into the donor-shaped evaluator contract once,
 * at this boundary. Provider-only approval-chain fields remain neutral because
 * those models are not part of the current schema. */
export async function loadProjectCommandState(
  projectId: string,
): Promise<ProjectCommandState> {
  // PE seam: scoped bare-id lookup (findFirst, not findUnique).
  const project = await prisma.project.findFirst({
    where: { id: projectId },
    select: {
      id: true,
      tenantId: true,
      name: true,
      clientName: true,
      projectType: true,
      phase: true,
      startDate: true,
      endDate: true,
      budgetLowCents: true,
      budgetHighCents: true,
      description: true,
      notes: true,
      director: true,
      producer: true,
      deliverableNotes: true,
      shootLocation: true,
      scheduleDays: {
        orderBy: { date: "asc" },
        select: {
          id: true,
          date: true,
          startTime: true,
          wrapTime: true,
          locationName: true,
          locationAddress: true,
          callSheet: { select: { id: true } },
          _count: {
            select: {
              crewAssignments: true,
              equipmentAssignments: true,
              shotLists: true,
            },
          },
        },
      },
      callSheets: {
        orderBy: { shootDate: "asc" },
        select: {
          id: true,
          shootDate: true,
          callTime: true,
          wrapTime: true,
          status: true,
          locationName: true,
          locationAddress: true,
          weatherSummary: true,
          hospitalName: true,
          scheduleDayId: true,
          _count: { select: { crewCalls: true } },
        },
      },
      shotLists: {
        orderBy: { createdAt: "asc" },
        select: {
          id: true,
          title: true,
          scheduleDayId: true,
          _count: { select: { shots: true } },
          shots: { where: { completed: true }, select: { id: true } },
        },
      },
      projectCrew: {
        orderBy: { createdAt: "asc" },
        select: {
          id: true,
          name: true,
          role: true,
          bookingStatus: true,
          crewMemberId: true,
        },
      },
      taskBoard: {
        select: {
          tasks: {
            orderBy: [
              { isCritical: "desc" },
              { dueDate: "asc" },
              { position: "asc" },
            ],
            take: 80,
            select: {
              id: true,
              title: true,
              description: true,
              status: true,
              priority: true,
              category: true,
              department: true,
              dueDate: true,
              isCritical: true,
              assigneeId: true,
              updatedAt: true,
              checklist: { select: { completed: true } },
            },
          },
        },
      },
      safetyPlan: {
        select: {
          id: true,
          hospitalName: true,
          hospitalAddress: true,
          hospitalPhone: true,
          hospitalDistance: true,
          evacuationPlan: true,
          insuranceNotes: true,
          briefingDocument: true,
          notes: true,
          risks: {
            orderBy: { sortOrder: "asc" },
            select: {
              id: true,
              sequence: true,
              description: true,
              severity: true,
              mitigation: true,
              status: true,
            },
          },
          equipment: {
            select: {
              id: true,
              item: true,
              sourced: true,
              assignedTo: true,
            },
          },
          certifications: {
            select: {
              id: true,
              personName: true,
              certType: true,
              expirationDate: true,
              fileUrl: true,
            },
          },
          files: {
            select: {
              id: true,
              category: true,
              fileName: true,
              fileUrl: true,
            },
          },
        },
      },
      deliverableItems: {
        orderBy: { dueDate: "asc" },
        select: {
          id: true,
          title: true,
          status: true,
          format: true,
          dueDate: true,
          deliveredAt: true,
        },
      },
      projectCasts: {
        include: {
          castMember: {
            select: {
              id: true,
              name: true,
              agentName: true,
              agentEmail: true,
              unionStatus: true,
              website: true,
              imdbUrl: true,
              mediaKitUrl: true,
              notes: true,
              tags: true,
            },
          },
        },
      },
      projectFiles: {
        orderBy: { createdAt: "desc" },
        select: {
          id: true,
          category: true,
          fileName: true,
          blobUrl: true,
          castMemberId: true,
        },
      },
      dprs: {
        orderBy: { shootDate: "asc" },
        select: {
          id: true,
          status: true,
          shootDate: true,
        },
      },
    },
  });

  if (!project) throw new ProjectCommandStateNotFoundError(projectId);

  const tasksWithAssignees = await attachTaskAssignees(
    project.taskBoard?.tasks ?? [],
  );

  const [
    projectEquipment,
    projectLocations,
    permits,
    coiRecords,
    projectBudget,
    changeOrders,
    approvalHolds,
    vendorQuotes,
    vendorCommitments,
    holds,
    bookings,
    archiveRecords,
    clientInvoices,
  ] = await Promise.all([
    prisma.projectEquipment.findMany({
      where: { projectId },
      orderBy: { createdAt: "asc" },
      select: {
        id: true,
        name: true,
        category: true,
        quantity: true,
        dailyRateCents: true,
        notes: true,
      },
    }),
    prisma.projectLocation.findMany({
      where: { projectId },
      orderBy: { createdAt: "asc" },
      include: {
        location: {
          select: {
            id: true,
            name: true,
            address: true,
            city: true,
            region: true,
            status: true,
            // The Locations tab records an agreement here, on the location,
            // with a DRAFT / SENT / SIGNED status. Readiness used to look only
            // for an uploaded file, so a producer who used the product as
            // designed never cleared the gate.
            agreements: { select: { id: true, status: true, fileName: true } },
          },
        },
      },
    }),
    prisma.permit.findMany({
      where: { projectId },
      orderBy: { createdAt: "desc" },
      include: {
        requirements: {
          orderBy: { createdAt: "asc" },
          select: { id: true, label: true, completed: true },
        },
      },
    }),
    prisma.cOIRecord.findMany({
      where: { projectId },
      orderBy: { createdAt: "desc" },
    }),
    prisma.projectBudget.findFirst({
      where: { projectId },
      include: { lineItems: { orderBy: { sortOrder: "asc" } } },
    }),
    prisma.changeOrder.findMany({
      where: { projectId },
      select: {
        id: true,
        title: true,
        status: true,
        clientPriceDeltaCents: true,
      },
      orderBy: { createdAt: "asc" },
    }),
    prisma.approvalHold.findMany({
      where: { projectId, resolvedAt: null },
      select: { id: true, reason: true },
      orderBy: { createdAt: "asc" },
    }),
    prisma.vendorQuote.findMany({
      where: { projectId },
      orderBy: { createdAt: "desc" },
      include: { vendor: { select: { name: true } } },
    }),
    prisma.vendorCommitment.findMany({
      where: { projectId },
      orderBy: { createdAt: "desc" },
    }),
    prisma.hold.findMany({
      where: { projectId },
      orderBy: { createdAt: "desc" },
    }),
    prisma.booking.findMany({
      where: { projectId },
      orderBy: { createdAt: "desc" },
    }),
    prisma.archiveRecord.findMany({
      where: { projectId },
      select: { id: true, path: true },
    }),
    prisma.clientInvoice.findMany({
      where: { projectId },
      select: { id: true, status: true, totalCents: true },
    }),
  ]);

  const vendorIds = [...new Set(vendorCommitments.map((row) => row.vendorId))];
  const vendorNames = new Map(
    (vendorIds.length
      ? await prisma.vendor.findMany({
          where: { id: { in: vendorIds } },
          select: { id: true, name: true },
        })
      : []
    ).map((vendor) => [vendor.id, vendor.name]),
  );

  return {
    project: {
      projectId: project.id,
      // Donor snapshot.title maps to the twin's Project.name column.
      title: project.name,
      clientName: project.clientName,
      projectType: project.projectType,
      // Twin Project.phase is nullable (rows predate the lifecycle); the donor
      // snapshot type is non-null, so default pre-lifecycle rows to "brief".
      phase: project.phase ?? "brief",
      startDate: project.startDate,
      endDate: project.endDate,
      // PE seam (C2): donor budgetLow/budgetHigh are Float dollars; the twin
      // stores integer cents. Convert to dollars once here so the evaluators
      // (which multiply by 100 to reach cents) keep donor math verbatim.
      budgetLow:
        project.budgetLowCents != null ? project.budgetLowCents / 100 : null,
      budgetHigh:
        project.budgetHighCents != null ? project.budgetHighCents / 100 : null,
      description: project.description,
      notes: project.notes,
      director: project.director,
      producer: project.producer,
      deliverableNotes: project.deliverableNotes,
      shootLocation: project.shootLocation,
    },
    scheduleDays: project.scheduleDays.map((day) => ({
      id: day.id,
      date: day.date,
      startTime: day.startTime,
      wrapTime: day.wrapTime,
      locationName: day.locationName,
      locationAddress: day.locationAddress,
      crewAssigned: day._count.crewAssignments,
      equipmentAssigned: day._count.equipmentAssignments,
      callSheetId: day.callSheet?.id ?? null,
      shotListCount: day._count.shotLists,
    })),
    callSheets: project.callSheets.map((sheet) => ({
      id: sheet.id,
      shootDate: sheet.shootDate,
      callTime: sheet.callTime,
      wrapTime: sheet.wrapTime,
      status: sheet.status,
      locationName: sheet.locationName,
      locationAddress: sheet.locationAddress,
      crewCallCount: sheet._count.crewCalls,
      hasWeather: Boolean(sheet.weatherSummary),
      hasHospital: Boolean(sheet.hospitalName),
      linkedScheduleDayId: sheet.scheduleDayId,
    })),
    shotLists: project.shotLists.map((list) => ({
      id: list.id,
      title: list.title,
      shotCount: list._count.shots,
      completedShotCount: list.shots.length,
      scheduleDayId: list.scheduleDayId,
    })),
    projectCrew: project.projectCrew.map((crew) => ({
      ...crew,
      bookingStatus: crew.bookingStatus ?? null,
    })),
    projectEquipment: projectEquipment.map((item) => ({
      id: item.id,
      itemName: item.name,
      category: item.category,
      quantity: item.quantity,
      dailyRate: item.dailyRateCents == null ? null : item.dailyRateCents / 100,
      notes: item.notes,
    })),
    projectLocations: projectLocations.map((row) => ({
      id: row.id,
      role: null,
      status: row.status.toLowerCase(),
      location: {
        id: row.location.id,
        name: row.location.name,
        address: row.location.address,
        city: row.location.city,
        state: row.location.region,
        status: row.location.status.toLowerCase(),
        agreements: row.location.agreements.map((agreement) => ({
          id: agreement.id,
          fileName: agreement.fileName,
          status: agreement.status.toUpperCase(),
        })),
      },
    })),
    tasks: tasksWithAssignees.map((task) => ({
        id: task.id,
        title: task.title,
        description: task.description,
        status: task.status,
        priority: task.priority,
        category: task.category,
        department: task.department,
        dueDate: task.dueDate,
        isCritical: task.isCritical,
        assigneeId: task.assigneeId,
        assigneeName: task.assignee?.name || null,
        updatedAt: task.updatedAt,
        checklistTotal: task.checklist.length,
        checklistComplete: task.checklist.filter((item) => item.completed)
          .length,
      })),
    safetyPlan: project.safetyPlan
      ? {
          ...project.safetyPlan,
          risks: project.safetyPlan.risks.map((risk) => ({
            ...risk,
            severity: risk.severity,
            status: risk.status,
          })),
          files: project.safetyPlan.files.map((file) => ({
            ...file,
            category: file.category,
          })),
        }
      : null,
    permits: permits.map((permit) => ({
      id: permit.id,
      kind: permit.kind.toLowerCase(),
      jurisdiction: permit.authority ?? "Not recorded",
      name: permit.kind.replaceAll("_", " ").toLowerCase(),
      submittedAt: permit.submittedAt,
      approvedAt: permit.approvedAt,
      expiresAt: permit.expiresAt,
      requirements: permit.requirements,
    })),
    insuranceRequests: coiRecords.map((record) => ({
      id: record.id,
      triggerKind: "coi",
      description: record.holderName,
      records: [
        {
          id: record.id,
          status:
            record.status === "ISSUED"
              ? "certificate_received"
              : record.status.toLowerCase(),
          certificateReceivedAt: record.issuedAt,
          endorsementReceivedAt: null,
          expiresAt: record.expiresAt,
        },
      ],
    })),
    projectBudget: projectBudget
      ? {
          id: projectBudget.id,
          contractedBaseCents: projectBudget.contractedBaseCents,
          internalBudgetCents: projectBudget.internalBudgetCents,
          lineItems: projectBudget.lineItems.map((line) => ({
            id: line.id,
            category: line.category,
            description: line.description,
            rate: line.unitRateCents / 100,
            quantity: Number(line.quantity),
            days: Number(line.days),
            otRate: line.overtimeRateCents / 100,
            otHours: Number(line.overtimeHours),
            markupPercent: line.markupBps / 100,
            actual: line.actualCents == null ? null : line.actualCents / 100,
          })),
        }
      : null,
    changeOrders,
    approvals: {
      holds: approvalHolds,
      /*
        Empty because it can only be empty, not because the query is missing.

        ApprovalChain, ApprovalStep and ApprovalDecision exist in the schema
        and have no writer anywhere in Production Engine: no route, no script,
        no seed creates one. The donor queries approvalChains here; PE has
        nothing to query. This has now been re-derived twice from the literal
        `[]`, so it is written down.

        Two readers degrade quietly because of it, and both are still correct
        today:

          evaluate-phase-gate.ts  clientApprovalsReady reduces to
                                  `holds.length === 0`. ApprovalHold IS real,
                                  written by the shoot set-issues flow, so the
                                  gate still does work.
          evaluate-phase-gate.ts  hasApprovedEstimateOrScope reduces to
                                  `approvedClientPrice || projectBudget`. That
                                  is weaker than the clause reads.

        Wire the query here the day something creates a chain, and re-read
        both of those before assuming they still say what they mean.
      */
      pendingDecisions: [],
    },
    deliverables: project.deliverableItems.map((deliverable) => ({
      ...deliverable,
      status: deliverable.status,
    })),
    projectCasts: project.projectCasts.map((cast) => ({
      id: cast.id,
      bookingStatus: cast.bookingStatus,
      releaseFormStatus: cast.releaseFormStatus,
      w9Status: cast.w9Status,
      characterName: cast.characterName,
      travelRequired: cast.travelRequired,
      castMember: {
        ...cast.castMember,
        unionStatus: cast.castMember.unionStatus,
      },
    })),
    files: project.projectFiles.map((file) => ({
      ...file,
      category: file.category,
    })),
    vendorQuotes: vendorQuotes.map((quote) => ({
      id: quote.id,
      vendorName: quote.vendor.name,
      status: quote.status.toLowerCase(),
      description: quote.notes ?? quote.quoteNumber ?? "Vendor quote",
      subtotal: quote.subtotalCents / 100,
      validUntil: quote.expiresAt,
    })),
    vendorCommitments: vendorCommitments.map((commitment) => ({
      id: commitment.id,
      vendorName: vendorNames.get(commitment.vendorId) ?? "Unknown vendor",
      status:
        commitment.status,
      description: commitment.description,
      startDate: commitment.startDate,
      endDate: commitment.endDate,
    })),
    holds: holds.map((hold) => ({
      id: hold.id,
      resourceType: hold.resourceType.toLowerCase(),
      status: hold.status.toLowerCase(),
      startDate: hold.startDate,
      endDate: hold.endDate,
      reason: hold.reason,
      ownerUserId: hold.ownerUserId,
    })),
    bookings: bookings.map((booking) => ({
      id: booking.id,
      resourceType: booking.resourceType.toLowerCase(),
      startDate: booking.startsAt,
      endDate: booking.endsAt,
      cancelledAt: booking.status === "CANCELLED" ? booking.updatedAt : null,
    })),
    dprs: project.dprs.map((dpr) => ({
      ...dpr,
      status: dpr.status,
    })),
    archiveRecords: archiveRecords.map((record) => ({
      id: record.id,
      storagePath: record.path,
    })),
    clientInvoices: clientInvoices.map((invoice) => ({
      id: invoice.id,
      status: invoice.status,
      total: invoice.totalCents,
    })),
  };
}
