/**
 * A brand-new tenant's product IS its empty states, and they must teach.
 *
 * WHAT WENT WRONG
 * A workspace with no data reached about ninety screens whose entire answer was
 * that something was absent: "None yet.", "No bookings yet.", "No items found".
 * True, and useless. Almost every one of those tables is filled from SOMEWHERE
 * ELSE in the product, and nothing on the page said where, so the cross-project
 * roll-ups under /app/wrap, /app/traffic and /app/pre-pro were dead ends: a
 * producer could read every word on /app/wrap/collections and still not learn
 * that the aging figures are built from collection notes written on a project.
 *
 * Three were worse than bare. They rendered NOTHING:
 *   components/admin/KanbanBoard.tsx           empty stage filter, empty board
 *   .../invoicing/[invoiceId]/page.tsx         four headers over an empty tbody
 *   components/cinematography/…AIPanel.tsx     two guarded tables, no else
 *
 * WHAT THIS GUARD CHECKS
 * Two things, both structural rather than a pinned-copy check:
 *
 *   1. NO BARE ABSENCE. None of the converted surfaces may go back to a short
 *      "no X"-shaped string as its whole empty state. The bar is a sentence
 *      count, not exact wording, so the copy stays free to be edited.
 *   2. THE DEAD THREE STILL RENDER. Each of the three zero-length branches must
 *      exist, because the failure there was a missing branch, and a missing
 *      branch is invisible to TypeScript and to every render test that happens
 *      to have rows.
 *
 * WHY NOT ASSERT ON EmptyState USAGE
 * Some of these fixes are correctly one sentence of copy in place, not a
 * component: the call sheet panels already had a teaching voice in three of
 * their seven sections, and matching the neighbours beat importing a component
 * into a table cell. Requiring the component would have forced the wrong fix.
 */
import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import test, { describe } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { EmptyState } from "../../components/app/EmptyState";

const read = (relative: string) =>
  readFileSync(join(process.cwd(), relative), "utf8");

/**
 * Every file converted, and why it is pinned here.
 *
 * `bare` lists the exact strings that used to BE the empty state on that file.
 * They are the regression: if one comes back as a standalone paragraph, the
 * screen has gone back to reporting absence.
 */
