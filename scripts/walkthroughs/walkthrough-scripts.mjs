/**
 * What each walkthrough shows, one task done start to finish. Every script
 * drives the director from capture.mjs: step() puts a numbered card on screen,
 * focus() moves the camera, click() and type() act on the page.
 *
 * Keep each step to one instruction a new user can follow, written as the
 * action ("Open Money from the sidebar"), and keep the whole video under 90s.
 */
const northstar = (session) =>
  `/app/production/projects/pe-example-${session.tenantId}-project-walkthrough`;

/** Follows a sidebar link. The sidebar comes first in the page, so .first() is it. */
async function sidebar(w, name) {
  await w.click(w.page.getByRole("link", { name, exact: true }).first(), { nav: true });
}

/** Opens a page from the account menu (top right). */
async function account(w, name) {
  await w.click(w.page.getByRole("button", { name: "Account menu" }));
  await w.hold(500);
  await w.click(w.page.getByRole("navigation", { name: "Account menu" }).getByRole("link", { name, exact: true }), {
    nav: true,
  });
}

/** Jumps to a page inside a project with its search box. */
async function projectPage(w, query, option, { focus = true } = {}) {
  const search = w.page.getByRole("combobox", { name: "Search this project" });
  if (focus) await w.focus(search, { pad: 70 });
  await w.type(search, query, { delay: 90 });
  await w.hold(600);
  await w.click(w.page.getByRole("option", { name: option }).first(), { nav: true });
  if (focus) await w.unfocus();
}

/** The project header's Add button, then one row of its "Add to this project" list. */
async function addToProject(w, what) {
  await w.click(w.page.getByRole("button", { name: "Add", exact: true }));
  await w.hold(600);
  const row = w.page.getByRole("dialog").getByRole("listitem").filter({ hasText: what }).first();
  await w.click(row.getByRole("button", { name: "Open" }), { nav: true });
}

/** Today as YYYY-MM-DD, the way the server dates a new daily report (UTC). */
const today = () => new Date().toISOString().slice(0, 10);

/** The next shoot, a little over a week out from the recording date. */
const NEXT_SHOOT = "2026-10-08";

const BRIEF_EMAIL = `Subject: Spring launch video, Lakeside Brewing

Hi Sam,

We are launching our spring seasonal in April and need a 60-second brand film plus three 15-second social cutdowns. The plan is one shoot day at our taproom in Deep Ellum with the brewers, a few product shots, and two short interviews.

We need delivery by March 28. Budget is around $25,000 to $35,000. Can you send an estimate?

Thanks,
Dana Whitfield
Marketing Director, Lakeside Brewing Co.`;

const ESTIMATOR_BRIEF =
  "Two-day shoot in Dallas for a regional coffee chain: one 60-second hero spot and three 15-second cutdowns. " +
  "An interview with the founder plus product b-roll in two of their cafes. Small crew, one camera, delivered in 4K.";

