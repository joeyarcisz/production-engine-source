import { NextResponse } from "next/server";
import { withTenantRoute } from "@/lib/route-tenant";
import { requireSystemAdmin } from "@/lib/system-access";
import { hasConnectedIntegration } from "@/lib/integrations/connection";
import { prisma } from "@/lib/prisma";
import { IMPORT_FIELDS, IMPORT_TARGETS } from "@/lib/google-sheets-import";
import {
  disconnectWorkbook,
  googleSheetsConfigured,
  googleSheetsErrorResponse,
  workbookStatus,
} from "@/lib/google-sheets-workbook";

/**
 * The Google Sheets card's state: whether this server can sign in to Google,
 * whether the workspace's Google connection includes Sheets, the live
 * workbook if there is one, the import targets and their fields, and the
 * projects a budget can be exported from or imported into.
 */
async function GETInner() {
  const auth = await requireSystemAdmin();
  if (auth instanceof NextResponse) return auth;
  try {
    const configured = googleSheetsConfigured();
    const [connected, workbook, projects] = await Promise.all([
      configured ? hasConnectedIntegration("google_sheets") : Promise.resolve(false),
      workbookStatus(),
      prisma.project.findMany({
        where: { deletedAt: null },
        orderBy: { updatedAt: "desc" },
        take: 200,
        select: { id: true, name: true },
      }),
    ]);
    return NextResponse.json({
      configured,
      connected,
      workbook,
      projects,
      targets: IMPORT_TARGETS.map((target) => ({
        target,
        fields: IMPORT_FIELDS[target].map(({ key, label, required }) => ({ key, label, required: Boolean(required) })),
      })),
    });
  } catch (error) {
    return googleSheetsErrorResponse(error, "GET /api/admin/integrations/google-sheets", "Google Sheets could not be loaded.");
  }
}

/**
 * Stop syncing the workbook. Removes the stored spreadsheet id and sync
 * history; the spreadsheet itself stays in the admin's Drive, untouched.
 */
async function DELETEInner() {
  const auth = await requireSystemAdmin();
  if (auth instanceof NextResponse) return auth;
  try {
    const removed = await disconnectWorkbook();
    return NextResponse.json({ removed });
  } catch (error) {
    return googleSheetsErrorResponse(error, "DELETE /api/admin/integrations/google-sheets", "The workbook could not be disconnected.");
  }
}

export const GET = withTenantRoute(GETInner);
export const DELETE = withTenantRoute(DELETEInner);
export const runtime = "nodejs";
