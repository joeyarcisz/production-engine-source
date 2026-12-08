import {
  PROJECT_NAV_DESTINATIONS,
  PROJECT_NAV_GROUPS,
  type ProjectNavDestination,
  type ProjectNavGroup,
} from "@/lib/project-nav";

export type ExampleGuideContent = {
  learn: string;
  example: string;
  try: string;
};

export type ExampleGuideItem = ProjectNavDestination & ExampleGuideContent;

export const EXAMPLE_GUIDE_CONTENT = {
  "production-book": { learn: "Use the Production Book as the project's durable front door and client-ready index.", example: "The cover summarizes Northstar, its client, phase, dates, and production identity.", try: "Open the book and use its sections to orient yourself before changing anything." },
  overview: { learn: "Keep the brief, ownership, schedule window, budget band, and project notes in one truth surface.", example: "Northstar is a two-day commercial launch film with a $142K–$168K working range.", try: "Open Overview and find the client promise, producer, PO number, and delivery notes." },
  "project-members": { learn: "Control which workspace users can operate inside the project.", example: "The example producer is assigned as the accountable project owner.", try: "Open Project Members and review the difference between workspace access and project assignment." },
  treatment: { learn: "Build and version the director's visual argument before production locks.", example: "The treatment outlines a human-scale energy story, visual rules, locations, and closing frame.", try: "Open the treatment and identify the promise, visual language, and revision state." },
  script: { learn: "Track the production script as a versioned operating document, not a loose attachment.", example: "The 60-second launch script includes VO, interview beats, and product demonstration scenes.", try: "Open Script and review what is locked versus still marked for client review." },
  storyboard: { learn: "Translate narrative beats into visual panels that crew can execute.", example: "Storyboard guidance covers the dawn opener, workshop action, and final hero tableau.", try: "Open Storyboard and compare its beats with the shot list." },
  "visual-refs": { learn: "Keep approved references, mood cues, and source attribution attached to the job.", example: "References call for natural contrast, practical light, tactile close-ups, and restrained camera movement.", try: "Open Visual References and note how each reference has a production purpose." },
  "cinematography-ai": { learn: "Turn creative intent into reviewable camera, lens, lighting, and movement suggestions.", example: "The example plan recommends a 32/50/85mm lens spine and motivated window-light approach.", try: "Open Cinematography AI and review suggestions as drafts requiring human approval." },
  shotlists: { learn: "Define coverage, technical intent, dependencies, and ingest state shot by shot.", example: "The seeded list includes an establishing move, macro product action, and customer payoff.", try: "Open Shot Lists and find the incomplete shot with a lighting dependency." },
  "creative-notes": { learn: "Capture creative decisions and open questions where they remain visible to the team.", example: "Notes preserve the agreed balance between technical clarity and emotional restraint.", try: "Open Creative Notes and identify which note should become a task or shot change." },
  crew: { learn: "Book crew with roles, rates, kit fees, notes, and status attached to the project.", example: "Northstar includes a DP, gaffer, and sound mixer with realistic fictional rates.", try: "Open Crew & Pay and compare booked status with the schedule assignments." },
  cast: { learn: "Track cast, deal terms, usage, releases, approvals, and payment structure.", example: "A fictional on-camera host is booked with a defined usage window and release status.", try: "Open Cast & Talent and locate the usage and release terms." },
  travel: { learn: "Keep air, hotel, ground, and traveler details tied to the project and shoot day.", example: "The host has an out-of-town travel leg with confirmation, timing, and cost.", try: "Open Travel and verify arrival leaves enough buffer before call." },
  locations: { learn: "Move locations from consideration through scout, hold, contract, and wrap.", example: "A fictional Dallas workshop is confirmed as the hero location with access notes.", try: "Open Locations and review status, shoot window, parking, and power notes." },
  equipment: { learn: "Build the project gear package with quantities, rates, and shot-level purpose.", example: "Camera, lens, lighting, and grip packages support the seeded coverage plan.", try: "Open Equipment and find which item is specifically required for the macro shot." },
  callsheets: { learn: "Issue a shoot-day source of truth for crew, talent, locations, schedule, weather, safety, and distribution.", example: "Day 1 includes key contacts, meals, vehicles, equipment notes, and crew calls.", try: "Open Call Sheets and preview the document as a recipient would see it." },
  schedule: { learn: "Plan shoot days, crew calls, equipment, timed blocks, and company moves.", example: "Day 1 runs from crew call through safety, hero coverage, lunch, and load-out.", try: "Open Schedule and identify the critical block that depends on morning light." },
  safety: { learn: "Document hazards, mitigations, emergency details, insurance, and certifications before call.", example: "Risks cover energized demo equipment and controlled haze with named mitigations.", try: "Open Safety & Permits and confirm every high-risk item has an owner and mitigation." },
  tasks: { learn: "Review critical tasks and detected gaps, then open Task Board for the complete task list.", example: "The product-claims task is critical; wardrobe and media handoff remain on the full board.", try: "Open Tasks, review the summary, then choose Open Task Board to inspect the claims checklist." },
  "task-board": { learn: "See project work flow across To Do, In Progress, Review, and Done.", example: "The seeded board shows one task in each meaningful stage.", try: "Open Task Board and move a low-risk sample task to the next column." },
  "project-board": { learn: "Organize notes, images, and links on a visual canvas, separate from assigned tasks.", example: "The canvas can support Northstar's creative planning; its seeded task statuses live on Task Board.", try: "Open Project Board to review the visual tools. Use Task Board when work needs an owner or due date." },
  documents: { learn: "Keep contracts, releases, COIs, deal memos, and completion state attached to the job.", example: "The guide points to fictional release and insurance materials with safe sample content.", try: "Open Documents and distinguish a draft from a completed record." },
  files: { learn: "Store project files by operational category with visibility and provenance.", example: "Sample brief, call-sheet notes, review checklist, and wrap notes are included.", try: "Open Files and download the creative brief example." },
  budget: { learn: "Build the working budget in integer-cents truth, then compare commitments and actuals.", example: "Northstar includes labor, equipment, location, post, insurance, contingency, and production fee lines.", try: "Open Budget and trace one crew rate from booking to budget line." },
  invoices: { learn: "Create and track client invoices from the project's approved commercial structure.", example: "The seeded invoice represents a 50% production deposit with net-15 terms.", try: "Open Invoices and verify amount, status, due date, and contact." },
  burn: { learn: "Compare approved budget, committed cost, actual cost, and forecast while there is still time to act.", example: "A small equipment overage is visible against the camera department plan.", try: "Open Burn and identify the category with the largest variance." },
  commitments: { learn: "Record money promised to crew and vendors before invoices arrive.", example: "Fictional crew bookings and a location commitment explain the current forecast.", try: "Open Commitments and confirm every meaningful promise has a source record." },
  actualization: { learn: "Close the gap between planned and real spend with documented entries.", example: "One approved hot cost demonstrates how on-set changes reach final actuals.", try: "Open Actuals and inspect the reason attached to the variance." },
  funding: { learn: "Track PO coverage, deposits, retention, and billing milestones.", example: "The client PO covers the job and the 50% deposit is marked received.", try: "Open Funding and verify the next milestone is triggered by the right event." },
  overage: { learn: "Surface out-of-scope cost before it becomes absorbed margin loss.", example: "An extra lens request is documented as a pending example overage.", try: "Open Overage and review scope, amount, client impact, and approval state." },
  "change-orders": { learn: "Turn approved scope change into a priced, auditable contract adjustment.", example: "The example change order adds a vertical cutdown and one review round.", try: "Open Change Orders and compare the new deliverable with original scope." },
  "rate-catalog": { learn: "Use workspace rates as reusable pricing memory while keeping project overrides explicit.", example: "Crew and equipment examples show how catalog rates become project assumptions.", try: "Open Rate Catalog and compare a standing rate with the locked project rate." },
  deliverables: { learn: "Track each produced asset through edit, review, approval, and delivery.", example: "The hero film is in review; social cutdowns are in edit with specs and due dates.", try: "Open Deliverables and identify the asset currently waiting on the client." },
  qc: { learn: "Run technical and content checks against each delivery version.", example: "The guide calls out caption, logo-safe, audio, legal-copy, and export checks.", try: "Open QC and verify the hero master against its delivery spec." },
  rights: { learn: "Attach talent, music, geography, term, and platform windows to delivered media.", example: "Northstar usage is limited to one year in North America across paid and owned digital.", try: "Open Rights & Windows and find the earliest expiration risk." },
  scope: { learn: "Keep the approved promise, exclusions, assumptions, risks, and next actions visible after handoff.", example: "Scope names the hero film, three cutdowns, still pulls, and two review rounds.", try: "Open Scope and find one exclusion that protects margin." },
  "pre-pro": { learn: "Use the pre-production cockpit to see what is ready, blocked, and awaiting judgment.", example: "Location, crew, schedule, and safety are ready while one client claim remains open.", try: "Open Pre-Production and resolve the highest-severity blocker first." },
  shoot: { learn: "Run the day from current call sheet, live schedule, DPR, issues, and hot costs.", example: "Day 1 shows planned versus completed setups and one resolved weather adjustment.", try: "Open Shoot Day and locate the current setup and next decision." },
  post: { learn: "Coordinate edit status, versions, review, QC, rights, and final delivery.", example: "The hero master is in client review while verticals remain in edit.", try: "Open Post Workspace and find the item preventing final delivery." },
  wrap: { learn: "Close payroll, vendors, client billing, archive, open issues, and learnings as one operating phase.", example: "Northstar contains a wrap packet, collection note, archive plan, and reusable learning.", try: "Open Wrap and identify the remaining closeout dependency." },
  permits: { learn: "Track permit authority, status, dates, documents, and conditions.", example: "The fictional interior location requires a simple property authorization record.", try: "Open Permits and verify its date and location match the call sheet." },
  holds: { learn: "Manage temporary resource holds before they silently expire or conflict.", example: "The hero location and gaffer have confirmed example holds.", try: "Open Holds and check the release deadline on anything not confirmed." },
  cois: { learn: "Track certificates of insurance by holder, coverage, project, and expiration.", example: "The location COI example names the fictional property holder and shoot window.", try: "Open COIs and confirm the certificate holder wording matches the agreement." },
  dprs: { learn: "Record what actually happened on set: times, setups, pages, meals, moves, weather, costs, and issues.", example: "Day 1 completed three of four setups and wrapped with a documented pickup.", try: "Open Daily Production Reports and compare planned versus completed setups." },
  "hot-costs": { learn: "Capture same-day cost movement before it disappears into wrap.", example: "An approved extra lens and a weather hold demonstrate categorized hot costs.", try: "Open Hot Costs and confirm the amount has an approval note." },
  "set-issues": { learn: "Log on-set issues with severity, timing, resolution, and approval impact.", example: "A brief weather delay is resolved; a product-label question remains open.", try: "Open Set Issues and determine which item should create an approval hold." },
  "wrap-packet": { learn: "Compile the project's final operational evidence into a reusable closeout packet.", example: "The packet indexes finance, delivery, rights, releases, and archive verification.", try: "Open Wrap Packet and check that every promised deliverable has evidence." },
  closeouts: { learn: "Finish crew, vendor, payroll, return, and paperwork obligations.", example: "The seeded checklist leaves one fictional vendor receipt outstanding.", try: "Open Closeouts and identify the owner and due date of the remaining item." },
  collections: { learn: "Track outstanding client money with amount, aging, owner, next follow-up, and notes.", example: "The deposit is received; the final balance is scheduled after delivery approval.", try: "Open Collections and verify the next follow-up is tied to a real milestone." },
  issues: { learn: "Keep unresolved wrap problems visible until they are closed or explicitly accepted.", example: "A missing expendables receipt is the remaining low-severity example issue.", try: "Open Wrap Issues and decide whether to resolve, assign, or accept it." },
  learning: { learn: "Capture what should change in the next bid, plan, or operating rule.", example: "The example notes that macro-product setup time was underweighted in the original plan.", try: "Open Learnings and turn one insight into a future estimating assumption." },
  archive: { learn: "Verify where masters, project files, and evidence live before the job disappears from active work.", example: "The archive record names a fictional primary drive and cloud mirror with a preserve set.", try: "Open Archive and confirm both primary and backup locations are verified." },
  portal: { learn: "Give the client a focused view of milestones, requests, approvals, and approved assets.", example: "The example portal stage is Client Review with a claims-approval task outstanding.", try: "Open Client Portal and evaluate what the client can see versus internal-only data." },
} satisfies Record<string, ExampleGuideContent>;