export const WALKTHROUGHS = {
  money: {
    start: (session) => northstar(session),
    async run(w) {
      const { page } = w;
      w.title("Bill a client", "Invoice the job from its budget, then record the payment when it lands.");
      w.outro("Every invoice and payment also lands under Money, so you always know what is still owed.");

      w.step("Open the job you are billing, then search its pages for Budget.");
      await w.hold(600);
      const search = page.getByRole("combobox", { name: "Search this project" });
      await w.focus(search, { pad: 70 });
      await w.type(search, "Budget", { delay: 90 });
      await w.hold(700);
      await w.click(page.getByRole("option", { name: "Budget", exact: true }), { nav: true });
      await w.unfocus();
      await w.hold(500);

      w.step("Under Bill the client, create the final balance invoice.");
      const billCard = page.locator("section, div", { has: page.getByRole("heading", { name: "Bill the client" }) }).last();
      await w.focus(billCard, { pad: 40 });
      await w.moveTo(page.getByRole("button", { name: /final balance invoice/i }));
      await w.hold(900);
      await w.click(page.getByRole("button", { name: /final balance invoice/i }), { nav: true });
      await w.hold(600);

      w.step("Check the lines and the total, then mark it as sent.");
      await w.unfocus();
      await w.hold(1600);
      await w.focus(page.getByRole("button", { name: "Mark as sent" }), { pad: 160 });
      await w.click(page.getByRole("button", { name: "Mark as sent" }));
      await w.hold(1200);

      w.step("When the client pays, record the payment.");
      const payment = page.locator("section", { has: page.getByRole("heading", { name: "Record payment" }) });
      await w.focus(payment, { pad: 30 });
      await w.type(page.getByLabel("Amount"), "81000");
      await w.type(page.getByLabel("Bank or transaction reference"), "ACH 40218");
      await w.hold(500);
      await w.click(page.getByRole("button", { name: "Record payment" }));
      await w.hold(900);
      await w.focus(page.getByText("Payment receipt").first(), { pad: 60, ring: true });
      await w.hold(1200);
      await w.focus(page.getByText("Balance due").first(), { pad: 70, ring: true });
      await w.hold(1500);

      w.step("Money lists every invoice and whether it has been paid.");
      await w.unfocus();
      await w.click(page.getByRole("link", { name: "Money", exact: true }).first(), { nav: true });
      await w.hold(500);
      await w.click(page.getByRole("link", { name: "Invoices", exact: true }).first(), { nav: true });
      await w.hold(500);
      await w.focus(page.getByRole("row").filter({ hasText: "Northstar" }).first(), { pad: 40, ring: true });
      await w.hold(2600);
      await w.unfocus();
    },
  },

  "workspace-tour": {
    start: "/app/production/projects",
    async run(w) {
      const { page } = w;
      w.title("Workspace tour", "Where each stage of a job lives, and how to get around.");
      w.outro("Every part of the workspace has its own walkthrough. Find them under Walkthroughs, bottom right.");

      w.step("The sidebar follows a job: win the work, run it, close it out.");
      await w.hold(500);
      const nav = page.locator("nav", { has: page.getByRole("group", { name: "Run the job" }) }).first();
      await w.focus(nav, { pad: 24 });
      await w.moveTo(page.getByRole("link", { name: "Bids", exact: true }).first());
      await w.hold(700);
      await w.moveTo(page.getByRole("link", { name: "Projects", exact: true }).first());
      await w.hold(700);
      await w.moveTo(page.getByRole("link", { name: "Money", exact: true }).first());
      await w.hold(1000);
      await w.unfocus();

      w.step("Getting Started maps how a job moves, from brief to money.");
      await account(w, "Getting Started");
      const map = page.getByRole("navigation", { name: "How a job moves" });
      await w.focus(map, { pad: 30, ring: true });
      await w.hold(2600);

      w.step("Click any stage to jump to it. Pre-pro holds bookings, holds and permits.");
      await w.click(map.getByRole("link", { name: /^Pre-pro/i }), { nav: true });
      await w.unfocus();
      await w.hold(1800);

      w.step("Every job lives under Projects. Open one to work on it.");
      await sidebar(w, "Projects");
      const row = page.getByRole("link", { name: "Northstar Launch Film: Guided Example" });
      await w.focus(row, { pad: 50, ring: true });
      await w.hold(900);
      await w.click(row, { nav: true });
      await w.unfocus();
      await w.hold(600);

      w.step("Inside a job, search for any page (Command-K) and jump straight to it.");
      await projectPage(w, "Call", /^Call Sheets/);
      await w.hold(2200);
    },
  },

  "rate-catalog": {
    start: "/app/production/projects",
    async run(w) {
      const { page } = w;
      w.title("Price your rate catalog", "Put a rate on every line you bill, so the estimator never has to guess.");
      w.outro("Priced lines are what estimates build from. Anything unpriced stays on the list until you set it.");

      w.step("Open Rate Catalog from the account menu.");
      await w.hold(400);
      await account(w, "Rate Catalog");
      await w.hold(600);

      w.step("Rates are grouped by type. Expand them to check what you charge.");
      await w.click(page.getByRole("button", { name: "Expand All" }));
      await w.hold(500);
      await w.focus(page.getByRole("heading", { name: "Production Crew", level: 2 }), { pad: 140 });
      await w.hold(2200);
      await w.unfocus();

      w.step("Open Not priced yet: the lines you bill that have no rate.");
      const unpriced = page.getByRole("heading", { name: "Not priced yet", level: 2 });
      await w.click(unpriced);
      await w.hold(600);
      await w.focus(unpriced, { pad: 150 });
      await w.hold(1500);

      w.step("Type the rate you charge and set it.");
      const rate = page.getByRole("spinbutton", { name: "Rate for 2nd Assistant Camera" });
      // Frame the whole line, so the viewer sees which rate is being set.
      const line = page.locator("li, tr, div").filter({ has: rate }).filter({ hasText: "2nd Assistant Camera" }).last();
      await w.focus(line, { pad: 40 });
      await w.type(rate, "600", { delay: 140 });
      await w.hold(400);
      await w.click(rate.locator("xpath=ancestor::*[.//button[normalize-space()='Set rate']][1]").getByRole("button", { name: "Set rate" }));
      await w.hold(900);
      await w.unfocus();

      w.step("It joins your catalog, priced and ready for estimates.");
      await w.click(page.getByRole("button", { name: "Expand All" }));
      await w.hold(400);
      await w.focus(page.getByRole("row", { name: /2nd Assistant Camera/ }), { pad: 60, ring: true });
      await w.hold(2600);
    },
  },

  "client-contact": {
    start: "/app/production/projects",
    async run(w) {
      const { page } = w;
      w.title("Add a client", "File the person a job is billed and delivered to.");
      w.outro("Link clients to jobs, estimates and invoices, and track each one from lead to client.");

      w.step("Open Contacts from the sidebar.");
      await w.hold(400);
      await sidebar(w, "Contacts");
      await w.hold(700);

      w.step("Click Add contacts, then Type one in.");
      await w.click(page.getByRole("button", { name: "Add contacts" }));
      await w.hold(500);
      const dialog = page.getByRole("dialog");
      await w.focus(dialog, { pad: 30 });
      await w.hold(700);
      await w.click(dialog.getByRole("button", { name: "Type one in" }));
      await w.hold(500);

      w.step("Enter their name and email, and set the role to Client.");
      await w.focus(page.getByRole("dialog"), { pad: 30 });
      await w.type(page.getByRole("textbox", { name: "e.g. Pia Aceves" }), "Dana Whitfield");
      await w.type(page.getByRole("textbox", { name: "optional" }).first(), "dana.whitfield@example.com", { delay: 35 });
      await w.type(page.getByRole("textbox", { name: "optional" }).nth(1), "214 555 0187");
      await w.choose(page.getByLabel(/Initial role/), "Client");
      await w.hold(600);

      w.step("Create the contact. Their page tracks the relationship from lead to client.");
      await w.click(page.getByRole("button", { name: "Create contact" }), { nav: true });
      await w.unfocus();
      await w.hold(500);
      await w.focus(page.getByText("Client Relationship").first(), { pad: 110, ring: true });
      await w.hold(2000);
      await w.unfocus();

      w.step("Filter Contacts to Clients to see everyone you bill.");
      await sidebar(w, "Contacts");
      await w.click(page.getByRole("button", { name: "Clients", exact: true }));
      await w.hold(500);
      await w.focus(page.getByRole("row", { name: /Dana Whitfield/ }), { pad: 50, ring: true });
      await w.hold(2400);
    },
  },

  "add-your-team": {
    start: "/app/production/projects",
    async run(w) {
      const { page } = w;
      w.title("Add your team", "Invite someone by email and choose what they can open.");
      w.outro("Change a teammate's role or sections any time under Users.");

      w.step("Open Users from the account menu.");
      await w.hold(400);
      await account(w, "Users");
      await w.hold(700);

      w.step("Open Invite a member and enter their work email.");
      const panel = page.getByRole("complementary", { name: "Invite a member" });
      await w.click(panel.locator("summary").first());
      await w.hold(500);
      // The panel is a tall, narrow column; frame the fields in use, not all of it.
      await w.focus(panel.getByLabel(/Work email/i), { pad: 110 });
      await w.type(panel.getByLabel(/Work email/i), "alex.kim@northstar-pictures.com", { delay: 35 });
      await w.choose(panel.getByLabel(/Starting role/i), "Member");
      await w.hold(700);

      w.step("Tick the sections they can open.");
      await w.focus(panel.locator("fieldset").filter({ hasText: "Sections" }).first(), { pad: 20 });
      for (const name of [/^Projects/, /^Pre-production/, /^Shoot and post/, /^Wrap/]) {
        await w.click(panel.getByRole("checkbox", { name }), { dur: 600 });
        await w.hold(250);
      }
      await w.hold(600);
      await w.unfocus();

      w.step("Create the invitation. They get an email with a link to join.");
      await w.click(panel.getByRole("button", { name: "Create invitation link" }));
      await w.hold(700);
      await w.focus(page.getByText("Invitation sent").first(), { pad: 120, ring: true });
      await w.hold(2400);
      await w.unfocus();

      w.step("Pending invitations hold a seat until they join.");
      await w.focus(page.getByRole("region", { name: "Pending invitations" }), { pad: 30, ring: true });
      await w.hold(2400);
    },
  },

  "connect-integrations": {
    start: "/app/production/projects",
    async run(w) {
      const { page } = w;
      w.title("Connect your tools", "Sign in to the services a job runs on, and give AI assistants access.");
      w.outro("Connections are set up once for the whole workspace. Records you import stay if you disconnect.");

      w.step("Open Integrations from the account menu.");
      await w.hold(400);
      await account(w, "Integrations");
      await w.hold(700);

      w.step("Each service connects with one sign-in: calendar, files, review links, accounting.");
      await w.focus(page.getByRole("list").first(), { pad: 20 });
      await w.moveTo(page.getByRole("button", { name: "Connect Google Calendar" }));
      await w.hold(1200);
      await w.moveTo(page.getByRole("button", { name: /Connect QuickBooks/ }).first());
      await w.hold(1400);
      await w.unfocus();

      w.step("To give Claude or another AI assistant access, create a token.");
      // Frame the whole card, so the name field and its button both stay in shot.
      const tokensCard = page.locator("section", { has: page.getByRole("heading", { name: "AI assistants (MCP)" }) });
      await w.focus(tokensCard, { pad: 40 });
      await w.click(page.locator("summary", { hasText: "Create a token" }));
      await w.hold(400);
      await w.type(page.getByLabel(/New token name/i), "Claude on my laptop");
      await w.click(page.getByRole("button", { name: "Create token" }));
      await w.hold(900);

      w.step("Copy the command into Claude Code, then confirm you saved it.");
      await w.focus(page.getByText(/claude mcp add/).first(), { pad: 70, ring: true });
      await w.click(page.getByRole("button", { name: "Copy command" }));
      await w.hold(1400);
      await w.click(page.getByRole("button", { name: "I saved it" }));
      await w.hold(700);
      await w.unfocus();

      w.step("The token is listed with when it was last used. Revoke it any time.");
      // Ring the whole row: the name, the "never used" line and Revoke.
      const tokenRow = page.locator("li", { has: page.getByRole("button", { name: "Revoke" }) }).first();
      await w.focus(tokenRow, { pad: 70, ring: true });
      await w.moveTo(tokenRow.getByRole("button", { name: "Revoke" }));
      await w.hold(2400);
    },
  },

  "estimate-to-project": {
    start: "/app/production/projects",
    async run(w) {
      const { page } = w;
      w.title("Estimate to project", "Build an estimate, then turn it into a project the day the client says yes.");
      w.outro("The project's budget starts from the estimate, so actuals are tracked against what the client approved.");

      w.step("Open Estimates under Bids and start a new one.");
      await w.hold(400);
      await sidebar(w, "Bids");
      await w.click(page.getByRole("navigation", { name: "Bids sections" }).getByRole("link", { name: "Estimates" }), { nav: true });
      await w.click(page.getByRole("link", { name: "+ New Estimate" }), { nav: true });
      await w.click(page.getByText("Manual Builder").first(), { nav: true });
      await w.hold(500);

      w.step("Name the job, then add lines from your rate catalog.");
      const title = page.getByRole("textbox", { name: "Estimate title" });
      await w.focus(title, { pad: 110 });
      await w.type(title, "Northstar Home Energy: Summer Spot");
      const client = page.getByRole("textbox", { name: /Search contacts/ }).or(page.getByRole("combobox", { name: /Search contacts/ }));
      await w.type(client, "Maya");
      await w.hold(600);
      await w.click(page.getByRole("option", { name: /Maya Chen/ }).or(page.getByRole("button", { name: /Maya Chen/ })).first());
      await w.hold(400);
      await w.unfocus();
      await w.click(page.getByText("Line-item editor").first());
      await w.hold(500);
      const search = page.getByRole("combobox", { name: "Search catalog items..." });
      await w.focus(page.getByText("Line-item editor").first(), { pad: 220 });
      for (const item of ["Directing", "Director of Photography", "1st Assistant Camera", "Camera Package"]) {
        if (!(await search.isVisible())) await w.click(page.getByRole("button", { name: /add from catalog/i }).first());
        await w.type(search, item.slice(0, 12), { delay: 70, clear: true });
        await w.hold(700);
        await w.click(page.getByRole("option", { name: new RegExp(item) }).first());
        await w.hold(500);
      }
      await w.unfocus();

      w.step("Save the estimate.");
      await w.click(page.getByRole("button", { name: "Save", exact: true }), { nav: true });
      await w.hold(1200);

      w.step("Once it is sent and the client says yes, accept it.");
      await w.choose(page.getByRole("combobox", { name: "Estimate status" }), "Sent");
      await w.hold(700);
      const accept = page.getByRole("button", { name: /Accept · Create Project/ });
      await w.focus(accept, { pad: 120 });
      await w.click(accept);
      await w.hold(500);
      // The confirmation opens away from the button; frame it so it can be read.
      const confirmBox = page.getByRole("dialog").filter({ hasText: "Accept this estimate" });
      await w.focus(confirmBox, { pad: 40 });
      await w.hold(1800);
      await w.click(confirmBox.getByRole("button", { name: "Confirm", exact: true }));
      await w.hold(1000);
      await w.unfocus();

      w.step("It becomes a project, with a budget built from the estimate.");
      await w.click(page.getByRole("link", { name: /Open project budget/ }), { nav: true });
      await w.hold(600);
      // The strip of budget totals: the innermost block holding both labels.
      const totals = page
        .locator("div")
        .filter({ has: page.getByText(/^contracted$/i) })
        .filter({ has: page.getByText(/^forecast$/i) })
        .last();
      await w.focus(totals, { pad: 30, ring: true });
      await w.hold(2800);
    },
  },

  "pre-pro": {
    start: (session) => northstar(session),
    async run(w) {
      const { page } = w;
      w.title("Book crew and build the call sheet", "Lock the people for the shoot, then give them one sheet with everything.");
      w.outro("Share the call sheet link, or send it to the crew, from the same page.");

      w.step("Open the job's Crew & Pay page and book a person.");
      await w.hold(400);
      await projectPage(w, "Crew", /^Crew & Pay/);
      await w.click(page.getByRole("button", { name: "Book a person" }));
      await w.hold(500);
      const picker = page.getByRole("textbox", { name: "Search people and crew..." });
      await w.focus(picker, { pad: 170 });
      await w.type(picker, "Avery");
      await w.hold(600);
      await w.click(page.getByRole("button", { name: /^Avery Brooks/ }).first());
      await w.fill(page.getByLabel("Start date"), NEXT_SHOOT);
      await w.type(page.getByRole("textbox", { name: "e.g. 1200" }), "1500");
      await w.click(page.getByRole("button", { name: "Confirm booking" }));
      await w.hold(1200);
      await w.unfocus();

      w.step("Add the shoot day to the schedule.");
      await projectPage(w, "Sched", /^Schedule/, { focus: false });
      await addToProject(w, "Shoot day");
      await w.focus(page.getByRole("heading", { name: "New Shoot Day" }), { pad: 200 });
      await w.fill(page.getByRole("textbox", { name: "Date *" }), NEXT_SHOOT);
      await w.fill(page.getByRole("textbox", { name: "Start Time *" }), "07:00");
      await w.fill(page.getByRole("textbox", { name: "Wrap Time" }), "18:00");
      await w.type(page.getByRole("textbox", { name: "Location Name" }), "Harbor Street Studio");
      await w.click(page.getByRole("button", { name: "Create Shoot Day" }), { nav: true });
      await w.unfocus();

      w.step("Generate its call sheet.");
      await w.click(page.getByRole("link", { name: /Generate Call Sheet/ }), { nav: true });
      await w.hold(500);
      await w.click(page.getByRole("button", { name: "Create Call Sheet" }), { nav: true });
      await w.hold(600);

      w.step("Pull in the crew, so everyone gets their call time.");
      await w.click(page.getByRole("button", { name: "Import Project Crew" }));
      await w.hold(900);
      await w.focus(page.getByText("Crew List").first(), { pad: 160, ring: false });
      await w.hold(2000);
      await w.unfocus();

      w.step("Preview exactly what the crew will read.");
      const href = await page.getByRole("link", { name: "Preview Output" }).first().getAttribute("href");
      await w.moveTo(page.getByRole("link", { name: "Preview Output" }).first());
      await w.hold(400);
      await w.goto(href);
      await w.hold(1500);
      await w.scroll(420, { dur: 1400 });
      await w.hold(1800);
    },
  },

  "shoot-day": {
    start: (session) => northstar(session),
    async run(w) {
      const { page } = w;
      w.title("Run the shoot day", "Start the day's report, then log setups and costs as they happen.");
      w.outro("At wrap, close the report. It feeds the budget, the actuals and the wrap packet.");

      w.step("On shoot day, open the job's Shoot Day page.");
      await w.hold(400);
      await projectPage(w, "Shoot", /^Shoot Day/);
      await w.hold(900);

      w.step("Start today's daily production report.");
      await addToProject(w, "Daily report");
      await w.click(page.getByRole("button", { name: "Create draft report" }), { nav: true });
      await w.click(page.getByRole("button", { name: "Start day" }));
      await w.hold(900);

      w.step("Log each setup as you roll on it.");
      const setup = page.getByRole("textbox", { name: /Kitchen wide on dolly/ });
      await w.focus(setup, { pad: 120 });
      await w.type(setup, "Taproom wide, brewers at the tanks");
      // Plan it on the report's own date, whatever time zone the server keeps.
      const shootDate = ((await page.getByText(/Shoot date:/).first().textContent()) ?? "").match(/\d{4}-\d{2}-\d{2}/)?.[0] ?? today();
      await w.fill(page.getByLabel(/Planned at/), `${shootDate}T08:30`);
      await w.click(page.getByRole("button", { name: "Add setup" }));
      await w.hold(600);
      await w.focus(page.getByRole("row").filter({ hasText: "Taproom wide, brewers at the tanks" }), { pad: 40, ring: true });
      await w.hold(1600);
      await w.unfocus();

      w.step("Log hot costs the moment they happen.");
      const cost = page.getByRole("textbox", { name: /OT for grip crew/ });
      await w.focus(cost, { pad: 140 });
      await w.type(cost, "Extra hour for grip and electric");
      await w.type(page.getByRole("spinbutton", { name: /Amount in dollars/ }).or(page.getByRole("textbox", { name: /Amount in dollars/ })), "450");
      await w.click(page.getByRole("button", { name: "Log hot cost" }));
      await w.hold(600);
      await w.focus(page.getByRole("listitem").filter({ hasText: "Extra hour for grip and electric" }), { pad: 40, ring: true });
      await w.hold(1600);
      await w.unfocus();

      w.step("Shoot Day now shows the day's report and costs, live for the whole team.");
      await projectPage(w, "Shoot", /^Shoot Day/, { focus: false });
      // The day's totals: one report running, and the hot cost just logged.
      const tiles = page
        .locator("div", { has: page.getByText(/^Active DPRs$/i) })
        .filter({ has: page.getByText(/^Hot costs today$/i) })
        .last();
      await w.focus(tiles, { pad: 50, ring: true });
      await w.moveTo(page.getByText(/^Hot costs today$/i).first());
      await w.hold(2600);
    },
  },

  wrap: {
    start: (session) => northstar(session),
    async run(w) {
      const { page } = w;
      w.title("Wrap the job", "Check it is ready to bill, close out payroll and compile the wrap packet.");
      w.outro("When everything is closed out, close the project from its Wrap page and it moves to the archive.");

      w.step("After the shoot, open the job's Wrap page.");
      await w.hold(400);
      await projectPage(w, "Wrap", /^Wrap( Current page)?$/);
      await w.hold(900);

      w.step("Run the billing check to see what is left before you bill.");
      // Frame the whole panel, so the results the check produces stay in shot.
      const readiness = page
        .locator("div.rounded-md", { has: page.getByRole("heading", { name: "Billing readiness" }) })
        .last();
      await w.focus(readiness, { pad: 30 });
      await w.click(page.getByRole("button", { name: "Re-check" }));
      await w.hold(2600);
      await w.unfocus();

      w.step("Close out payroll: who ran it and what was paid.");
      await w.click(page.getByRole("link", { name: /^Closeouts/ }).first(), { nav: true });
      const vendor = page.getByRole("textbox", { name: /Cast and Crew, Entertainment Partners/ });
      await w.focus(vendor, { pad: 140 });
      await w.type(vendor, "Crewline Payroll");
      await w.type(page.getByRole("spinbutton", { name: /Total paid/ }), "18450");
      await w.click(page.getByRole("button", { name: "Open payroll closeout" }));
      await w.hold(900);
      await w.click(page.getByRole("button", { name: "Timecards final" }));
      await w.hold(700);
      await w.click(page.getByRole("button", { name: "Payroll issued" }));
      await w.hold(1200);
      await w.unfocus();

      w.step("Compile the wrap packet: the job's whole record in one place.");
      await projectPage(w, "Packet", /^Wrap Packet/, { focus: false });
      await w.click(page.getByRole("button", { name: "Compile new version" }));
      await w.hold(1200);
      await w.focus(page.getByText(/Wrap packet v2/).first(), { pad: 160, ring: true });
      await w.hold(2000);
      await w.unfocus();
      await w.scroll(500, { dur: 1400 });
      await w.hold(1800);
    },
  },

  "first-estimate": {
    start: "/app/production/projects",
    async run(w) {
      const { page } = w;
      w.title("Your first estimate", "Describe a job in plain words and get three priced options.");
      w.outro("Every estimate is saved as a draft under Estimates, ready to edit and send.");

      w.step("Open the AI estimator from Bids.");
      await w.hold(400);
      await sidebar(w, "Bids");
      await w.click(page.getByRole("button", { name: "New bid" }));
      await w.hold(400);
      await w.click(page.getByRole("link", { name: "AI Estimate", exact: true }), { nav: true });
      await w.hold(500);

      w.step("Pick the rates to price on.");
      await w.focus(page.getByRole("button", { name: "Use DFW rates" }), { pad: 140 });
      await w.click(page.getByRole("button", { name: "Use DFW rates" }));
      await w.hold(900);
      await w.unfocus();

      w.step("Describe the job the way the client did.");
      const brief = page.getByRole("textbox", { name: "Project Brief" });
      await w.focus(brief, { pad: 60 });
      await w.type(brief, ESTIMATOR_BRIEF, { delay: 18 });
      await w.hold(600);

      w.step("Generate it. Pricing three options takes a minute or two.");
      await w.click(page.getByRole("button", { name: "Generate Estimate" }));
      // The brief collapses once it is sent, and the live progress panel takes
      // a few seconds to open; cut that gap, then watch the panel.
      const progress = page.getByRole("status", { name: "Building your estimate" });
      await w.waitFor(progress, { timeout: 60_000, quiet: true });
      await w.focus(progress, { pad: 120 });
      await w.hold(2200);
      await w.waitFor(page.getByText("Estimate generated"), { timeout: 600_000 });
      await w.hold(1800);
      await w.unfocus();

      w.step("Compare the three options, then check the line items.");
      const paths = page.getByRole("radiogroup", { name: "Estimate path" });
      await w.focus(paths, { pad: 40, ring: true });
      await w.hold(1800);
      await w.scroll(380, { dur: 1200 });
      await w.hold(2000);
      await w.unfocus();

      w.step("It is already saved as a draft under Estimates.");
      await sidebar(w, "Bids");
      await w.click(page.getByRole("navigation", { name: "Bids sections" }).getByRole("link", { name: "Estimates" }), { nav: true });
      await w.focus(page.getByRole("row").nth(1), { pad: 50, ring: true });
      await w.hold(2400);
    },
  },

  "bring-in-a-brief": {
    start: "/app/production/projects",
    async run(w) {
      const { page } = w;
      w.title("Bring in a brief", "Start a job from the client's own email or files instead of a blank page.");
      w.outro("The brief stays with the job, so the scope and estimate always trace back to what the client asked for.");

      w.step("From Bids, start a new job.");
      await w.hold(400);
      await sidebar(w, "Bids");
      await w.click(page.getByRole("button", { name: "New bid" }));
      await w.hold(400);
      await w.click(page.getByRole("link", { name: "New Job", exact: true }), { nav: true });
      await w.hold(500);

      w.step("Drop in the client's files, or paste their email.");
      await w.focus(page.getByRole("button", { name: /Drop files here/ }), { pad: 50, ring: true });
      await w.hold(1500);
      await w.unfocus();
      await w.click(page.getByText("No file? Paste the email or notes").first());
      await w.hold(400);
      const box = page.getByRole("textbox", { name: /Client email, deck text, script, or notes/ });
      await w.focus(box, { pad: 60 });
      await w.paste(box, BRIEF_EMAIL);
      await w.hold(1600);

      w.step("Build the estimate. Production Engine reads the brief and drafts the scope.");
      await w.click(page.getByRole("button", { name: "Build the estimate" }));
      await w.hold(1500);
      await w.unfocus();
      await w.waitFor(page.getByRole("link", { name: /Open (saved )?estimate/ }), { timeout: 900_000 });

      w.step("Check what it read: the scope, the deliverables and the risks.");
      await w.focus(page.getByText(/Assistant Producer read/i).first(), { pad: 60, ring: true });
      await w.hold(2200);

      w.step("The readiness list shows the estimate is already priced.");
      await w.focus(page.getByText(/^Readiness$/i).first(), { pad: 190 });
      await w.moveTo(page.getByText(/Estimate approved/i).first());
      await w.hold(2400);
      await w.unfocus();

      w.step("Open the estimate to check the lines and send it.");
      await w.click(page.getByRole("link", { name: /Open (saved )?estimate/ }).first(), { nav: true });
      await w.hold(2600);
    },
  },

  smoke: {
    start: "/app/projects",
    async run(w) {
      w.title("Pipeline check", "A short capture to prove the recorder and composer.");
      w.outro("If you can read this, the pipeline works.");
      w.step("Every job lives under Projects.");
      await w.focus("Northstar Launch Film", { pad: 60, ring: true });
      await w.moveTo("Northstar Launch Film");
      await w.hold(2200);
      w.step("Open the calendar from the sidebar.");
      await w.unfocus();
      await w.click(w.page.getByRole("link", { name: "Calendar" }), { nav: true });
      await w.hold(2000);
    },
  },
};
