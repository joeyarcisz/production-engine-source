/**
 * A seeded record must never look like the producer's own record.
 *
 * WHAT WENT WRONG
 * lib/example-project-seed.ts writes a fictional project across 77 tables into
 * every workspace at signup. Almost nothing said so. /app/people listed Avery
 * Brooks, Jordan Lee, Maya Chen, Riley Morgan and Sofia Reyes with roles, a
 * phone number and a next action, and nothing on the screen marked any of it as
 * invented. At the same moment the onboarding checklist read "Add the client
 * contact: not started", because lib/onboarding.ts correctly skips
 * `pe-example-` ids. The list and the checklist contradicted each other about
 * the same five rows.
 *
 * Even /app/production/projects, which reads correctly, only reads correctly by
 * accident: the row says "Guided Example" because that string is baked into the
 * seeded project's NAME. Rename the fixture and the label goes with it.
 *
 * WHAT IS PINNED HERE
 *  - one classifier, the `pe-example-` id prefix, and no second rule
 *  - the marker renders as a WORD, so it survives greyscale and colour blindness
 *  - every workspace list that can show a seeded row imports the marker
 *  - the removal path covers every model the seeder writes, in an order that
 *    cannot orphan a row, and this test fails if the two ever drift
 */
import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import test, { describe } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import ExampleRecordTag from "../../components/admin/ExampleRecordTag";
import {
  EXAMPLE_ID_PREFIX,
  EXAMPLE_ROW_LABEL,
  exampleRecordId,
  isExampleProject,
  isExampleRecordId,
} from "../../lib/example-project";
import {
  EXAMPLE_SUMMARY_GROUPS,
  EXAMPLE_TEARDOWN_ORDER,
} from "../../lib/example-project-removal";
import { EXAMPLE_JOB_DERIVED_MODELS, EXAMPLE_JOB_MODEL_ORDER } from "../../lib/example-jobs/types";

const read = (relative: string) =>
  readFileSync(join(process.cwd(), relative), "utf8");

/**
 * The hand-written seeders, in the order they run: the walkthrough, then the
 * Calendar holds it calls at its end.
 */
const SEEDERS = ["lib/example-project-seed.ts", "lib/example-calendar-seed.ts"];

/**
 * Every Prisma model the example seeders write, in the order each is first
 * written: the hand-written seeders' upserts as they appear in source, then
 * the job writer (lib/example-job-seed.ts), which runs last and walks
 * EXAMPLE_JOB_MODEL_ORDER, then EXAMPLE_JOB_DERIVED_MODELS.
 */
function seededModelsInWriteOrder(): string[] {
  const seen: string[] = [];
  for (const seeder of SEEDERS) {
    for (const hit of read(seeder).matchAll(
      /\bprisma\.([a-zA-Z]+)\.(?:upsert|create)\b/g,
    )) {
      if (!seen.includes(hit[1])) seen.push(hit[1]);
    }
  }
  for (const model of [...EXAMPLE_JOB_MODEL_ORDER, ...EXAMPLE_JOB_DERIVED_MODELS]) {
    if (!seen.includes(model)) seen.push(model);
  }
  return seen;
}

describe("one classifier, keyed on the id the seeder controls", () => {
  test("a seeded id is an example on every model, not only Project", () => {
    assert.ok(isExampleRecordId(exampleRecordId("tenant_1", "person-dp")));
    assert.ok(isExampleRecordId(exampleRecordId("", "call-sheet-day-1")));
    assert.ok(isExampleRecordId(`${EXAMPLE_ID_PREFIX}anything-at-all`));
  });

  test("a real cuid is never an example", () => {
    // The prefix is the whole rule precisely because `@default(cuid())` cannot
    // produce it. No name, note, or date is ever consulted.
    for (const id of [
      "clx8k2n4p0001abcd",
      "cm4h9x2q10000zzzz",
      "pe-exampl",
      "example-project",
      "",
    ]) {
      assert.equal(isExampleRecordId(id), false, id);
    }
  });

  test("a missing id is not an example", () => {
    assert.equal(isExampleRecordId(null), false);
    assert.equal(isExampleRecordId(undefined), false);
  });

  test("the project test and the record test are the same test", () => {
    // They were separate rules once. Two rules is how a row becomes a fixture
    // on one screen and real money on the next.
    const id = exampleRecordId("tenant_1", "project-walkthrough");
    assert.equal(isExampleProject(id), isExampleRecordId(id));
    assert.equal(isExampleProject("clx_real"), isExampleRecordId("clx_real"));
  });
});

