import { withTenantRoute } from "@/lib/route-tenant";
import { NextResponse } from "next/server";
import { requireAdminUser } from "@/lib/admin-auth";
import { withTenant } from "@/lib/tenant-context";
import {
  parseContactsFile,
  ContactsFileParseError,
  type ContactImportFormat,
} from "@/lib/contacts-import-file";
import {
  upsertPersonFromCandidate,
  type ContactCandidate,
} from "@/lib/contacts-dedup";
import { prisma } from "@/lib/prisma";
import { logError } from "@/lib/logger";

/**
 * Producer-uploaded contact import. POST a multipart form with a `file` field
 * containing a .vcf (vCard) or .csv (Google Contacts CSV or Outlook CSV)
 * file. Returns the same summary shape the OAuth syncs return so the UI
 * can render one flash banner regardless of import source:
 *
 *   { format, fetched, created, filled, unchanged, skipped, failed, durationMs }
 *
 * Same dedup engine as the OAuth path (lib/contacts-dedup.ts), so a contact
 * already populated via Google sync earlier today won't get duplicated by a
 * vCard import this afternoon. Email > phone > name; producer-curated fields
 * are never overwritten.
 *
 * 10 MB file cap. Above that the producer probably exported a CSV of an
 * entire CRM, which is its own conversation.
 */

export const maxDuration = 300;

const MAX_FILE_BYTES = 10 * 1024 * 1024;

async function POST_inner(request: Request) {
  const auth = await requireAdminUser();
  if (auth instanceof NextResponse) return auth;

  const startedAt = Date.now();
  let format: ContactImportFormat | "unknown" = "unknown";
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
      return NextResponse.json(
        { error: "File is empty." },
        { status: 400 },
      );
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
    let parseResult;
    try {
      parseResult = parseContactsFile(text);
    } catch (parseError) {
      logError(
        { route: "POST /api/admin/contacts/upload", phase: "parse" },
        parseError,
      );
      // ContactsFileParseError messages are authored user-facing copy;
      // anything else (csv-parse internals, etc.) gets generic copy so
      // raw library text never reaches the browser.
      return NextResponse.json(
        {
          error:
            parseError instanceof ContactsFileParseError
              ? parseError.message
              : "The file could not be read. Upload a .vcf (vCard) or .csv export from Google Contacts, Outlook, or Apple Contacts.",
        },
        { status: 400 },
      );
    }
    format = parseResult.format;

    let created = 0;
    let filled = 0;
    let unchanged = 0;
    let failed = 0;
    const fetched = parseResult.candidates.length;
    // Per-row try/catch matches the OAuth path: one bad row shouldn't kill
    // the whole import. Failed rows are counted; the rest still land.
    await withTenant({ tenantId: auth.tenantId }, async () => {
      for (const candidate of parseResult.candidates) {
        try {
          const upsert = await upsertPersonFromCandidate(
            prisma,
            auth.tenantId,
            candidate as ContactCandidate,
          );
          if (upsert.outcome === "created") created += 1;
          else if (upsert.outcome === "filled") filled += 1;
          else unchanged += 1;
        } catch (rowError) {
          failed += 1;
          logError(
            {
              route: "POST /api/admin/contacts/upload",
              phase: "upsert-row",
              format,
            },
            rowError,
          );
        }
      }
    });

    return NextResponse.json({
      format,
      fetched,
      created,
      filled,
      unchanged,
      skipped: parseResult.errors.length,
      failed,
      // Truncated parser-error list so the UI has something to surface
      // ("3 rows skipped: ..."); cap to keep the payload small.
      parseErrors: parseResult.errors.slice(0, 10),
      durationMs: Date.now() - startedAt,
    });
  } catch (error) {
    logError(
      { route: "POST /api/admin/contacts/upload", format },
      error,
    );
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 },
    );
  }
}

// PE seam: the donor body runs inside the tenant scope (lib/route-tenant).
export const POST = withTenantRoute(POST_inner);
