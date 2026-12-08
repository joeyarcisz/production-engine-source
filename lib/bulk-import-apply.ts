import { prisma } from "@/lib/prisma";
import { requireTenant } from "@/lib/tenant-context";
import { EXAMPLE_ID_PREFIX } from "@/lib/example-project";
import type {
  ClientImportRow,
  GearImportRow,
  LocationImportRow,
  ParsedRow,
  VendorImportRow,
} from "@/lib/bulk-import-file";


const NOT_EXAMPLE = { not: { startsWith: EXAMPLE_ID_PREFIX } };
/**
 * Apply parsed import rows to the CURRENT tenant.
 *
 * TENANCY
 * Every function here calls `requireTenant()` and writes `tenantId` from that
 * context, never from the uploaded file, and never from a caller-supplied
 * argument. There is no parameter through which a caller could name another
 * tenant, so a malicious or malformed CSV has no reachable path to tenant B.
 * The Prisma scoping extension is the second wall: it filters every
 * `findFirst` and stamps every `create` with the same context tenantId.
 *
 * The one relation FK written here is `Vendor.categoryId`. Its value is never
 * client-supplied: it comes from a VendorCategory that this module itself
 * looked up or created INSIDE the tenant scope in the same request, so it
 * cannot point at another tenant's category row.
 *
 * TRANSACTION BOUNDARY: one row, one statement
 * Each row resolves to a single `create` or a single `update`, which Postgres
 * executes atomically on its own. There is deliberately NO file-wide
 * transaction: a 500-row upload where row 240 violates a constraint must
 * still land the other 499, because the producer's next move is to fix that
 * one line and re-upload. A file-wide transaction would roll all of it back;
 * a partially-applied multi-statement row would corrupt. One statement per
 * row gives neither failure mode.
 *
 * IDEMPOTENCY
 * `importKey` (unique per tenant, see prisma/schema.prisma) is matched first.
 * A second upload of the same file therefore updates in place. The donor used
 * an `externalId` column for this; PE's Vendor and Location models had no
 * such column, so the migration in this change adds `importKey` with
 * `@@unique([tenantId, importKey])` and the key is derived in
 * lib/bulk-import-file.ts.
 */

export type RowStatus = "created" | "updated" | "invalid" | "duplicate" | "failed";

export interface RowOutcome {
  line: number;
  name: string | null;
  status: RowStatus;
  /** Producer-facing explanation. Present for everything except created/updated. */
  message?: string;
}

export interface ImportSummary {
  created: number;
  updated: number;
  invalid: number;
  duplicate: number;
  failed: number;
  outcomes: RowOutcome[];
}

function emptySummary(): ImportSummary {
  return { created: 0, updated: 0, invalid: 0, duplicate: 0, failed: 0, outcomes: [] };
}

function record(summary: ImportSummary, outcome: RowOutcome): void {
  summary.outcomes.push(outcome);
  if (outcome.status === "created") summary.created += 1;
  else if (outcome.status === "updated") summary.updated += 1;
  else if (outcome.status === "invalid") summary.invalid += 1;
  else if (outcome.status === "duplicate") summary.duplicate += 1;
  else summary.failed += 1;
}

function rowErrorMessage(e: unknown): string {
  // Prisma error text can name columns and constraints. Producers get a
  // stable sentence instead; the route logs the real error.
  return e instanceof Error && e.name === "TenantScopeWriteError"
    ? "This workspace is read-only. Reactivate the plan to import."
    : "The row could not be saved.";
}

/** "Equipment Rental" -> "equipment-rental" */
function slugify(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
}

/**
 * Resolve one VendorCategory per distinct category label in the file,
 * creating any that are missing. Runs once up front rather than per row so a
 * 500-row file does not issue 500 category lookups, and so the resulting ids
 * are provably this tenant's.
 */