describe("the marker is a word, not a colour", () => {
  test("it renders for a seeded id", () => {
    const markup = renderToStaticMarkup(
      createElement(ExampleRecordTag, {
        recordId: exampleRecordId("tenant_1", "person-dp"),
      }),
    );
    assert.match(markup, new RegExp(EXAMPLE_ROW_LABEL));
  });

  test("the label survives with every colour removed", () => {
    // Doctrine: status is language, not just colour. Strip every class and
    // style attribute; the reader must still be told.
    const markup = renderToStaticMarkup(
      createElement(ExampleRecordTag, {
        recordId: `${EXAMPLE_ID_PREFIX}client-northstar`,
      }),
    );
    const textOnly = markup.replace(/<[^>]+>/g, "").trim();
    assert.equal(textOnly, EXAMPLE_ROW_LABEL);
  });

  test("it carries an explanation, not just a word", () => {
    const markup = renderToStaticMarkup(
      createElement(ExampleRecordTag, {
        recordId: `${EXAMPLE_ID_PREFIX}crew-dp`,
      }),
    );
    assert.match(markup, /title="[^"]*guided example[^"]*"/);
  });

  test("it renders nothing at all for a real record", () => {
    assert.equal(
      renderToStaticMarkup(
        createElement(ExampleRecordTag, { recordId: "clx8k2n4p0001abcd" }),
      ),
      "",
    );
  });
});

