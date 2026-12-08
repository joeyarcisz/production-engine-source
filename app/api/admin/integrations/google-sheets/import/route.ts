import { NextResponse } from "next/server";
import { z } from "zod";
import { withTenantRoute } from "@/lib/route-tenant";
import { requireSystemAdmin } from "@/lib/system-access";
import { isSpreadsheetId } from "@/lib/google-sheets-api";
import { GoogleSheetsError } from "@/lib/google-sheets";
import {
  IMPORT_TARGETS,
  commitImport,
  planImport,
  readSheetGrid,
} from "@/lib/google-sheets-import";
import { googleSheetsErrorResponse, sheetsAccessToken } from "@/lib/google-sheets-workbook";

/** Per-row report cap, so a large sheet cannot return a huge body. */
const MAX_REPORTED_ROWS = 200;

const Body = z.object({
  spreadsheetId: z.string().trim().min(1).max(200),
  tab: z.string().trim().min(1).max(200),
  target: z.enum(IMPORT_TARGETS),
  mapping: z.record(z.string().max(40), z.number().int().min(0).max(200).nullable()),
  projectId: z.string().trim().max(100).nullish(),
  commit: z.boolean().default(false),
});

/**
 * The dry run (commit: false) returns what would happen to every row and
 * writes nothing. Commit re-reads the sheet, re-runs the same checks and
 * hands the ready rows to the existing importer for that target.
 */
async function POSTInner(request: Request) {
  const auth = await requireSystemAdmin();
  if (auth instanceof NextResponse) return auth;
  try {
    const parsed = Body.safeParse(await request.json().catch(() => null));
    if (!parsed.success) {
      return NextResponse.json({ error: "Choose a spreadsheet, a tab, what to import and the columns to use." }, { status: 400 });
    }
    const { spreadsheetId, tab, target, mapping, projectId, commit } = parsed.data;
    if (!isSpreadsheetId(spreadsheetId)) throw new GoogleSheetsError("That isn't a Google Sheets link.", 400);
    const accessToken = await sheetsAccessToken();
    const grid = await readSheetGrid(accessToken, spreadsheetId, tab);
    const trim = <T extends { rows: unknown[] }>(plan: T) => ({
      ...plan,
      rows: plan.rows.slice(0, MAX_REPORTED_ROWS),
      rowsTruncated: plan.rows.length > MAX_REPORTED_ROWS,
    });
    if (!commit) {
      return NextResponse.json({ mode: "dry_run", plan: trim(await planImport(target, mapping, grid.rows)) });
    }
    const result = await commitImport(target, mapping, grid.rows, { projectId });
    return NextResponse.json({ mode: "committed", ...result, plan: trim(result.plan) });
  } catch (error) {
    return googleSheetsErrorResponse(error, "POST /api/admin/integrations/google-sheets/import", "The import could not be finished.");
  }
}

export const POST = withTenantRoute(POSTInner);
export const runtime = "nodejs";
export const maxDuration = 300;
