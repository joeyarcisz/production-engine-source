import { NextResponse } from "next/server";
import { z } from "zod";
import { withTenantRoute } from "@/lib/route-tenant";
import { requireSystemAdmin } from "@/lib/system-access";
import { GoogleSheetsError } from "@/lib/google-sheets";
import { spreadsheetIdFromInput } from "@/lib/google-sheets-api";
import {
  IMPORT_TARGETS,
  PREVIEW_ROWS,
  readSheetGrid,
  suggestMapping,
} from "@/lib/google-sheets-import";
import { googleSheetsErrorResponse, sheetsAccessToken } from "@/lib/google-sheets-workbook";

const Body = z.object({
  spreadsheet: z.string().trim().min(1).max(500),
  tab: z.string().trim().max(200).nullish(),
  target: z.enum(IMPORT_TARGETS),
});

/**
 * Open an app-created or explicitly selected spreadsheet: its tabs, the chosen tab's header row,
 * the first rows, and a first-guess column mapping. Writes nothing.
 */
async function POSTInner(request: Request) {
  const auth = await requireSystemAdmin();
  if (auth instanceof NextResponse) return auth;
  try {
    const parsed = Body.safeParse(await request.json().catch(() => null));
    if (!parsed.success) {
      return NextResponse.json({ error: "Choose a spreadsheet, a tab and what to import." }, { status: 400 });
    }
    const spreadsheetId = spreadsheetIdFromInput(parsed.data.spreadsheet);
    if (!spreadsheetId) throw new GoogleSheetsError("Choose a spreadsheet from Google Drive.", 400);
    const accessToken = await sheetsAccessToken();
    const grid = await readSheetGrid(accessToken, spreadsheetId, parsed.data.tab ?? null);
    return NextResponse.json({
      spreadsheetId,
      spreadsheetTitle: grid.spreadsheetTitle,
      tabs: grid.tabs,
      tab: grid.tab,
      headers: grid.headers,
      previewRows: grid.rows.slice(0, PREVIEW_ROWS),
      rowCount: grid.rows.length,
      mapping: suggestMapping(parsed.data.target, grid.headers),
    });
  } catch (error) {
    return googleSheetsErrorResponse(error, "POST /api/admin/integrations/google-sheets/import/preview", "The spreadsheet could not be read.");
  }
}

export const POST = withTenantRoute(POSTInner);
export const runtime = "nodejs";
