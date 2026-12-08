/**
 * A call sheet is a SAFETY document. Everything a producer fills in has to
 * reach the person carrying it.
 *
 * It did not. CALL_SHEET_PRINT_INCLUDE in lib/call-sheet-print.tsx fetched
 * only project, crewCalls, scheduleDay and shootDaySchedule, so six of the
 * editor's per-call-sheet tables never rendered on the printed sheet or the
 * crew-facing /cs/[token] view: key contacts, cast calls, meals,
 * vehicles, production notes, and emergency contacts. The seeded example sheet
 * printed 2,424 characters carrying none of them. Emergency contacts missing
 * from a call sheet is a safety failure; missing cast times and transport are
 * production failures.
 *
 * Two guards, because either alone is escapable:
 *
 *  1. CONTENT. Seed a call sheet with a row in every one of those tables,
 *     render the real CallSheetPrintBody, and assert the crew-facing HTML
 *     contains the actual strings a producer typed. Asserting on section
 *     headings would pass against an empty table.
 *  2. STRUCTURE. Every `CallSheetX[]` relation on model CallSheet must either
 *     be fetched by the print include or be listed below with a reason, so a
 *     new per-call-sheet table forces a deliberate decision about whether crew
 *     see it. Ported from GLM Admin __tests__/call-sheet-print-include.test.ts
 *     (donor commit 56c54053).
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { after, before, describe, test } from "node:test";

import { startDatabase, type EphemeralDb } from "./helpers/ephemeral-db";
import { deleteTenant } from "../../scripts/delete-tenant";

const REPO_ROOT = process.cwd();
const SCHEMA = readFileSync(
  path.join(REPO_ROOT, "prisma/schema.prisma"),
  "utf8",
);
const PRINT_SOURCE = readFileSync(
  path.join(REPO_ROOT, "lib/call-sheet-print.tsx"),
  "utf8",
);

// ─────────────────────────────────────────────────────────────
// 2 · Structural guard (no database needed)
// ─────────────────────────────────────────────────────────────

/** Child tables that intentionally do NOT print, with the reason. */
const NOT_DOCUMENT_CONTENT: Record<string, string> = {
  recipients:
    "CallSheetRecipient is the distribution ledger (who was emailed, who viewed, who confirmed). Producer telemetry, not content on the document crew receive.",
};

function printIncludeSource(): string {
  const start = PRINT_SOURCE.indexOf("export const CALL_SHEET_PRINT_INCLUDE");
  assert.ok(start > -1, "CALL_SHEET_PRINT_INCLUDE not found");
  const end = PRINT_SOURCE.indexOf(
    "} satisfies Prisma.CallSheetInclude",
    start,
  );
  assert.ok(end > start, "CALL_SHEET_PRINT_INCLUDE terminator not found");
  return PRINT_SOURCE.slice(start, end);
}

/**
 * List `Target[]` relations declared on `model CallSheet`. A per-call-sheet
 * child table the editor appends rows to is always a list; scalars, enums and
 * to-one links are not row collections.
 */
function callSheetListRelations(): { field: string; target: string }[] {
  const match = SCHEMA.match(/^model CallSheet \{$([\s\S]*?)^\}$/m);
  assert.ok(match, "model CallSheet not found in prisma/schema.prisma");
  const relations: { field: string; target: string }[] = [];
  for (const rawLine of match![1].split("\n")) {
    const line = rawLine.trim();
    if (!line || line.startsWith("//") || line.startsWith("@@")) continue;
    const m = line.match(/^(\w+)\s+([A-Z]\w*)\[\]/);
    if (m) relations.push({ field: m[1], target: m[2] });
  }
  return relations;
}

