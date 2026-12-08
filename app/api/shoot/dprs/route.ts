import { withTenantRoute } from "@/lib/route-tenant";
import { NextResponse } from "next/server";
import { z } from "zod";
import { adminDateInputSchema } from "@/lib/admin-date-input";
import { authorizeRequest, assertProjectTenant, getSessionUserFromRequest, assertRelationTenant } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { logActivity } from "@/lib/activity";
import { logError } from "@/lib/logger";
import { isPressurePoint } from "@/lib/day-design";
import { formatZodError } from "@/lib/validations";
import { refuseIfProjectClosed } from "@/lib/wrap-access";

const CreateSchema = z.object({
  projectId: z.string().min(1),
  callSheetId: z.string().optional(),
  shootDate: adminDateInputSchema,
  pressurePoints: z.array(z.string()).optional(),
  morningNotes: z.string().optional(),
  setupsPlanned: z.number().int().optional(),
  pagesPlanned: z.number().optional(),
});

async function POST_inner(request: Request) {
  const authError = await authorizeRequest();
  if (authError) return authError;

  // PE seam: session from the request cookie (donor admin-token cookie dance removed).
  const session = await getSessionUserFromRequest();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  try {
    const body = CreateSchema.parse(await request.json());
    const ownershipError = await assertProjectTenant(body.projectId, session.tenantId);
    if (ownershipError) return ownershipError;

    const validPressurePoints = (body.pressurePoints ?? []).filter(isPressurePoint);

    // Anchor the shoot date to noon UTC so the stored calendar day matches the
    // day the producer picked, regardless of the (UTC) server timezone. A bare
    // new Date("YYYY-MM-DD") parses to midnight UTC, which renders as the prior
    // day in any negative-offset timezone (Central, etc.). slice(0,10) keeps it
    // robust whether the input is date-only or a full ISO datetime.
    const normalizedShootDate = new Date(body.shootDate.slice(0, 10) + "T12:00:00Z");

    // Client-supplied RELATION FK(s), validated in the caller's tenant before
    // they reach the write (the scoping extension never validates FKs there).
    const deniedRelation = await assertRelationTenant(prisma.callSheet, body.callSheetId ?? null);
    if (deniedRelation) return deniedRelation;

    if (body.callSheetId !== undefined) {
      const callSheet = await prisma.callSheet.findFirst({
        where: { id: body.callSheetId },
        select: { projectId: true },
      });
      if (!callSheet) return NextResponse.json({ error: "Not found" }, { status: 404 });
      if (callSheet.projectId !== body.projectId) {
        return NextResponse.json(
          { error: "This call sheet belongs to a different project. Choose a call sheet from this project." },
          { status: 409 },
        );
      }
    }

    const closedError = await refuseIfProjectClosed(body.projectId, "create a daily production report");
    if (closedError) return closedError;

    const dpr = await prisma.dailyProductionReport.create({
      data: {
        // tenantId set from session and re-stamped by the Prisma extension
        // as defense-in-depth.
        tenantId: session.tenantId,
        projectId: body.projectId,
        callSheetId: body.callSheetId ?? null,
        shootDate: normalizedShootDate,
        pressurePoints: validPressurePoints.length > 0 ? validPressurePoints : undefined,
        morningNotes: body.morningNotes ?? null,
        setupsPlanned: body.setupsPlanned ?? null,
        pagesPlanned: body.pagesPlanned ?? null,
      },
      include: {
        // PE seam: donor Project.title is Project.name here (module 3).
        project: { select: { id: true, name: true } },
        callSheet: { select: { id: true, shootDate: true, callTime: true } },
      },
    });

    try {
      await logActivity({
        type: "created",
        description: `Created DPR for ${normalizedShootDate.toLocaleDateString("en-US", { timeZone: "UTC", month: "short", day: "numeric", year: "numeric" })}`,
        projectId: body.projectId,
        metadata: { action: "create_dpr", dprId: dpr.id },
      });
    } catch (actErr) {
      logError({ route: "POST /api/shoot/dprs (activity)" }, actErr);
    }

    // PE seam: donor wire shape keeps project.title.
    const { project, ...rest } = dpr;
    return NextResponse.json(
      { ...rest, project: { id: project.id, title: project.name } },
      { status: 201 },
    );
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json({ error: formatZodError(error) }, { status: 400 });
    }
    // P2002 = unique constraint violation. DailyProductionReport carries TWO of
    // them: @@unique([tenantId, projectId, shootDate]) and a bare @unique on
    // callSheetId. Reporting both as a date collision sent a producer whose call
    // sheet was already spent to go re-pick a date that was never the problem,
    // so read the target off the error and name the field that actually clashed.
    if (
      typeof error === "object" &&
      error !== null &&
      "code" in error &&
      (error as { code: string }).code === "P2002"
    ) {
      const target = (error as { meta?: { target?: unknown } }).meta?.target;
      const fields = Array.isArray(target)
        ? target.map(String)
        : typeof target === "string"
          ? [target]
          : [];
      if (fields.some((field) => field.includes("callSheetId"))) {
        return NextResponse.json(
          {
            // A call sheet is one shoot day, and the schema's bare @unique on
            // callSheetId makes that a hard rule: one call sheet backs exactly
            // one report, for the life of the call sheet.
            error: "This call sheet already has a DPR",
            hint: "Open the existing DPR, or start the day from a different call sheet",
          },
          { status: 409 },
        );
      }
      return NextResponse.json(
        {
          error: "A DPR for this project and shoot date already exists",
          hint: "Fetch the existing DPR and update it instead",
        },
        { status: 409 },
      );
    }
    logError({ route: "POST /api/shoot/dprs" }, error);
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}

async function GET_inner(request: Request) {
  const authError = await authorizeRequest();
  if (authError) return authError;

  const url = new URL(request.url);
  const projectId = url.searchParams.get("projectId") ?? undefined;
  const status = url.searchParams.get("status") ?? undefined;
  const since = url.searchParams.get("since") ?? undefined;

  try {
    const dprs = await prisma.dailyProductionReport.findMany({
      where: {
        project: { deletedAt: null },
        ...(projectId ? { projectId } : {}),
        ...(status ? { status: status as never } : {}),
        ...(since ? { shootDate: { gte: new Date(since) } } : {}),
      },
      include: {
        // PE seam: donor Project.title is Project.name here (module 3).
        project: { select: { id: true, name: true } },
        callSheet: { select: { id: true, shootDate: true, callTime: true } },
        _count: { select: { setups: true, mealEvents: true, companyMoves: true } },
      },
      orderBy: { shootDate: "desc" },
      take: 200,
    });
    return NextResponse.json(
      dprs.map(({ project, ...rest }) => ({
        ...rest,
        project: { id: project.id, title: project.name },
      })),
    );
  } catch (error) {
    logError({ route: "GET /api/shoot/dprs" }, error);
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}

export const POST = withTenantRoute(POST_inner);
export const GET = withTenantRoute(GET_inner);