describe("every workspace list that can show a seeded row marks it", () => {
  /**
   * Seeded record type -> the surface a new tenant opens to see it.
   *
   * Project-detail tabs are deliberately absent: inside
   * /app/production/projects/[id]/... the project header already says which
   * project you are in. The confusion this fixes is a WORKSPACE list, where a
   * seeded row sits next to the producer's own.
   */
  const SURFACES: ReadonlyArray<{ records: string; file: string }> = [
    { records: "Person", file: "app/app/people/PeopleListClient.tsx" },
    { records: "CrewMember", file: "components/admin/CrewTable.tsx" },
    {
      records: "CastMember",
      file: "app/app/production/cast/CastRosterClient.tsx",
    },
    {
      records: "Location",
      file: "app/app/locations/LocationDirectoryPanel.tsx",
    },
    {
      records: "LocationListing",
      file: "app/app/locations/LocationListingsPageClient.tsx",
    },
    { records: "Location (reference)", file: "app/app/reference/page.tsx" },
    { records: "Client", file: "app/app/clients/page.tsx" },
    {
      records: "Project",
      file: "app/app/production/projects/ProjectsPageClient.tsx",
    },
    {
      records: "CallSheet",
      file: "app/app/production/callsheets/CallSheetsPageClient.tsx",
    },
    {
      records: "ShotList",
      file: "app/app/production/shotlists/ShotListsPageClient.tsx",
    },
    { records: "Task", file: "app/app/production/tasks/TasksPageClient.tsx" },
    {
      records: "CalendarEvent + ScheduleDay",
      file: "app/app/production/calendar/CalendarPageClient.tsx",
    },
    { records: "Document", file: "components/documents/DocumentDashboard.tsx" },
    {
      records: "DocumentTemplate",
      file: "components/documents/DocumentCreator.tsx",
    },
    { records: "Permit", file: "app/app/pre-pro/permits/page.tsx" },
    { records: "Hold", file: "app/app/pre-pro/holds/page.tsx" },
    { records: "COIRecord", file: "app/app/pre-pro/coi/page.tsx" },
    { records: "TravelBooking", file: "app/app/pre-pro/travel/page.tsx" },
    { records: "Vendor", file: "app/app/vendors/page.tsx" },
    {
      records: "PurchaseOrder",
      file: "app/app/vendors/purchase-orders/page.tsx",
    },
    {
      records: "VendorCommitment",
      file: "app/app/vendors/commitments/page.tsx",
    },
    { records: "VendorQuote", file: "app/app/vendors/quotes/page.tsx" },
    { records: "VendorInvoice", file: "app/app/vendors/invoices/page.tsx" },
    {
      records: "VendorQuote + VendorCommitment + VendorInvoice (vendor detail)",
      file: "app/app/vendors/[id]/page.tsx",
    },
    { records: "Estimate", file: "app/app/estimates/EstimateList.tsx" },
    { records: "Brief", file: "app/app/project-engine/ProjectDraftsTable.tsx" },
    { records: "RightsWindow", file: "app/app/traffic/rights/page.tsx" },
    { records: "VersionVariant", file: "app/app/traffic/versions/page.tsx" },
    {
      records: "DeliveryReceipt + RightsWindow",
      file: "app/app/traffic/page.tsx",
    },
    {
      records: "VendorCloseout + PayrollCloseout",
      file: "app/app/wrap/closeouts/page.tsx",
    },
    {
      records: "TalentCallSheet",
      file: "app/app/production/talent-callsheets/TalentCallSheetsClient.tsx",
    },
  ];

  for (const surface of SURFACES) {
    test(`${surface.records} rows are marked on ${surface.file}`, () => {
      const source = read(surface.file);
      assert.match(
        source,
        /ExampleRecordTag/,
        `${surface.file} lists seeded ${surface.records} rows and must render the marker`,
      );
      assert.match(
        source,
        /<ExampleRecordTag\s+recordId=/,
        `${surface.file} must key the marker on the ROW's own id, not on a name`,
      );
    });
  }

  test("the finance lists keep the tag they already had", () => {
    // These predate this change and use the identical word through
    // EXAMPLE_ROW_LABEL / withExampleTag. Pinned so a refactor cannot leave the
    // money surfaces as the only unmarked lists in the product.
    for (const file of [
      "components/admin/finance/InvoicesTable.tsx",
      "components/admin/CrewInvoiceList.tsx",
    ]) {
      assert.match(read(file), /EXAMPLE_ROW_LABEL|withExampleTag/, file);
    }
  });

  test("the marker never invents a second rule from a name", () => {
    // The classifier was a `name.startsWith("[EXAMPLE]")` test once, and it
    // silently removed a producer's real job from their own backlog. No surface
    // may reintroduce a name heuristic.
    const banned = /\[EXAMPLE\]|name\.startsWith\(|includes\("\(Example\)"\)/;
    for (const surface of SURFACES) {
      assert.doesNotMatch(read(surface.file), banned, surface.file);
    }
  });
});

describe("removal covers the whole fixture and can be reversed by nothing else", () => {
  test("every model the seeder writes is in the teardown order", () => {
    const seeded = seededModelsInWriteOrder();
    assert.ok(seeded.length > 70, `parsed only ${seeded.length} seeded models`);
    const missing = seeded.filter(
      (model) => !(EXAMPLE_TEARDOWN_ORDER as readonly string[]).includes(model),
    );
    assert.deepEqual(
      missing,
      [],
      `the example seeders write these and lib/example-project-removal.ts would leave them behind: ${missing.join(", ")}`,
    );
  });

  test("the teardown order names nothing the seeder does not write", () => {
    const seeded = new Set(seededModelsInWriteOrder());
    const extra = EXAMPLE_TEARDOWN_ORDER.filter((model) => !seeded.has(model));
    assert.deepEqual(extra, [], `not part of the fixture: ${extra.join(", ")}`);
  });

  test("the teardown order is the exact reverse of the write order", () => {
    // This is the safety property, not a style preference: a child is always
    // written after its parent, so undoing back-to-front can never delete a row
    // another row still points at. Any other order risks a foreign-key refusal
    // partway through.
    assert.deepEqual(
      [...EXAMPLE_TEARDOWN_ORDER],
      seededModelsInWriteOrder().reverse(),
    );
  });

  test("the project is deleted before the records it depends on", () => {
    const order = EXAMPLE_TEARDOWN_ORDER as readonly string[];
    const at = (model: string) => order.indexOf(model);
    // Project.client is onDelete: Restrict, so the client cannot go first.
    assert.ok(at("project") < at("client"), "project before client");
    assert.ok(at("project") < at("contact"), "project before contact");
    assert.ok(at("project") < at("person"), "project before person");
    // ClientInvoice.project is Restrict too, so invoices go before the project.
    assert.ok(at("clientInvoice") < at("project"), "invoices before project");
    assert.ok(
      at("changeOrder") < at("project"),
      "change orders before project",
    );
    // ProjectLocation.location is Restrict.
    assert.ok(
      at("projectLocation") < at("location"),
      "join row before location",
    );
    // Document.template is Restrict.
    assert.ok(
      at("document") < at("documentTemplate"),
      "document before template",
    );
    // Role rows hang off Person.
    assert.ok(at("crewMember") < at("person"), "crew before person");
    assert.ok(at("castMember") < at("person"), "cast before person");
  });

  test("the readout groups only name models that are actually deleted", () => {
    const order = new Set<string>(EXAMPLE_TEARDOWN_ORDER);
    for (const group of EXAMPLE_SUMMARY_GROUPS) {
      for (const model of group.models) {
        assert.ok(
          order.has(model),
          `"${group.label}" counts ${model}, which removal never deletes`,
        );
      }
    }
  });

  test("removal runs in one transaction and re-checks before deleting", () => {
    const source = read("lib/example-project-removal.ts");
    // Half-deleting the fixture is worse than not deleting it: it leaves a
    // workspace with orphaned rows and no way to name what happened.
    assert.match(source, /\$transaction/);
    // The screen's preview can be stale by the time the button is pressed.
    assert.match(source, /ExampleRemovalBlockedError/);
    assert.match(
      source,
      /const preview = await previewExampleRemoval\(tenantId\);/,
    );
  });

  test("removal only ever deletes rows carrying the seeded prefix", () => {
    const source = read("lib/example-project-removal.ts");
    // Every deleteMany in the file must be filtered by the prefix. A bare
    // deleteMany here would empty a producer's table.
    const deletes = [...source.matchAll(/deleteMany\(\{[^}]*\}/g)];
    assert.ok(deletes.length > 0);
    for (const hit of deletes) {
      assert.match(hit[0], /where: \{ id: example \}/, hit[0]);
    }
    assert.match(source, /const example = \{ startsWith: EXAMPLE_ID_PREFIX \}/);
  });

  test("the onboarding hub survives removal without being touched", () => {
    // lib/onboarding.ts finds the example by query, not by a stored id, and
    // lib/onboarding-contract.ts drops the step when the query returns nothing.
    // Neither file is edited by this change; both are pinned so removal cannot
    // start pointing the hub at a deleted project.
    assert.match(
      read("lib/onboarding.ts"),
      /prisma\.project\.findFirst\(\{\s*where: \{ isExample: true, deletedAt: null \}/,
    );
    // The guard may carry additional conjuncts: it now also requires the
    // viewer to hold the Projects section, since the example IS a project and
    // both links into it are project URLs. What is pinned is that the presence
    // of the id is still a necessary condition, so a deleted example cannot
    // leave the hub linking a project that is gone.
    assert.match(
      read("lib/onboarding-contract.ts"),
      /if \(signals\.exampleProjectId(?: &&[^)]*)?\)/,
    );
  });
});
