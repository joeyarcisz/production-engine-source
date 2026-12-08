/**
 * A signed crew deal memo IS the booking.
 *
 * The Crew tab sends the producer to the deal memo with the roster line in
 * the URL, the form carried it, and the create route dropped it: Document had
 * no place to keep the line, so when the crew member signed, nothing could
 * find the row to advance. The producer then set the line to booked by hand,
 * or forgot, and the roster read "held" for someone who had signed a memo.
 * The donor books the line on signature (app/api/d/[token]/route.ts,
 * crewDealMemoBooking). This is the same contract here:
 *
 *  1. The create route keeps the roster line on the document, and only a line
 *     on the same project.
 *  2. Signing a crew deal memo advances a held, suggested or status-less line
 *     to booked and writes its budget line. Booked, paid and cancelled lines
 *     stay where the producer put them. Other templates change nothing.
 *  3. The sign route calls that step after the signature is committed.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { startDatabase } from "./helpers/ephemeral-db";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const read = (file: string) => readFileSync(path.join(ROOT, file), "utf8");

test("the form sends the roster line, the create route keeps it, the sign route books it", () => {
  assert.match(read("components/documents/DocumentCreator.tsx"), /projectCrewId: isCrewDocument \? projectCrewId \|\| null : null/);
  assert.match(read("lib/document-create-input.ts"), /projectCrewId: z\.string\(\)\.min\(1\)\.nullable\(\)\.optional\(\)/);
  const create = read("app/api/documents/route.ts");
  assert.match(create, /prisma\.projectCrew\.findFirst\(\{\s*where: \{ id: data\.projectCrewId/, "the line is looked up in the caller's tenant before it is stored");
  assert.match(create, /projectCrewId,\s*formData/, "the line is written on the document");
  const sign = read("app/api/doc/[token]/sign/route.ts");
  assert.match(sign, /select: \{ slug: true, isExternal: true/, "the sign route reads the template slug it decides on");
  assert.match(sign, /await bookRosterLineForSignedDealMemo\(document\)/);
  const commit = sign.indexOf("await prisma.$transaction(");
  const book = sign.indexOf("await bookRosterLineForSignedDealMemo(document)");
  assert.ok(commit > 0 && book > commit, "the line is booked after the signature is committed, never inside it");
  assert.match(read("prisma/migrations/20260922000000_document_project_crew/migration.sql"), /ADD COLUMN "projectCrewId" TEXT/);
});

test("signing a crew deal memo books the roster line it was written for", async (t) => {
  const db = await startDatabase();
  if (!db) {
    if (process.env.CI) {
      throw new Error("the deal-memo booking proof could not start a database; do not skip it in CI.");
    }
    t.skip("no database available (TEST_DATABASE_URL unset, pglite-socket unavailable)");
    return;
  }
  process.env.POSTGRES_PRISMA_URL = db.url;
  process.env.POSTGRES_URL_NON_POOLING = db.url;

  try {
    const { prismaUnsafe } = await import("../../lib/prisma");
    const { withTenant } = await import("../../lib/tenant-context");
    const { bookRosterLineForSignedDealMemo } = await import("../../lib/project-crew-deal-memo");

    const tenant = await prismaUnsafe.tenant.create({ data: { slug: "memo-books", name: "Memo Books" } });
    const asTenant = <T,>(fn: () => T | Promise<T>) => withTenant({ tenantId: tenant.id }, fn);
    const client = await prismaUnsafe.client.create({ data: { tenantId: tenant.id, name: "Unassigned", isDefault: true } });
    const project = await prismaUnsafe.project.create({ data: { tenantId: tenant.id, clientId: client.id, name: "Spot" } });
    const line = (status: "suggested" | "held" | "booked" | "cancelled" | "paid" | null, name: string) =>
      prismaUnsafe.projectCrew.create({
        data: { tenantId: tenant.id, projectId: project.id, name, role: "Gaffer", dayRateCents: 65000, bookingStatus: status },
      });
    const memo = { slug: "crew-deal-memo" };
    const statusOf = async (id: string) => (await prismaUnsafe.projectCrew.findUniqueOrThrow({ where: { id } })).bookingStatus;

    // (2a) held -> booked, and the budget line follows.
    const held = await line("held", "Rosa Delgado");
    assert.equal(await asTenant(() => bookRosterLineForSignedDealMemo({ projectCrewId: held.id, template: memo })), true);
    assert.equal(await statusOf(held.id), "booked");
    const budgetLine = await prismaUnsafe.budgetLineItem.findFirst({ where: { sourceProjectCrewId: held.id } });
    assert.ok(budgetLine, "a booked line is on the sourcing budget");
    assert.equal(budgetLine.unitRateCents, 65000);

    // (2b) suggested and status-less lines advance too; SQL IN alone would skip the null one.
    const suggested = await line("suggested", "Sam Ortiz");
    const fromCrm = await line(null, "Lee Park");
    assert.equal(await asTenant(() => bookRosterLineForSignedDealMemo({ projectCrewId: suggested.id, template: memo })), true);
    assert.equal(await asTenant(() => bookRosterLineForSignedDealMemo({ projectCrewId: fromCrm.id, template: memo })), true);
    assert.equal(await statusOf(suggested.id), "booked");
    assert.equal(await statusOf(fromCrm.id), "booked");

    // (2c) paid and cancelled are the producer's decisions; booked is already there.
    for (const status of ["paid", "cancelled", "booked"] as const) {
      const row = await line(status, `Stays ${status}`);
      assert.equal(await asTenant(() => bookRosterLineForSignedDealMemo({ projectCrewId: row.id, template: memo })), false);
      assert.equal(await statusOf(row.id), status);
    }

    // (2d) Any other template, or a memo with no line, changes nothing.
    const untouched = await line("held", "Not a memo");
    assert.equal(await asTenant(() => bookRosterLineForSignedDealMemo({ projectCrewId: untouched.id, template: { slug: "crew-invoice" } })), false);
    assert.equal(await asTenant(() => bookRosterLineForSignedDealMemo({ projectCrewId: null, template: memo })), false);
    assert.equal(await statusOf(untouched.id), "held");

    // (1) The document keeps the line: the column exists and the FK holds.
    const template = await prismaUnsafe.documentTemplate.create({
      data: { tenantId: tenant.id, name: "Crew Deal Memo", slug: "crew-deal-memo", category: "CREW", description: "Lock crew role, rate, dates, and working terms.", requiresSignature: true, isExternal: true, fieldSchema: { sections: [] } },
    });
    const document = await prismaUnsafe.document.create({
      data: { tenantId: tenant.id, templateId: template.id, projectId: project.id, projectCrewId: held.id },
    });
    assert.equal((await prismaUnsafe.document.findUniqueOrThrow({ where: { id: document.id } })).projectCrewId, held.id);
  } finally {
    await db.stop();
  }
});
