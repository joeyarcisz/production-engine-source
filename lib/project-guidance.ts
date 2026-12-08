/** Project-local instructions. These describe existing tools, not project
 * readiness. No query, provider call, or completion state is inferred here.
 */
import {
  PROJECT_NAV_DESTINATIONS,
  destinationHref,
  resolveDestinationFromUrl,
} from "./project-nav";
import { decidePathAccess, type MembershipAuthority } from "./section-permissions";
import type { GuidanceExit } from "./product-guidance";

interface ProjectGuideContent {
  purpose: string;
  placement: string;
  workflow: readonly string[];
  warning: string;
  next: readonly string[];
}

const GUIDES: Record<string, ProjectGuideContent> = {
  "production-book": {
    purpose: "This is the home for this project. The Production Book gathers its scope, people, plans, and documents so you can find the work without starting over.",
    placement: "Use this throughout the job. Open a section below, or use All Pages above to find a specific tool.",
    workflow: ["Start with Overview to check the client, dates, and agreed work.", "Add shoot days in Schedule, then plan the people, locations, and shots for those days.", "Return here to find the next section. You do not have to fill every section before working."],
    warning: "An empty section means information has not been added here. It does not prove that the real-world work is finished or unnecessary.",
    next: ["overview", "schedule", "crew"],
  },
  overview: {
    purpose: "Check and edit the project facts: client, dates, scope, notes, and the expected budget range.",
    placement: "The project's starting facts. Schedule holds individual shoot days; Budget holds line-item costs.",
    workflow: ["Review the title, client, dates, and scope before building the plan.", "Use the edit controls to correct the facts, then save your changes.", "Open Schedule to add shoot days, or Deliverables to record exactly what you owe the client."],
    warning: "A budget range is not an approved line-item budget. Keep unknown details explicit rather than filling them with guesses.",
    next: ["schedule", "deliverables", "budget"],
  },
  creative: {
    purpose: "Develop the creative direction for this project and keep its treatment, script, boards, and references together.",
    placement: "Creative planning comes before and alongside production planning. Shot Lists turn the approach into specific coverage.",
    workflow: ["Open the creative document you need to work on.", "Add the actual approach or reference and save it.", "Move to Shot Lists when you can describe the shots needed to carry out that approach."],
    warning: "A saved creative draft is not client approval. Keep assumptions and review status visible.",
    next: ["treatment", "script", "shotlists"],
  },
  crew: {
    purpose: "Put the people doing the work on this project, with their roles, booking details, and agreed pay.",
    placement: "This is this project's crew, not the company-wide Contacts directory. Schedule places work on individual dates.",
    workflow: ["Find or add the person, then check their role and rate for this job.", "Record whether they are suggested, held, or booked. Confirm the agreement before treating a hold as a booking.", "Open Schedule to check the shoot days, then Call Sheets to review who is being called."],
    warning: "A person in the directory is not automatically booked on this project. A saved rate or booking is not a payment.",
    next: ["schedule", "callsheets", "budget"],
  },
  cast: {
    purpose: "Attach performers to this project and keep their role, booking, and production details together.",
    placement: "This is the project's cast. The shared roster describes the person; this job's booking describes their involvement here.",
    workflow: ["Choose or add the performer needed for this project.", "Check their role, availability, and booking details before confirming.", "Review the shoot days and call sheets before sharing call information."],
    warning: "Being listed is not the same as confirming availability, usage, or an agreement. Verify those facts with the responsible person.",
    next: ["schedule", "callsheets", "documents"],
  },
  travel: {
    purpose: "Record the flights, transport, lodging, and hotel departures needed by this project's travelers.",
    placement: "Travel supports the shoot schedule. Add shoot days first if a departure needs to be attached to a day.",
    workflow: ["Choose Add Traveler, then identify the person traveling.", "Add their flight or transport and hotel details, and save each record.", "Check departure times against the Schedule and Call Sheets."],
    warning: "Recording travel here does not purchase a ticket or reserve a room. Use confirmed booking details when marking arrangements as booked.",
    next: ["schedule", "callsheets", "crew"],
  },
  locations: {
    purpose: "Choose the places this project will use and keep the project-specific status, access notes, and location details together.",
    placement: "A shared location can be reused across jobs. This page records how this project uses it; Permits and Schedule handle the related prep.",
    workflow: ["Link an existing location or create the location you need.", "Check the address, project-use notes, and whether the location is actually confirmed.", "Open Permits for approvals and Schedule to connect the location to the shoot days."],
    warning: "Adding a location does not secure permission to film. Keep a possible location distinct from a confirmed one.",
    next: ["permits", "schedule", "safety"],
  },
  safety: {
    purpose: "Keep the safety information and preparation this crew needs before arriving on set.",
    placement: "Part of pre-production and shoot-day preparation. Locations, permits, and call sheets supply related details.",
    workflow: ["Review the planned locations and work for this job.", "Record the relevant safety details and unresolved concerns.", "Review Permits and Call Sheets so the practical information agrees."],
    warning: "Saved safety notes are not a professional safety assessment or proof of a permit. Escalate unresolved risks to the responsible producer.",
    next: ["locations", "permits", "callsheets"],
  },
  equipment: {
    purpose: "Plan the equipment this project needs, including quantities, rates, and job-specific notes.",
    placement: "The project's gear plan. Schedule holds the day-by-day assignments and Budget holds the cost picture.",
    workflow: ["Add the equipment needed for the agreed shots and locations.", "Check quantities, dates, and rates against the actual plan.", "Review Schedule and Budget before treating the equipment plan as settled."],
    warning: "A line in the plan does not by itself confirm availability or reserve equipment with a supplier.",
    next: ["shotlists", "schedule", "budget"],
  },
  callsheets: {
    purpose: "Create and review this project's call sheets: who goes where, on which date, and at what time.",
    placement: "The crew's shoot-day instructions. Schedule is the plan behind the sheet; Crew & Pay and Locations hold the source details.",
    workflow: ["Open an existing sheet or choose New Call Sheet. Starting from a shoot day can carry its date and location over.", "Check call times, addresses, contacts, and the people listed.", "Review the intended recipients and the send result before assuming anyone received it."],
    warning: "Saving a call sheet is not sending it. A changed sheet also needs the team's attention; do not assume a previous send communicated the change.",
    next: ["schedule", "crew", "locations"],
  },
  shotlists: {
    purpose: "Write the coverage this project needs, then organize it so the crew can work through it on set.",
    placement: "Between the creative approach and the shoot schedule. Each shot list belongs to this project.",
    workflow: ["Create or open a shot list.", "Add shots or use the import control, then check each description, priority, and technical note.", "Open Schedule to plan the day around that coverage."],
    warning: "Imported or generated coverage still needs review. A shot on the list does not mean it was captured.",
    next: ["schedule", "storyboard", "shoot"],
  },
  schedule: {
    purpose: "Plan this project's shoot days, then build the working order of each day.",
    placement: "The dated production plan. Call sheets communicate the day; shot lists describe what must be captured.",
    workflow: ["Choose New Shoot Day and save its date, location, and working hours.", "Return to Schedule. Beside the date, choose + Day Schedule, or open the existing Day Schedule.", "Choose + Add Block to put the day's shots and activities in working order. The date link opens crew, equipment, and day details instead.", "Review the day's call sheet after the schedule is ready."],
    warning: "If a save says the schedule already exists, choose Refresh schedules, then open Day Schedule. A planned day cost is not an invoice or actual spending.",
    next: ["callsheets", "shotlists", "crew"],
  },
  tasks: {
    purpose: "Review this project's outstanding critical tasks and detected gaps, then open Task Board to manage assigned work.",
    placement: "An actions summary across every phase. Task Board holds assigned work; Project Board is a separate visual canvas.",
    workflow: ["Review the critical-task count and any live system gaps.", "Use a gap's Fix link to open the record that needs attention.", "Choose Open Task Board to add tasks, assign people, set due dates, and manage checklists."],
    warning: "No critical actions does not mean every task is done. Open Task Board to see non-critical work too; a loading failure must not be treated as zero outstanding work.",
    next: ["task-board", "project-board", "portal"],
  },
  documents: {
    purpose: "Find the job documents and agreements attached to this project.",
    placement: "Project paperwork, not the Files collection. Files holds working assets; Documents holds the structured document workflow.",
    workflow: ["Open the document you need and check its project, parties, and current status.", "Review the contents before using any share, email, or approval action.", "Use Files for loose working assets, or return to the Production Book to continue the job."],
    warning: "A document on file is not necessarily signed, sent, or approved. Read its actual status and delivery evidence.",
    next: ["files", "production-book", "budget"],
  },
  files: {
    purpose: "Keep the working files attached to this project in one place.",
    placement: "Supporting assets throughout the job. Documents holds agreements; Deliverables tracks what you owe the client.",
    workflow: ["Choose the exact file you want to add and wait for the upload result.", "Check that the saved file appears and opens before relying on it.", "Use Deliverables for final outputs and Documents for project paperwork."],
    warning: "An upload is not a client delivery. A failed upload needs a retry; it should not be treated as a saved attachment.",
    next: ["deliverables", "documents", "production-book"],
  },
  budget: {
    purpose: "Work through this project's budget, commitments, funding, and actual costs in the budget work surface.",
    placement: "The project's money plan and reconciliation. Invoices is the separate workflow for billing the client.",
    workflow: ["Review the source budget and its line items before changing the plan.", "Use the relevant budget panel to record commitments or reconcile actuals against the agreed work.", "Open Invoices when you need to prepare or review client billing."],
    warning: "Planned, committed, invoiced, and paid are different states. Missing costs or an unsaved edit must not be treated as zero.",
    next: ["invoices", "documents", "wrap"],
  },
  deliverables: {
    purpose: "Track the individual outputs this project owes the client, including their format and progress.",
    placement: "Starts with scope and continues through post-production. Post Workspace handles versions; Client Portal controls the client-facing work.",
    workflow: ["Add one deliverable for each distinct output the client expects.", "Check its format, deadline, and current status.", "Open Post Workspace to work with versions and quality checks before delivery."],
    warning: "A deliverable record is not a finished file. Approved, uploaded, visible to the client, and delivered are separate facts.",
    next: ["post", "qc", "portal"],
  },
  portal: {
    purpose: "Manage this project's client-facing stage, requests, tasks, assets, and review access.",
    placement: "The client side of the job. Internal Tasks, working Files, and project notes remain separate workflows.",
    workflow: ["Review the stage, milestones, and items intended for the client.", "Check the client identity and access settings before inviting anyone or creating access.", "Review what is client-visible and confirm the actual result of any send or upload."],
    warning: "Sharing or inviting affects another person's access. Never assume an internal file is ready for a client just because it exists here.",
    next: ["deliverables", "tasks", "documents"],
  },
  "project-members": {
    purpose: "Choose which workspace members are involved in this project.",
    placement: "Project access and collaboration, not a crew booking. Crew & Pay records who is doing production work and their terms.",
    workflow: ["Review the members already connected to the project.", "Use the member controls only for the access this job requires.", "Open Crew & Pay separately when a person also needs a production booking."],
    warning: "Project membership does not create a crew booking or change a person's workspace role. Ask an owner or admin if the required access is unavailable.",
    next: ["crew", "tasks"],
  },
  treatment: {
    purpose: "Write and review the director's treatment for this project's creative approach.",
    placement: "Creative development. The Script and Storyboard express the approach in words and images; Shot Lists turn it into coverage.",
    workflow: ["Open or create the treatment and describe the approach in concrete terms.", "Save the work and review its current version before sharing.", "Continue to Script, Storyboard, or Shot Lists as the creative becomes specific."],
    warning: "Drafting or saving a treatment does not record client approval. Review the intended audience before using a share action.",
    next: ["script", "storyboard", "shotlists"],
  },
  script: {
    purpose: "Develop the script for this project so the team can plan what will be said and shown.",
    placement: "Creative planning, alongside the treatment and storyboard.",
    workflow: ["Open the script and add or revise the material.", "Save and review the current draft.", "Use Storyboard and Shot Lists to plan the images needed for the script."],
    warning: "A script draft is not an approved shooting plan. Keep open decisions visible before scheduling the coverage.",
    next: ["storyboard", "shotlists", "treatment"],
  },
  storyboard: {
    purpose: "Plan the visual sequence of this project before the shoot.",
    placement: "Creative planning. The storyboard explains the sequence; Shot Lists records individual coverage requirements.",
    workflow: ["Open the board and add the frames or descriptions that explain the sequence.", "Check the order against the script and save your changes.", "Build the required coverage in Shot Lists, then plan it in Schedule."],
    warning: "A reference frame is not proof the location, equipment, or time needed to make it has been secured.",
    next: ["shotlists", "schedule", "visual-refs"],
  },
  "visual-refs": {
    purpose: "Collect the images and references that explain the intended look of this project.",
    placement: "Creative planning. References support the treatment and cinematography plan; they are not final deliverables.",
    workflow: ["Add the relevant reference and describe what the team should notice.", "Keep its context and source clear.", "Use the treatment or shot list to connect the reference to the actual plan."],
    warning: "Having a reference does not grant permission to reuse it in a public or client deliverable.",
    next: ["treatment", "shotlists", "cinematography-ai"],
  },
  "cinematography-ai": {
    purpose: "Develop and review the camera and lighting approach for this project.",
    placement: "Creative and technical planning. The agreed approach informs equipment, locations, and shot coverage.",
    workflow: ["Start from this project's actual scope and creative references.", "Review any generated suggestions and resolve the details with the responsible filmmaker.", "Carry the agreed requirements into Equipment and Shot Lists."],
    warning: "Generated suggestions are drafts, not confirmed gear availability, rates, or a director of photography's approval.",
    next: ["equipment", "shotlists", "visual-refs"],
  },
  "pre-pro-studio": {
    purpose: "Work on the project's creative preparation in the pre-production studio.",
    placement: "Creative prep. Pre-Production holds the operational readiness work; Schedule holds the actual dates and day plans.",
    workflow: ["Choose the creative material you need to prepare.", "Review and save the work against this project's requirements.", "Use Pre-Production to check the people, locations, and practical dependencies."],
    warning: "Creative preparation alone does not confirm a location, booking, permit, or shoot date.",
    next: ["pre-pro", "shotlists", "schedule"],
  },
  "ask-the-machine": {
    purpose: "Ask for help with this project's planning using the project context available to the assistant.",
    placement: "A supporting tool, not a required step. You can keep working in the project tools without using AI.",
    workflow: ["Ask a specific question about the work you are trying to finish.", "Check the answer against the project facts and flag missing information.", "Open the actual project tool to review or carry out the next action."],
    warning: "An answer is not a saved booking, approved budget, or sent message. If the assistant is unavailable, use the project tools directly.",
    next: ["overview", "tasks", "schedule"],
  },
  "creative-notes": {
    purpose: "Keep the creative notes and open questions for this project together.",
    placement: "Supports creative planning across drafts and reviews. Tasks is where an action gets an owner and due date.",
    workflow: ["Write the note with enough context for someone else to understand it.", "Save the change and check which creative document it affects.", "Add a task when someone must act on the note."],
    warning: "A note is not an assigned task or an approval. Make the responsible person and the decision explicit.",
    next: ["tasks", "treatment", "script"],
  },
  "task-board": {
    purpose: "Assign and track this project's work with a task title, owner, priority, due date, status, and checklist.",
    placement: "The working task board behind the Tasks summary. Project Board is a separate canvas for visual planning.",
    workflow: ["If the project has no board yet, choose Set Up Task Board. Otherwise choose New Task and name the work.", "Open the task to set its owner, priority, due date, and checklist.", "Update its status as the real work changes, and check that each save succeeds."],
    warning: "Assigning a task is not proof the person has seen it. A saved status must reflect the actual work, and a failed checklist save needs attention before leaving.",
    next: ["tasks", "project-board", "schedule"],
  },
  "project-board": {
    purpose: "Arrange this project's notes, images, links, and columns on a visual canvas.",
    placement: "Visual planning, separate from the Tasks list. Use the canvas to collect and organize ideas, not to assign or track deadlines.",
    workflow: ["Choose a tool from the toolbar to add a note, image, link, or column.", "Arrange the material on the canvas; use the board path to move between boards.", "Watch for save errors. If Not Saved appears, use Save edits again before leaving."],
    warning: "A note on this canvas is not an assigned task. Use Tasks and Task Board when work needs an owner, due date, or status.",
    next: ["task-board", "tasks", "creative-notes"],
  },
  invoices: {
    purpose: "Prepare and review the client invoices for this project.",
    placement: "Billing, connected to the project budget. Budget is the cost plan; this page tracks client invoice work.",
    workflow: ["Check the project and client, then open or prepare the invoice.", "Review amounts and supporting details before issuing or sending anything.", "Check the recorded invoice and payment status before treating a balance as collected."],
    warning: "A draft invoice is not issued, sent, or paid. Do not infer payment from a saved document or email.",
    next: ["budget", "documents", "collections"],
  },
  qc: {
    purpose: "Check whether the project's output versions meet the required quality and delivery specifications.",
    placement: "Post-production, before delivery. Deliverables defines the outputs; Post Workspace holds their versions.",
    workflow: ["Choose the relevant deliverable and version.", "Record the quality checks and unresolved issues against that version.", "Return to Post Workspace to resolve failed checks before delivery."],
    warning: "A check applies to a specific version. Do not treat a newer file as checked merely because an earlier version passed.",
    next: ["post", "deliverables", "rights"],
  },
  rights: {
    purpose: "Track the recorded rights and usage windows associated with this project's deliverables.",
    placement: "Post-production and delivery preparation. Rights records support, but do not replace, the underlying agreements.",
    workflow: ["Identify the deliverable and the agreement that supports its use.", "Record the relevant dates and usage details from that source.", "Review Documents and the delivery plan before releasing the output."],
    warning: "A row here is not legal clearance. Missing or disputed rights need review by the responsible person before use.",
    next: ["documents", "deliverables", "post"],
  },
  scope: {
    purpose: "Open a linked Bids scope, or choose how to record scope when this project has no linked brief.",
    placement: "Record the agreed work here before or during planning. Help from Bids is optional.",
    workflow: ["Write the project description, deliverables and scope notes, then save the brief on this page.", "Use Edit brief to update the saved work. Bids is available as an optional next step.", "Continue in Deliverables and Schedule when the project facts are ready."],
    warning: "When a linked brief already exists, this route opens it in Bids. That is not a required step for planning this project and may need different workspace access.",
    next: ["overview", "deliverables", "schedule"],
  },
  "pre-pro": {
    purpose: "Check the people, locations, holds, permits, and paperwork needed before this project shoots.",
    placement: "Preparation between agreed scope and the shoot. Each item opens the tool where its underlying record is maintained.",
    workflow: ["Read the current preparation items and identify what is missing.", "Open Crew & Pay, Locations, Holds, or Permits to work on the actual record.", "Check Schedule and Call Sheets when the preparations are ready."],
    warning: "A displayed status is only as current as its source record. A hold is not a confirmation, and a saved request is not an approval.",
    next: ["crew", "locations", "schedule"],
  },
  shoot: {
    purpose: "Run and record the production day for this project.",
    placement: "The Shoot phase. The schedule and call sheets describe the plan; reports, hot costs, and set issues capture what actually happens.",
    workflow: ["Check the shoot day and its current schedule and call sheet.", "Record the day's report, extra costs, and issues in the matching tools.", "Review those records before moving into post-production or wrap."],
    warning: "Planned hours and costs are not actuals. Record what happened rather than assuming the plan was followed exactly.",
    next: ["schedule", "dprs", "hot-costs"],
  },
  post: {
    purpose: "Work through this project's deliverable versions and the checks needed before delivery.",
    placement: "Post-production. Deliverables defines what is owed; QC and Rights check specific release requirements.",
    workflow: ["Start with the deliverable and open its version details.", "Check the version's files, status, and outstanding work.", "Review QC and Rights before preparing the client-facing handoff."],
    warning: "A file being present does not mean it is approved or delivered. Keep version status tied to actual review evidence.",
    next: ["deliverables", "qc", "rights"],
  },
  wrap: {
    purpose: "Finish this project's outstanding costs, paperwork, issues, and billing before closing it.",
    placement: "After production and delivery. Wrap is the place to reconcile what is still open, not a shortcut to mark everything finished.",
    workflow: ["Read the remaining wrap items for this project.", "Open Closeouts, Wrap Issues, or Collections to resolve the underlying work.", "Review the Wrap Packet and archive storage records before considering Close project on this page."],
    warning: "Closing a project is a separate action. Do not close it to hide missing costs, unpaid balances, or unfinished obligations.",
    next: ["closeouts", "issues", "wrap-packet"],
  },
  permits: {
    purpose: "Track the permits and requirements needed for this project's locations and work.",
    placement: "Pre-production. Locations holds the places; this page records the associated permit work.",
    workflow: ["Identify the location and the permit or requirement that applies.", "Record the current status and supporting details.", "Review outstanding permits alongside the Schedule before the shoot."],
    warning: "Submitted is not approved. Do not treat a saved permit record as permission to film.",
    next: ["locations", "schedule", "pre-pro"],
  },
  holds: {
    purpose: "Track the temporary holds this project has placed on people, places, or resources.",
    placement: "Pre-production. Holds preserve a possible plan while the responsible parties confirm it.",
    workflow: ["Review the resource, dates, status, and expiry of each hold.", "Confirm or release a hold only when the real agreement supports that action.", "Check the matching crew, location, or equipment plan after the status changes."],
    warning: "A hold can lapse and is not a booking. Do not assume a resource is secured just because it appears here.",
    next: ["crew", "locations", "equipment"],
  },
  cois: {
    purpose: "Track this project's certificates of insurance and the requests needed to obtain them.",
    placement: "Pre-production paperwork, often tied to a location or supplier requirement.",
    workflow: ["Review the parties and coverage details the project actually needs.", "Add or update the certificate record and its current request status.", "Check the supporting document before treating the insurance requirement as satisfied."],
    warning: "A request is not an issued certificate, and a stored file is not a determination that coverage is adequate.",
    next: ["documents", "locations", "pre-pro"],
  },
  dprs: {
    purpose: "Record the daily production report for a shoot day on this project.",
    placement: "Shoot-day evidence. The Schedule is the plan; this report records what actually happened.",
    workflow: ["Choose or create the report for the correct shoot day.", "Record the day's activity, times, and relevant notes, then save.", "Review Hot Costs and Set Issues for details that affect wrap."],
    warning: "Use actual observations. Copying planned times into a report without checking them makes the wrap record unreliable.",
    next: ["schedule", "hot-costs", "set-issues"],
  },
  "hot-costs": {
    purpose: "Review and approve the unbudgeted charges recorded on this project's shoot days.",
    placement: "Between the shoot and final cost reconciliation. Budget and Closeouts hold the broader project picture.",
    workflow: ["Open the day's daily production report (DPR) to enter a new hot cost.", "Return here to check the amount, context, and approval status of charges across the project.", "Use the snapshot controls to capture the current cost picture, then reconcile supporting bills during wrap."],
    warning: "Approving a hot cost or capturing a snapshot is not paying a supplier invoice. Avoid counting the charge again when the final bill arrives.",
    next: ["dprs", "budget", "closeouts"],
  },
  "set-issues": {
    purpose: "Review the incidents and safety issues logged during this project's shoot days, including unresolved approval holds.",
    placement: "Shoot-day work. Wrap Issues tracks the unresolved follow-through as the job finishes.",
    workflow: ["Open the day's daily production report (DPR) to record a new set issue.", "Return here to review its severity, any approval hold, and whether it has been resolved.", "Use Resolve only after the underlying issue is handled, and review anything still open during wrap."],
    warning: "An urgent safety issue needs immediate human action. Recording it here does not alert everyone or resolve the risk.",
    next: ["dprs", "issues", "tasks"],
  },
  "wrap-packet": {
    purpose: "Review the collected wrap information for this project before the final handoff.",
    placement: "The wrap summary. The underlying cost, issue, and document tools remain the places to correct missing information.",
    workflow: ["Review the packet for missing or unresolved records.", "Open the relevant project tool to correct the underlying information.", "Return to Wrap to review the remaining closeout work."],
    warning: "A packet being generated does not prove that every obligation is finished or every balance is paid.",
    next: ["wrap", "closeouts", "documents"],
  },
  closeouts: {
    purpose: "Reconcile the remaining project commitments and cost closeouts.",
    placement: "Wrap. Budget records the plan and commitments; closeout checks the final supporting records.",
    workflow: ["Open the outstanding item and review what is missing.", "Compare the actual cost and paperwork with the recorded commitment.", "Resolve the item only when the supporting records agree, then review Wrap."],
    warning: "Reconciled, invoiced, and paid are separate states. Do not close an item just because its expected amount is known.",
    next: ["budget", "documents", "wrap"],
  },
  collections: {
    purpose: "Keep collection notes for this project's outstanding client balance and next follow-up.",
    placement: "Manual collection follow-through during wrap. The aging figures on this page are built from these notes, not synchronized from invoices.",
    workflow: ["Check the supporting invoice and current payment evidence before entering a balance.", "Use Add a collection note to record the amount outstanding, collection stage, invoice-sent date, and next follow-up.", "Update the note as the follow-up progresses, keeping its amount and stage tied to current evidence."],
    warning: "A collection note is not a payment ledger. Zero aging totals can mean no notes exist; they do not prove the client has paid.",
    next: ["invoices", "wrap", "documents"],
  },
  issues: {
    purpose: "Resolve the project issues that remain open during wrap.",
    placement: "Wrap follow-through. Set Issues captures production-day problems; Tasks holds assigned work across the job.",
    workflow: ["Open the unresolved issue and read its context.", "Identify who owns the next action and update the record as it is resolved.", "Return to Wrap to check what remains before closing the project."],
    warning: "Changing a status is not evidence that the underlying problem was fixed. Keep a useful resolution note.",
    next: ["tasks", "set-issues", "wrap"],
  },
  learning: {
    purpose: "Keep the practical lessons from this project available for the next job.",
    placement: "Wrap, after there is real production and delivery experience to reflect on.",
    workflow: ["Record what happened and the specific lesson it supports.", "Separate observed facts from suggestions for next time.", "Use Tasks or Wrap Issues if the lesson also reveals unfinished work."],
    warning: "A lesson is not a resolved issue or proof that the next project will have the same result.",
    next: ["issues", "tasks", "wrap"],
  },
  archive: {
    purpose: "Record where this project's files are stored and which required materials each stored copy contains.",
    placement: "Wrap storage records. Closing the project is a separate action on Wrap, not this archive form.",
    workflow: ["Use Add an archive record to name the drive or storage location, path, and materials it contains.", "Check the preserve-set coverage table for missing categories and verify the actual stored copy.", "Return to Wrap to review the remaining closeout work before closing the project."],
    warning: "An archive record does not copy or verify files for you. A category marked Covered means a record claims it; verify the stored material before relying on it.",
    next: ["wrap", "collections", "wrap-packet"],
  },
};

