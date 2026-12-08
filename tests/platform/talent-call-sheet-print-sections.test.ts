/**
 * A talent call sheet is the document the person making branded content
 * receives. Everything the producer fills in has to reach them.
 *
 * It did not. lib/talent-call-sheet-print.tsx rendered the call table, the
 * location, wardrobe, meals, weather and the hospital, and dropped 23 columns
 * the editor writes and the producer's own view of the sheet displays back to
 * them: the Wi-Fi and file transfer details, the brand rep, the social
 * coordinator, the compliance contact, the product staging lead, the embargo,
 * the approved hashtags, the posting protocol, and every per-talent field
 * including the on-set liaison and the content capture window.
 *
 * The on-set liaison was the sharpest of them. The disclaimer printed at the
 * foot of the sheet tells talent to contact that person, so the document named
 * someone to call and then refused to say who they were.
 *
 * The guard is by content, not by heading: asserting on a section title would
 * pass against an empty table. Every string below is one a producer typed.
 */
import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";

import { startDatabase, type EphemeralDb } from "./helpers/ephemeral-db";
import { deleteTenant } from "../../scripts/delete-tenant";

/** Sheet-level values, each typed into a labelled field on the editor. */
const SHEET = {
  wifiNetwork: "LoneStar-Set",
  wifiPassword: "Bluebonnet2026",
  fileTransferMethod: "Frame.io",
  fileTransferLink: "https://transfer.example.invalid/lone-star",
  brandRepName: "Dana Ruiz",
  brandRepPhone: "214-555-0140",
  socialCoordinatorName: "Priya Nair",
  socialCoordinatorPhone: "214-555-0141",
  complianceContactName: "Marcus Webb",
  complianceContactPhone: "214-555-0142",
  embargoNotes: "Nothing public before the April 2 announcement",
  approvedHashtags: "#LoneStarSpring #Sponsored",
  postingProtocol: "Send drafts to compliance, then post after approval",
  productStagingLead: "Elena Cruz",
};

/** Per-talent values, typed on that talent's own row. */
const TALENT = {
  onSetLiaison: "Sam Ortiz",
  onSetLiaisonPhone: "214-555-0143",
  contentCaptureLocation: "North stage, blue cyc",
  contentCaptureCrewSupport: "One AC and a sound assist",
  contentCaptureNotes: "Vertical only for the social cutdowns",
  draftSubmissionDeadline: "April 1, 5pm CT",
};

describe("printed talent call sheet carries every field the producer filled in", () => {
  let db: EphemeralDb | null = null;

  before(async () => {
    db = await startDatabase();
    if (db) {
      // Prisma resolves its datasource from these, not DATABASE_URL.
      process.env.POSTGRES_PRISMA_URL = db.url;
      process.env.POSTGRES_URL_NON_POOLING = db.url;
    }
  });

  after(async () => {
    await db?.stop();
  });

  test("renders connectivity, brand contacts, publishing rules and per-talent detail", async (t) => {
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
      import("../../lib/talent-call-sheet-print"),
    ]);

    const tenant = await prismaUnsafe.tenant.create({
      data: { slug: `tcs-print-${Date.now()}`, name: "Talent Print Co" },
    });
    const tenantId = tenant.id;

    const sheetId = await withTenant({ tenantId }, async () => {
      const { prisma } = await import("../../lib/prisma");
      const client = await prisma.client.create({
        data: { tenantId, name: "Northstar Home Energy" },
      });
      const project = await prisma.project.create({
        data: { tenantId, clientId: client.id, name: "Talent Print Film" },
      });
      const sheet = await prisma.talentCallSheet.create({
        data: {
          tenantId,
          projectId: project.id,
          shootDate: new Date("2026-08-11T12:00:00.000Z"),
          generalCallTime: "07:30",
          ...SHEET,
          talentCalls: {
            create: [
              {
                tenantId,
                name: "Sofia Reyes",
                callTime: "08:00",
                contentCaptureStart: "10:00",
                contentCaptureEnd: "14:00",
                realTimePostingAllowed: true,
                ...TALENT,
              },
              {
                // Second talent, checkbox untouched. Boolean @default(false)
                // means a false is indistinguishable from a producer who never
                // opened it, so the sheet must not print a posting rule here.
                tenantId,
                name: "Wes Tran",
                callTime: "09:00",
              },
            ],
          },
        },
      });
      return sheet.id;
    });

    const tcs = await withTenant({ tenantId }, async () => {
      const { prisma } = await import("../../lib/prisma");
      return prisma.talentCallSheet.findFirst({
        where: { id: sheetId },
        include: printMod.TALENT_CALL_SHEET_PRINT_INCLUDE,
      });
    });
    assert.ok(tcs, "seeded talent call sheet did not load");

    const element = await printMod.TalentCallSheetPrintBody({
      tcs: tcs!,
      brand: {
        companyName: "Talent Print Co",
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

    for (const [field, value] of Object.entries({ ...SHEET, ...TALENT })) {
      assert.ok(
        html.includes(value),
        `talent call sheet is missing ${field}: "${value}". ` +
          "Talent carry this document; a field that does not print does not exist.",
      );
    }

    // Stored as "10:00" and "14:00", printed through formatTime.
    assert.ok(
      html.includes("10:00 AM") && html.includes("2:00 PM"),
      "the content capture window did not print",
    );

    // One talent opted in, so the phrase appears once and only once.
    assert.equal(
      html.split("Real-time posting").length - 1,
      1,
      "a posting rule printed for the talent whose checkbox was never touched. " +
        "realTimePostingAllowed defaults to false, so printing on a false " +
        "states a restriction the producer never chose.",
    );

    await deleteTenant(tenantId);
  });
});
