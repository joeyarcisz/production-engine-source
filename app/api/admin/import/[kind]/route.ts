import { NextResponse } from "next/server";
import { withTenantRoute } from "@/lib/route-tenant";
import { requireAdminUser } from "@/lib/admin-auth";
import { logError } from "@/lib/logger";
import {
  BulkImportParseError,
  parseClientCsv,
  parseGearCsv,
  parseLocationCsv,
  parseVendorCsv,
} from "@/lib/bulk-import-file";
import {
  applyClientImport,
  applyGearImport,
  applyLocationImport,
  applyVendorImport,
  type ImportSummary,
} from "@/lib/bulk-import-apply";

/**
 * Tenant onboarding bulk import. POST multipart/form-data with a `file` field
 * holding a CSV export of the producer's own vendor list or location list:
 *
 *   POST /api/admin/import/vendors
 *   POST /api/admin/import/locations
 *   POST /api/admin/import/clients
 *   POST /api/admin/import/gear
 *
 * Returns a per-row report so a producer can fix the two lines that failed
 * and re-upload the whole file, re-uploading is safe because the importer is
 * idempotent on `importKey` (see lib/bulk-import-apply.ts).
 *
 * The route body runs inside the tenant scope via withTenantRoute, and the
 * apply layer reads the tenantId from that scope. There is no request field,
 * anywhere, that names a tenant.
 *
 * Admin-only: populating the workspace directory is an owner-level action,
 * not something a field producer with project-limited scope should do.
 */

export const maxDuration = 300;

// 10 MB. A producer's vendor list is tens of KB; anything at this size is a
// database export, which is a different conversation.
const MAX_FILE_BYTES = 10 * 1024 * 1024;

// Cap the per-row report so a 50k-row file cannot return a 20 MB JSON body.
// Successful rows are counted, not listed; problems are what a producer acts on.
const MAX_REPORTED_PROBLEMS = 200;

type Kind = "vendors" | "locations" | "clients" | "gear";

function isKind(value: string): value is Kind {
  return value === "vendors" || value === "locations" || value === "clients" || value === "gear";
}

function problemsOf(summary: ImportSummary) {
  return summary.outcomes
    .filter((o) => o.status !== "created" && o.status !== "updated")
    .slice(0, MAX_REPORTED_PROBLEMS);
}

async function POST_inner(
  request: Request,
  context: { params: Promise<{ kind: string }> },
) {
  const auth = await requireAdminUser({ adminOnly: true });
  if (auth instanceof NextResponse) return auth;

  const { kind } = await context.params;
  if (!isKind(kind)) {
    return NextResponse.json(
      { error: "Unknown import type. Use /api/admin/import/vendors, /locations, /clients or /gear." },
      { status: 404 },
    );
  }

  const startedAt = Date.now();
  try {
    const form = await request.formData();
    const file = form.get("file");
    if (!(file instanceof File)) {
      return NextResponse.json(
        { error: "Missing file field. Send multipart/form-data with `file`." },
        { status: 400 },
      );
    }
    if (file.size === 0) {
      return NextResponse.json({ error: "File is empty." }, { status: 400 });
    }
    if (file.size > MAX_FILE_BYTES) {
      return NextResponse.json(
        {
          error: `File too large (${file.size.toLocaleString()} bytes). Limit is ${MAX_FILE_BYTES.toLocaleString()} bytes.`,
        },
        { status: 413 },
      );
    }

    const text = await file.text();
    // Parse and apply in ONE branch per kind. Splitting them into two
    // separate ternaries loses the correlation between the parsed row type
    // and the apply function that consumes it.
    let run: () => Promise<{ summary: ImportSummary; ignoredColumns: string[] }>;
    try {
      if (kind === "vendors") {
        const parsed = parseVendorCsv(text);
        run = async () => ({
          summary: await applyVendorImport(parsed.rows),
          ignoredColumns: parsed.ignoredColumns,
        });
      } else if (kind === "gear") {
        const parsed = parseGearCsv(text);
        run = async () => ({
          summary: await applyGearImport(parsed.rows),
          ignoredColumns: parsed.ignoredColumns,
        });
      } else if (kind === "clients") {
        const parsed = parseClientCsv(text);
        run = async () => ({
          summary: await applyClientImport(parsed.rows),
          ignoredColumns: parsed.ignoredColumns,
        });
      } else {
        const parsed = parseLocationCsv(text);
        run = async () => ({
          summary: await applyLocationImport(parsed.rows),
          ignoredColumns: parsed.ignoredColumns,
        });
      }
    } catch (parseError) {
      logError({ route: `POST /api/admin/import/${kind}`, phase: "parse" }, parseError);
      // BulkImportParseError messages are authored producer-facing copy.
      // Anything else (csv-parse internals) gets generic copy, so raw library
      // text never reaches the browser.
      return NextResponse.json(
        {
          error:
            parseError instanceof BulkImportParseError
              ? parseError.message
              : "The file could not be read. Export your spreadsheet as CSV and try again.",
        },
        { status: 400 },
      );
    }

    const { summary, ignoredColumns } = await run();

    return NextResponse.json({
      kind,
      created: summary.created,
      updated: summary.updated,
      invalid: summary.invalid,
      duplicate: summary.duplicate,
      failed: summary.failed,
      problems: problemsOf(summary),
      problemsTruncated:
        summary.invalid + summary.duplicate + summary.failed > MAX_REPORTED_PROBLEMS,
      ignoredColumns,
      durationMs: Date.now() - startedAt,
    });
  } catch (error) {
    // A write-gated (read-only billing) tenant surfaces here if the very first
    // category write throws before any row outcome is recorded.
    if (error instanceof Error && error.name === "TenantScopeWriteError") {
      return NextResponse.json(
        { error: "This workspace is read-only. Reactivate the plan to import." },
        { status: 402 },
      );
    }
    logError({ route: `POST /api/admin/import/${kind}` }, error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

// PE seam: the route body runs inside the tenant scope (lib/route-tenant).
export const POST = withTenantRoute(POST_inner);
