import { NextResponse } from "next/server";
import { z } from "zod";
import { authorizeRequest } from "@/lib/admin-auth";
import { logError } from "@/lib/logger";
import { logActivity } from "@/lib/activity";
import { formatZodError } from "@/lib/validations";
import { RateType } from "@prisma/client";
import { withTenantRoute } from "@/lib/route-tenant";
import { commitBudgetImportRows } from "@/lib/budget-import-commit";

// Imported lines are money-bearing, so this endpoint accepts only the AICP
// rollup codes A-I. "P" (the UI's $0 planning-stub pseudo-category) is
// deliberately excluded: budgetSummary rolls up only A-I, so a money-carrying
// "P" line would silently vanish from the budget total. The importer never
// emits P, but enforcing it here keeps the directly-callable POST safe too.
const IMPORT_CATEGORY_CODES = ["A", "B", "C", "D", "E", "F", "G", "H", "I"] as const;
import {
  parseBudgetFile,
  BUDGET_IMPORT_MAX_DOLLARS,
} from "@/lib/budget-import-file";

/**
 * Excel / CSV budget import for a project.
 *
 *   POST multipart/form-data (field `file`) -> PREVIEW. Parses the spreadsheet
 *     and returns candidate rows + per-row warnings. Writes nothing.
 *   POST application/json { mode, rows } -> COMMIT. Validates the (possibly
 *     human-edited) rows and writes whole-dollar BudgetLineItem rows.
 *
 * The two-step split is deliberate: a spreadsheet's layout is uncontrolled, so
 * the producer confirms the parsed preview before anything is written. Mirrors
 * the additive get-or-create pattern of budget/import (Import from Estimate),
 * and the strict per-field validation of budget/items so a malformed row can
 * never poison the budget rollup ($NaN / 100x cents / non-AICP category).
 */

export const maxDuration = 60;

const MAX_FILE_BYTES = 10 * 1024 * 1024; // 10 MB

const dollarsIntField = z
  .number()
  .int("Amount must be a whole number of dollars")
  .min(0, "Amount cannot be negative")
  .max(BUDGET_IMPORT_MAX_DOLLARS, `Amount cannot exceed $${BUDGET_IMPORT_MAX_DOLLARS}`);

const commitRowSchema = z.object({
  category: z.enum(IMPORT_CATEGORY_CODES, {
    message: "Each row needs an AICP category (A-I) before importing",
  }),
  description: z.string().trim().min(1, "Description is required").max(500),
  rate: dollarsIntField,
  rateType: z.nativeEnum(RateType),
  quantity: z.number().finite().min(0).max(9_999),
  days: z.number().finite().min(0).max(365),
});

const commitSchema = z.object({
  mode: z.enum(["append", "replace"]).default("append"),
  rows: z
    .array(commitRowSchema)
    .min(1, "No rows to import")
    .max(500, "Too many rows (max 500); split the import"),
});

function isCsvUpload(file: File): boolean {
  const name = file.name?.toLowerCase() ?? "";
  return (
    name.endsWith(".csv") ||
    name.endsWith(".tsv") ||
    file.type === "text/csv" ||
    file.type === "text/tab-separated-values"
  );
}

async function handlePreview(request: Request) {
  const form = await request.formData();
  const file = form.get("file");
  if (!(file instanceof File)) {
    return NextResponse.json(
      { error: "Missing file. Send multipart/form-data with a `file` field." },
      { status: 400 },
    );
  }
  if (file.size === 0) {
    return NextResponse.json({ error: "File is empty." }, { status: 400 });
  }
  if (file.size > MAX_FILE_BYTES) {
    return NextResponse.json(
      { error: `File too large (${file.size.toLocaleString()} bytes). Limit is ${MAX_FILE_BYTES.toLocaleString()}.` },
      { status: 413 },
    );
  }

  const buf = Buffer.from(await file.arrayBuffer());
  try {
    const result = await parseBudgetFile(buf, { isCsv: isCsvUpload(file) });
    return NextResponse.json({ mode: "preview", fileName: file.name, ...result });
  } catch (parseError) {
    logError({ route: "POST budget/import-excel (parse)" }, parseError);
    // Parser errors carry raw library internals; the detail is in Vercel
    // Logs via logError above, the browser gets authored copy only.
    return NextResponse.json(
      {
        error:
          "The file could not be read. Check that it is a valid spreadsheet or CSV export and try again.",
      },
      { status: 400 },
    );
  }
}

async function handleCommit(request: Request, projectId: string) {
  const parsed = commitSchema.safeParse(await request.json().catch(() => ({})));
  if (!parsed.success) {
    return NextResponse.json({ error: formatZodError(parsed.error) }, { status: 400 });
  }
  const { mode, rows } = parsed.data;

  // Get-or-create the budget, the budgetBaselineIsLocked refusal and the
  // transactional insert live in lib/budget-import-commit.ts, shared with the
  // Google Sheets import.
  const outcome = await commitBudgetImportRows(projectId, mode, rows);
  if (outcome.status === "project_not_found") {
    return NextResponse.json({ error: "Project not found" }, { status: 404 });
  }
  if (outcome.status === "baseline_locked") {
    return NextResponse.json(
      { error: "Accepted budget baseline is locked; approve a revised estimate before importing" },
      { status: 409 },
    );
  }
  const { fullBudget, created, expected, budgetId } = outcome;

  // Report the DB write count as ground truth, not the validated-input count.
  if (!fullBudget) {
    logError(
      { route: "POST budget/import-excel (read-back)" },
      new Error(`Budget ${budgetId} not found after import write`),
    );
    return NextResponse.json(
      { error: "The lines were written but the budget could not be re-read. Refresh to verify before re-importing." },
      { status: 500 },
    );
  }
  if (created !== expected) {
    logError(
      { route: "POST budget/import-excel (partial-write)" },
      new Error(`Imported ${created} of ${expected} budget lines on budget ${budgetId}`),
    );
  }

  try {
    await logActivity({
      type: "updated",
      description: `Imported ${created} budget line${created === 1 ? "" : "s"} from spreadsheet (${mode})`,
      projectId,
      metadata: { action: "budget_import_excel", mode, itemCount: created },
    });
  } catch (activityError) {
    logError({ route: "POST budget/import-excel (activity)" }, activityError);
  }

  return NextResponse.json(
    { mode: "committed", imported: fullBudget, count: created, expected },
    { status: 201 },
  );
}

async function POST_inner(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const authError = await authorizeRequest();
  if (authError) return authError;

  try {
    const { id } = await params;
    const contentType = request.headers.get("content-type") ?? "";
    if (contentType.includes("multipart/form-data")) {
      return await handlePreview(request);
    }
    if (contentType.includes("application/json")) {
      return await handleCommit(request, id);
    }
    return NextResponse.json(
      { error: "Send multipart/form-data (preview) or application/json (commit)." },
      { status: 415 },
    );
  } catch (error) {
    logError({ route: "POST /api/production/projects/[id]/budget/import-excel" }, error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

export const POST = withTenantRoute(POST_inner);