describe("call sheet print include covers every editable section", () => {
  const include = printIncludeSource();
  const relations = callSheetListRelations();

  test("finds the per-call-sheet child tables in the schema", () => {
    // Sanity: if this drops to zero the parse broke and every other assertion
    // in this block would pass vacuously.
    const children = relations.filter(
      (r) => r.target.startsWith("CallSheet") && r.target !== "CallSheet",
    );
    assert.ok(
      children.length >= 6,
      `expected at least 6 CallSheet child tables, parsed ${children.length}`,
    );
  });

  test("fetches every CallSheet child table that carries document content", () => {
    const missing: string[] = [];
    for (const { field, target } of relations) {
      if (!target.startsWith("CallSheet") || target === "CallSheet") continue;
      if (NOT_DOCUMENT_CONTENT[field]) continue;
      if (!new RegExp(`\\b${field}\\s*:`).test(include)) missing.push(field);
    }
    assert.deepEqual(
      missing,
      [],
      `CALL_SHEET_PRINT_INCLUDE does not fetch ${missing.join(", ")}. ` +
        "Crew cannot see what is not fetched. Add it to the include and render " +
        "it, or list it in NOT_DOCUMENT_CONTENT with a reason.",
    );
  });
});

// ─────────────────────────────────────────────────────────────
// 1 · Content guard (renders the real component against a real DB)
// ─────────────────────────────────────────────────────────────

/**
 * The exact strings a producer typed into each section. Every one of these must
 * survive the trip to the printed page.
 */
const SEEDED = {
  keyContactName: "Dana Whitfield",
  castActor: "Sofia Reyes",
  castCharacter: "Host",
  mealVendor: "Fictional Kitchen",
  mealNote: "Two vegan, one gluten free",
  vehicle: "Passenger SUV",
  vehicleAssignment: "Talent pickup and return",
  productionNote: "Confirm de-energized demo unit before the crew arrives",
  emergencyLabel: "Set Medic",
  emergencyInfo: "Kelly Ramos 555-0142",
  crewName: "Avery Brooks",
  crewNote: "Camera prep complete by 7:30",
  blockTitle: "Crew call and camera load-in",
  blockDescription: "Meet at the loading dock for equipment check-in",
};

/**
 * The producer's own crew roster on the project Crew tab edits ProjectCrew.notes
 * in the same row as dayRateCents and kitFeeCents, so that column holds deal
 * terms. The print pulls names from that roster, and pulling the note with them
 * would hand every crew member somebody else's rate. The person prints; their
 * note does not.
 */
const ROSTER_CREW_NAME = "Wes Tran";
const ROSTER_PRIVATE_NOTE = "Negotiated 1200 day rate, do not discuss on set";

