import { withTenantRoute } from "@/lib/route-tenant";
import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAdminUser } from "@/lib/admin-auth";
import { withTenant } from "@/lib/tenant-context";
import { parseContactsFile } from "@/lib/contacts-import-file";
import {
  upsertPersonFromCandidate,
  type ContactCandidate,
} from "@/lib/contacts-dedup";
import {
  fetchIcloudAddressBook,
  selectVcards,
  IcloudContactsError,
} from "@/lib/icloud-contacts";
import { prisma } from "@/lib/prisma";
import { logError, logInfo } from "@/lib/logger";

/**
 * Direct import from Apple Contacts through iCloud (lib/icloud-contacts.ts).
 *
 * One POST, two modes, because the sheet asks twice:
 *   mode "lists"  -> { total, lists: [{ id, name, count }] } so the producer
 *                    can pick everyone or one list
 *   mode "import" -> the same summary shape the file upload and Google sync
 *                    return, so the sheet's one result panel serves it
 *
 * The Apple ID and app-specific password arrive in the body, are used for
 * this request's calls to iCloud, and are dropped. They are never written
 * to the database and never logged: errors are logged by code only.
 */

export const maxDuration = 300;

const bodySchema = z.object({
  mode: z.enum(["lists", "import"]),
  appleId: z.string().trim().email().max(320),
  appPassword: z.string().trim().min(8).max(64),
  listId: z.string().max(200).nullable().optional(),
});

async function POST_inner(request: Request) {
  const auth = await requireAdminUser();
  if (auth instanceof NextResponse) return auth;

  const startedAt = Date.now();
  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Enter your Apple ID email and an app-specific password." },
      { status: 400 },
    );
  }
  const { mode, appleId, appPassword } = parsed.data;
  const listId = parsed.data.listId ?? null;

  try {
    const book = await fetchIcloudAddressBook({ appleId, appPassword });
    // Success breadcrumb: counts only, no names or card contents. Proves the
    // discovery hops completed and how much the account holds.
    logInfo(
      { route: "POST /api/admin/contacts/icloud", phase: mode },
      `icloud reached: ${book.people.size} people, ${book.lists.length} lists`,
    );

    if (mode === "lists") {
      return NextResponse.json({
        total: book.people.size,
        lists: book.lists.map((list) => ({
          id: list.id,
          name: list.name,
          count: list.memberUids.filter((uid) => book.people.has(uid)).length,
        })),
      });
    }

    const text = selectVcards(book, listId);
    if (text === null) {
      return NextResponse.json(
        { error: "That list is no longer in your Apple Contacts." },
        { status: 404 },
      );
    }
    const summary = {
      format: "icloud",
      fetched: 0,
      created: 0,
      filled: 0,
      unchanged: 0,
      skipped: 0,
      failed: 0,
    };
    if (text.trim() !== "") {
      const parseResult = parseContactsFile(text);
      summary.fetched = parseResult.candidates.length;
      summary.skipped = parseResult.errors.length;
      await withTenant({ tenantId: auth.tenantId }, async () => {
        for (const candidate of parseResult.candidates) {
          try {
            const upsert = await upsertPersonFromCandidate(
              prisma,
              auth.tenantId,
              candidate as ContactCandidate,
            );
            if (upsert.outcome === "created") summary.created += 1;
            else if (upsert.outcome === "filled") summary.filled += 1;
            else summary.unchanged += 1;
          } catch (rowError) {
            summary.failed += 1;
            logError(
              { route: "POST /api/admin/contacts/icloud", phase: "upsert-row" },
              rowError,
            );
          }
        }
      });
    }
    return NextResponse.json({ ...summary, durationMs: Date.now() - startedAt });
  } catch (error) {
    if (error instanceof IcloudContactsError) {
      // Authored user-facing copy. Logged by code so the request body,
      // which carries the password, never reaches the log.
      logError(
        { route: "POST /api/admin/contacts/icloud", phase: mode },
        new Error(`icloud ${error.code}${error.stage ? `/${error.stage}` : ""}`),
      );
      return NextResponse.json(
        { error: error.message },
        { status: error.code === "auth" ? 422 : 502 },
      );
    }
    logError({ route: "POST /api/admin/contacts/icloud", phase: mode }, error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

// PE seam: the body runs inside the tenant scope (lib/route-tenant).
export const POST = withTenantRoute(POST_inner);