export interface ProjectGuidance extends Omit<ProjectGuideContent, "next"> {
  key: string;
  title: string;
  trail: string[];
  exits: GuidanceExit[];
}

const byKey = new Map(PROJECT_NAV_DESTINATIONS.map((destination) => [destination.key, destination]));

// Wrap remains readable after closing; the Production Book and active work
// pages do not. Keep these exits usable in both states without a new query.
const WRAP_KEYS = new Set(["wrap", "wrap-packet", "closeouts", "collections", "issues", "learning", "archive"]);

const CREATIVE_DETAIL_VIEWS: Record<string, { key: string; title: string }> = {
  script: { key: "script", title: "Script" },
  storyboard: { key: "storyboard", title: "Storyboard" },
  references: { key: "visual-refs", title: "Visual References" },
  moodboards: { key: "visual-refs", title: "Moodboards" },
  shot_list: { key: "shotlists", title: "Shot List" },
  notes: { key: "creative-notes", title: "Creative Notes" },
  client_feedback: { key: "creative-notes", title: "Client Feedback" },
};

/** Known child workflows inherit their working section, not the Projects index.
 * Exact path shapes prevent an unknown suffix from masquerading as a real tool.
 */
const CHILD_TOOLS: Array<[RegExp, string]> = [
  [/^\/shotlists\/(?:new|[A-Za-z0-9_-]+(?:\/(?:import|shots\/(?:new|[A-Za-z0-9_-]+)))?)$/, "shotlists"],
  [/^\/schedule\/(?:new|[A-Za-z0-9_-]+)$/, "schedule"],
  [/^\/shoot-day-schedules\/[A-Za-z0-9_-]+\/blocks\/(?:new|[A-Za-z0-9_-]+)$/, "schedule"],
  [/^\/callsheets\/(?:new|[A-Za-z0-9_-]+)$/, "callsheets"],
  [/^\/talent-callsheets\/(?:new|[A-Za-z0-9_-]+)$/, "cast"],
  [/^\/shoot\/dprs\/(?:new|[A-Za-z0-9_-]+)$/, "dprs"],
  [/^\/traffic\/versions(?:\/[A-Za-z0-9_-]+)?$/, "post"],
  [/^\/invoicing\/[A-Za-z0-9_-]+$/, "invoices"],
  [/^\/change-orders\/(?:new|[A-Za-z0-9_-]+)$/, "budget"],
  [/^\/budget\/(?:import-excel|import-template|deliverables\/new|rights-windows\/new|creators\/[A-Za-z0-9_-]+)$/, "budget"],
  [/^\/cinematography$/, "cinematography-ai"],
  [/^\/finance$/, "budget"],
  [/^\/pre-pro\/startwork$/, "pre-pro"],
];