const CONVERTED = [
  {
    file: "app/app/wrap/page.tsx",
    why: "Wrap landing. Both lists were 'None yet.', on the first wrap screen a producer opens.",
    bare: ["None yet."],
  },
  {
    file: "app/app/wrap/closeouts/page.tsx",
    why: "Read-only roll-up: closeouts are opened on a project, and the page never said so.",
    bare: ["None yet."],
  },
  {
    file: "app/app/wrap/collections/page.tsx",
    why: "Aging is built from collection notes, not invoices. Nothing anywhere said that.",
    bare: ["None yet."],
  },
  {
    file: "app/app/wrap/billing/page.tsx",
    why: "Readiness snapshots exist only after someone clicks Re-check; nothing runs on a schedule.",
    bare: ["No readiness checks run yet."],
  },
  {
    file: "app/app/wrap/actualization/page.tsx",
    why: "Summaries are a side effect of the billing readiness check and have no button of their own.",
    bare: ["No actualization summaries yet."],
  },
  {
    file: "app/app/wrap/issues/page.tsx",
    why: "The status filter always has a value, so 'No issues logged' was wrong under the other tabs.",
    bare: ["No issues logged."],
  },
  {
    file: "app/app/traffic/page.tsx",
    why: "Traffic landing. Deliveries and rights both said 'None yet.' with no route to either.",
    bare: ["None yet."],
  },
  {
    file: "app/app/traffic/qc/page.tsx",
    why: "QC passes open from a version page, two levels inside a project.",
    bare: ["None yet."],
  },
  {
    file: "app/app/traffic/rights/page.tsx",
    why: "Two sites, and the first is a 90-day horizon: empty there does not mean empty overall.",
    bare: ["None yet."],
  },
  {
    file: "app/app/traffic/versions/page.tsx",
    why: "Versions need a deliverable first, which is created on a different tab entirely.",
    bare: ["None yet."],
  },
  {
    file: "app/app/pre-pro/bookings/page.tsx",
    why: "A booking comes from confirming a hold or from the Crew tab. Neither is on this page.",
    bare: ["No bookings yet."],
  },
  {
    file: "app/app/pre-pro/holds/page.tsx",
    why: "Holds are the entry point to the whole pre-pro chain and the page explained none of it.",
    bare: ["No active holds."],
  },
  {
    file: "app/app/pre-pro/permits/page.tsx",
    why: "Read-only roll-up; permits are filed on a project's Pre-Pro tab.",
    bare: ["No permits on file."],
  },
  {
    file: "app/app/pre-pro/travel/page.tsx",
    why: "Read-only roll-up; travel and lodging are entered on a project's Travel tab.",
    bare: ["No travel or lodging bookings on file."],
  },
  {
    file: "app/app/library/page.tsx",
    why: "Was a dashed-border box, the generic empty state this codebase does not use.",
    bare: ["No company documents have been added yet."],
  },
  {
    file: "components/admin/board/BoardUnsortedTray.tsx",
    why: "'No unsorted items' explained neither what the tray is for nor why it stays empty.",
    bare: ["No unsorted items"],
  },
  {
    file: "app/app/production/projects/[id]/tabs/BudgetTab.tsx",
    why: "Deliverables gate all of Traffic; creator deals are a pricing shape producers have to be taught.",
    bare: [
      "No deliverables yet.",
      "No creator deals yet.",
      "No creator deliverables.",
      "No usage rights yet.",
      "No costs booked yet.",
      "No payment schedule is tracked yet.",
      "No vendor quotes are linked yet.",
      "No revenue ledger entries yet.",
    ],
  },
  {
    file: "app/app/production/projects/[id]/callsheets/[callSheetId]/CallSheetEditorExtras.tsx",
    why: "Four panels reported absence while three of their siblings in the same file taught.",
    bare: [
      "No meals planned yet.",
      "No vehicles assigned yet.",
      "No production notes yet.",
      "No emergency contacts yet.",
    ],
  },
  {
    file: "components/admin/KanbanBoard.tsx",
    why: "DEAD: a zero-opportunity workspace rendered no board region at all.",
    bare: [],
  },
  {
    file: "app/app/production/projects/[id]/invoicing/[invoiceId]/page.tsx",
    why: "DEAD: an invoice with no lines rendered four column headers over an empty body.",
    bare: [],
  },
  {
    file: "components/cinematography/CinematographyAIPanel.tsx",
    why: "DEAD: both tables guarded separately, so a plan with neither rendered a gap.",
    bare: [],
  },
  // The project tabs. This is the densest area in the product and the one a
  // producer lives in: seventeen tabs, nearly all of them a list of something
  // created elsewhere, and every one of them opening empty on a new project.
  {
    file: "app/app/production/projects/[id]/tabs/OverviewTab.tsx",
    why: "First screen of a project. Three roll-up rows reported absence while the records they count are made on three other tabs.",
    bare: ["No call sheets yet", "No shot lists yet", "No upcoming schedule days"],
  },
  {
    file: "app/app/production/projects/[id]/tabs/CreativeTab.tsx",
    why: "The reference strip and all three drawer panels are filled from one place, the + Add sheet, and none of them named it.",
    bare: [
      "No visual references attached.",
      "No shot lists yet.",
      "No storyboard frames attached.",
    ],
  },
  {
    file: "app/app/production/projects/[id]/tabs/SafetyTab.tsx",
    why: "Five lists a producer is legally exposed by, and none of them said what a row is for or what it protects.",
    bare: [
      "No emergency contacts added.",
      "No risks identified yet.",
      "No safety equipment added.",
      "No certifications on file.",
    ],
  },
  {
    file: "app/app/production/projects/[id]/tabs/CastTab.tsx",
    why: "Deliverables here are read-only: they are created on the Media tab, and the panel never said so.",
    bare: [
      "No cast assigned yet.",
      "No talent call sheets yet.",
      "No deliverables yet.",
    ],
  },
  {
    file: "app/app/production/projects/[id]/tabs/CrewTab.tsx",
    why: "The roster is the input to call sheets and payroll, so an empty one is where a new project actually stalls.",
    bare: ["No crew assigned yet."],
  },
  {
    file: "app/app/production/projects/[id]/tabs/EquipmentTab.tsx",
    why: "Two different ways to add a row, inventory and one-off, and the empty state named neither.",
    bare: ["No equipment assigned yet."],
  },
  {
    file: "app/app/production/projects/[id]/tabs/ScheduleTab.tsx",
    why: "Shoot days are the spine: call sheets, shot lists, travel and bookings all date against them.",
    bare: ["No shoot days scheduled yet."],
  },
  {
    file: "app/app/production/projects/[id]/tabs/ShotListsTab.tsx",
    why: "A shot list attached to a shoot day is what the Creative tab's coverage count reads, which was invisible here.",
    bare: ["No shot lists yet."],
  },
  {
    file: "app/app/production/projects/[id]/tabs/CallSheetsTab.tsx",
    why: "A call sheet pre-fills from a schedule day, and starting from blank instead is the slower path nobody was told about.",
    bare: ["No call sheets yet."],
  },
  {
    file: "app/app/production/projects/[id]/tabs/DocumentsTab.tsx",
    why: "Documents are generated from templates, never typed, and the empty state read as though a document were a file you upload.",
    bare: ["No documents linked to this project yet."],
  },
  {
    file: "components/admin/ActivityTimeline.tsx",
    why: "The crew record's whole history. Rows come from the log form above it and from sends the product writes itself.",
    bare: ["No activity recorded yet."],
  },
  {
    file: "components/admin/CrewQuickPanel.tsx",
    why: "Same timeline in the slide-over, where the log field is inches above and nothing said so.",
    bare: ["No activity yet."],
  },
  {
    file: "components/admin/OpportunityQuickPanel.tsx",
    why: "The momentum read on this panel is computed from these rows, so empty here silently weakens the deal signal.",
    bare: ["No history logged yet."],
  },
  {
    file: "components/admin/DeliverableMatrixTable.tsx",
    why: "Deliverable rows are written by the scope engine from the brief; an empty matrix means the brief named no platform.",
    bare: ["No deliverables defined yet."],
  },
  {
    file: "components/admin/ScopePacketView.tsx",
    why: "Seven sites. Risks, assumptions, and exclusions are what the price depends on, and Scope correction is the only way to add one.",
    bare: [
      "No critical risks flagged.",
      "No major assumptions declared.",
      "No exclusions declared.",
      "No scenarios generated.",
      "No assumptions declared.",
      "No explicit exclusions.",
      "No risks flagged.",
    ],
  },
  {
    file: "components/admin/FundingMilestoneList.tsx",
    why: "The add form is directly above and the page never connected the two.",
    bare: ["No milestones yet."],
  },
  {
    file: "components/admin/PermitRequirementList.tsx",
    why: "Was an <li> inside the list it was reporting on, with the Add requirement field right below.",
    bare: ["No requirements added yet."],
  },
  {
    file: "components/admin/PreferredRatesList.tsx",
    why: "Pricing memory is built from vendor invoices, which are logged on a different screen entirely.",
    bare: ["No prior rates recorded."],
  },
  {
    file: "components/admin/production/ShotExpandedSection.tsx",
    why: "Three sites. Cast, equipment, and creative refs each come from a project tab before they can reach a shot.",
    bare: [
      "No cast assigned to this shot.",
      "No equipment refs for this shot.",
      "No creative refs for this shot.",
    ],
  },
  {
    file: "components/admin/production/EquipmentDistributionModal.tsx",
    why: "The send list is the project's crew, booked on the Crew tab, and the modal cannot reach that tab.",
    bare: ["No crew assigned to this project."],
  },
  {
    file: "components/admin/shoot/DPRSetupLog.tsx",
    why: "Setup count against the clock is the day's pace signal; the log form is below.",
    bare: ["No setups planned yet."],
  },
  {
    file: "components/admin/shoot/DPRMealBreakLog.tsx",
    why: "Meal penalty is computed from these two stamps, so an empty log reads as no penalty owed.",
    bare: ["No meals logged yet."],
  },
  {
    file: "components/admin/shoot/DPRCompanyMoveLog.tsx",
    why: "Unlogged moves are why a day runs long with nothing on paper explaining it.",
    bare: ["No company moves logged yet."],
  },
  {
    file: "components/admin/wrap/WrapIssuesList.tsx",
    why: "Open a new issue sits on the same page and the log never pointed at it.",
    bare: ["No open issues for this project."],
  },
  {
    file: "components/admin/wrap/CrewPaymentPanel.tsx",
    why: "One row per crew booking. With no bookings there is nothing to mark paid, and the panel never said where bookings come from.",
    bare: ["No crew has been added to this project yet."],
  },
  {
    file: "components/admin/finance/InvoicePaymentLedger.tsx",
    why: "Balance due is read from this list, and the Record payment form only appears once the invoice leaves draft.",
    bare: ["No payments recorded."],
  },
  {
    file: "components/admin/finance/InvoicesTable.tsx",
    why: "Its DEFAULT emptyLabel is the whole empty state on /app/financials/invoices, a roll-up where no invoice can be raised.",
    bare: ["No invoices yet. Start one with New invoice."],
  },
  {
    file: "app/app/locations/LocationDirectoryPanel.tsx",
    why: "One string served both the empty directory and a failed search, so the fix had to split them first.",
    bare: ["No locations yet. Use New location to add the first one."],
  },
  {
    file: "app/app/project-engine/ProjectDraftsTable.tsx",
    why: "The first screen of the pipeline, and it never named New Intake or what an intake accepts.",
    bare: ["No deals yet. Start with a brief, email, deck text, or rough idea."],
  },
  {
    file: "app/app/estimates/EstimateList.tsx",
    why: "'Create your first one' with no route, and the status tabs made the same line wrong under a filter.",
    bare: ["No estimates yet. Create your first one."],
  },
  {
    file: "app/app/network/NetworkPageClient.tsx",
    why: "One line covered both a search miss and an empty network, so it taught neither.",
    bare: ["No resources match. Add one to grow the network."],
  },
  {
    file: "app/app/reference/page.tsx",
    why: "Locations and network are read-only here; the page never said where either is written.",
    bare: ["No locations yet.", "No network resources yet."],
  },
  {
    file: "app/app/portal/requests/page.tsx",
    why: "Requests are raised by the CLIENT in their portal. Nothing on the producer's list said that.",
    bare: ["No open client requests across any project."],
  },
  {
    file: "app/app/traffic/packages/[id]/page.tsx",
    why: "Receipts are logged on a project's Traffic tab, and this detail page has no delivery action at all.",
    bare: ["Nothing has been delivered from this package yet."],
  },
  {
    file: "app/app/people/[id]/sections/ProjectHistorySection.tsx",
    why: "The one strip in this folder that reported absence while its five neighbours all taught.",
    bare: ["No projects linked to this client yet."],
  },
  {
    file: "components/documents/DocumentDashboard.tsx",
    why: "'No documents found' also fired on a filter miss, which is why the empty case now branches.",
    bare: ["No documents found."],
  },
  {
    file: "components/library/LibraryDocumentManager.tsx",
    why: "A dashed box saying only that links are absent, above the form that makes them.",
    bare: ["No client links yet."],
  },
  {
    file: "app/(platform-admin)/platform/page.tsx",
    why: "Operator console: a quiet feed and a broken feed looked identical.",
    bare: ["No activity yet."],
  },
  {
    file: "app/(platform-admin)/platform/tenants/[id]/page.tsx",
    why: "Two sites. Both are read-back from a tenant's own workspace and neither said so.",
    bare: ["No members synced yet.", "No estimates yet."],
  },

  /*
   * The /app/production sweep, everything outside the project tabs.
   *
   * Two shapes recur here and both are pinned. The first is a list whose rows
   * are written on a DIFFERENT screen: a cross-project roll-up, a read-only
   * history, a tab that reads what another tab creates. The second is a page
   * that shows one filtered list and one genuinely empty list through the same
   * sentence, so "no rows" and "your filter matched nothing" were indistinguishable;
   * those are split, and only the empty half is pinned. The filter half stays a
   * short line on purpose and must not be converted back.
   */
  {
    file: "app/app/production/cast/CastRosterClient.tsx",
    why: "One line served a filtered roster and a workspace with no cast at all.",
    bare: ["No cast members found."],
  },
  {
    file: "app/app/production/cast/[id]/CastMemberDetailClient.tsx",
    why: "Read-only history: bookings are made on a project's Cast tab, and nothing said so.",
    bare: ["Not assigned to any projects yet."],
  },
  {
    file: "app/app/production/projects/ProjectsPageClient.tsx",
    why: "The first screen a new workspace opens, and 'No projects found' also answered a status filter.",
    bare: ["No projects found."],
  },
  {
    file: "app/app/production/projects/[id]/ProjectDetailClient.tsx",
    why: "Client portal: requests come FROM the client, and the two lists point opposite ways.",
    bare: [
      "No client requests.",
      "No tasks assigned to client.",
      "No clients have access yet.",
      "No access codes created yet.",
    ],
  },
  {
    file: "app/app/production/projects/[id]/traffic/page.tsx",
    why: "Post gates on deliverables, which are created on the Budget tab two clicks away.",
    bare: ["No deliverables on this project yet."],
  },
  {
    file: "app/app/production/projects/[id]/traffic/qc/page.tsx",
    why: "A whole tab body reading 'None yet.'; QC passes are logged on a version.",
    bare: ["None yet."],
  },
  {
    file: "app/app/production/projects/[id]/traffic/rights/page.tsx",
    why: "Rights windows are the thing that expires, and the page never said what one is.",
    bare: ["None yet."],
  },
  {
    file: "app/app/production/projects/[id]/traffic/versions/[deliverableId]/page.tsx",
    why:
      "Versions and asset identifiers were 'None yet.' at page level. No `bare` entry: " +
      "the per-version sub-panels in the two-column grid still use that string and are " +
      "deliberately left short, since each sits directly beside its own form and a " +
      "paragraph in every cell would bury the version it belongs to.",
    bare: [],
  },
  {
    file: "app/app/production/projects/[id]/change-orders/[coId]/page.tsx",
    why: "Both lists are captured only on the creation form and can never be added later.",
    bare: ["No scope changes attached.", "No cost exposures attached."],
  },
  {
    file: "app/app/production/projects/[id]/wrap/archive/page.tsx",
    why: "The preserve-set coverage table above is built from these records and stays blank without them.",
    bare: ["No archive records yet."],
  },
  {
    file: "app/app/production/projects/[id]/wrap/collections/page.tsx",
    why: "Project half of the aging defect: the figures come from notes, not invoices.",
    bare: ["No collection notes yet."],
  },
  {
    file: "app/app/production/projects/[id]/wrap/closeouts/page.tsx",
    why: "Nothing to close out because nothing was committed, and the commitment is made on Budget.",
    bare: ["No vendor commitments on this project."],
  },
  {
    file: "app/app/production/projects/[id]/pre-pro/holds/page.tsx",
    why: "Project half of the holds chain: a hold becomes a booking, and neither word was explained.",
    bare: ["No holds placed yet."],
  },
  {
    file: "app/app/production/projects/[id]/pre-pro/coi/page.tsx",
    why: "A COI is what a location or rental house asks for; the page assumed you knew.",
    bare: ["No insurance requests on this project."],
  },
  {
    file: "app/app/production/projects/[id]/pre-pro/permits/page.tsx",
    why: "Project half of the permits roll-up, and the one place a permit is actually filed.",
    bare: ["No permits on file for this project."],
  },
  {
    file: "app/app/production/projects/[id]/shoot/dprs/page.tsx",
    why: "The DPR is the parent record for hot costs, set issues and weather, all of which have their own empty pages.",
    bare: ["No DPRs logged yet."],
  },
  {
    file: "app/app/production/projects/[id]/shoot/hot-costs/page.tsx",
    why: "Read-only roll-up with no form on it: hot costs are logged on a shoot day's DPR.",
    bare: ["No hot costs logged yet."],
  },
  {
    file: "app/app/production/projects/[id]/shoot/issues/page.tsx",
    why: "Read-only roll-up with no form on it: set issues are logged on a shoot day's DPR.",
    bare: ["No set issues logged yet."],
  },
  {
    file: "app/app/production/projects/[id]/invoicing/page.tsx",
    why: "The label lived inside the table body, so a project that had never billed got headers over one grey line.",
    bare: ["No invoices on this project yet."],
  },
  {
    file: "app/app/production/projects/[id]/schedule/[scheduleDayId]/ScheduleDayDetailClient.tsx",
    why: "Crew and gear are booked per DAY, not per project, which is the thing the bare line hid.",
    bare: ["No crew assigned yet", "No equipment assigned yet"],
  },
  {
    file: "app/app/production/talent-callsheets/TalentCallSheetsClient.tsx",
    why:
      "Cross-project roll-up; sheets are built on a project. The title is also pinned " +
      "by tests/e2e/failure-honesty.spec.ts, which proves a failed load renders " +
      "differently from an empty one, so the wording moves in both files or neither.",
    bare: ["No talent call sheets found."],
  },
  {
    file: "app/app/production/callsheets/CallSheetsPageClient.tsx",
    why: "Cross-project roll-up; a call sheet is built on the project whose shoot day it is.",
    bare: ["No call sheets found."],
  },
  {
    file: "app/app/production/shotlists/ShotListsPageClient.tsx",
    why: "Cross-project roll-up; a shot list belongs to one project and is built there.",
    bare: ["No shot lists yet."],
  },
  {
    // The only surface in this list a CLIENT reads, which changes the fix: they
    // cannot go and create the missing row, so the copy names what will appear
    // and who puts it there, and offers no link into the producer's app.
    file: "app/portal/[projectId]/PortalProjectClient.tsx",
    why: "Client-facing. Three panels the producer's own client opens, all three reporting absence with no idea what fills them.",
    bare: [
      "No tasks from Production right now.",
      "No files in this stage yet.",
      "No reviews are ready yet. Check back soon.",
    ],
  },
  {
    file: "app/app/production/projects/[id]/shoot/dprs/[dprId]/page.tsx",
    why:
      "The other half of three roll-ups already pinned above. /app/…/shoot/hot-costs " +
      "and /shoot/issues both say a row is logged on a shoot day's DPR; this IS that " +
      "DPR, and it never said what any of the three records protects.",
    bare: [
      "No hot costs logged yet.",
      "No set issues logged yet.",
      "No weather events logged yet.",
    ],
  },
  {
    file: "app/app/production/shotlists/[id]/field/FieldChecklistClient.tsx",
    why:
      "DEAD-ish: the filter defaults to 'open', so a list with no shots on it read " +
      "'No open shots.' beside a Show All button, which says the filter is hiding " +
      "them. The zero-shot branch below is what fixes it; no `bare` entry because " +
      "the filter lines themselves are correct and must stay short.",
    bare: [],
  },
  {
    file: "app/sds/[token]/page.tsx",
    why:
      "Read by CREW off a shared link, often on paper. 'No production blocks.' on a " +
      "printed schedule cannot be told apart from a page that failed to print, and " +
      "the reader has no way to check. Says instead that the page re-reads on open " +
      "and that a printout is a snapshot. No link into the producer's app.",
    bare: ["No production blocks."],
  },
  {
    file: "app/sl/[token]/page.tsx",
    why: "Same audience, same link, same paper problem.",
    bare: ["No shots in this list yet."],
  },
];