async function resolveCategories(
  labels: string[],
): Promise<Map<string, string>> {
  const tenantId = requireTenant().tenantId;
  const resolved = new Map<string, string>();
  for (const label of labels) {
    const slug = slugify(label);
    if (slug.length === 0) continue;
    // Tenant-scoped read: the extension AND-s { tenantId } into the where.
    // An import never reuses a fictional example category.
    const existing = await prisma.vendorCategory.findFirst({
      where: { slug, id: NOT_EXAMPLE },
      select: { id: true },
    });
    if (existing) {
      resolved.set(label, existing.id);
      continue;
    }
    try {
      const created = await prisma.vendorCategory.create({
        data: { tenantId, name: label, slug },
        select: { id: true },
      });
      resolved.set(label, created.id);
    } catch {
      // A concurrent import may have created it between the read and the
      // write. Re-read; if it still is not there, the row falls back to the
      // free-text `category` column, which is never null-checked downstream.
      const raced = await prisma.vendorCategory.findFirst({
        where: { slug, id: NOT_EXAMPLE },
        select: { id: true },
      });
      if (raced) resolved.set(label, raced.id);
    }
  }
  return resolved;
}

/**
 * Collapse rows that repeat an importKey within a single file. Without this
 * the second occurrence would race its own first occurrence and surface as an
 * opaque unique-constraint failure; instead the producer is told which line
 * duplicated which.
 */
function partitionDuplicates<T extends { importKey: string; name: string }>(
  rows: ParsedRow<T>[],
  summary: ImportSummary,
): { line: number; value: T }[] {
  const keep: { line: number; value: T }[] = [];
  const firstSeenAt = new Map<string, number>();
  for (const row of rows) {
    if (row.kind === "invalid") {
      record(summary, {
        line: row.line,
        name: row.name,
        status: "invalid",
        message: row.reason,
      });
      continue;
    }
    const seen = firstSeenAt.get(row.value.importKey);
    if (seen !== undefined) {
      record(summary, {
        line: row.line,
        name: row.value.name,
        status: "duplicate",
        message: `Same name as line ${seen}; only the first was imported.`,
      });
      continue;
    }
    firstSeenAt.set(row.value.importKey, row.line);
    keep.push({ line: row.line, value: row.value });
  }
  return keep;
}

export async function applyVendorImport(
  rows: ParsedRow<VendorImportRow>[],
): Promise<ImportSummary> {
  const tenantId = requireTenant().tenantId;
  const summary = emptySummary();
  const usable = partitionDuplicates(rows, summary);

  const labels = [
    ...new Set(
      usable
        .map((r) => r.value.category)
        .filter((c): c is string => c !== null && c.trim().length > 0),
    ),
  ];
  const categoryIds = await resolveCategories(labels);

  for (const { line, value } of usable) {
    // categoryId is OUR id, from resolveCategories above, read/created inside
    // this tenant's scope. Nothing here originates in the uploaded file.
    const categoryId = value.category ? (categoryIds.get(value.category) ?? null) : null;
    const fields = {
      name: value.name,
      category: value.category,
      categoryId,
      contactName: value.contactName,
      email: value.email,
      phone: value.phone,
      notes: value.notes,
    };
    try {
      const existing = await prisma.vendor.findFirst({
        where: { importKey: value.importKey },
        select: { id: true },
      });
      if (existing) {
        await prisma.vendor.update({ where: { id: existing.id }, data: fields });
        record(summary, { line, name: value.name, status: "updated" });
      } else {
        await prisma.vendor.create({
          data: { tenantId, importKey: value.importKey, ...fields },
        });
        record(summary, { line, name: value.name, status: "created" });
      }
    } catch (e) {
      record(summary, {
        line,
        name: value.name,
        status: "failed",
        message: rowErrorMessage(e),
      });
    }
  }
  return summary;
}

export async function applyLocationImport(
  rows: ParsedRow<LocationImportRow>[],
): Promise<ImportSummary> {
  const tenantId = requireTenant().tenantId;
  const summary = emptySummary();
  const usable = partitionDuplicates(rows, summary);

  for (const { line, value } of usable) {
    const fields = {
      name: value.name,
      address: value.address,
      city: value.city,
      state: value.state,
      zip: value.zip,
      region: value.region,
      description: value.description,
      contactName: value.contactName,
      contactPhone: value.contactPhone,
      contactEmail: value.contactEmail,
      notes: value.notes,
      // Already integer cents; lib/bulk-import-file.ts converted the file's
      // dollar column exactly once. No second multiplication here.
      dayRateCents: value.dayRateCents,
    };
    try {
      const existing = await prisma.location.findFirst({
        where: { importKey: value.importKey },
        select: { id: true },
      });
      if (existing) {
        await prisma.location.update({ where: { id: existing.id }, data: fields });
        record(summary, { line, name: value.name, status: "updated" });
      } else {
        await prisma.location.create({
          data: { tenantId, importKey: value.importKey, ...fields },
        });
        record(summary, { line, name: value.name, status: "created" });
      }
    } catch (e) {
      record(summary, {
        line,
        name: value.name,
        status: "failed",
        message: rowErrorMessage(e),
      });
    }
  }
  return summary;
}