export const EXAMPLE_GUIDE_DESTINATIONS = PROJECT_NAV_DESTINATIONS.filter(
  (destination) =>
    destination.key !== "guided-tour" && destination.status !== "phase-2-stub",
).map((destination) => ({
  ...destination,
  ...EXAMPLE_GUIDE_CONTENT[destination.key as keyof typeof EXAMPLE_GUIDE_CONTENT],
})) as ExampleGuideItem[];

export const EXAMPLE_GUIDE_GROUPS = PROJECT_NAV_GROUPS.map((group) => ({
  group,
  items: EXAMPLE_GUIDE_DESTINATIONS.filter((item) => item.group === group),
})).filter((section) => section.items.length > 0) as Array<{
  group: ProjectNavGroup;
  items: ExampleGuideItem[];
}>;

export const EXAMPLE_GUIDE_GROUP_INTROS: Record<ProjectNavGroup, string> = {
  Project: "Start with project identity, ownership, and the Production Book.",
  Creative: "Move from intent to treatment, script, references, and executable coverage.",
  "Crew & Cast": "Book the people, terms, rates, usage, and travel needed to make the work.",
  Logistics: "Coordinate place, gear, schedule, call sheets, and safety.",
  Work: "Turn decisions into accountable tasks, documents, and files.",
  "Budget & Money": "Protect margin by connecting budget, commitments, change, actuals, funding, and invoices.",
  "Deliverables & Post": "Take every promised asset through review, QC, rights, and delivery.",
  Stages: "See the right operating view for scope, pre-pro, shoot, post, and wrap.",
  "Pre-Pro Detail": "Clear permits, holds, insurance, and packet dependencies before call.",
  "Shoot Detail": "Capture what happened today while it can still change the outcome.",
  "Wrap Detail": "Close obligations, collect money, preserve evidence, and compound learning.",
  "Client Portal": "Expose a deliberate client-facing view without leaking internal operations.",
};