/**
 * A short "nothing here" string standing alone as a whole paragraph or JSX text
 * node. Matches the shapes that actually shipped:
 *
 *   <p className="text-sm text-muted">None yet.</p>
 *   <span className="text-[10px] text-[#555]">No unsorted items</span>
 *
 * A sentence is allowed to START this way. What is banned is the string being
 * ALL of it, so the pattern requires the element to close right after.
 */
function bareAbsenceHits(source: string, phrase: string): string[] {
  const escaped = phrase.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const standalone = new RegExp(
    `>\\s*${escaped}\\s*<\\/(?:p|span|div|td|li)>`,
    "g",
  );
  return [...source.matchAll(standalone)].map((hit) => hit[0].trim());
}

describe("no converted empty state may go back to reporting absence", () => {
  test("the pinned files all still exist", () => {
    // A guard whose paths have drifted is a guard that passes forever.
    for (const entry of CONVERTED) {
      assert.ok(
        read(entry.file).length > 0,
        `${entry.file} is pinned by this guard and must exist`,
      );
    }
    assert.ok(
      CONVERTED.length >= 21,
      `expected the full converted set, found ${CONVERTED.length}`,
    );
  });

  test("no bare-absence string is the whole empty state", () => {
    const offences: string[] = [];
    for (const entry of CONVERTED) {
      const source = read(entry.file);
      for (const phrase of entry.bare) {
        for (const hit of bareAbsenceHits(source, phrase)) {
          offences.push(`${entry.file}: ${hit}\n    (${entry.why})`);
        }
      }
    }
    assert.deepEqual(
      offences,
      [],
      `these say only that something is absent. Say what belongs there and where it comes from:\n${offences.join("\n")}`,
    );
  });
});