/**
 * Clients are matched on their name, which is already unique per tenant
 * (`@@unique([tenantId, name])`), so a re-upload lands on the same rows with
 * no importKey column. The match ignores case so "Acme Films" in the file
 * finds "ACME Films" typed by hand instead of failing the unique index or
 * making a near-twin.
 *
 * A match never renames the client and never overwrites notes someone typed:
 * the file's notes land only where the client has none. The reserved
 * "Unassigned" client is refused outright.
 */
export async function applyClientImport(
  rows: ParsedRow<ClientImportRow>[],
): Promise<ImportSummary> {
  const tenantId = requireTenant().tenantId;
  const summary = emptySummary();
  const usable = partitionDuplicates(rows, summary);

  for (const { line, value } of usable) {
    try {
      const existing = await prisma.client.findFirst({
        where: { name: { equals: value.name, mode: "insensitive" } },
        select: { id: true, isDefault: true, notes: true },
      });
      if (existing?.isDefault) {
        record(summary, {
          line,
          name: value.name,
          status: "invalid",
          message: "This name is reserved by the workspace. Use a different client name.",
        });
        continue;
      }
      if (existing) {
        if (value.notes && !existing.notes?.trim()) {
          await prisma.client.update({
            where: { id: existing.id },
            data: { notes: value.notes },
          });
        }
        record(summary, { line, name: value.name, status: "updated" });
      } else {
        await prisma.client.create({
          data: { tenantId, name: value.name, notes: value.notes },
        });
        record(summary, { line, name: value.name, status: "created" });
      }
    } catch (e) {
      record(summary, {
        line,
        name: value.name,
        status: "failed",
        message: rowErrorMessage(e),
      });
    }
  }
  return summary;
}

/**
 * Gear is matched on SKU when the row has one (unique per tenant), otherwise
 * on the item name ignoring case. There is no importKey column, so this is
 * what makes a re-upload land on the same rows.
 *
 * A match writes only the cells the file actually filled: a blank rate in the
 * spreadsheet never wipes a rate typed on the page. `active` is never touched,
 * so retired gear stays retired.
 */
export async function applyGearImport(
  rows: ParsedRow<GearImportRow>[],
): Promise<ImportSummary> {
  const tenantId = requireTenant().tenantId;
  const summary = emptySummary();
  const usable = partitionDuplicates(rows, summary);

  for (const { line, value } of usable) {
    try {
      const existing =
        (value.sku
          ? await prisma.gearItem.findFirst({
              // An import never matches and overwrites fictional example gear.
              where: { sku: value.sku, id: NOT_EXAMPLE },
              select: { id: true },
            })
          : null) ??
        (await prisma.gearItem.findFirst({
          where: {
            name: { equals: value.name, mode: "insensitive" },
            id: NOT_EXAMPLE,
            // A name match must not steal a row that belongs to another SKU.
            ...(value.sku ? { sku: null } : {}),
          },
          select: { id: true },
        }));

      if (existing) {
        const filled = Object.fromEntries(
          Object.entries({
            category: value.category,
            sku: value.sku,
            description: value.description,
            ownerNotes: value.ownerNotes,
            quantity: value.quantity,
            dailyRateCents: value.dailyRateCents,
            replacementValueCents: value.replacementValueCents,
          }).filter(([, v]) => v !== null),
        );
        await prisma.gearItem.update({ where: { id: existing.id }, data: filled });
        record(summary, { line, name: value.name, status: "updated" });
      } else {
        await prisma.gearItem.create({
          data: {
            tenantId,
            name: value.name,
            category: value.category,
            sku: value.sku,
            description: value.description,
            ownerNotes: value.ownerNotes,
            quantity: value.quantity ?? 1,
            dailyRateCents: value.dailyRateCents,
            replacementValueCents: value.replacementValueCents,
          },
        });
        record(summary, { line, name: value.name, status: "created" });
      }
    } catch (e) {
      record(summary, {
        line,
        name: value.name,
        status: "failed",
        message: rowErrorMessage(e),
      });
    }
  }
  return summary;
}
