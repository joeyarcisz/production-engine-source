import { NextResponse } from "next/server";
import { z } from "zod";
import { authorizeRequest, requireAdminUser } from "@/lib/admin-auth";
import { buildAicpWorkbook } from "@/lib/budget-aicp-workbook";
import { parseBudgetFile } from "@/lib/budget-import-file";
import {
  createGoogleSheet,
  exportGoogleSheet,
  GoogleSheetsError,
} from "@/lib/google-sheets";
import { requireIntegrationAccessToken } from "@/lib/integrations/connection";
import { logActivity } from "@/lib/activity";
import { logError } from "@/lib/logger";
import { prisma } from "@/lib/prisma";
import { withTenantRoute } from "@/lib/route-tenant";

/**
 * The budget in and out of spreadsheets, AICP layout both ways.
 *
 *   GET                          download the AICP .xlsx
 *   POST { action: "open" }      write it to a new Google Sheet, return the link
 *   POST { action: "import", fileId }
 *                                read a picked Google Sheet and return the same
 *                                preview the Excel import shows; the customer
 *                                commits it through budget/import-excel
 */

export const maxDuration = 60;
export const runtime = "nodejs";

type Context = { params: Promise<{ id: string }> };

const Body = z.discriminatedUnion("action", [
  z.object({ action: z.literal("open") }),
  z.object({ action: z.literal("import"), fileId: z.string().min(1).max(200) }),
]);

const NOT_CONNECTED =
  "Connect Google first. It's one sign in, in Settings, Integrations.";

async function workbookFor(projectId: string, includeMarkups: boolean) {
  const [project, budget, ledger] = await Promise.all([
    prisma.project.findFirst({
      where: { id: projectId },
      select: { name: true, clientName: true, tenantId: true },
    }),
    prisma.projectBudget.findFirst({
      where: { projectId },
      include: { lineItems: { orderBy: [{ category: "asc" }, { sortOrder: "asc" }] } },
    }),
    prisma.actualizationEntry.findMany({
      where: { projectId, budgetLineItemId: { not: null } },
      select: { budgetLineItemId: true, actualCents: true },
    }),
  ]);
  if (!project || !budget) return null;
  const burden = await prisma.burdenProfile.findFirst({
    where: { tenantId: project.tenantId },
  });
  const xlsx = await buildAicpWorkbook({
    projectName: project.name,
    clientName: project.clientName,
    lines: budget.lineItems,
    ledger,
    burden: burden
      ? {
          enabled: burden.enabled,
          payrollFringePercent: burden.payrollFringeBps / 100,
          workersCompPercent: burden.workersCompBps / 100,
          healthWelfarePercent: burden.healthWelfareBps / 100,
        }
      : null,
    contingencyBps: budget.contingencyBps,
    insuranceBps: budget.insuranceBps,
    productionFeeBps: budget.productionFeeBps,
    includeMarkups,
  });
  return { xlsx, name: `${project.name} - AICP Budget` };
}

function fileSafe(name: string): string {
  return name.replace(/[^\w .-]+/g, "").trim().slice(0, 120) || "AICP Budget";
}

/**
 * Contingency, insurance and the production fee are the owner's numbers. A
 * sheet leaves Production Engine and gets forwarded, so the exported copy
 * carries them only for a workspace administrator (owner or admin,
 * SessionUser.role "admin"); anyone else with budget access gets the lines,
 * their formulas and the production total. The math is unchanged either way:
 * the same buildAicpWorkbook rows, minus the markup rows.
 */
async function viewerSeesMarkups(): Promise<boolean> {
  const user = await requireAdminUser();
  return !(user instanceof NextResponse) && user.role === "admin";
}

async function GET_inner(_request: Request, { params }: Context) {
  const authError = await authorizeRequest();
  if (authError) return authError;
  const { id } = await params;
  const book = await workbookFor(id, await viewerSeesMarkups());
  if (!book) return NextResponse.json({ error: "This project has no budget yet." }, { status: 404 });
  return new NextResponse(new Uint8Array(book.xlsx), {
    headers: {
      "Content-Type":
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="${fileSafe(book.name)}.xlsx"`,
      "Cache-Control": "no-store",
    },
  });
}

async function POST_inner(request: Request, { params }: Context) {
  const authError = await authorizeRequest();
  if (authError) return authError;
  const { id } = await params;
  const parsed = Body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "Unknown Google Sheets action." }, { status: 400 });
  }

  let accessToken: string;
  try {
    accessToken = await requireIntegrationAccessToken("google_drive");
  } catch {
    return NextResponse.json({ error: NOT_CONNECTED, code: "google_not_connected" }, { status: 409 });
  }

  try {
    if (parsed.data.action === "open") {
      const book = await workbookFor(id, await viewerSeesMarkups());
      if (!book) return NextResponse.json({ error: "This project has no budget yet." }, { status: 404 });
      const sheet = await createGoogleSheet(accessToken, book.name, book.xlsx);
      try {
        await logActivity({
          type: "updated",
          description: "Opened the budget in Google Sheets",
          projectId: id,
          metadata: { action: "budget_open_google_sheet", fileId: sheet.id },
        });
      } catch (activityError) {
        logError({ route: "POST budget/sheets (activity)" }, activityError);
      }
      return NextResponse.json({ url: sheet.url });
    }

    const picked = await exportGoogleSheet(accessToken, parsed.data.fileId);
    const result = await parseBudgetFile(picked.xlsx, { isCsv: false });
    return NextResponse.json({ mode: "preview", fileName: picked.name, ...result });
  } catch (error) {
    if (error instanceof GoogleSheetsError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    logError({ route: `POST budget/sheets (${parsed.data.action})` }, error);
    return NextResponse.json(
      { error: "The sheet could not be read. Check that it is a budget and try again." },
      { status: 400 },
    );
  }
}

export const GET = withTenantRoute(GET_inner);
export const POST = withTenantRoute(POST_inner);