describe("a default prop value is an empty state too", () => {
  /**
   * The `bare` pins above read JSX text, and a default parameter value is not
   * JSX text. InvoicesTable's `emptyLabel` default IS the whole empty state on
   * /app/financials/invoices, so a revert there would restore the bare string
   * and every pin in this file would still pass. This reads the default itself.
   */
  test("the invoices roll-up says where an invoice comes from", () => {
    const source = read("components/admin/finance/InvoicesTable.tsx");
    const fallback = /emptyLabel = "([^"]+)"/.exec(source)?.[1];
    assert.ok(fallback, "InvoicesTable must keep a default emptyLabel");
    assert.ok(
      /project/i.test(fallback),
      `an invoice is raised on a project, never on this roll-up, and the default must say so. Found: "${fallback}"`,
    );
  });
});

describe("the three empty states that rendered nothing still render", () => {
  test("the pipeline board handles a workspace with no opportunities", () => {
    const source = read("components/admin/KanbanBoard.tsx");
    assert.match(
      source,
      /populatedActiveStages\.length === 0/,
      "ACTIVE_STAGES is filtered to populated stages, so the zero case needs its own branch or the board region renders nothing",
    );
  });

  test("an invoice with no line items says so instead of showing bare headers", () => {
    const source = read(
      "app/app/production/projects/[id]/invoicing/[invoiceId]/page.tsx",
    );
    assert.match(
      source,
      /invoice\.lineItems\.length === 0/,
      "the tbody maps lineItems with no zero-length branch, which prints four headers over nothing",
    );
  });

  test("a cinematography plan with no gear and no actions explains itself", () => {
    const source = read("components/cinematography/CinematographyAIPanel.tsx");
    assert.match(
      source,
      /plan\.gearSuggestions\.length === 0 && plan\.actions\.length === 0/,
      "both tables are guarded separately, so the both-empty case needs its own branch",
    );
  });

  test("field mode separates an empty shot list from an empty filter", () => {
    const source = read(
      "app/app/production/shotlists/[id]/field/FieldChecklistClient.tsx",
    );
    // `visibleShots` is the filtered array and the filter opens on "open", so
    // testing it first answers "nothing matches" to a list that has no shots
    // at all. The unfiltered check has to come first or the wrong sentence wins.
    assert.match(
      source,
      /\{shots\.length === 0 \? \(/,
      "a shot list with no shots needs its own branch ahead of the visibleShots one, or field mode blames the filter",
    );
    assert.ok(
      source.indexOf("shots.length === 0 ? (") <
        source.indexOf("visibleShots.length === 0 ? ("),
      "the unfiltered branch must be tested BEFORE the filtered one",
    );
  });
});

describe("the shared primitive cannot be used to write a bare empty state", () => {
  test("title and detail both reach the page", () => {
    const markup = renderToStaticMarkup(
      createElement(EmptyState, {
        title: "No purchase orders yet.",
        detail:
          "Approve a vendor commitment on a project budget and the purchase order shows here.",
      }),
    );
    assert.ok(markup.includes("No purchase orders yet."));
    assert.ok(
      markup.includes(
        "Approve a vendor commitment on a project budget and the purchase order shows here.",
      ),
      "detail is the whole point of the component and must render",
    );
  });

  test("detail is a required prop, not an optional one", () => {
    // EmptySection in FinancialOS.tsx made emptyDetail required for exactly this
    // reason after four written explanations were accepted and thrown away.
    // `detail?:` here would let a bare state be written again and typecheck.
    // Comments stripped first: the file's own docblock names `detail?:` as the
    // thing it forbids, and a guard that trips on its own rationale is noise.
    const code = read("components/app/EmptyState.tsx").replace(
      /\/\*[\s\S]*?\*\/|\/\/.*$/gm,
      "",
    );
    assert.doesNotMatch(
      code,
      /\bdetail\?:/,
      "detail must stay required; optional is how the bare-absence regression gets written",
    );
    assert.doesNotMatch(code, /\btitle\?:/, "title must stay required");
  });

  test("it renders no card, icon, or dashed dropzone", () => {
    const source = read("components/app/EmptyState.tsx");
    for (const banned of ["border-dashed", "<svg", "rounded-lg border", "text-center"]) {
      assert.ok(
        !source.includes(banned),
        `EmptyState must inherit the page, not decorate it: found ${banned}`,
      );
    }
  });
});

describe("no empty-state copy uses the banned marketing register", () => {
  const BANNED = [
    "seamless",
    "intuitive",
    "effortless",
    "robust",
    "streamlined",
    "premium",
    "elevated",
    "unlock",
    "empower",
    "Get started by",
  ];

  test("none of the converted files reach for slop", () => {
    const offences: string[] = [];
    for (const entry of CONVERTED) {
      const source = read(entry.file);
      for (const word of BANNED) {
        if (new RegExp(`\\b${word}`, "i").test(source)) {
          offences.push(`${entry.file}: "${word}"`);
        }
      }
    }
    assert.deepEqual(offences, [], offences.join("\n"));
  });
});
