export const RESOURCE_BASE_PATH = "/production-resources";

export type ResourceCategory =
  | "Use case"
  | "Alternatives"
  | "Workflow failure";

export interface ResourcePage {
  slug: string;
  category: ResourceCategory;
  intent: string;
  metaTitle: string;
  title: string;
  description: string;
  dek: string;
  audience: string;
  diagnostic: {
    signal: string;
    cause: string;
    consequence: string;
  };
  principles: Array<{
    title: string;
    body: string;
  }>;
  playbook: Array<{
    title: string;
    body: string;
    checks: string[];
  }>;
  scorecard: string[];
  productFit: {
    current: string[];
    boundary: string;
  };
  faqs: Array<{
    question: string;
    answer: string;
  }>;
  related: string[];
}

export const resourcePages: ResourcePage[] = [
  {
    slug: "production-estimating-software",
    category: "Use case",
    intent: "production estimating software",
    metaTitle: "Production Estimating Software: A Buyer's Guide",
    title: "Estimating software should make the handoff safer, not just the math faster",
    description:
      "A plain guide to picking estimating software for production companies, covering rate cards, approvals, and getting bids into the budget without retyping.",
    dek:
      "The real test isn't whether a tool can add up line items. It's whether your producers can explain every rate, assumption, option, and change once the client says yes.",
    audience:
      "Owners, executive producers, and production managers at commercial film and photo companies who bid job after job and want a cleaner path from brief to approved scope.",
    diagnostic: {
      signal:
        "Your producers can build a bid fast, but nobody can quickly say which rates were used, what changed between versions, or which option the client actually approved.",
      cause:
        "The estimate gets treated like a plain document instead of a record: nobody wrote down the rates, the assumptions, the versions, or what got approved.",
      consequence:
        "Fast bidding creates false confidence. Margin trouble comes back during handoff, change orders, and closeout, because nobody can see the bid's logic anymore.",
    },
    principles: [
      {
        title: "Keep the math separate from the pitch",
        body:
          "Line-item math, markup, and rates should work the same way every time. What you show the client can be short, but it has to point back to the same scope underneath.",
      },
      {
        title: "Write down every assumption",
        body:
          "Shoot days, crew hours, locations, deliverables, travel, usage, overtime, and post rounds all belong in the estimate. An assumption nobody wrote down is a fight waiting to happen.",
      },
      {
        title: "Build for the approved job, not just the pitch",
        body:
          "A winning estimate should become the first budget without retyping. If your team has to rebuild the job after the client says yes, you've already lost information.",
      },
    ],
    playbook: [
      {
        title: "Turn the brief into production facts before you price it",
        body:
          "Write a one-page summary that turns client language into shoot days, deliverables, and locations. Flag anything you don't know instead of quietly guessing the easy answer.",
        checks: [
          "Deliverables, formats, lengths, and usage are spelled out",
          "Shoot days, company moves, and location count are spelled out",
          "Client dependencies and decision deadlines are named",
        ],
      },
      {
        title: "Price from your own rate card",
        body:
          "Use your company's rates, with the market, the unit, and the date they were set. A default rate can fill a gap, but the estimate should say plainly when a rate didn't come from your card.",
        checks: [
          "Every recurring role and package has an owner",
          "Labor and equipment units can't get mixed up",
          "Markup and contingency rules are applied the same way every time",
        ],
      },
      {
        title: "Offer real options, not made-up discounts",
        body:
          "A lean, recommended, and expanded option should each change the scope or the approach. Never make a cheaper option by keeping the same promise and just squeezing the crew or the contingency.",
        checks: [
          "Each option names what changes",
          "The recommended option is clearly marked",
          "Assumptions and exclusions travel with every option",
        ],
      },
      {
        title: "Lock the approved option",
        body:
          "Record the exact option, the amount, the assumptions, the approval time, and who approved it. Start the budget from that record and treat later changes as change orders, not edits to history.",
        checks: [
          "Approval can't point to an old version",
          "The first budget matches the approved total",
          "Every change order names a reason and an owner",
        ],
      },
    ],
    scorecard: [
      "Median time from a qualified brief to a bid you'd stand behind",
      "Share of estimates priced from your current rate card",
      "Share of won jobs handed to production without retyping numbers",
      "Gross-margin difference between the approved estimate and the final job",
    ],
    productFit: {
      current: [
        "An AI estimator turns your written brief into a line-item estimate with its assumptions shown. It proposes the structure, and your producers review and price it",
        "Estimates price from your company's own rate card",
        "The client approves one option by link, with no account needed, and that approval becomes the job's first budget without retyping line totals",
      ],
      boundary:
        "It won't decide scope, risk, or price for you. The AI estimator proposes structure from your brief, but your producers still set the price, and it doesn't replace your accountant, your payroll service, or your lawyer.",
    },
    faqs: [
      {
        question: "Can estimating software replace an experienced producer?",
        answer:
          "No. It can make rate selection, math, assumptions, and version history more reliable. Your producers still decide the scope, the risk, the crew, and what should never get cut.",
      },
      {
        question: "Should an estimator use AI?",
        answer:
          "AI is good for turning an incomplete brief into a draft and pointing out what's missing. The totals, the markup, and the rate rules should stay consistent and easy to check every time.",
      },
      {
        question: "What's the first thing to test?",
        answer:
          "Rebuild one recent job using your own rate card, compare it with the original bid, then run one live bid start to finish. A demo estimate with made-up numbers won't tell you much.",
      },
    ],
    related: [
      "ai-production-estimator-alternatives",
      "production-rate-card-management",
      "client-estimate-options-approval",
    ],
  },
  {
    slug: "production-rate-card-management",
    category: "Use case",
    intent: "production rate card management",
    metaTitle: "How to Manage a Production Rate Card",
    title: "Your rate card should be the one place rates live, not a copied tab",
    description:
      "How a production company keeps crew, gear, post, and markup rates in one place so every estimate prices off the same numbers.",
    dek:
      "The goal isn't one perfect price list. The goal is one place your producers trust, that tells them which rate to use, when it applies, and who is allowed to change it.",
    audience:
      "Production companies with more than one producer, repeat crew and gear packages, or bids that drift because each producer starts from a different old file.",
    diagnostic: {
      signal:
        "Two producers price the same role two different ways, an old bid gets copied forward, and nobody can say whether a package includes labor, expendables, mileage, or overtime.",
      cause:
        "Rates live buried inside old estimates instead of on a real rate card with units, markets, notes, effective dates, and an owner.",
      consequence:
        "The company underprices quietly, looks inconsistent to repeat clients, and can't tell whether a lost margin came from selling, from running the job, or from a stale rate.",
    },
    principles: [
      {
        title: "A rate without a unit isn't a rate",
        body:
          "Day, hour, week, item, package, percentage, and allowance are different things. Write the unit down every time and don't let anyone enter a number without one.",
      },
      {
        title: "The market beats a fake average",
        body:
          "A crew day rate in Dallas and a crew day rate in Los Angeles can both be right. Note the market and where the number came from instead of forcing one number to cover every city.",
      },
      {
        title: "An exception needs a reason",
        body:
          "A producer should be able to go off the card for a relationship, a package deal, or an odd scope. Write down why, who signed off, and whether the card should change because of it.",
      },
    ],
    playbook: [
      {
        title: "Start with the rates that move your margin",
        body:
          "Don't start by listing every expendable. Load the 30 to 60 labor roles, gear packages, post services, and markup rules that show up most often or carry the most risk.",
        checks: [
          "Top roles are grouped by department",
          "Your owned-gear billing rates are kept apart from replacement cost",
          "Production fee, insurance, and contingency rules are written down",
        ],
      },
      {
        title: "Set a review schedule",
        body:
          "Check volatile labor and rental rates every quarter, and the whole card at least twice a year. One named owner approves changes and sends out a short note when something moves.",
        checks: [
          "Every entry has a last-reviewed date",
          "Old rates stay available for looking up past estimates",
          "Producers know when a new rate takes effect",
        ],
      },
      {
        title: "Track how often producers go off-card",
        body:
          "How often people go around the rate card tells you something. Frequent exceptions can mean the card is wrong, someone is discounting, or you have client tiers that deserve their own written rules.",
        checks: [
          "A reason is required for every exception",
          "Repeat exceptions get reviewed monthly",
          "A client-specific deal doesn't get mistaken for the market rate",
        ],
      },
      {
        title: "Close the loop with what actually happened",
        body:
          "Compare what you sold against what you committed to spend and what actually got spent. Change the card only when the pattern repeats. One odd job shouldn't reset your pricing.",
        checks: [
          "Sold rate, expected cost, and actual cost stay separate",
          "Margin swings get reviewed by category",
          "The next estimate picks up approved changes",
        ],
      },
    ],
    scorecard: [
      "Share of estimate lines that price off the rate card",
      "How often producers go off-card, and what that's worth, by producer",
      "Age of the oldest rate still in active use",
      "Margin swings by role, package, and department",
    ],
    productFit: {
      current: [
        "Keeps your company's own rate card, with each rate's role, unit, and amount to the cent",
        "Prices new estimates from your company's rate card automatically",
        "Uses your card first whenever it has a match, and falls back to a standard rate only when it doesn't",
      ],
      boundary:
        "Production Engine prices from your rate card, but it doesn't set your rates. What goes on the card, who can change it, and when it changes are still your company's calls.",
    },
    faqs: [
      {
        question: "Should clients see the rate card itself?",
        answer:
          "Usually no. A client should see the estimate they're approving, not the rates behind it. Keep negotiated crew rates and pricing logic to yourself while the client-facing numbers stay clear.",
      },
      {
        question: "How many rates should we load first?",
        answer:
          "Load the smallest set that can price one real job without copying an old estimate. For most small shops that's dozens of entries, not thousands.",
      },
      {
        question: "What should happen when a rate is missing?",
        answer:
          "Flag it, let a producer pick a reviewed placeholder, and put the gap in front of whoever owns the card. A silent guess turns a missing rate into a margin problem later.",
      },
    ],
    related: [
      "production-rate-card-drift",
      "production-estimating-software",
      "production-estimate-margin-leakage",
    ],
  },
  {
    slug: "client-estimate-options-approval",
    category: "Use case",
    intent: "client estimate options approval",
    metaTitle: "Client Estimate Options and Approval for Video Production",
    title: "Give clients two or three real options, not a stack of confusing files",
    description:
      "How to build a good, better, best estimate and give the client one clear link to approve, so the job starts on solid ground.",
    dek:
      "Options work when each one is a real production choice. They fall apart when the client has to compare three nearly identical files with different totals.",
    audience:
      "Production companies that regularly send good, better, best budgets, deal with procurement scrutiny, or lose hours chasing approvals buried in email.",
    diagnostic: {
      signal:
        "The client writes 'let's go with option two' after getting several attachments, and your team can't say for sure which version, assumptions, or exclusions that means.",
      cause:
        "The approval lives in email, separate from the estimate itself. Files get passed around while the real numbers keep changing underneath them.",
      consequence:
        "The job starts on a fuzzy promise, every revision turns into an argument, and the number everyone approved may not match the budget your team is actually using.",
    },
    principles: [
      {
        title: "Every option needs a real reason",
        body:
          "Explain the tradeoff behind each price: fewer deliverables, a simpler location plan, a smaller lighting package, or more time in post. A lower number with the same plan is just you cutting your own margin.",
      },
      {
        title: "The approval should point to one exact version",
        body:
          "The client's yes has to land on one option inside one estimate version. If the estimate changes after that, the old approval link shouldn't still look like the current offer.",
      },
      {
        title: "Asking for changes is a fine outcome",
        body:
          "Let the client ask for changes without anyone pretending they already said yes. Tie the request to the exact option they were looking at, so the next version starts from the same page.",
      },
    ],
    playbook: [
      {
        title: "Name options by what they mean, not a letter",
        body:
          "Use labels like single location, recommended package, or expanded deliverables instead of A, B, and C. Keep the internal keys if you want, but the client should understand the difference in plain terms right away.",
        checks: [
          "The recommended option is obvious",
          "Each option has a one-line tradeoff",
          "No option secretly depends on free labor",
        ],
      },
      {
        title: "Keep the shared assumptions in view",
        body:
          "Show dates, usage rights, number of review rounds, payment terms, and anything the client owes you right next to the options. Those shared assumptions shouldn't disappear just because the line items differ.",
        checks: [
          "Client-provided items are listed by name",
          "Overtime and change order triggers are spelled out",
          "The deadline to decide is visible",
        ],
      },
      {
        title: "Record the decision in one place",
        body:
          "Use one approval link that records which option was picked and when. Email is fine for letting people know. It shouldn't be where you go looking for the real answer.",
        checks: [
          "Only a live, valid link can approve anything",
          "Clicking twice doesn't cause a problem",
          "Your producer can see the approved option right away",
        ],
      },
      {
        title: "Let the approval build the first budget",
        body:
          "The option the client picks should turn into the job and its starting budget on its own. That closes the gap where sales sold one version and production quietly built another.",
        checks: [
          "The budget total matches the approved option",
          "The assumptions the client saw stay attached",
          "Later changes add history instead of erasing it",
        ],
      },
    ],
    scorecard: [
      "Median hours between sending the estimate and getting a client decision",
      "Revision requests caused by assumptions nobody wrote down",
      "Approvals tied to the estimate version that's actually current",
      "Approved jobs that get a matching starting budget without anyone retyping totals",
    ],
    productFit: {
      current: [
        "Send a client several options by one link. They approve one, no account needed, and the pick is recorded with the estimate",
        "The option they approve becomes the job and its first budget, so nobody retypes line totals",
        "Each option shows its key assumptions right next to the price",
      ],
      boundary:
        "Approving an option doesn't replace your contract, your PO process, or how you collect payment. Keep those running the way they do now, alongside the approval.",
    },
    faqs: [
      {
        question: "How many options should we actually send a client?",
        answer:
          "Usually two or three. One option can feel like a take it or leave it, and four or more just adds decision-making work for them. Only add an option when it's a genuinely different production plan.",
      },
      {
        question: "Does clicking approve count as signing a contract?",
        answer:
          "Not on its own. Treat scope approval, the signed contract, and payment as separate steps unless you and your lawyer decide to combine them.",
      },
      {
        question: "Should the cheapest option go first?",
        answer:
          "Order matters less than being clear. Lead with the option you'd recommend if you have one, then show the leaner or bigger alternatives with the honest tradeoffs attached.",
      },
    ],
    related: [
      "client-approval-email-thread",
      "estimate-to-production-budget",
      "production-estimate-version-control",
    ],
  },
  {
    slug: "estimate-to-production-budget",
    category: "Use case",
    intent: "estimate to production budget workflow",
    metaTitle: "Turn an Approved Estimate Into a Production Budget",
    title: "The approved estimate should become the job's first budget",
    description:
      "How to hand a won commercial estimate to production as a real budget, keeping the scope, assumptions, options, and sign-off intact.",
    dek:
      "Your sales team and your production team read the same dollars for different reasons. The handoff works when the approved number stays visible while your producers add commitments, forecasts, and actuals around it.",
    audience:
      "Production companies where the executive producer sells the job and a line producer or production manager takes it over after award.",
    diagnostic: {
      signal:
        "After the job is won, someone builds a new budget spreadsheet from scratch, rearranges the categories, changes the allowances, and asks the seller what the client actually approved.",
      cause:
        "The estimate and the budget live as two separate files with no set way to turn one into the other and no check that they still match.",
      consequence:
        "The job can start off-plan on day one, and your team spends the rest of the shoot arguing over whether an overage is real or just a handoff mistake.",
    },
    principles: [
      {
        title: "Keep the sold number in view",
        body:
          "Never erase the option the client approved. Your production budget can carry more detail than the estimate did, but every line should still roll back up to the promise that funded it.",
      },
      {
        title: "Add detail without changing the truth",
        body:
          "A sold camera package might become body, lenses, support, media, and labor once production breaks it out. That split only works if it still adds up to the approved line.",
      },
      {
        title: "Treat every change as its own event",
        body:
          "A new client request, a concession your producer makes, and an internal reshuffle of the budget are three different things. Log who asked for it, what it cost, and who signed off, instead of just editing a cell.",
      },
    ],
    playbook: [
      {
        title: "Lock the award package",
        body:
          "Before anyone touches the production plan, save the option the client picked, the amount, the assumptions, what's excluded, the client's decision, and which estimate version it came from.",
        checks: [
          "The approval is on record",
          "Currency and tax treatment match across the job",
          "The picked option is unambiguous",
        ],
      },
      {
        title: "Build the first budget from it",
        body:
          "Start the job and its first budget straight from the estimate lines, to the cent. Keep the same line identifiers so you can later compare what was sold, budgeted, committed, and actually spent.",
        checks: [
          "The first budget total equals the approved total",
          "Line categories map the same way every time",
          "Percentage-based lines keep what they're a percentage of",
        ],
      },
      {
        title: "Run a real handoff meeting",
        body:
          "Have the seller and the production owner walk the ten riskiest lines together, every allowance, everything that depends on the client, and what's still unknown. Make it a decision meeting, not a file drop.",
        checks: [
          "Someone is named to own each real unknown",
          "Quote deadlines and release dates are on the calendar",
          "Likely change orders are flagged early",
        ],
      },
      {
        title: "Start tracking overage from day one",
        body:
          "Record commitments and your best guess at final cost as soon as a quote is accepted, not when the invoice shows up. Wait for invoices and your budget is just a history lesson, not a way to catch trouble in time.",
        checks: [
          "Commitments are kept separate from money already paid",
          "Every change to your final-cost estimate has a note",
          "Every real overage has an owner and a next step",
        ],
      },
    ],
    scorecard: [
      "Awarded jobs whose first budget matches the winning option exactly",
      "Time from award to a real production handoff",
      "Lines that get re-keyed or mapped by hand on each job",
      "Dollar value of changes with no recorded source or approval",
    ],
    productFit: {
      current: [
        "Turns the approved option into the job and its first budget without retyping line totals",
        "Tracks purchase orders and vendor commitments as they're made, separate from money already spent",
        "Change orders and overage requests go through an approve or reject step, and each one stays on the job",
        "Stores every money figure and adds it up to the cent",
      ],
      boundary:
        "Production Engine keeps the job's own numbers. It doesn't replace your accountant, your payroll service, or your lawyer, so lean on them for anything past the job itself.",
    },
    faqs: [
      {
        question: "Should the production budget look exactly like the client estimate?",
        answer:
          "It should match exactly at the top line, but it can carry more internal detail. Keep the tie back to the sold line so any internal split still rolls up to what the client approved.",
      },
      {
        question: "When should actuals start getting tracked?",
        answer:
          "Start logging commitments and updating your final-cost estimate the moment the job is awarded. Waiting for paid invoices means you find out too late to do anything about it.",
      },
      {
        question: "Who owns the handoff from sales to production?",
        answer:
          "The seller owns getting the promise right. The production owner takes on running the job day to day. Both should sign off on the starting budget and the named risks before the crew shows up.",
      },
    ],
    related: [
      "production-budget-actuals-too-late",
      "client-estimate-options-approval",
      "production-estimate-assumptions-checklist",
    ],
  },
  {
    slug: "small-production-company-operations-software",
    category: "Use case",
    intent: "small production company operations software",
    metaTitle: "The First Software a Small Production Company Needs",
    title: "Get one money system right before you buy an all-in-one suite",
    description:
      "A buyer's guide for 2 to 10 person commercial production companies deciding what software to run their jobs on first.",
    dek:
      "The right first tool isn't the one with the longest feature list. It's the one that handles the costly handoffs your small team repeats on every job, without needing a second full-time person to run it.",
    audience:
      "Commercial production companies with two to ten core people, a network of freelancers, frequent short jobs, and an owner who still touches estimating or margin decisions.",
    diagnostic: {
      signal:
        "The team uses a CRM, cloud folders, spreadsheets, accounting software, call sheet tools, and chat, but the owner still has to check the job by hand.",
      cause:
        "The tools hold files and messages, but nothing connects the money decisions between a qualified brief, the estimate, the client's approval, the job budget, and closeout.",
      consequence:
        "The owner becomes the glue holding it together. Revenue can grow while the owner's time, coordination work, and uncertainty about margin grow even faster.",
    },
    principles: [
      {
        title: "Buy for the money decision you repeat",
        body:
          "Start where a mistake costs money on most jobs: rates, scope, approval, budget handoff, commitments, or billing. Nice-to-have collaboration features rarely earn first place.",
      },
      {
        title: "Put one person in charge of it",
        body:
          "A five-person shop still needs one person who owns the tool. Software can't fix a process when nobody is responsible for the definitions, the clean data, and getting the team to use it.",
      },
      {
        title: "Don't let every exception land on the owner",
        body:
          "If every exception routes back to you, the software has just moved the bottleneck, not fixed it. Decide which calls need your judgment and which should run by a simple rule.",
      },
    ],
    playbook: [
      {
        title: "Map one real job",
        body:
          "Trace a recent commercial job from the inbound brief to the final margin. Mark every place someone retyped a number, nobody owned the next step, an approval was late, or you had to step in and explain something.",
        checks: [
          "Use a real job, not the ideal version",
          "List every tool, person, and deadline involved",
          "Put a dollar or hour cost on each mix-up",
        ],
      },
      {
        title: "Pick one stretch of the job to fix first",
        body:
          "Decide whether the first tool should run the sales-to-award stretch, the award-to-wrap stretch, or the wrap-to-close stretch. A narrow piece with clean inputs and outputs beats a big rollout nobody trusts.",
        checks: [
          "The start and the finish are both obvious",
          "One person owns it",
          "You know where the real numbers still live",
        ],
      },
      {
        title: "Run three live jobs",
        body:
          "You don't prove a switch by importing your contacts. Run the new tool on three jobs with different shapes, write down every exception, and check whether the handoff actually got easier.",
        checks: [
          "At least one job is live, not rebuilt after the fact",
          "Review the exceptions every week",
          "Your team can work it without calling you for help",
        ],
      },
      {
        title: "Add more only once the first piece holds",
        body:
          "Add the next piece once the first record stays trusted and your team stops keeping a shadow file next to it. If that's not true yet, fix that before you take on more.",
        checks: [
          "No one keeps a hidden second copy of the numbers",
          "You can pull the key numbers without assembling them by hand",
          "The next piece removes a cost you can actually measure",
        ],
      },
    ],
    scorecard: [
      "Owner hours per job spent checking where things stand",
      "Number of times a number gets retyped from brief to approved budget",
      "Share of live jobs using the one place everyone trusts for numbers",
      "Gross margin you know at award, during the shoot, and at close",
    ],
    productFit: {
      current: [
        "One place for your rate card, estimates, client approvals, jobs, and budgets",
        "Prices estimates from your company's own rate card",
        "Turns a client's approved option into the job and its first budget without retyping line totals",
        "Books crew on the job once, and their agreed rate flows into the budget",
        "Sends client and crew invoices to QuickBooks and shows payments made there within 15 minutes",
      ],
      boundary:
        "Production Engine is built for commercial production companies. It won't fit a team that needs a scripted-film suite with script breakdowns and stripboards, and it doesn't replace your accountant or your payroll service.",
    },
    faqs: [
      {
        question: "How much software should a five-person production company run?",
        answer:
          "As little as you can get away with, but enough to keep the money and client decisions that repeat in check. Keep the specialist tools that are great at their one job, and cut the duplicate records between them.",
      },
      {
        question: "Should we replace our accounting software?",
        answer:
          "No. Accounting stays the financial book of record. Production software should make job decisions clear earlier and hand clean numbers into accounting.",
      },
      {
        question: "What makes a young product worth the risk of switching?",
        answer:
          "Direct access to the people building it, one painful job it actually fixes, real before-and-after numbers, fair pricing, the ability to take your data with you, and a clear point where you'd stop if it isn't working.",
      },
    ],
    related: [
      "production-management-software-alternatives",
      "production-spreadsheet-alternative",
      "estimate-to-production-budget",
    ],
  },
  {
    slug: "production-management-software-alternatives",
    category: "Alternatives",
    intent: "production management software alternatives",
    metaTitle: "Production Management Software Alternatives: A Neutral Framework",
    title: "Compare production tools by the job they actually run",
    description:
      "A plain framework for comparing production suites, specialist tools, spreadsheets, and a custom stack of your own tools.",
    dek:
      "There's no single best production tool. A scripted film, a commercial production company, an agency, and an in-house brand team all have different kinds of jobs, risks, and things they should look for.",
    audience:
      "Commercial production owners comparing broad suites, specialist call-sheet or budgeting tools, flexible workspaces, spreadsheets, and newer tools built just for running productions.",
    diagnostic: {
      signal:
        "A shortlist gets built from feature grids, recommendations from other producers, and demos, before the team agrees on the actual job or money problem they're buying to fix.",
      cause:
        "Vendors get compared as if every production company runs the same job. The comparison ignores where the project comes from, who owns the money, the handoff to accounting, and the pace the job actually runs at.",
      consequence:
        "Teams buy a big suite, use ten percent of it, keep the spreadsheets that still matter, and blame the team for not adopting it when the tool never matched the business in the first place.",
    },
    principles: [
      {
        title: "Start with the production itself",
        body:
          "A script, a campaign brief, a recurring content request, an event, and a catalog shoot all need different plans. Buy the tool whose main unit of work looks like yours.",
      },
      {
        title: "Name the money boundary",
        body:
          "Decide whether the tool only needs to schedule work, build estimates, run live budgets, approve spend, invoice clients, or sync with accounting. Those are separate jobs, not one.",
      },
      {
        title: "Look hard at the exit",
        body:
          "Getting your data out, read-only access after you cancel, and links that keep working matter in a project business. Losing a client and winning them back later is normal. A tool that holds your data hostage is not a feature.",
      },
    ],
    playbook: [
      {
        title: "Sort the alternatives into groups",
        body:
          "Separate script-first suites, scheduling and call sheet specialists, estimating or budgeting tools, flexible workspaces, accounting systems, and newer production tools. Don't score different kinds of tools as if they solve the same job.",
        checks: [
          "Each group has a clear job it covers",
          "Name where your numbers actually live today",
          "One person is accountable for the target job",
        ],
      },
      {
        title: "Score them with weights that match the money",
        body:
          "Weight five to eight things by how much they cost you. A feature that shows up on every job should count for more than a fancy module your team touches twice a year.",
        checks: [
          "Separate what you truly need from what's nice to have",
          "Count setup and admin time, not just the sticker price",
          "Price it at your real number of people",
        ],
      },
      {
        title: "Run the same job through every finalist",
        body:
          "Use one real brief, rate card, estimate, approval, and handoff. Give each vendor the same inputs and judge how the job actually runs, not a demo they set up to look good.",
        checks: [
          "No made-up sample data",
          "Write down every exception",
          "Your team tries it too, not just the owner",
        ],
      },
      {
        title: "Set a stop point before you commit",
        body:
          "Decide what you need to see by day 30, 60, and 90, whether that's adoption, time saved, or margin. If the tool can't show that first piece working, stop before you roll out more.",
        checks: [
          "You have a starting number to compare against",
          "One person can call it off",
          "You can get your data out if you stop",
        ],
      },
    ],
    scorecard: [
      "Weighted score for how well each tool fits your real jobs",
      "Hours your senior people spend on setup",
      "Number of spreadsheets you still keep running alongside it",
      "Three-year cost at your actual headcount and job count",
    ],
    productFit: {
      current: [
        "Covers a commercial job from the estimate and the client's approval through the budget, crew, call sheets, invoices, and wrap",
        "Keeps your rate card, prices estimates from it, and turns the approved option into the job's first budget",
        "Budgets open, import, and download in Google Sheets in AICP layout, and a Saturation budget can be imported and kept current every night",
        "Sends client and crew invoices to QuickBooks and shows payments made there within 15 minutes",
      ],
      boundary:
        "Production Engine doesn't try to be the right choice for every kind of production. If your team needs script breakdowns, stripboards, or detailed episode-by-episode planning, look at tools built for scripted film first.",
    },
    faqs: [
      {
        question: "Should we replace our whole production stack?",
        answer:
          "Rarely as the first move. Replace or connect only the smallest set of tools you need to fix the one job you're targeting, then add more once the new record is one your team actually trusts.",
      },
      {
        question: "Are spreadsheets a real alternative?",
        answer:
          "Yes, especially for a small number of jobs, one person who owns the file, simple approvals, and templates that don't change much. They get expensive once approvals, multiple editors, versions, permissions, and learning from past jobs start to matter.",
      },
      {
        question: "How should price factor into the decision?",
        answer:
          "Compare total time your people spend, setup cost, tools you're paying for twice, the risk of mistakes, and how hard it is to switch later. A cheaper subscription can cost more if a senior producer still has to hold it all together by hand.",
      },
    ],
    related: [
      "production-spreadsheet-alternative",
      "notion-production-management-alternative",
      "small-production-company-operations-software",
    ],
  },
  {
    slug: "production-spreadsheet-alternative",
    category: "Alternatives",
    intent: "production spreadsheet alternative",
    metaTitle: "When to Replace Production Spreadsheets",
    title: "Keep the spreadsheet until it costs more than it saves",
    description:
      "When a production company should move its estimates and budgets off spreadsheets, and how to switch without losing what works.",
    dek:
      "Spreadsheets are great at math. The trouble starts when one file also has to track who can edit it, which version the client approved, and what the team learned on the last job.",
    audience:
      "Production companies whose bid or budget spreadsheet still adds up, but keeps causing mix-ups once more than one person works in it.",
    diagnostic: {
      signal:
        "Files named final-v7, producers copying old jobs to start new ones, formulas nobody dares touch, and a hunt through email to confirm the approved number before someone retypes it somewhere else.",
      cause:
        "A file built for one person is now shared by the whole company, with nothing to stop two people changing the same number and nothing to show which version counts.",
      consequence:
        "You pay for it in retyping, senior producers checking everyone's math, version mix-ups, and lessons from past jobs that never reach the next bid, even though the spreadsheet itself looks free.",
    },
    principles: [
      {
        title: "Don't move a messy template into new software",
        body:
          "Agree on what each column means, who owns the rates, how markup works, and what the assumptions are before you move anything. New software locks in a mess just as firmly as it locks in good habits.",
      },
      {
        title: "Keep the math visible",
        body:
          "Producers trust spreadsheets because they can see how every number was made. Whatever replaces one has to show the line math, the rate it came from, the assumptions, and the totals.",
      },
      {
        title: "Keep a way back to a spreadsheet",
        body:
          "Clients, accountants, and your own team will still want a spreadsheet sometimes. Pick a tool that hands one over cleanly, so nobody has to keep a second copy by hand.",
      },
    ],
    playbook: [
      {
        title: "Count what the spreadsheet costs you",
        body:
          "Take your last ten jobs and add up the time spent copying old bids, retyping numbers, sorting out versions, fixing formulas, finding the approval, and having a senior producer check it all. Price that time at what those people actually cost.",
        checks: [
          "Count senior producer time",
          "Count mistakes caught before they cost money",
          "Keep formatting time separate from pricing time",
        ],
      },
      {
        title: "Agree on what every column means",
        body:
          "Settle one meaning for category, department, role, unit, quantity, days, rate, markup, line total, assumption, and where each number came from. Fix columns that mean different things in different files before you switch.",
        checks: [
          "Every money column uses one unit",
          "Every percentage line says what it is a percentage of",
          "No numbers are hiding in the notes column",
        ],
      },
      {
        title: "Rebuild one old job, then run one live one",
        body:
          "Rebuild a finished job first to make sure the totals match, then price one live job. The old job tests the math. The live one tests your team, the client approval, and a real deadline.",
        checks: [
          "Totals match to the cent",
          "Old mistakes don't carry over as rules",
          "You know how you would go back to the spreadsheet if you had to",
        ],
      },
      {
        title: "Stop keeping a second copy",
        body:
          "Once your producers trust it, say plainly where rate cards, estimate versions, approvals, and the first budget live. Downloading a spreadsheet is fine. Keeping a second editable master is what causes the mix-ups.",
        checks: [
          "Everyone knows where the real numbers live",
          "Old files are read-only",
          "Someone owns each exception",
        ],
      },
    ],
    scorecard: [
      "Hours per estimate spent copying, retyping, or formatting",
      "Version mix-ups and broken formulas per quarter",
      "Share of client approvals tied to a specific estimate version",
      "How long it takes to explain why an old rate or total changed",
    ],
    productFit: {
      current: [
        "Keeps every estimate line in one place and adds up totals to the cent",
        "Keeps your company rate card and every estimate out of personal files",
        "Ties the client's approval to the option they picked and turns it into the job's first budget",
        "Opens, imports, and downloads budgets in Google Sheets in AICP layout",
      ],
      boundary:
        "Production Engine won't replace every spreadsheet you use for analysis, or every format a client asks for. When someone needs a spreadsheet, the budget opens in Google Sheets or downloads as one.",
    },
    faqs: [
      {
        question: "When is a spreadsheet still the right answer?",
        answer:
          "When you bid a handful of jobs a year, one experienced person owns the file, approvals are simple, and copying old jobs carries little risk. Don't add software just to look bigger.",
      },
      {
        question: "Should we bring in all our old estimates?",
        answer:
          "Usually not. Bring in your current rates and a few jobs that represent your work. Archive the rest, and bring over more history only when you actually need it for reporting or a returning client.",
      },
      {
        question: "What's the safest way to switch?",
        answer:
          "Rebuild one finished job to check the totals, then run one live job with a clear point where you would go back to the spreadsheet if needed. Lock the old master only after the totals, the approval, and the first budget all check out.",
      },
    ],
    related: [
      "production-estimate-version-control",
      "production-management-software-alternatives",
      "production-rate-card-management",
    ],
  },
  {
    slug: "notion-production-management-alternative",
    category: "Alternatives",
    intent: "Notion production management alternative",
    metaTitle: "Notion Alternative for Production Money and Approvals",
    title: "Keep notes in Notion. Keep the job's money somewhere with rules.",
    description:
      "How to decide what stays in Notion or a flexible workspace and what needs real production software with rules around it.",
    dek:
      "A flexible workspace is great for playbooks, creative notes, and quick coordination. It gets shaky once formulas, approvals, and job money have to hold up on their own.",
    audience:
      "Production teams with a well-built workspace who still lean on spreadsheets, email, or the owner to double-check bids and where a job stands.",
    diagnostic: {
      signal:
        "The workspace looks tidy, but the estimate math still lives in an embedded sheet, the client's approval lives in an email thread, and one person has to remember how the pages connect.",
      cause:
        "Writing things down and running the money are two different jobs. A flexible workspace can describe a rule, but it can't make anyone follow it.",
      consequence:
        "Everything looks organized while nobody can fully trust it. A page can look current enough to convince someone and still be wrong enough to cost you.",
    },
    principles: [
      {
        title: "Keep the notes where they belong",
        body:
          "Creative briefs, meeting notes, research, how-to pages, and after-job notes are exactly what a flexible workspace is for. Don't force every paragraph into production software.",
      },
      {
        title: "Move the real money and approvals out",
        body:
          "Rate cards, estimate versions, client approvals, totals, roles, and where a job stands need real rules behind them, not just a well-labeled page. Those checks shouldn't depend on everyone following the template.",
      },
      {
        title: "Link to it, don't copy it",
        body:
          "A workspace page can point to the real estimate or job. Copying the total and the status into another editable page just gives you two numbers to keep matching by hand.",
      },
    ],
    playbook: [
      {
        title: "List what's in the workspace",
        body:
          "Go page by page and label each one notes, coordination, or money. If a wrong number on that page could send a crew to the wrong day or spend money that isn't there, it's money, not notes.",
        checks: [
          "You can point to where the real number lives",
          "Someone owns keeping each page current, and you know who",
          "You've listed what gets decided off each page",
        ],
      },
      {
        title: "Find the formulas only one person understands",
        body:
          "Look for rollups, copied templates, hand-written status rules, and formula fields that only the founder can explain. These are the first things worth rebuilding in real software, or dropping.",
        checks: [
          "Every important formula is written down or checked somewhere",
          "Who can edit a page matches who is actually allowed to spend or approve",
          "A broken link between pages shows up instead of hiding",
        ],
      },
      {
        title: "Move one job all the way through",
        body:
          "Start with rate card, estimate, client approval, first budget. Keep the creative brief in the workspace if it's useful, but hand that one chain over to real production software.",
        checks: [
          "No total gets edited in two places",
          "The approval points to one fixed estimate version",
          "The right people can still reach the links they need",
        ],
      },
      {
        title: "Keep a short index and nothing more",
        body:
          "Keep a project list in the workspace only if it saves time finding things. Pull the current status from the real system instead of retyping it by hand every week.",
        checks: [
          "The index says clearly how it gets refreshed",
          "Old numbers look obviously old, not current",
          "Your producers know exactly where to make an edit",
        ],
      },
    ],
    scorecard: [
      "Money numbers copied by hand into the workspace",
      "Formulas or linked pages that only one person can explain",
      "Time spent each week matching the workspace to the real numbers",
      "Decisions made off a total that turned out to be stale",
    ],
    productFit: {
      current: [
        "Prices estimates from your company's own rate card, in one place instead of a shared page",
        "Client options and their assumptions live with the estimate, not scattered across a page",
        "Ties the client's approval to the option they picked and turns it into the job's first budget without retyping totals",
        "Stores every money figure and adds it up to the cent",
      ],
      boundary:
        "Production Engine is not a notes or planning workspace. Keep your briefs, SOPs, and meeting notes wherever they work well, and keep the rate card, estimate, approval, and budget in Production Engine, where they have to add up.",
    },
    faqs: [
      {
        question: "Do we need to stop using Notion?",
        answer:
          "No. Keep it for what it's good at. The point is to stop asking a flexible workspace to enforce money and approval rules it was never built to hold.",
      },
      {
        question: "Can we just sync everything both ways?",
        answer:
          "You can build it, but that doesn't make it a good idea. Start with a link or a one-way summary. Two-way editing means you now need rules for what wins when they disagree, plus another system to keep up.",
      },
      {
        question: "What should we move first?",
        answer:
          "Move the smallest chain where a wrong or stale number can change scope, send someone to spend money, or quietly lose you margin. For most commercial shops, that's the estimate and the approval.",
      },
    ],
    related: [
      "production-spreadsheet-alternative",
      "small-production-company-operations-software",
      "production-management-software-alternatives",
    ],
  },
  {
    slug: "ai-production-estimator-alternatives",
    category: "Alternatives",
    intent: "AI production estimator alternatives",
    metaTitle: "AI Production Estimator Alternatives: Four Real Options",
    title: "Weigh AI estimators against what it takes to write a bid you'd stand behind",
    description:
      "A plain comparison of spreadsheet templates, experienced estimators, generic AI, and production-specific AI tools for building estimates.",
    dek:
      "Producing plausible line items is easy. Producing a bid that uses your rates, shows its assumptions, adds up right, survives a revision, and hands cleanly into production is the real job.",
    audience:
      "Commercial production owners deciding between spreadsheet templates, outside estimators, generic AI, or a production-specific estimating tool.",
    diagnostic: {
      signal:
        "A tool spits out an impressive draft in seconds, but your producer spends the next hour swapping in real rates, fixing units, adding missing scope, and checking every total.",
      cause:
        "The tool gets judged on how good the draft looks, not on where the rates came from, whether the math is right, whether the scope is complete, or whether changes are tracked.",
      consequence:
        "The team ends up impressed instead of served. Review time stays high, trust stays low, and a confident-looking draft can hide scope that's too thin to notice.",
    },
    principles: [
      {
        title: "Use AI for structure and questions",
        body:
          "AI is good at pulling out production facts, drafting departments, flagging what's missing, and proposing options. It should help an experienced producer see the decision faster, not replace it.",
      },
      {
        title: "Use math you can check for the money",
        body:
          "Quantities, days, rates, percentages, subtotals, and totals should be checked and calculated the same way every time. An AI model shouldn't be the calculator of record.",
      },
      {
        title: "Use your own numbers for rates",
        body:
          "A general market rate can get a draft started, but a bid you can actually send needs your shop's current rates and a clear flag whenever one is missing.",
      },
    ],
    playbook: [
      {
        title: "Test four options on one brief",
        body:
          "Run your current template, a senior producer's manual estimate, a generic AI prompt, and a production-specific tool against the same brief and the same deliverable.",
        checks: [
          "Inputs are identical",
          "Review time gets recorded",
          "Missing assumptions get counted",
        ],
      },
      {
        title: "Score the numbers, not the writing",
        body:
          "Check where the rates came from, whether units are right, whether it's complete, whether the math adds up, whether assumptions and risks are named, and whether it can be revised. Good writing only matters once the numbers hold up.",
        checks: [
          "Every total can be recalculated by hand",
          "Any default rate is called out",
          "Your producer can explain why each line is there",
        ],
      },
      {
        title: "Run it against closed jobs",
        body:
          "Pull several finished jobs and compare the proposed scope with what the job actually needed. Don't just test it on jobs where the original bid was already clean.",
        checks: [
          "Include a job with overtime or a scope change",
          "Compare the difference by department",
          "Note false confidence, not just missing lines",
        ],
      },
      {
        title: "Prove it works end to end",
        body:
          "Generate a real estimate, revise it, send options, get the approval, and start the first budget. This is what separates a drafting tool from something you can actually run a job on.",
        checks: [
          "Version history survives a revision",
          "Approval points to the right option",
          "No numbers get retyped after the job is won",
        ],
      },
    ],
    scorecard: [
      "Producer review minutes per generated estimate",
      "Rate-card coverage and how many default rates get flagged",
      "Math or unit mistakes per estimate",
      "Difference between proposed and actual, checked against closed jobs",
    ],
    productFit: {
      current: [
        "An AI estimator turns a written brief into a line-item estimate with its assumptions shown",
        "It proposes the structure. Your producers review it and set the price",
        "Estimates price from your company's own rate card",
        "The client approves one option by link, with no account needed",
      ],
      boundary:
        "It doesn't take over the review, guarantee market rates, or turn a thin brief into a sure thing. It's built to make an experienced producer's review faster and easier to check, not to replace it.",
    },
    faqs: [
      {
        question: "Is a general AI chatbot enough for estimating?",
        answer:
          "It can help you brainstorm scope and questions. On its own it won't give you your rate card, math you can check, saved versions, approvals, or a clean handoff into a budget.",
      },
      {
        question: "How should we judge accuracy?",
        answer:
          "Score completeness, where the rates came from, unit correctness, the math, the assumptions, and how it compares against closed jobs. One good-looking demo doesn't tell you much.",
      },
      {
        question: "Will AI cut estimating labor?",
        answer:
          "It can cut the blank-page work and the repetitive parts when the inputs and the rates are solid. The goal should be more bids your producers can stand behind per hour, not fewer producers thinking about them.",
      },
    ],
    related: [
      "production-estimating-software",
      "production-estimate-assumptions-checklist",
      "production-rate-card-management",
    ],
  },
  {
    slug: "production-estimate-version-control",
    category: "Workflow failure",
    intent: "production estimate version control",
    metaTitle: "Production Estimate Version Control Without Final-v7",
    title: "An estimate version is a client promise, not a filename",
    description:
      "A plain way to version production estimates so revisions, options, assumptions, and approvals all stay tied to the number the client saw.",
    dek:
      "Version history matters because a bid change changes the work your crew is authorized to do. Everyone should be able to see what changed, why it changed, and which version the client actually approved.",
    audience:
      "Production companies where estimates move around as email attachments, duplicated spreadsheet tabs, or PDFs that no longer match the working file.",
    diagnostic: {
      signal:
        "Your team has three files with almost the same name, a producer is editing today's version while the client is still looking at an old PDF, and the approval comes back with no version number attached.",
      cause:
        "File names are standing in for where things stand. A copy proves a version once existed, not why it changed or whether it's still open for approval.",
      consequence:
        "You can sell the wrong scope, produce off the wrong number, and have nothing clean to point to when a client disputes a change later.",
    },
    principles: [
      {
        title: "Lock a version before it leaves the building",
        body:
          "Any revision the client sees should freeze into a fixed version. Keep editing a draft as much as you want, but once you send, approve, reject, or replace an estimate, that state needs to stop moving.",
      },
      {
        title: "Version the whole bid, not just the line items",
        body:
          "The numbers alone don't tell the story. Options, assumptions, exclusions, how long the bid is good for, and any notes to the client all belong to that same version.",
      },
      {
        title: "Shut off old approval links the moment a new version ships",
        body:
          "Once a revision replaces an estimate, the old link should stop being able to authorize the job. Keep it around to look at, just not to approve from.",
      },
    ],
    playbook: [
      {
        title: "Decide what actually triggers a new version",
        body:
          "Cut a new version when the scope, the total, the schedule, usage, a major assumption, or an option changes. A typo fix can be logged without pretending the client's price moved.",
        checks: [
          "Everyone on your team knows the list of triggers",
          "Whatever you send a client always points to one fixed version",
          "A draft and a sent version look obviously different",
        ],
      },
      {
        title: "Always write down why it changed",
        body:
          "Note whether the change came from the client's scope, new vendor pricing, an internal fix, a negotiated discount, or something you found once you dug in. That reason decides who owns the consequence.",
        checks: [
          "Someone picks a reason every time",
          "A big jump in the total is easy to spot",
          "You can see which producer made the change",
        ],
      },
      {
        title: "Compare what the client and crew actually need to know",
        body:
          "Show the totals that changed, lines that were added or dropped, assumptions that shifted, and any option that changed. A raw cell-by-cell diff is less useful than a short, plain explanation of what someone needs to reconsider.",
        checks: [
          "Added or dropped scope jumps out immediately",
          "Any change to markup or your percentage is called out",
          "Whatever didn't change is still easy to find",
        ],
      },
      {
        title: "Tie the approval to one version and one option, for good",
        body:
          "Save the version, the option the client picked, who approved it, and when, as a single record. Once approved, that number stays the record even if a later change gives you a new working number.",
        checks: [
          "An old version can't be approved after it's replaced",
          "Approving the same thing twice doesn't cause a mess",
          "The approved number never quietly changes after the fact",
        ],
      },
    ],
    scorecard: [
      "Client decisions with a clear estimate version and option attached",
      "Times someone tried to approve an old, replaced version",
      "Average revisions per bid, and why each one happened",
      "How long it takes to explain the difference between any two versions you sent",
    ],
    productFit: {
      current: [
        "Ties the approval to the option the client picked and records the time it happened",
        "Refuses a save made from an older copy instead of overwriting newer work",
        "Lets you duplicate an estimate before a big revision, so the original stays untouched",
        "Turns the approved option into the job's first budget without retyping totals",
      ],
      boundary:
        "Production Engine doesn't yet show a history of past versions, line two versions up side by side, or tell the client automatically when something changes.",
    },
    faqs: [
      {
        question: "Does every single edit need a new version?",
        answer:
          "No. Cut a new version on a real client or money change. Keep your draft editing quick and loose, but lock a version before you send it out or before anything can be approved from it.",
      },
      {
        question: "Can an approved estimate still change after the fact?",
        answer:
          "The approved number shouldn't move. If the scope changes later, that should be a new revision or a change order, so the original promise and the newer decision are both still visible.",
      },
      {
        question: "Isn't file history in the cloud already enough?",
        answer:
          "It keeps old copies of the file, which is something. It doesn't know on its own which one was actually sent, which one was replaced, which one was approved, or which one turned into the budget.",
      },
    ],
    related: [
      "client-approval-email-thread",
      "production-spreadsheet-alternative",
      "production-estimate-assumptions-checklist",
    ],
  },
  {
    slug: "production-rate-card-drift",
    category: "Workflow failure",
    intent: "production rate card drift",
    metaTitle: "Fixing Rate Drift in Production Estimates",
    title: "A stale rate rides into your next bid inside an old file",
    description:
      "Why crew, gear, post, and markup rates drift apart across estimates, and how to catch it and correct it job by job.",
    dek:
      "A stale rate never announces itself. It slips in through a copied bid, survives because the total looks about right, and quietly becomes the company's price one job at a time.",
    audience:
      "Commercial shops with more than one estimator, rates that move with the market, client-specific deals, or owned gear that gets priced differently from job to job.",
    diagnostic: {
      signal:
        "Recent estimates show several different numbers for the same role or package, and producers can't tell a negotiated deal from an outdated default.",
      cause:
        "An old bid is easier to copy than the rate card is to look up. Exceptions aren't tagged, nobody reviews them, and they never make it back onto the card.",
      consequence:
        "The company can't tell whether it's deliberately pricing a relationship or just inheriting old numbers by accident. Margin gets harder to read and the fix arrives too late.",
    },
    principles: [
      {
        title: "Drift can be measured",
        body:
          "Compare what you actually sold against the card that was active when the estimate went out. The gap, the reason, who made the call, and the dollars at stake should be visible without digging through the old file.",
      },
      {
        title: "An exception is not a new default",
        body:
          "A discount for a client, a bundled package, or a strategic price can be the right call. Keep it tied to that one decision instead of letting the next copied bid turn it into the new normal.",
      },
      {
        title: "Only a pattern should move the card",
        body:
          "Update rates from real vendor quotes, crew expectations, market changes, and how closed jobs actually performed. A single anecdote should trigger a look, not an automatic repricing.",
      },
    ],
    playbook: [
      {
        title: "Run a 90-day check",
        body:
          "Pull the roles, packages, and markup lines that show up most in recent bids. Compare each one against the rate card that was actually in effect on the day that estimate went out.",
        checks: [
          "Compare against the card as of the estimate's date, not today's card",
          "Set client-specific deals aside from the rest",
          "Put a dollar figure on the revenue and margin at stake",
        ],
      },
      {
        title: "Give every real exception a reason",
        body:
          "Use a short, fixed list of reasons: market moved, client concession, package logic, one-off scope, correction, or an exception nobody approved. A free-text note can add color, but it shouldn't stand in for one of these.",
        checks: [
          "You've defined how big a gap has to be before it counts",
          "Who made the call and who approved it are both on record",
          "Every unapproved exception has an owner chasing it down",
        ],
      },
      {
        title: "Make the rate card the easy path",
        body:
          "The rate card should be faster to use than an old estimate. Show matching rates right inside the estimate, flag anything that's a fallback, and say why a suggested number is being used.",
        checks: [
          "The rate card shows up inside the estimate itself",
          "A missing match is visible, not silent",
          "Copying an old estimate doesn't quietly carry old numbers forward",
        ],
      },
      {
        title: "Review the pattern once a month",
        body:
          "Look for the same exception showing up again and again by role, client, market, or producer. Then either change the card, write a client-specific rule, coach the producer, or decide to accept it on purpose.",
        checks: [
          "Every repeat exception gets an actual decision",
          "A short note goes out whenever something changes",
          "New rates carry a clear effective date",
        ],
      },
    ],
    scorecard: [
      "Dollar-weighted gap between sold rates and the active card",
      "Exceptions with no recorded reason",
      "Repeat exceptions that turned into an actual reviewed rule",
      "Estimates that used a fallback rate even though the company card had a match",
    ],
    productFit: {
      current: [
        "Keeps your company's active rate card separate from the numbers baked into old estimates",
        "Puts a matching company rate in front of the estimate first, ahead of any fallback",
        "Records which option the client approved and when",
      ],
      boundary:
        "Production Engine doesn't have a report that flags drifted rates for you. It keeps the rate card and each estimate's line rates intact, which is what the review needs, but running the monthly review is still on your producers.",
    },
    faqs: [
      {
        question: "How far off the rate card is acceptable?",
        answer:
          "Set a threshold by category and how much risk it carries. The target isn't zero variance. It's that any real gap is intentional, traceable to a person, and gets reviewed.",
      },
      {
        question: "Should a client's negotiated rate live on the main card?",
        answer:
          "Usually not as the market default. Keep it as a scoped rule tied to that client, or a documented exception. Otherwise one relationship quietly resets pricing for every later bid.",
      },
      {
        question: "Can actual costs set the sell rate on their own?",
        answer:
          "They should inform the call, not make it by themselves. The sell rate also has to account for overhead, how busy your crew is, risk, where you sit in the market, and what the approach is worth.",
      },
    ],
    related: [
      "production-rate-card-management",
      "production-estimate-margin-leakage",
      "production-estimating-software",
    ],
  },
  {
    slug: "production-budget-actuals-too-late",
    category: "Workflow failure",
    intent: "production budget actuals too late",
    metaTitle: "Stop Waiting on Paid Invoices to Catch Overage",
    title: "Paid invoices arrive too late to save a job that's going over",
    description:
      "Why waiting for paid invoices hides budget overruns until wrap, and what to track instead while there's still time to act.",
    dek:
      "Paid invoices tell you what already happened. Your producers also need to see what's been committed and where the job is heading while there's still time to protect it.",
    audience:
      "Production companies that rely on credit-card feeds, vendor invoices, or a final reconciliation at wrap to find out how a job actually performed.",
    diagnostic: {
      signal:
        "The budget looks fine right up until vendor invoices land, crew overtime gets submitted, or the producer reconciles the cards after wrap.",
      cause:
        "The job tracks the budget and what's been paid, but nothing in between: commitments already made, changes already known, and where the final cost is actually heading.",
      consequence:
        "The overage becomes a history lesson instead of a warning. By the time anyone sees it, there's no time left to rebalance the budget, ask for a change order, adjust the plan, or raise a flag.",
    },
    principles: [
      {
        title: "Track four kinds of money, not two",
        body:
          "Keep the sold number, the current budget, what's been committed, and what's actually been paid as four separate numbers. Add your best guess at final cost so your producers have one number that reflects what they know right now.",
      },
      {
        title: "Write down what you know before the paperwork catches up",
        body:
          "A producer often knows a cost has changed days before an invoice ever shows up. Log the expected hit with where it came from and how sure you are, then true it up once the paperwork lands.",
      },
      {
        title: "Every overage needs an owner",
        body:
          "A red number nobody is watching does nothing. A real overage should name what caused it, what was decided, who owns it, and when the number gets updated next.",
      },
    ],
    playbook: [
      {
        title: "Set the approved starting number",
        body:
          "Start from the exact option the client approved and log any internal reshuffling separately. If that starting number is shaky, every overage conversation later turns into a fight about numbers instead of the job.",
        checks: [
          "The starting number matches the client's approval",
          "How contingency gets used is spelled out",
          "Internal detail still rolls up to the sold categories",
        ],
      },
      {
        title: "Log commitments the moment they're made",
        body:
          "When a quote is accepted, crew is booked, travel is booked, or a rental order goes out, log it right then. Don't wait for the invoice or the payment to show up.",
        checks: [
          "The vendor or crew member is named",
          "The amount and your confidence in it are recorded",
          "Cancellation or change terms are noted",
        ],
      },
      {
        title: "Update your final-cost number on a set schedule",
        body:
          "Check the highest-risk departments daily on an active shoot and review the whole job at least once a week. A forecast only earns its keep if it moves before the actuals do.",
        checks: [
          "Every real change has a note attached",
          "Numbers you're not sure of are flagged as unconfirmed",
          "Who owns it and when it updates next is visible",
        ],
      },
      {
        title: "Sort client changes from internal misses",
        body:
          "A new client request may justify a change order. A miss on your end may just need a production fix. Figure out which one it is before you decide whether to go back to the client for money.",
        checks: [
          "The original assumption is on hand",
          "Where the change came from is documented",
          "Any message to the client is approved before it goes out",
        ],
      },
    ],
    scorecard: [
      "Commitments logged before the invoice shows up",
      "How close your final-cost estimate lands to the real number, by phase",
      "Real overages that have an owner and a next step",
      "Days between your producer noticing a change and it hitting the forecast",
    ],
    productFit: {
      current: [
        "Turns a receipt snapped on a phone into a suggested budget line, and counts it in the job's actuals once it's on a line",
        "Reads a connected bank feed to mark vendor invoices paid, and matches a card charge to its receipt as one purchase",
        "Sends client and crew invoices to QuickBooks and shows a payment made there within 15 minutes",
        "Tracks purchase orders and vendor commitments as they're made, separate from money already spent",
        "Works out the estimated final cost from commitments and actuals instead of you tallying it by hand",
        "Takes hot cost snapshots during the shoot and logs reimbursable expenses against the job",
        "Reconciles actuals against the budget and checks billing readiness as part of wrap",
      ],
      boundary:
        "A receipt only counts toward the job once it's matched to a budget line, and the product still does not replace your accountant, your payroll service, or your lawyer for anything beyond the job's own numbers.",
    },
    faqs: [
      {
        question: "Are committed costs the same thing as actuals?",
        answer:
          "No. A commitment is money you expect to owe because of a booking, a quote, or a decision. Actuals are money that's actually moved, whether that's a paid invoice or a matched bank payment. You need both to know where the job really stands.",
      },
      {
        question: "How often should the final-cost estimate get updated?",
        answer:
          "Update the risky lines whenever something real changes, check them daily during an active shoot, and run a full review of the whole job on a set schedule every week.",
      },
      {
        question: "What do we do if a cost isn't final yet?",
        answer:
          "Log your best number with where it came from and how confident you are. A number you're upfront about being provisional beats a false zero, as long as everyone can see it's not locked yet.",
      },
    ],
    related: [
      "estimate-to-production-budget",
      "production-estimate-margin-leakage",
      "small-production-company-operations-software",
    ],
  },
  {
    slug: "client-approval-email-thread",
    category: "Workflow failure",
    intent: "production estimate approval email",
    metaTitle: "Fix Production Estimate Approval in Email",
    title: "Let email deliver the estimate, not decide what got approved",
    description:
      "How to get client approval out of long email threads, while keeping the message to the client short and simple.",
    dek:
      "Clients shouldn't need to learn a complicated portal to approve a production plan. They do need one clear view of the current options and one clear button to press.",
    audience:
      "Commercial production companies that send estimates by email and later dig through the thread to figure out which amount, option, or revision the client actually accepted.",
    diagnostic: {
      signal:
        "An approval message just says 'looks good' or 'let's do the middle one,' after several attachments, replies, and updated totals have already gone back and forth.",
      cause:
        "The email thread is carrying two jobs at once: the conversation and the actual decision. Plain sentences are being asked to pin down the version, the option, who has authority, and when it happened.",
      consequence:
        "Your team can misread what the client meant, start the job on the wrong option, and burn senior time proving what the thread actually said instead of running the job.",
    },
    principles: [
      {
        title: "Let email stay the messenger",
        body:
          "Use email to give context and hand over a stable link to review. Let the approval itself get recorded somewhere else, then send a confirmation back through the same email the client already trusts.",
      },
      {
        title: "One button, one meaning",
        body:
          "The approve button should say exactly which option it locks in and what happens next. Asking for a revision should be a separate, clearly different action.",
      },
      {
        title: "Say who has the authority to say yes",
        body:
          "Record who approved it, and make sure your team knows whether that person can actually sign off on scope. A click that technically worked doesn't fix a shaky approval policy.",
      },
    ],
    playbook: [
      {
        title: "Trim the delivery email down",
        body:
          "State the recommendation, the deadline to decide, and the one assumption that matters most, then link to the current options. Skip attaching several live documents that can drift out of sync with each other.",
        checks: [
          "The recommended option is stated plainly",
          "The link points to the one current version",
          "The deadline and a contact name are both visible",
        ],
      },
      {
        title: "Put everything the client needs on one screen",
        body:
          "Show the option names, totals, what's different between them, the assumptions, any warnings, and the way to ask for changes, all in the same place. The client shouldn't have to flip between windows to understand the choice.",
        checks: [
          "It reads fine on a phone",
          "Every total uses the same currency",
          "Asking for a revision can't accidentally count as approval",
        ],
      },
      {
        title: "Confirm what actually got recorded",
        body:
          "After approval, show the client the option they picked and when, and let your producer know right away. Clicking twice shouldn't create a second job or two conflicting answers.",
        checks: [
          "The client sees a confirmation",
          "Your producer sees the same option the client picked",
          "A repeat click causes no harm",
        ],
      },
      {
        title: "Close the link once things change",
        body:
          "Turn off or replace the approval link once the estimate changes, the deadline passes, or the job is no longer live. A link that still opens shouldn't imply it still means something.",
        checks: [
          "An expired link tells the client what to do next",
          "Old versions are look only, not editable",
          "A new estimate version gets its own fresh approval link",
        ],
      },
    ],
    scorecard: [
      "Approvals that clearly name the exact version and option",
      "Vague approval messages that need a producer to chase down what they meant",
      "Median time from sending the estimate to a recorded decision",
      "Repeat or stale approval attempts that get handled safely",
    ],
    productFit: {
      current: [
        "Clients open a link to look over the options, no account or login required",
        "Once they pick one, the choice and the moment it happened are both recorded with the estimate",
        "Pressing approve twice doesn't create a second job. Only the first pick counts",
      ],
      boundary:
        "The approval link is not a contract, a procurement sign-off, or payment authorization. Keep those steps running the way your company runs them today, separate from this link.",
    },
    faqs: [
      {
        question: "Will clients push back on using another link instead of email?",
        answer:
          "A short, focused review link doesn't have to feel like a portal. Keep it free of logins where you can, make it work on a phone, and limit it to the one decision the client needs to make.",
      },
      {
        question: "Can we still accept an email reply as the approval?",
        answer:
          "Sure, if that's how your company works, but write down which version and option it maps to. The risk isn't the email itself, it's leaving that mapping in your head instead of on the record.",
      },
      {
        question: "Should an approval link ever expire?",
        answer:
          "Yes, whenever rates, availability, schedule, or scope could change under it. Make the expiration visible and send the client back to your team for a fresh decision instead of a stale one.",
      },
    ],
    related: [
      "client-estimate-options-approval",
      "production-estimate-version-control",
      "estimate-to-production-budget",
    ],
  },
  {
    slug: "production-estimate-assumptions-checklist",
    category: "Workflow failure",
    intent: "production estimate assumptions checklist",
    metaTitle: "Production Estimate Assumptions Checklist",
    title: "The costliest line in a bid is often the assumption nobody wrote down",
    description:
      "A practical assumptions checklist for commercial video and photo estimates, covering scope, schedule, labor, locations, post, usage, and client dependencies.",
    dek:
      "A bid can add up perfectly and still blow up on the job. Writing down what you assumed is how you keep the price honest.",
    audience:
      "Producers and production managers building bids from briefs that still have open questions about creative, schedule, locations, usage, or delivery.",
    diagnostic: {
      signal:
        "The bid total is ready, but the producer can't say whether it assumes a ten-hour day, one company move, two rounds of client feedback, client-supplied product, or paid media usage.",
      cause:
        "The assumptions live in the producer's head, scattered through line notes, or tacked onto a cover email after the number is already locked in.",
      consequence:
        "The client and your team read the same number two different ways. A routine question turns into scope you're not getting paid for, a rushed change order, or a strained relationship.",
    },
    principles: [
      {
        title: "Assumptions are part of the scope",
        body:
          "A price only makes sense next to the facts that made it possible. Keep the assumptions with the estimate version and carry them through option review and the hand to production.",
      },
      {
        title: "Not knowing is a fine answer",
        body:
          "Don't turn an unknown into a rosy default without flagging it. Name the open question, the working assumption, what it costs if you're wrong, who owns it, and the date you need an answer by.",
      },
      {
        title: "Give the big assumptions a trigger",
        body:
          "Say up front what happens if a fact changes: re-price it, dip into contingency, cut a change order, or eat the difference by agreement. Decide that now, not on the day it happens.",
      },
    ],
    playbook: [
      {
        title: "Lock deliverables and usage",
        body:
          "Write down the number, format, length, aspect ratio, cutdowns, stills, captions, languages, where it runs, the territory, the term, paid media, and who owns the footage.",
        checks: [
          "Every deliverable has a way to sign off",
          "Usage and licensing are spelled out",
          "Versions and languages aren't assumed",
        ],
      },
      {
        title: "Nail down the shoot-day mechanics",
        body:
          "State the day length, number of shoot days, prep and wrap, locations, company moves, travel, turnaround, your weather plan, access, permits, and whether the client is on set.",
        checks: [
          "Overtime is defined",
          "Locations and moves are named",
          "Travel days and mileage are spelled out",
        ],
      },
      {
        title: "Name what the client provides and what you're not pricing",
        body:
          "List client-supplied product, talent, locations, brand assets, scripts, music, approvals, and insurance requirements. Say what's excluded without it sounding like an accusation.",
        checks: [
          "Client items have due dates",
          "A missing item has a stated consequence",
          "Third-party costs are named",
        ],
      },
      {
        title: "Set the rules for post and feedback",
        body:
          "Define edit rounds, who reviews, how feedback gets combined, revision timing, color, mix, graphics, music, the archive, delivery, and what counts as new scope.",
        checks: [
          "Review rounds and reviewers are capped",
          "Feedback deadlines fit the schedule",
          "The change-order trigger is clear",
        ],
      },
    ],
    scorecard: [
      "Bids that went out with a full assumptions review",
      "Questions after award that changed cost or schedule",
      "Change orders you can trace back to a written assumption",
      "Producer hours spent digging up what an old bid assumed",
    ],
    productFit: {
      current: [
        "The AI estimator shows its assumptions right on the line-item estimate it drafts from the brief",
        "Each option in a client link shows its key assumptions alongside the price",
        "The client approves one option, no account needed, and the pick is recorded with the estimate",
      ],
      boundary:
        "Production Engine keeps assumptions with the estimate and shows them to the client, but it doesn't know your shop's risk appetite. Deciding what to flag, and what to do when a fact changes, is still a job for your producers.",
    },
    faqs: [
      {
        question: "How long should an assumptions section be?",
        answer:
          "Long enough to cover what actually affects price or schedule, short enough that someone will read it. Group it by topic and keep boilerplate separate from what's specific to this job.",
      },
      {
        question: "Should the client see the assumptions?",
        answer:
          "Any assumption that touches price, scope, schedule, or what the client is on the hook for, yes. Keep internal risk notes private, but don't let them contradict what the client sees.",
      },
      {
        question: "What if the client can't answer before the bid is due?",
        answer:
          "Price a stated working assumption, flag what it costs if you're wrong, and say what triggers a re-price. Both sides can live with uncertainty as long as they can see it.",
      },
    ],
    related: [
      "production-estimating-software",
      "production-estimate-version-control",
      "production-estimate-margin-leakage",
    ],
  },
  {
    slug: "production-estimate-margin-leakage",
    category: "Workflow failure",
    intent: "production estimate margin leakage",
    metaTitle: "Find Margin Leakage in Production Estimates",
    title: "Margin leaks before the shoot, when risk gets sold as a sure thing",
    description:
      "A step-by-step way to find where margin leaks in your bids: the hand-off, price overrides, assumptions, and how changes get approved.",
    dek:
      "It's not enough to know a job missed margin. What matters is exactly where the number you sold stopped matching the job you ran.",
    audience:
      "Production owners who win work but can't say why similar jobs close at different margins.",
    diagnostic: {
      signal:
        "Revenue looks fine, but jobs land under target margin because discounts, stale rates, free coordination, rosy assumptions, and unbilled client changes are scattered across the process.",
      cause:
        "Margin gets reviewed as one final percentage instead of a chain of decisions running from the first conversation through closeout.",
      consequence:
        "Teams get used to losses that could be prevented, senior producers quietly cover coordination for free, and price changes turn into broad guesses instead of fixing the actual problem.",
    },
    principles: [
      {
        title: "Find where the number first slipped",
        body:
          "Line up the target economics, the sold estimate, the approved budget, the current budget, commitments, actuals, and billed changes. The first gap you can't explain usually points at the real problem.",
      },
      {
        title: "Price your own time and your producers' time",
        body:
          "Discovery calls, estimating, client back-and-forth, revisions, and rescue work all cost real money. If the business treats senior time as free, the margin numbers flatter a model that doesn't exist.",
      },
      {
        title: "Tell a deal apart from a loss",
        body:
          "A discount you chose on purpose, or an extra deliverable to protect a relationship, can be worth it. Write down the decision and what you expect back for it, so it doesn't become an excuse for every dollar you're losing by accident.",
      },
    ],
    playbook: [
      {
        title: "Build a margin bridge",
        body:
          "Take ten jobs and walk from target gross margin to the final result: rate differences, scope differences, schedule differences, unbilled changes, write-offs, and time your own people put in.",
        checks: [
          "Use the same categories every time",
          "Count your own and your producers' time",
          "Keep price differences separate from cost differences",
        ],
      },
      {
        title: "Check how the bid was built",
        body:
          "Look at rate-card coverage, price overrides, what percentages were based on, contingency, assumptions, exclusions, and how options were priced. Flag which misses happened before the client ever signed off.",
        checks: [
          "Every override has a reason attached",
          "Assumptions match what actually got shot",
          "Discounts have someone who signed off on them",
        ],
      },
      {
        title: "Check the hand-off and the changes",
        body:
          "Confirm the option the client approved became the budget, whether scope moved before the shoot, and whether client requests got priced before your team did the work.",
        checks: [
          "The approved numbers still add up",
          "Every change has a source and a dollar value on record",
          "Someone on the production side signed for the hand-off",
        ],
      },
      {
        title: "Fix one leak you can repeat",
        body:
          "Pick the biggest loss that keeps happening and set a 30-day rule for it. Don't roll out a whole new system before you've proven one fix works.",
        checks: [
          "You know the starting number",
          "One person owns the rule",
          "You've set a date to stop or expand it",
        ],
      },
    ],
    scorecard: [
      "Margin bridge finished for every closed job",
      "Dollar value of founder and senior producer time nobody billed",
      "Unbilled client-driven changes, sorted by cause",
      "Margin swings you can trace to a named decision and owner",
    ],
    productFit: {
      current: [
        "Estimates price from your company's own rate card, so nobody is guessing at a number",
        "The approval is recorded with the option the client picked, so you can see what was actually sold",
        "The approved option becomes the job's first budget without retyping line totals",
        "Change orders and overage requests go through an approve or reject step, so a change doesn't slip in unpriced",
        "Estimated final cost is worked out from commitments and actuals, so you see the margin moving before wrap",
      ],
      boundary:
        "Production Engine shows where the money went and when, but it can't tell you why a producer discounted a line or took on a risk. Going over those calls after wrap is still a conversation for your team.",
    },
    faqs: [
      {
        question: "What's the most common source of margin leakage?",
        answer:
          "It's different for every shop. The usual suspects are stale rates, coordination nobody bills for, rosy assumptions, free revisions, and client changes done before they're priced. A margin bridge tells you which one is actually costing you money instead of guessing.",
      },
      {
        question: "Should you get rid of every discount?",
        answer:
          "No. Some discounts buy you a relationship or a portfolio piece worth having. They should be a deliberate choice, someone signs off on them, you measure the return, and they stay rare enough that you can still price your real work.",
      },
      {
        question: "Can software fix low margins?",
        answer:
          "It can put the decisions, assumptions, and differences in front of you and enforce the rules you pick. It can't fix weak positioning, bad clients, or a leader who won't hold the line on scope.",
      },
    ],
    related: [
      "production-rate-card-drift",
      "production-budget-actuals-too-late",
      "production-estimate-assumptions-checklist",
    ],
  },
];

export const resourcePageBySlug = new Map(
  resourcePages.map((page) => [page.slug, page] as const)
);

export function getResourcePage(slug: string): ResourcePage | undefined {
  return resourcePageBySlug.get(slug);
}

export function getRelatedResourcePages(page: ResourcePage): ResourcePage[] {
  return page.related
    .map((slug) => getResourcePage(slug))
    .filter((related): related is ResourcePage => Boolean(related));
}

export function resourcePath(slug: string): string {
  return `${RESOURCE_BASE_PATH}/${slug}`;
}

export function resourceCanonical(slug: string): string {
  return `https://production-engine.com${resourcePath(slug)}`;
}