export function resolveProjectGuidance(pathname: string, search = ""): ProjectGuidance | null {
  const [pathPart, inlineSearch = ""] = pathname.split("?");
  const pathOnly = pathPart.replace(/\/+$/, "");
  const match = pathOnly.match(/^\/app\/production\/projects\/([A-Za-z0-9_-]+)(\/.*)?$/);
  if (!match || match[1] === "new") return null;
  const projectId = match[1];
  const suffix = match[2] ?? "";
  const params = new URLSearchParams(search || inlineSearch);
  const creativeKind = suffix.match(/^\/creative-detail\/([a-z_]+)$/)?.[1];
  const creativeDetail = creativeKind ? CREATIVE_DETAIL_VIEWS[creativeKind] : undefined;
  const destination = resolveDestinationFromUrl(pathOnly, params.toString());
  const key = destination?.key
    ?? (!suffix && params.get("tab") === "creative" ? "creative" : null)
    ?? (!suffix && params.get("tab") === "locations" ? "locations" : null)
    ?? creativeDetail?.key
    ?? CHILD_TOOLS.find(([pattern]) => pattern.test(suffix))?.[1]
    ?? (!suffix && !params.has("tab") && !params.has("mode") ? "production-book" : null);
  if (!key || !GUIDES[key]) return null;
  const content: ProjectGuideContent = creativeDetail ? {
    ...GUIDES[key],
    purpose: `Review the ${creativeDetail.title.toLowerCase()} attached to this project and how they connect to its creative plan.`,
    placement: "A review view of existing creative material. The editing tools remain in Creative and Shot Lists.",
    workflow: creativeKind === "shot_list"
      ? ["Review the shot lists and their linked days, locations, and frames.", "Open a list to edit its shots, or choose Add shot list to create one.", "Use Back to Creative to return to the full creative plan."]
      : ["Review the attached material and its source or linked shots.", "Use Back to Creative to add or update the references; use Shot Lists to update a shot's frame.", "Open the relevant creative tool below when you need to work on the underlying plan."],
    warning: "A listed attachment is not an approval. If loading fails, do not treat an empty view as proof that no material exists.",
    next: [key, ...GUIDES[key].next],
  } : GUIDES[key];
  const entry = byKey.get(key);
  const title = creativeDetail?.title ?? (key === "production-book" ? "Production Book" : entry?.name ?? "Creative");
  const exits: GuidanceExit[] = [];
  const isWrap = WRAP_KEYS.has(key);
  for (const nextKey of [...content.next, isWrap ? "wrap" : "production-book"]) {
    const next = byKey.get(nextKey);
    if (!next || (nextKey === key && !creativeDetail) || next.status === "phase-2-stub") continue;
    if (isWrap && !WRAP_KEYS.has(nextKey)) continue;
    const href = destinationHref(next, projectId);
    if (!exits.some((exit) => exit.href === href)) {
      exits.push({ label: `Open ${nextKey === "production-book" ? "Production Book" : next.name}`, href });
    }
  }
  exits.push({ label: "All guides", href: "/app/help" });
  return {
    key, title, purpose: content.purpose, placement: content.placement,
    workflow: content.workflow, warning: content.warning,
    trail: ["Projects", "This project", entry?.group ?? "Creative", title],
    exits,
  };
}

export function projectGuidanceExits(guide: ProjectGuidance, authority: MembershipAuthority | null): GuidanceExit[] {
  if (!authority) return [];
  return guide.exits.filter((exit) => decidePathAccess(exit.href, authority).allow);
}