describe("printed call sheet carries every section crew rely on", () => {
  let db: EphemeralDb | null = null;

  before(async () => {
    db = await startDatabase();
    if (db) {
      // Prisma resolves its datasource from these, not DATABASE_URL. Setting
      // the wrong one silently points the suite at the developer's own
      // database (tests/platform/client-options-transaction.integration.test.ts).
      process.env.POSTGRES_PRISMA_URL = db.url;
      process.env.POSTGRES_URL_NON_POOLING = db.url;
    }
  });

  after(async () => {
    await db?.stop();
  });

  test("renders key contacts, cast, catering, transport, production and emergency rows", async (t) => {
    if (!db) {
      t.skip("no database available; set TEST_DATABASE_URL");
      return;
    }
    const [
      { prismaUnsafe },
      { withTenant },
      { createElement },
      { renderToStaticMarkup },
      printMod,
    ] = await Promise.all([
      import("../../lib/prisma"),
      import("../../lib/tenant-context"),
      import("react"),
      import("react-dom/server"),
      import("../../lib/call-sheet-print"),
    ]);

    const tenant = await prismaUnsafe.tenant.create({
      data: { slug: `cs-print-${Date.now()}`, name: "Print Guard Co" },
    });
    const tenantId = tenant.id;

    const callSheetId = await withTenant({ tenantId }, async () => {
      const { prisma } = await import("../../lib/prisma");
      const client = await prisma.client.create({
        data: { tenantId, name: "Northstar Home Energy" },
      });
      const project = await prisma.project.create({
        data: {
          tenantId,
          clientId: client.id,
          name: "Print Guard Film",
          director: "Ari Vance",
          producer: "Dana Whitfield",
          projectCrew: {
            create: [
              {
                tenantId,
                name: ROSTER_CREW_NAME,
                role: "Key Grip",
                dayRateCents: 120_000,
                notes: ROSTER_PRIVATE_NOTE,
              },
            ],
          },
        },
      });
      const sheet = await prisma.callSheet.create({
        data: {
          tenantId,
          projectId: project.id,
          shootDate: new Date("2026-08-11T12:00:00.000Z"),
          callTime: "07:00",
          crewCalls: {
            create: [
              {
                tenantId,
                name: SEEDED.crewName,
                role: "Director of Photography",
                callTime: "07:00",
                notes: SEEDED.crewNote,
              },
            ],
          },
          keyContacts: {
            create: [
              {
                tenantId,
                sortOrder: 0,
                role: "Producer",
                name: SEEDED.keyContactName,
                phone: "555-0101",
                email: "dana@example.invalid",
              },
            ],
          },
          castCalls: {
            create: [
              {
                tenantId,
                sortOrder: 0,
                actorName: SEEDED.castActor,
                characterName: SEEDED.castCharacter,
                pickupTime: "06:15",
                hmuCall: "07:00",
                onSetCall: "08:30",
              },
            ],
          },
          emergencyContacts: {
            create: [
              {
                tenantId,
                sortOrder: 0,
                label: SEEDED.emergencyLabel,
                info: SEEDED.emergencyInfo,
              },
            ],
          },
          meals: {
            create: [
              {
                tenantId,
                sortOrder: 0,
                meal: "Lunch",
                time: "13:00",
                vendor: SEEDED.mealVendor,
                notes: SEEDED.mealNote,
              },
            ],
          },
          vehicles: {
            create: [
              {
                tenantId,
                sortOrder: 0,
                vehicle: SEEDED.vehicle,
                assignment: SEEDED.vehicleAssignment,
                driver: "Sam Ortiz",
              },
            ],
          },
          productionNotes: {
            create: [{ tenantId, sortOrder: 0, body: SEEDED.productionNote }],
          },
        },
      });
      const day = await prisma.scheduleDay.create({
        data: { tenantId, projectId: project.id, date: new Date("2026-08-11T12:00:00Z"), startTime: "07:00" },
      });
      await prisma.shootDaySchedule.create({
        data: {
          tenantId, projectId: project.id, scheduleDayId: day.id, callSheetId: sheet.id,
          title: "Shoot day schedule",
          blocks: { create: { tenantId, blockType: "CREW_CALL", startTime: "07:00", endTime: "07:30", title: SEEDED.blockTitle, description: SEEDED.blockDescription } },
        },
      });
      return sheet.id;
    });

    const callSheet = await withTenant({ tenantId }, async () => {
      const { prisma } = await import("../../lib/prisma");
      return prisma.callSheet.findFirst({
        where: { id: callSheetId },
        include: printMod.CALL_SHEET_PRINT_INCLUDE,
      });
    });
    assert.ok(callSheet, "seeded call sheet did not load");

    const element = await printMod.CallSheetPrintBody({
      callSheet: callSheet!,
      brand: {
        companyName: "Print Guard Co",
        legalName: null,
        logoUrl: null,
        accentColor: null,
        email: null,
        showPoweredByOnPublicPages: false,
      },
    });
    const html = renderToStaticMarkup(
      createElement(function Wrapper() {
        return element;
      }),
    );

    for (const [field, value] of Object.entries(SEEDED)) {
      assert.ok(
        html.includes(value),
        `printed call sheet is missing ${field}: "${value}". ` +
          "Crew carry this document; a section that does not print does not exist.",
      );
    }

    assert.ok(
      html.includes(ROSTER_CREW_NAME),
      "the project roster still supplies crew names to the sheet",
    );
    assert.ok(
      !html.includes(ROSTER_PRIVATE_NOTE),
      "ProjectCrew.notes reached the crew-facing call sheet. That column is " +
        "edited beside dayRateCents and kitFeeCents, so printing it publishes " +
        "one person's rate negotiation to everyone carrying the document.",
    );

    await deleteTenant(tenantId);
  });
});
