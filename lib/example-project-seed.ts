/**
 * Seed one fictional, fully populated walkthrough project into ONE tenant.
 *
 * This is deliberately separate from prisma/seed.ts: ordinary database setup
 * must never add demo records to every workspace. It is called from exactly
 * two places, scripts/seed-example-project.ts (the owner's CLI / repair
 * command) and lib/signup/service.ts, once, right after a self-serve workspace
 * is created.
 *
 * PER-TENANT IDS, AND WHY THE NAMESPACE EXISTS
 * Every row below used to carry a literal `pe-example-*` primary key, and
 * `Project.id` is a GLOBAL primary key. That meant the whole fixture, project,
 * client, crew, call sheet, budget, invoice, wrap packet, could exist for
 * exactly one tenant in the entire database, whoever was seeded first. Every
 * other workspace hit a unique-constraint collision on the first insert, so in
 * practice no self-serve customer ever got a worked example at all; the
 * onboarding hub simply dropped the step.
 *
 * `exampleId()` fixes that by namespacing every key on the tenant, while
 * keeping the ids DETERMINISTIC so the seeder stays idempotent and re-runnable.
 * The one exception is the tenant that already owns the original un-namespaced
 * rows (the owner's demo workspace): it keeps them, because renaming its
 * primary keys would orphan a live workspace's project rather than fix it.
 * That check is a tenant-SCOPED read, so it answers "do I already hold the
 * legacy fixture?" without ever reading across tenants.
 *
 * All ids keep the `pe-example-` prefix, which is what lib/example-project.ts
 * classifies on, so a per-tenant copy is excluded from money aggregates and
 * resolves in the guided-tour route exactly like the original did.
 *
 * CORRECTING COPY HERE DOES NOT REACH A WORKSPACE THAT ALREADY EXISTS
 * The upserts below re-assert structure on update (status, amounts, dates) and
 * leave the customer-facing strings in `create`, so a corrected string only
 * lands in a workspace seeded after the change. `npm run seed:example-project`
 * does not repair the rest either: Project.name is the one string carried into
 * an update branch, and tests/platform/example-project-reseed-renames.test.ts
 * is what keeps it there.
 *
 * So a copy fix is two changes, not one. Change the string here, and add a
 * backfill migration for the workspaces already holding the old one. The em
 * dash removal of #401 shipped without the second half, and ten strings stayed
 * on screen in every existing workspace until migration
 * 20260904000000_example_copy_em_dash_backfill went back for them.
 */
import { Prisma } from "@prisma/client";

import { seedExampleCalendarHolds } from "./example-calendar-seed";
import { seedExampleJobs } from "./example-job-seed";
import {
  EXAMPLE_CLIENT_LOGOS,
  EXAMPLE_PROJECT_ID,
  EXAMPLE_PROJECT_KEY,
  EXAMPLE_PROJECT_PO_NUMBER,
  EXAMPLE_PROJECT_TITLE,
  exampleRecordId,
} from "./example-project";
import { prisma } from "./prisma";
import { REVIEW_LINK_CONTENT_TYPE } from "./review-space";
import { withTenant } from "./tenant-context";

const d = (value: string) => new Date(value);

/**
 * Resolve this tenant's id namespace.
 *
 * A SCOPED read: inside `withTenant` the extension filters on the active
 * tenant, so a hit means THIS workspace owns the original fixture and must
 * keep its keys. A miss means the row belongs to nobody or to somebody else,
 * and either way this tenant gets its own namespace.
 */
async function resolveNamespace(tenantId: string): Promise<string> {
  const legacy = await prisma.project.findFirst({
    where: { id: EXAMPLE_PROJECT_ID },
    select: { id: true },
  });
  return legacy ? "" : tenantId;
}

/**
 * The example template's field schema, in the shape every reader expects.
 *
 * `DocumentTemplate.fieldSchema` is an untyped Json column, so nothing stopped
 * this row from being written as a flat `{ fields: [...] }` with `key` instead
 * of `name`. Six readers index straight into `.sections` (the document page,
 * the template library, the form renderer, the creator, and the signer-field
 * helpers), and every one of them threw on the missing array, so the seeded
 * example document and the whole template list failed to render for a brand
 * new workspace. Keep this matching the `section()` output in
 * lib/document-templates.ts.
 */
const EXAMPLE_LOCATION_RELEASE_SCHEMA = {
  sections: [
    {
      title: "Release",
      fields: [
        { name: "locationName", label: "Location", type: "text", required: true, prefilledByAdmin: false },
        { name: "shootDates", label: "Shoot dates", type: "text", required: true, prefilledByAdmin: false },
      ],
    },
  ],
};

/**
 * What the Northstar archive drive holds, in the categories lib/wrap-packet.ts
 * counts (WRAP_PRESERVE_SET_CATEGORIES). Free-text labels are dropped by the
 * Archive page and the wrap packet, which then read as nothing archived. The
 * job is still in wrap, so the rights paperwork, deliverables matrix and
 * delivery log are not on the drive yet, and the packet lists them as missing.
 */
const EXAMPLE_ARCHIVE_PRESERVE_SET = ["budget", "cos", "schedule", "dprs", "masters", "archive_note"];

/**
 * Who to call, in the `{ name, role, phone }` shape the Safety tab reads.
 */
const EXAMPLE_EMERGENCY_CONTACTS = [
  { name: "Morgan Ellis", role: "Producer", phone: "+1 214 555 0100" },
  { name: "Jordan Lee", role: "Gaffer / set electrical lead", phone: "+1 214 555 0107" },
  { name: "Casey Park", role: "Location contact, North Loop Workshop", phone: "+1 214 555 0131" },
  { name: "Example Regional Medical Center", role: "Nearest emergency room (8 minutes)", phone: "+1 214 555 0199" },
];

/**
 * Seed (or re-seed) the guided example for one tenant, by tenant id.
 *
 * Enters the tenant scope itself, so every write below is stamped by the
 * scoping extension rather than by the literal `tenantId` in each payload.
 * Returns the example project's id, the value lib/onboarding.ts links to.
 */
export async function seedExampleProjectForTenant(tenantId: string): Promise<string> {
  return withTenant({ tenantId, writable: true }, async () => {
    const namespace = await resolveNamespace(tenantId);
    return seedInScope(tenantId, (key: string) => exampleRecordId(namespace, key));
  });
}

/**
 * Seed (or refresh) only the Calendar's example holds, for one tenant.
 *
 * The Northstar walkthrough is a COMPLETED job dated Aug 2026, so it never
 * populates the Calendar's current or next week. This is the separate,
 * date-relative fixture that does (lib/example-calendar-seed.ts). Works on a
 * tenant that never ran the full walkthrough at all (`resolveNamespace`
 * only needs the tenant scope, not an existing Northstar project), which is
 * how scripts/seed-example-project.ts's `--calendar-only` flag can refresh
 * just the Calendar on a workspace such as the production demo tenant.
 */
export async function seedExampleCalendarHoldsForTenant(
  tenantId: string,
  now: Date = new Date(),
): Promise<void> {
  return withTenant({ tenantId, writable: true }, async () => {
    const namespace = await resolveNamespace(tenantId);
    await seedExampleCalendarHolds(tenantId, (key: string) => exampleRecordId(namespace, key), now);
  });
}

async function seedInScope(
  tenantId: string,
  exampleId: (key: string) => string,
): Promise<string> {
  const membership = await prisma.membership.findFirst({
    where: { status: "ACTIVE" },
    orderBy: { createdAt: "asc" },
  });
  if (!membership) throw new Error(`Tenant has no active member: ${tenantId}`);

  const client = await prisma.client.upsert({
    where: { tenantId_name: { tenantId, name: "Northstar Home Energy (Example)" } },
    create: {
      id: exampleId("client-northstar"),
      tenantId,
      name: "Northstar Home Energy (Example)",
      notes: "Fictional client created only for the guided Projects walkthrough.",
    },
    update: { notes: "Fictional client created only for the guided Projects walkthrough." },
  });

  const clientPerson = await prisma.person.upsert({
    where: { id: exampleId("person-client") },
    create: {
      id: exampleId("person-client"),
      tenantId,
      displayName: "Maya Chen",
      primaryEmail: "maya.chen@example.invalid",
      phoneMobile: "+1 214 555 0142",
      city: "Dallas",
      state: "TX",
      pocketHook: "Fictional client contact for training only",
    },
    update: { tenantId, displayName: "Maya Chen" },
  });

  const contact = await prisma.contact.upsert({
    where: { id: exampleId("contact-client") },
    create: {
      id: exampleId("contact-client"),
      tenantId,
      personId: clientPerson.id,
      clientId: client.id,
      name: "Maya Chen",
      company: client.name,
      role: "Brand Director",
      email: "maya.chen@example.invalid",
      phone: "+1 214 555 0142",
      nextAction: "Approve final product claims before script lock",
      notes: "Fictional contact. Prefers one consolidated review response per round.",
    },
    update: { tenantId, personId: clientPerson.id, clientId: client.id },
  });

  const crewSeeds = [
    { id: "dp", name: "Avery Brooks", email: "avery.brooks@example.invalid", role: "Director of Photography", day: 220_000, kit: 85_000 },
    { id: "gaffer", name: "Jordan Lee", email: "jordan.lee@example.invalid", role: "Gaffer", day: 95_000, kit: 35_000 },
    { id: "sound", name: "Riley Morgan", email: "riley.morgan@example.invalid", role: "Production Sound Mixer", day: 110_000, kit: 65_000 },
  ] as const;

  const crewMembers: Array<{ id: string; name: string; role: string; day: number; kit: number }> = [];
  for (const seed of crewSeeds) {
    const person = await prisma.person.upsert({
      where: { id: exampleId(`person-${seed.id}`) },
      create: {
        id: exampleId(`person-${seed.id}`),
        tenantId,
        displayName: seed.name,
        primaryEmail: seed.email,
        city: "Dallas",
        state: "TX",
        dayRateCents: seed.day,
        kitFeeCents: seed.kit,
        gearNotes: "Fictional training profile. Rates and equipment are examples only.",
      },
      update: { tenantId, displayName: seed.name, dayRateCents: seed.day, kitFeeCents: seed.kit },
    });
    const member = await prisma.crewMember.upsert({
      where: { id: exampleId(`crew-${seed.id}`) },
      create: {
        id: exampleId(`crew-${seed.id}`),
        tenantId,
        personId: person.id,
        name: seed.name,
        email: seed.email,
        role: seed.role,
        dayRateCents: seed.day,
        kitFeeCents: seed.kit,
        city: "Dallas",
        state: "TX",
        w9OnFile: true,
        taxClassification: "INDIVIDUAL",
        ndaOnFile: true,
        notes: "Fictional crew record for the guided example.",
      },
      update: { tenantId, personId: person.id, role: seed.role, dayRateCents: seed.day, kitFeeCents: seed.kit, taxClassification: "INDIVIDUAL" },
    });
    crewMembers.push({ id: member.id, name: seed.name, role: seed.role, day: seed.day, kit: seed.kit });
  }

  const castPerson = await prisma.person.upsert({
    where: { id: exampleId("person-host") },
    create: {
      id: exampleId("person-host"),
      tenantId,
      displayName: "Sofia Reyes",
      primaryEmail: "sofia.reyes@example.invalid",
      city: "Austin",
      state: "TX",
    },
    update: { tenantId, displayName: "Sofia Reyes" },
  });
  const castMember = await prisma.castMember.upsert({
    where: { id: exampleId("cast-host") },
    create: {
      id: exampleId("cast-host"),
      tenantId,
      personId: castPerson.id,
      name: "Sofia Reyes",
      email: "sofia.reyes@example.invalid",
      city: "Austin",
      state: "TX",
      unionStatus: "NON_UNION",
      dietaryRestrictions: "Vegetarian",
      notes: "Fictional on-camera host for training only.",
    },
    update: { tenantId, personId: castPerson.id },
  });

  const project = await prisma.project.upsert({
    where: { id: exampleId(EXAMPLE_PROJECT_KEY) },
    create: {
      id: exampleId(EXAMPLE_PROJECT_KEY),
      tenantId,
      clientId: client.id,
      contactId: contact.id,
      name: EXAMPLE_PROJECT_TITLE,
      // The one writer of this column. It is what keeps this project's
      // $162,000 base and $81,000 paid invoice out of the tenant's money
      // aggregates (lib/example-project.ts).
      isExample: true,
      clientName: client.name,
      // Shot Aug 18 and 19, first invoice paid, closeout under way: a job in
      // wrap, which is what puts an example on the Wrap landing. Harbor &
      // Pine (pre-production) and Ridgeline (shooting) cover the other phases.
      status: "wrap",
      phase: "wrap",
      projectType: "commercial",
      agency: "Field Notes Creative (Example)",
      description: "Fictional two-day commercial launch film used to teach every tool in Production Engine Projects.",
      notes: "TRAINING PROJECT: all people, companies, rates, documents, and events are fictional.",
      deliverableNotes: "60s hero film, three 15s vertical cutdowns, six still pulls, captioned and clean masters.",
      shootLocation: "Dallas, TX",
      startDate: d("2026-08-18T12:00:00.000Z"),
      endDate: d("2026-08-19T23:00:00.000Z"),
      budgetLowCents: 14_200_000,
      budgetHighCents: 16_800_000,
      director: "Taylor Grant (Example)",
      producer: "Morgan Ellis (Example)",
      poNumber: EXAMPLE_PROJECT_PO_NUMBER,
      clientLogoUrl: EXAMPLE_CLIENT_LOGOS.northstar,
      color: "#6DC3D6",
    },
    update: {
      tenantId,
      clientId: client.id,
      contactId: contact.id,
      name: EXAMPLE_PROJECT_TITLE,
      // Re-asserted on every reseed: a tenant seeded before migration
      // 20260820000000 gets the flag the first time this runs again.
      isExample: true,
      clientName: client.name,
      status: "wrap",
      phase: "wrap",
      deletedAt: null,
      poNumber: EXAMPLE_PROJECT_PO_NUMBER,
      clientLogoUrl: EXAMPLE_CLIENT_LOGOS.northstar,
    },
  });

  await prisma.projectMember.upsert({
    where: { id: exampleId("project-member") },
    create: {
      id: exampleId("project-member"),
      tenantId,
      projectId: project.id,
      userId: membership.clerkUserId,
      addedById: membership.clerkUserId,
    },
    update: { userId: membership.clerkUserId, addedById: membership.clerkUserId },
  });

  for (const crew of crewMembers) {
    await prisma.projectCrew.upsert({
      where: { id: exampleId(`project-crew-${crew.id}`) },
      create: {
        id: exampleId(`project-crew-${crew.id}`),
        tenantId,
        projectId: project.id,
        crewMemberId: crew.id,
        name: crew.name,
        role: crew.role,
        dayRateCents: crew.day,
        kitFeeCents: crew.kit,
        bookingStatus: "booked",
        notes: "Rate locked for two shoot days. Fictional example only.",
      },
      update: { bookingStatus: "booked", dayRateCents: crew.day, kitFeeCents: crew.kit },
    });
  }

  const projectCast = await prisma.projectCast.upsert({
    where: { id: exampleId("project-cast-host") },
    create: {
      id: exampleId("project-cast-host"),
      tenantId,
      projectId: project.id,
      castMemberId: castMember.id,
      bookingStatus: "CONFIRMED",
      characterName: "Homeowner / Host",
      roleType: "HOST_PRESENTER",
      paymentStructure: "FLAT_FEE",
      totalFeeCents: 350_000,
      w9Status: "RECEIVED",
      contentApprovalRequired: true,
      usageTerritory: "North America",
      usageDuration: "12 months from first use",
      usageDurationStart: "FIRST_POST_DATE",
      organicSocialAllowed: true,
      paidSocialAllowed: true,
      brandWebsiteAllowed: true,
      releaseFormStatus: "SIGNED",
      travelRequired: true,
      notes: "Fictional talent engagement with example usage terms.",
    },
    update: { bookingStatus: "CONFIRMED", releaseFormStatus: "SIGNED" },
  });

  const location = await prisma.location.upsert({
    where: { id: exampleId("location-workshop") },
    create: {
      id: exampleId("location-workshop"),
      tenantId,
      name: "North Loop Workshop (Example)",
      address: "1200 Example Avenue",
      city: "Dallas",
      state: "TX",
      zip: "75207",
      region: "DFW",
      description: "Fictional daylight workshop with loading access, practical power, and east-facing hero windows.",
      contactName: "Casey Park",
      contactEmail: "casey.park@example.invalid",
      amenities: ["loading door", "green room", "three-phase power", "parking"],
      dayRateCents: 250_000,
      status: "CONFIRMED",
      notes: "Training location only. Do not contact or travel to this address.",
    },
    update: { tenantId, status: "CONFIRMED" },
  });
  await prisma.projectLocation.upsert({
    where: { id: exampleId("project-location") },
    create: {
      id: exampleId("project-location"),
      tenantId,
      projectId: project.id,
      locationId: location.id,
      role: "Hero workshop / product demonstrations",
      status: "CONFIRMED",
      shootStartAt: d("2026-08-18T12:00:00.000Z"),
      shootEndAt: d("2026-08-19T23:00:00.000Z"),
      notes: "Preserve east windows until 10:30. Keep loading fire lane clear.",
    },
    update: { status: "CONFIRMED" },
  });

  const equipmentSeeds = [
    ["camera", "Cinema Camera Package", "Camera", 2, 165_000, "A/B bodies with media and power"],
    ["lenses", "32/50/85mm Prime Set", "Lenses", 1, 95_000, "Visual spine for human-scale coverage"],
    ["macro", "100mm Macro Lens", "Lenses", 1, 35_000, "Required for product terminal and indicator shots"],
    ["lighting", "LED Lighting + Grip Package", "Lighting", 1, 145_000, "Motivated daylight control and negative fill"],
  ] as const;
  for (const [key, name, category, quantity, dailyRateCents, notes] of equipmentSeeds) {
    await prisma.projectEquipment.upsert({
      where: { id: exampleId(`equipment-${key}`) },
      create: { id: exampleId(`equipment-${key}`), tenantId, projectId: project.id, name, category, quantity, dailyRateCents, notes },
      update: { quantity, dailyRateCents, notes },
    });
  }

  const day = await prisma.scheduleDay.upsert({
    where: { id: exampleId("schedule-day-1") },
    create: {
      id: exampleId("schedule-day-1"),
      tenantId,
      projectId: project.id,
      date: d("2026-08-18T12:00:00.000Z"),
      startTime: "07:00",
      wrapTime: "18:30",
      locationId: location.id,
      locationName: location.name,
      locationAddress: "1200 Example Avenue, Dallas, TX 75207",
      label: "Day 1: Workshop + Product",
      holdStatus: "confirmed",
      notes: "Morning light is critical for the opening hero setup.",
    },
    update: { holdStatus: "confirmed", locationId: location.id },
  });
  for (const crew of crewMembers) {
    await prisma.scheduleCrewAssignment.upsert({
      where: { id: exampleId(`assignment-${crew.id}`) },
      create: { id: exampleId(`assignment-${crew.id}`), tenantId, scheduleDayId: day.id, crewMemberId: crew.id, name: crew.name, role: crew.role, callTime: "07:00", rateCents: crew.day },
      update: { callTime: "07:00", rateCents: crew.day },
    });
  }
  await prisma.scheduleEquipmentAssignment.upsert({
    where: { id: exampleId("schedule-equipment") },
    create: { id: exampleId("schedule-equipment"), tenantId, scheduleDayId: day.id, itemName: "Camera + lighting package", category: "Production", quantity: 1, dailyRateCents: 440_000, notes: "Load-in at 06:30 through stage door." },
    update: { dailyRateCents: 440_000 },
  });

  const callSheet = await prisma.callSheet.upsert({
    where: { id: exampleId("call-sheet-day-1") },
    create: {
      id: exampleId("call-sheet-day-1"),
      tenantId,
      projectId: project.id,
      scheduleDayId: day.id,
      shootDate: d("2026-08-18T12:00:00.000Z"),
      callTime: "7:00 AM",
      wrapTime: "6:30 PM",
      locationId: location.id,
      locationName: location.name,
      locationAddress: "1200 Example Avenue, Dallas, TX 75207",
      parkingNotes: "Crew parking in west lot. Keep the marked fire lane clear.",
      weatherSummary: "Partly cloudy",
      weatherTemp: "91°F",
      sunrise: "6:52 AM",
      sunset: "8:08 PM",
      lunchTime: "1:00 PM",
      hospitalName: "Example Regional Medical Center",
      hospitalAddress: "500 Training Way, Dallas, TX",
      hospitalPhone: "+1 214 555 0199",
      hospitalDistance: "8 minutes",
      status: "confirmed",
      generalNotes: "All records and contact details on this call sheet are fictional training data.",
      specialInstructions: "Client claims representative must approve any spoken product claim.",
      equipmentCamera: "Two cinema bodies, 32/50/85mm primes, 100mm macro",
      equipmentLighting: "LED package, 12x negative, practical dimmer kit",
      equipmentGrip: "Dana dolly, doorway dolly, overhead frame",
      equipmentNotes: "Verify demo unit is de-energized before macro coverage.",
    },
    update: { status: "confirmed", scheduleDayId: day.id, locationId: location.id },
  });
  for (const [index, crew] of crewMembers.entries()) {
    await prisma.crewCall.upsert({
      where: { id: exampleId(`crew-call-${crew.id}`) },
      create: { id: exampleId(`crew-call-${crew.id}`), tenantId, callSheetId: callSheet.id, crewMemberId: crew.id, name: crew.name, role: crew.role, callTime: "7:00 AM", notes: index === 0 ? "Camera prep complete by 7:30." : null },
      update: { callTime: "7:00 AM" },
    });
  }
  await prisma.callSheetKeyContact.upsert({
    where: { id: exampleId("call-sheet-contact") },
    create: { id: exampleId("call-sheet-contact"), tenantId, callSheetId: callSheet.id, role: "Producer", name: "Morgan Ellis", phone: "+1 214 555 0100", email: "morgan.ellis@example.invalid" },
    update: { name: "Morgan Ellis" },
  });
  await prisma.callSheetCastCall.upsert({
    where: { id: exampleId("cast-call") },
    create: { id: exampleId("cast-call"), tenantId, callSheetId: callSheet.id, castMemberId: castMember.id, characterName: "Host", actorName: castMember.name, pickupTime: "7:15 AM", hmuCall: "7:45 AM", onSetCall: "8:45 AM", scenes: "1, 3, 5", notes: "Vegetarian lunch." },
    update: { onSetCall: "8:45 AM" },
  });
  await prisma.callSheetMeal.upsert({
    where: { id: exampleId("call-sheet-lunch") },
    create: { id: exampleId("call-sheet-lunch"), tenantId, callSheetId: callSheet.id, meal: "Lunch", time: "1:00 PM", vendor: "Fictional Kitchen", notes: "Vegetarian option labeled separately." },
    update: { time: "1:00 PM" },
  });
  await prisma.callSheetVehicle.upsert({
    where: { id: exampleId("call-sheet-vehicle") },
    create: { id: exampleId("call-sheet-vehicle"), tenantId, callSheetId: callSheet.id, vehicle: "Passenger SUV · Talent", assignment: "Austin arrival pickup and hotel return", driver: "Alex Kim (Example)" },
    update: { driver: "Alex Kim (Example)" },
  });
  await prisma.callSheetNote.upsert({
    where: { id: exampleId("call-sheet-note") },
    create: { id: exampleId("call-sheet-note"), tenantId, callSheetId: callSheet.id, body: "Confirm de-energized demo unit with product engineer before macro setup.", checked: false },
    update: { checked: false },
  });

  const shotList = await prisma.shotList.upsert({
    where: { id: exampleId("shot-list") },
    create: {
      id: exampleId("shot-list"),
      tenantId,
      projectId: project.id,
      scheduleDayId: day.id,
      locationId: location.id,
      title: "Day 1: Workshop Coverage",
      sceneNumber: "1–5",
      description: "Human-scale opener, tactile product demonstrations, interview, and final hero tableau.",
      workflowStatus: "PLANNING",
      workflowUpdatedAt: d("2026-07-11T16:00:00.000Z"),
    },
    update: { workflowStatus: "PLANNING", scheduleDayId: day.id, locationId: location.id },
  });
  const shots = [
    { id: "01", number: "1A", size: "WS", movement: "Push In", lens: "32mm", description: "Dawn workshop opener as practicals come alive.", completed: false, notes: "Shoot first for east-window light." },
    { id: "02", number: "3B", size: "ECU", movement: "Static", lens: "100mm macro", description: "Hands seat the product terminal and indicator confirms connection.", completed: false, notes: "Blocked until product engineer verifies safe demo state." },
    { id: "03", number: "5A", size: "MFS", movement: "Tracking", lens: "50mm", description: "Host crosses from workshop action into final product hero tableau.", completed: false, notes: "Maintain negative fill on camera-left side." },
  ];
  for (const [index, shot] of shots.entries()) {
    await prisma.shot.upsert({
      where: { id: exampleId(`shot-${shot.id}`) },
      create: { id: exampleId(`shot-${shot.id}`), tenantId, shotListId: shotList.id, locationId: location.id, shotNumber: shot.number, size: shot.size, movement: shot.movement, angle: "Eye Level", lens: shot.lens, frameRate: "23.976fps", equipment: "Cinema camera package", lighting: "Motivated window light + negative fill", description: shot.description, notes: shot.notes, completed: shot.completed, sortOrder: index, estimatedDuration: 35, blockingNotes: shot.id === "02" ? "Requires client product engineer and de-energized unit." : null, cameraPlacement: "South wall looking northeast", lightingPlotNotes: "Preserve east-window direction." },
      update: { description: shot.description, notes: shot.notes, completed: shot.completed },
    });
  }
  await prisma.shotCastAssignment.upsert({
    where: { tenantId_shotId_projectCastId: { tenantId, shotId: exampleId("shot-03"), projectCastId: projectCast.id } },
    create: { id: exampleId("shot-cast"), tenantId, shotId: exampleId("shot-03"), projectCastId: projectCast.id, notes: "Host crosses on final line." },
    update: { notes: "Host crosses on final line." },
  });

  const shootSchedule = await prisma.shootDaySchedule.upsert({
    where: { id: exampleId("shoot-schedule") },
    create: { id: exampleId("shoot-schedule"), tenantId, projectId: project.id, scheduleDayId: day.id, callSheetId: callSheet.id, title: "Day 1 live schedule", status: "PUBLISHED", notes: "Training schedule with representative production blocks." },
    update: { status: "PUBLISHED", callSheetId: callSheet.id },
  });
  const blocks = [
    ["call", "CREW_CALL", "07:00", "07:30", "Crew call + breakfast", null],
    ["safety", "SAFETY_MEETING", "07:30", "07:45", "Safety and product-demo briefing", null],
    ["hero", "SHOT", "08:00", "09:15", "Dawn workshop opener", exampleId("shot-01")],
    ["macro", "SHOT", "09:30", "10:30", "Macro product demonstration", exampleId("shot-02")],
    ["lunch", "MEAL_BREAK", "13:00", "14:00", "Lunch", null],
    ["wrap", "WRAP_LOAD_OUT", "17:45", "18:30", "Media verify + load-out", null],
  ] as const;
  for (const [index, [key, blockType, startTime, endTime, title, shotId]] of blocks.entries()) {
    await prisma.scheduleBlock.upsert({
      where: { id: exampleId(`block-${key}`) },
      create: { id: exampleId(`block-${key}`), tenantId, shootDayScheduleId: shootSchedule.id, blockType, startTime, endTime, title, sortOrder: index, shotId, locationId: location.id },
      update: { startTime, endTime, title, sortOrder: index },
    });
  }

  const board = await prisma.taskBoard.upsert({
    where: { id: exampleId("task-board") },
    create: { id: exampleId("task-board"), tenantId, projectId: project.id, columns: ["To Do", "In Progress", "Review", "Done"] },
    update: { columns: ["To Do", "In Progress", "Review", "Done"] },
  });
  const tasks = [
    { key: "claims", title: "Lock approved product claims", status: "In Progress", priority: "critical", department: "Client", due: "2026-08-05T17:00:00.000Z", critical: true },
    { key: "wardrobe", title: "Approve host wardrobe palette", status: "Review", priority: "high", department: "Creative", due: "2026-08-08T17:00:00.000Z", critical: false },
    { key: "media", title: "Prepare checksum media handoff", status: "To Do", priority: "medium", department: "Camera", due: "2026-08-17T17:00:00.000Z", critical: false },
    { key: "parking", title: "Send parking map to crew", status: "Done", priority: "low", department: "Production", due: "2026-08-15T17:00:00.000Z", critical: false },
  ] as const;
  for (const [index, task] of tasks.entries()) {
    const row = await prisma.task.upsert({
      where: { id: exampleId(`task-${task.key}`) },
      create: { id: exampleId(`task-${task.key}`), tenantId, boardId: board.id, title: task.title, description: "Fictional guided-example task.", status: task.status, position: index, priority: task.priority, department: task.department, dueDate: d(task.due), isCritical: task.critical },
      update: { status: task.status, priority: task.priority, dueDate: d(task.due), isCritical: task.critical },
    });
    if (task.key === "claims") {
      await prisma.taskChecklistItem.upsert({
        where: { id: exampleId("task-check-claims") },
        create: { id: exampleId("task-check-claims"), tenantId, taskId: row.id, text: "Confirm legal and brand approval are in the same claims sheet", completed: false },
        update: { completed: false },
      });
    }
  }

  const safety = await prisma.safetyPlan.upsert({
    where: { id: exampleId("safety-plan") },
    create: { id: exampleId("safety-plan"), tenantId, projectId: project.id, hospitalName: "Example Regional Medical Center", hospitalAddress: "500 Training Way, Dallas, TX", hospitalPhone: "+1 214 555 0199", hospitalDistance: "8 minutes", evacuationPlan: "Exit through the west loading door and assemble in the marked crew parking zone.", emergencyContacts: EXAMPLE_EMERGENCY_CONTACTS, insuranceNotes: "Fictional general-liability and rented-equipment coverage example.", briefingDocument: "Review energized-equipment and haze controls at the 7:30 safety meeting.", notes: "Training data only." },
    // emergencyContacts is re-asserted because the first shape written here,
    // { label, name, phone }, is not the { name, role, phone } the Safety tab
    // reads, so every contact rendered with no role.
    update: { hospitalDistance: "8 minutes", emergencyContacts: EXAMPLE_EMERGENCY_CONTACTS },
  });
  await prisma.safetyRisk.upsert({
    where: { id: exampleId("safety-risk-product") },
    create: { id: exampleId("safety-risk-product"), tenantId, safetyPlanId: safety.id, sequence: "Product macro demonstration", description: "Hands work near a technical demo unit.", severity: "HIGH", mitigation: "Product engineer verifies a de-energized training state before camera and talent approach.", status: "MITIGATED" },
    update: { status: "MITIGATED" },
  });
  await prisma.safetyRisk.upsert({
    where: { id: exampleId("safety-risk-haze") },
    create: { id: exampleId("safety-risk-haze"), tenantId, safetyPlanId: safety.id, sequence: "Atmosphere look", description: "Controlled haze may affect alarms or breathing comfort.", severity: "MEDIUM", mitigation: "Use water-based haze, notify location, isolate detectors only with location approval, and ventilate between takes.", status: "IDENTIFIED", sortOrder: 1 },
    update: { status: "IDENTIFIED" },
  });

  const treatment = await prisma.treatment.upsert({
    where: { id: exampleId("treatment") },
    create: { id: exampleId("treatment"), tenantId, projectId: project.id, version: 1, title: "Northstar: Human Energy", status: "SUBMITTED", content: "A restrained, human-scale launch story built from tactile action and credible performance.", createdBy: "example-seed", clientName: client.name, partnershipCredit: "Field Notes Creative × Example Production Company", directorName: "Taylor Grant", directorRole: "Director", tagline: "Energy confidence, made human." },
    update: { status: "SUBMITTED", tagline: "Energy confidence, made human." },
  });
  // The deck's other five layouts are written by lib/example-jobs/northstar.ts
  // at sortOrder 2 to 6, which is why the closing slide sits at 7. Content is
  // re-asserted on update: these three first shipped with `content: {}`, so the
  // treatment page rendered three titled but empty slides.
  const treatmentSlides = [
    ["cover", "COVER", 0, "Energy confidence, made human", "A tactile launch film grounded in real people and practical action.", {
      titleTop: "Northstar",
      titleAccent: "Human Energy",
      titleBottom: "Launch film, 60 seconds",
      primaryTagline: "Energy confidence, made human.",
      secondaryTagline: "Directed by Taylor Grant (Example) for Field Notes Creative (Example)",
    }],
    ["vision", "THREE_COLUMN", 1, "Visual language", "Natural contrast · deliberate movement · credible product detail", {
      columns: [
        { title: "Natural contrast", text: "East-window daylight does the work. Negative fill shapes faces; practicals stay warm and visible." },
        { title: "Deliberate movement", text: "Short pushes and tracking moves that follow a hand or a decision. Nothing orbits for its own sake." },
        { title: "Credible detail", text: "Macro on the real connection and indicator. The product is shown doing its job, never floating." },
      ],
    }],
    ["closing", "CLOSING", 7, "The promise", "Make complex technology feel controlled, clear, and human.", {
      closingHeading: "Controlled, clear,",
      closingHeadingLine2: "and human.",
    }],
  ] as const;
  for (const [slotKey, layoutType, sortOrder, heading, body, content] of treatmentSlides) {
    await prisma.treatmentSlide.upsert({
      where: { id: exampleId(`treatment-${slotKey}`) },
      create: { id: exampleId(`treatment-${slotKey}`), tenantId, treatmentId: treatment.id, slotKey, layoutType, sortOrder, kicker: "Northstar launch film", heading, body, content },
      update: { heading, body, sortOrder, content },
    });
  }
  await prisma.script.upsert({
    where: { id: exampleId("script") },
    create: { id: exampleId("script"), tenantId, projectId: project.id, version: 1, title: "Northstar Launch Film, 60 seconds", status: "CLIENT_REVIEW", content: "OPEN ON: Dawn light moves across a working shop.\n\nVO: Energy should feel dependable before you ever have to think about it.\n\nHands complete a careful product connection. The indicator resolves.\n\nHOST: Northstar makes the system understandable, from installation to everyday use.\n\nEND FRAME: Confidence at home starts with clarity.", revisionNotes: "Client must approve the final performance claim before lock.", pageCount: 2, runtimeSeconds: 60, speakingRoleCount: 2, locationCount: 1, voNeeded: true, source: "guided-example", createdBy: "example-seed" },
    update: { status: "CLIENT_REVIEW", revisionNotes: "Client must approve the final performance claim before lock." },
  });
  await prisma.referenceItem.upsert({
    where: { id: exampleId("reference-light") },
    create: { id: exampleId("reference-light"), tenantId, projectId: project.id, title: "Motivated workshop daylight", category: "MOOD", description: "Use east-window direction, controlled negative fill, and practical warmth. Reference purpose: lighting continuity, not imitation.", sourceAttribution: "Fictional internal training reference", fileUrl: "/example-project/northstar-creative-brief.md", fileType: "text/markdown" },
    update: { fileUrl: "/example-project/northstar-creative-brief.md" },
  });
  const cinemaPlan = await prisma.cinematographyPlan.upsert({
    where: { id: exampleId("cinema-plan") },
    create: { id: exampleId("cinema-plan"), tenantId, projectId: project.id, title: "Northstar visual execution plan", status: "ACTIVE" },
    update: { status: "ACTIVE" },
  });
  const cinemaVersion = await prisma.cinematographyPlanVersion.upsert({
    where: { id: exampleId("cinema-plan-v1") },
    create: {
      id: exampleId("cinema-plan-v1"),
      tenantId,
      planId: cinemaPlan.id,
      version: 1,
      content: {
        title: "Northstar visual execution plan v1",
        look: "Natural contrast, practical warmth, credible product detail, and workshop texture without making the technology feel cold.",
        cameraAndLensing: "Use 32mm, 50mm, and 85mm primes as the core lens spine, with 100mm macro for connection details. Favor deliberate pushes and short tracking moves; avoid unmotivated orbiting.",
        lighting: "Motivated east-window direction with practical warmth and controlled negative fill. Protect window detail and skin tone; let workshop corners fall off naturally.",
        rawOutput: "Fictional visual-execution plan for the Northstar product launch training project.",
        status: "revised",
        audience: "internal",
        needsDpConfirmation: true,
        includedInProductionBook: true,
      },
    },
    update: {
      content: {
        title: "Northstar visual execution plan v1",
        look: "Natural contrast, practical warmth, credible product detail, and workshop texture without making the technology feel cold.",
        cameraAndLensing: "Use 32mm, 50mm, and 85mm primes as the core lens spine, with 100mm macro for connection details. Favor deliberate pushes and short tracking moves; avoid unmotivated orbiting.",
        lighting: "Motivated east-window direction with practical warmth and controlled negative fill. Protect window detail and skin tone; let workshop corners fall off naturally.",
        rawOutput: "Fictional visual-execution plan for the Northstar product launch training project.",
        status: "revised",
        audience: "internal",
        needsDpConfirmation: true,
        includedInProductionBook: true,
      },
    },
  });
  await prisma.cinematographyPlan.update({
    where: { id: cinemaPlan.id },
    data: { activeVersionId: cinemaVersion.id },
  });
  await prisma.cinematographyPlanAction.upsert({
    where: { id: exampleId("cinema-action") },
    create: {
      id: exampleId("cinema-action"),
      tenantId,
      planId: cinemaPlan.id,
      actionType: "dp_gaffer",
      payload: {
        title: "Confirm east-window control plan",
        detail: "Review negative-fill placement, practical dimming, and the window-detail exposure target before the prelight is locked.",
        targetRole: "DP / gaffer",
        sourceText: "Motivated east-window direction with practical warmth.",
        taskId: null,
      },
      status: "proposed",
    },
    update: { status: "proposed" },
  });
  await prisma.cinematographyGearSuggestion.upsert({
    where: { id: exampleId("cinema-gear") },
    create: {
      id: exampleId("cinema-gear"),
      tenantId,
      planId: cinemaPlan.id,
      name: "ARRI Alexa 35 Camera Body",
      rationale: `pe-cinematography-gear:${JSON.stringify({
        category: "Camera",
        quantity: 2,
        dailyRate: 1650,
        notes: "A/B bodies with matching color pipeline, media, and power.",
        projectEquipmentId: null,
        taskId: null,
      })}`,
      status: "suggested",
    },
    update: { status: "suggested" },
  });

  await prisma.travelBooking.upsert({
    where: { id: exampleId("travel-host") },
    create: { id: exampleId("travel-host"), tenantId, projectId: project.id, castMemberId: castMember.id, scheduleDayId: day.id, travelerType: "cast", travelerName: castMember.name, mode: "Flight", confirmationNumber: "EXAMPLE7A", carrier: "Example Air", fromLocation: "Austin", toLocation: "Dallas", departAt: d("2026-08-17T19:00:00.000Z"), arriveAt: d("2026-08-17T20:10:00.000Z"), costCents: 48_500, notes: "Fictional itinerary. SUV pickup assigned." },
    update: { scheduleDayId: day.id, costCents: 48_500 },
  });
  await prisma.mediaDrive.upsert({
    where: { id: exampleId("media-drive-a") },
    create: { id: exampleId("media-drive-a"), tenantId, projectId: project.id, scheduleDayId: day.id, label: "CAM-A-001", format: "exFAT", capacity: "4 TB", cameraSource: "A Camera", shootDay: "Day 1", backupStatus: "MIRRORED", recipient: "Post Supervisor", notes: "Checksum-verified camera master. Fictional media record." },
    update: { backupStatus: "MIRRORED" },
  });

  const heroDeliverable = await prisma.deliverable.upsert({
    where: { id: exampleId("deliverable-hero") },
    create: { id: exampleId("deliverable-hero"), tenantId, projectId: project.id, title: "Northstar Hero Film", description: "60-second brand launch master.", format: "ProRes 422 HQ + H.264", duration: "00:60", platform: "Web / Paid Social", status: "IN_REVIEW", deliverySpecs: { aspectRatio: "16:9", resolution: "3840x2160", captions: true, cleanTextMaster: true }, dueDate: d("2026-09-04T17:00:00.000Z"), notes: "Waiting on consolidated client notes on v1.", clientVisible: true },
    update: { status: "IN_REVIEW" },
  });
  const heroVersion = await prisma.deliverableVersion.upsert({
    where: { id: exampleId("deliverable-hero-v1") },
    create: { id: exampleId("deliverable-hero-v1"), tenantId, deliverableId: heroDeliverable.id, versionNumber: 1, fileName: "vimeo.com", blobUrl: "https://vimeo.com/76979871", contentType: REVIEW_LINK_CONTENT_TYPE, frameRate: 24, uploadedByName: "Morgan Ellis", decision: "PENDING" },
    update: {},
  });
  await prisma.reviewNote.upsert({
    where: { id: exampleId("deliverable-hero-v1-note") },
    create: { id: exampleId("deliverable-hero-v1-note"), tenantId, deliverableVersionId: heroVersion.id, timeMs: null, authorKind: "TEAM", authorName: "Morgan Ellis", body: "Review claims, captions, logo safe area, and final CTA as one consolidated response." },
    update: {},
  });
  await prisma.deliverable.upsert({
    where: { id: exampleId("deliverable-verticals") },
    create: { id: exampleId("deliverable-verticals"), tenantId, projectId: project.id, title: "Three Vertical Cutdowns", description: "Three 15-second 9:16 cutdowns with platform-safe text.", format: "H.264", duration: "3 × 00:15", platform: "Paid Social", status: "IN_EDIT", deliverySpecs: { aspectRatio: "9:16", resolution: "1080x1920", captions: true }, dueDate: d("2026-09-06T17:00:00.000Z"), sortOrder: 1, clientVisible: true },
    update: { status: "IN_EDIT" },
  });

  const files = [
    ["brief", "OTHER", "northstar-creative-brief.md", "text/markdown", "/example-project/northstar-creative-brief.md", "Approved fictional creative brief"],
    ["callsheet", "OTHER", "northstar-call-sheet-notes.txt", "text/plain", "/example-project/northstar-call-sheet-notes.txt", "Shoot-day training notes"],
    ["review", "OTHER", "northstar-client-review-checklist.md", "text/markdown", "/example-project/northstar-client-review-checklist.md", "Client review education material"],
    ["learning", "OTHER", "northstar-wrap-learnings.md", "text/markdown", "/example-project/northstar-wrap-learnings.md", "Example wrap learning capture"],
  ] as const;
  for (const [key, category, fileName, fileType, blobUrl, notes] of files) {
    await prisma.projectFile.upsert({
      where: { id: exampleId(`file-${key}`) },
      create: { id: exampleId(`file-${key}`), tenantId, projectId: project.id, category, fileName, fileSize: 1200, fileType, blobUrl, uploadedBy: "producer", uploadedByName: "Production Engine", notes },
      // uploadedBy is re-asserted: the Files tab discards its whole list when
      // one row names an uploader other than producer or client.
      update: { blobUrl, notes, uploadedBy: "producer" },
    });
  }

  const baseBudget = await prisma.budget.upsert({
    where: { tenantId_projectId: { tenantId, projectId: project.id } },
    create: { id: exampleId("base-budget"), tenantId, projectId: project.id, subtotalCents: 14_850_000, totalCents: 16_200_000 },
    update: { subtotalCents: 14_850_000, totalCents: 16_200_000 },
  });
  await prisma.budgetLine.upsert({
    where: { id: exampleId("base-budget-line") },
    create: { id: exampleId("base-budget-line"), tenantId, budgetId: baseBudget.id, sortIndex: 0, name: "Production crew", category: "Labor", department: "Production", rateType: "flat", quantity: 1, days: 1, unitRateCents: 4_850_000, estimateCents: 4_850_000, notes: "Condensed handoff line; detailed working budget below." },
    update: { estimateCents: 4_850_000 },
  });
  const workingBudget = await prisma.projectBudget.upsert({
    where: { tenantId_projectId: { tenantId, projectId: project.id } },
    create: { id: exampleId("working-budget"), tenantId, projectId: project.id, notes: "Fictional working budget for product education.", contingencyBps: 500, insuranceBps: 225, productionFeeBps: 1500, contractedBaseCents: 16_200_000, internalBudgetCents: 14_850_000, billingTermsJson: { depositPercent: 50, finalPercent: 50, netDays: 15 }, marginTargetBps: 2500 },
    update: { contractedBaseCents: 16_200_000, internalBudgetCents: 14_850_000 },
  });
  /*
   * BudgetLineItem.category is an AICP rollup code, not a name.
   *
   * Every surface that reads a budget groups by AICP_CATEGORIES and filters
   * `item.category === cat.code`: the producer's Budget tab, budgetSummary,
   * and buildSharedBudgetView behind the client's share link. A row whose
   * category is not one of those codes belongs to no section and is counted in
   * no total. The two import routes already validate for exactly this reason,
   * one with a Zod enum of A to I and the other by mapping through
   * CATEGORY_MAP, but this seed writes through Prisma and met neither.
   *
   * So these lines carried readable names, and the guided example's budget
   * held $117,550 that no screen would show. A producer opening the example
   * they were given to learn on saw an empty budget reading $0.00 next to a
   * project header reading $162,000.
   */
  const budgetLines = [
    ["crew", "B", "Crew + production team", 4_850_000, 4_910_000],
    ["equipment", "G", "Camera, lighting, grip, and media", 2_150_000, 2_185_000],
    ["location", "F", "Workshop, site services, and parking", 875_000, 875_000],
    ["talent", "C", "Host fee, travel, and wardrobe", 680_000, 680_000],
    ["post", "H", "Edit, color, mix, captions, and masters", 3_200_000, null],
  ] as const;
  for (const [index, [key, category, description, unitRateCents, actualCents]] of budgetLines.entries()) {
    await prisma.budgetLineItem.upsert({
      where: { id: exampleId(`budget-line-${key}`) },
      create: { id: exampleId(`budget-line-${key}`), tenantId, budgetId: workingBudget.id, category, description, unitRateCents, quantity: new Prisma.Decimal(1), days: new Prisma.Decimal(1), actualCents, sortOrder: index, notes: "Fictional example values." },
      // category is re-asserted on update so the reseed script repairs a
      // workspace that already holds the old names. A workspace that never
      // reseeds is repaired by the migration that ships with this change.
      update: { category, unitRateCents, actualCents, sortOrder: index },
    });
  }
  const funding = await prisma.fundingStatus.upsert({
    where: { tenantId_projectId: { tenantId, projectId: project.id } },
    create: { id: exampleId("funding"), tenantId, projectId: project.id, poNumber: EXAMPLE_PROJECT_PO_NUMBER, poCoveragePercent: 100, depositReceived: true, depositAmountCents: 8_100_000, notes: "50% deposit received. Final balance due after master approval." },
    update: { poCoveragePercent: 100, depositReceived: true, depositAmountCents: 8_100_000 },
  });
  await prisma.fundingMilestone.upsert({
    where: { id: exampleId("funding-delivery") },
    create: { id: exampleId("funding-delivery"), tenantId, fundingStatusId: funding.id, kind: "delivery", label: "Final master approved", amountCents: 8_100_000, dueDate: d("2026-09-04T17:00:00.000Z"), triggered: false },
    update: { triggered: false },
  });
  const changeOrder = await prisma.changeOrder.upsert({
    where: { id: exampleId("change-order") },
    create: { id: exampleId("change-order"), tenantId, projectId: project.id, number: "CO-001", title: "Additional vertical cutdown + review round", status: "draft", summary: "Adds one 15-second 9:16 cutdown and one consolidated client review round.", clientPriceDeltaCents: 185_000 },
    update: { status: "draft", clientPriceDeltaCents: 185_000 },
  });
  await prisma.overageRequest.upsert({
    where: { id: exampleId("overage") },
    create: { id: exampleId("overage"), tenantId, projectId: project.id, currentStep: "producer_review", amountCents: 35_000, label: "Additional macro lens", description: "Client requested a second simultaneous macro setup after original scope lock.", changeOrderId: changeOrder.id },
    update: { currentStep: "producer_review", amountCents: 35_000 },
  });

  const invoice = await prisma.clientInvoice.upsert({
    where: { id: exampleId("client-invoice") },
    create: { id: exampleId("client-invoice"), tenantId, number: "DEMO-INV-001", projectId: project.id, contactId: contact.id, status: "paid", subtotalCents: 8_100_000, taxCents: 0, totalCents: 8_100_000, issuedAt: d("2026-07-15T15:00:00.000Z"), dueAt: d("2026-07-30T15:00:00.000Z"), paidAt: d("2026-07-24T15:00:00.000Z"), notes: "Fictional 50% production deposit.", memo: "Training example, no payment due." },
    update: { status: "paid", totalCents: 8_100_000 },
  });
  await prisma.clientInvoiceLineItem.upsert({
    where: { id: exampleId("invoice-line") },
    create: { id: exampleId("invoice-line"), tenantId, invoiceId: invoice.id, description: "50% production deposit, Northstar Launch Film", quantity: new Prisma.Decimal(1), unitAmountCents: 8_100_000, amountCents: 8_100_000 },
    update: { amountCents: 8_100_000 },
  });
  // The receipt that makes the invoice above actually paid.
  //
  // `status: "paid"` on the invoice row is not what any surface reads. Balance
  // is derived from this ledger (deriveClientInvoiceDisplayStatus never looks
  // at the stored status except for draft and void), so the fixture without a
  // receipt row read as a $81,000 balance past its July 30 due date: every new
  // workspace opened Money > Invoices to a red OVERDUE row on the one project
  // that exists to teach the product.
  await prisma.clientInvoicePayment.upsert({
    where: { id: exampleId("invoice-payment") },
    create: { id: exampleId("invoice-payment"), tenantId, invoiceId: invoice.id, kind: "RECEIPT", amountCents: 8_100_000, receivedAt: d("2026-07-24T15:00:00.000Z"), method: "ACH", reference: "DEMO-ACH-4471", note: "Fictional training receipt.", idempotencyKey: exampleId("invoice-payment"), payloadHash: exampleId("invoice-payment") },
    update: { amountCents: 8_100_000, receivedAt: d("2026-07-24T15:00:00.000Z") },
  });

  const template = await prisma.documentTemplate.upsert({
    where: { tenantId_slug: { tenantId, slug: "example-location-release" } },
    create: { id: exampleId("document-template"), tenantId, name: "Example Location Release", slug: "example-location-release", category: "LEGAL", description: "Fictional training template for the guided example.", requiresSignature: true, isExternal: false, fieldSchema: EXAMPLE_LOCATION_RELEASE_SCHEMA },
    // fieldSchema is refreshed on every run, the way lib/document-templates.ts
    // refreshes the built-in templates. A workspace seeded before the schema
    // was corrected still holds the old shape, and only a rewrite repairs it.
    update: { description: "Fictional training template for the guided example.", fieldSchema: EXAMPLE_LOCATION_RELEASE_SCHEMA },
  });
  await prisma.document.upsert({
    where: { id: exampleId("document-location-release") },
    create: { id: exampleId("document-location-release"), tenantId, templateId: template.id, projectId: project.id, status: "COMPLETED", formData: { locationName: location.name, shootDates: "August 18–19, 2026" }, recipientName: "Casey Park", recipientEmail: "casey.park@example.invalid", completedAt: d("2026-07-10T16:00:00.000Z") },
    update: { status: "COMPLETED", completedAt: d("2026-07-10T16:00:00.000Z") },
  });
  await prisma.permit.upsert({
    where: { id: exampleId("permit") },
    create: { id: exampleId("permit"), tenantId, projectId: project.id, projectLocationId: exampleId("project-location"), kind: "FILM", authority: "North Loop Workshop (Example)", jurisdiction: "Private property", name: "Interior filming authorization", status: "approved", feeCents: 0, submittedAt: d("2026-07-07T15:00:00.000Z"), approvedAt: d("2026-07-09T15:00:00.000Z"), expiresAt: d("2026-08-20T05:00:00.000Z"), notes: "Fictional training permit record." },
    update: { status: "approved" },
  });
  await prisma.hold.upsert({
    where: { id: exampleId("location-hold") },
    create: { id: exampleId("location-hold"), tenantId, projectId: project.id, locationId: location.id, resourceType: "LOCATION", resourceId: location.id, status: "confirmed", startDate: d("2026-08-18T11:00:00.000Z"), endDate: d("2026-08-20T01:00:00.000Z"), expiresAt: d("2026-08-01T17:00:00.000Z"), reason: "Fictional confirmed hold." },
    update: { status: "confirmed" },
  });
  await prisma.hold.upsert({
    where: { id: exampleId("gaffer-hold") },
    create: { id: exampleId("gaffer-hold"), tenantId, projectId: project.id, crewMemberId: exampleId("crew-gaffer"), resourceType: "PERSON", resourceId: exampleId("crew-gaffer"), status: "confirmed", startDate: d("2026-08-18T12:00:00.000Z"), endDate: d("2026-08-20T00:00:00.000Z"), expiresAt: d("2026-08-01T17:00:00.000Z"), reason: "Fictional confirmed crew hold." },
    update: { status: "confirmed" },
  });
  await prisma.cOIRecord.upsert({
    where: { id: exampleId("coi") },
    create: { id: exampleId("coi"), tenantId, projectId: project.id, holderName: "North Loop Workshop LLC (Example)", status: "certificate_received", namedInsureds: ["Example Production Company"], requestedAt: d("2026-07-06T15:00:00.000Z"), issuedAt: d("2026-07-08T15:00:00.000Z"), certificateReceivedAt: d("2026-07-08T15:00:00.000Z"), expiresAt: d("2027-07-08T15:00:00.000Z"), notes: "Fictional certificate record for training only." },
    update: { status: "certificate_received" },
  });

  await prisma.calendarEvent.upsert({
    where: { id: exampleId("calendar-event") },
    create: { id: exampleId("calendar-event"), tenantId, projectId: project.id, title: "Northstar: Shoot Day 1", description: "Fictional guided-example shoot day.", location: location.name, startAt: d("2026-08-18T12:00:00.000Z"), endAt: d("2026-08-18T23:30:00.000Z"), color: "#6DC3D6" },
    update: { startAt: d("2026-08-18T12:00:00.000Z"), endAt: d("2026-08-18T23:30:00.000Z") },
  });
  const dpr = await prisma.dailyProductionReport.upsert({
    where: { id: exampleId("dpr") },
    create: { id: exampleId("dpr"), tenantId, projectId: project.id, callSheetId: callSheet.id, shootDate: d("2026-08-18T12:00:00.000Z"), status: "wrapped", startedAt: d("2026-08-18T12:02:00.000Z"), wrappedAt: d("2026-08-18T23:42:00.000Z"), pressurePoints: ["Morning-light opener", "Client product-claim approval"], morningNotes: "Crew call on time. East window held.", lunchCheckNotes: "Three setups complete. Macro pickup moved after lunch.", wrapNotes: "Three of four planned setup families complete; one pickup moves to Day 2.", setupsPlanned: 4, setupsCompleted: 3 },
    update: { status: "wrapped", setupsPlanned: 4, setupsCompleted: 3 },
  });
  await prisma.dPRSetup.upsert({
    where: { id: exampleId("dpr-setup") },
    create: { id: exampleId("dpr-setup"), tenantId, dprId: dpr.id, label: "Macro product terminal", plannedAt: d("2026-08-18T14:30:00.000Z"), actualStartAt: d("2026-08-18T14:50:00.000Z"), actualEndAt: d("2026-08-18T15:42:00.000Z"), completed: true, shotIds: [exampleId("shot-02")], notes: "20-minute verification delay documented for future bids." },
    update: { completed: true },
  });
  // These audit stamps hold an AuthUser id: the value a session travels under
  // (session.id) and the one Membership.clerkUserId carries, which is what
  // every route that writes one of them actually stores. The example seeded
  // the literal string "example-producer" into all of them, so the archive
  // table below printed "by user example-" and every other stamp named a
  // person who does not exist. Seeding the workspace's own member makes each
  // one resolve to a real name. Re-asserted on update so workspaces seeded
  // before this get the correct value on their next reseed.
  await prisma.hotCostEntry.upsert({
    where: { id: exampleId("hot-cost") },
    create: { id: exampleId("hot-cost"), tenantId, dprId: dpr.id, projectId: project.id, category: "extra_gear", department: "Camera", label: "Additional macro lens", amountCents: 35_000, approved: true, approvedByUserId: membership.clerkUserId, approvedAt: d("2026-08-18T15:00:00.000Z"), occurredAt: d("2026-08-18T14:45:00.000Z"), notes: "Approved to preserve simultaneous product and host coverage. Fictional example." },
    update: { approved: true, amountCents: 35_000, approvedByUserId: membership.clerkUserId },
  });
  await prisma.hotCostEntry.upsert({
    where: { id: exampleId("hot-cost-weather") },
    create: { id: exampleId("hot-cost-weather"), tenantId, dprId: dpr.id, projectId: project.id, category: "weather_related", department: "Production", label: "Weather hold labor exposure", amountCents: 18_500, approved: true, approvedByUserId: membership.clerkUserId, approvedAt: d("2026-08-18T22:00:00.000Z"), occurredAt: d("2026-08-18T21:00:00.000Z"), notes: "Fictional 22-minute weather hold exposure, resolved without overtime." },
    update: { approved: true, amountCents: 18_500, approvedByUserId: membership.clerkUserId },
  });
  await prisma.setIssue.upsert({
    where: { id: exampleId("set-issue") },
    create: { id: exampleId("set-issue"), tenantId, dprId: dpr.id, projectId: project.id, severity: "warning", title: "Final product claim awaiting written confirmation", description: "Recorded host line is held from client review until the claims representative confirms the exact wording.", occurredAt: d("2026-08-18T19:10:00.000Z") },
    update: { resolvedAt: null },
  });
  await prisma.setIssue.upsert({
    where: { id: exampleId("set-issue-weather") },
    create: { id: exampleId("set-issue-weather"), tenantId, dprId: dpr.id, projectId: project.id, severity: "info", title: "Brief weather delay", description: "Exterior plate moved after interview coverage during a short thunderstorm.", occurredAt: d("2026-08-18T21:00:00.000Z"), resolvedAt: d("2026-08-18T21:22:00.000Z"), resolvedByUserId: membership.clerkUserId },
    update: { resolvedAt: d("2026-08-18T21:22:00.000Z"), resolvedByUserId: membership.clerkUserId },
  });
  await prisma.weatherEvent.upsert({
    where: { id: exampleId("weather-event") },
    create: { id: exampleId("weather-event"), tenantId, dprId: dpr.id, projectId: project.id, occurredAt: d("2026-08-18T21:00:00.000Z"), condition: "Brief thunderstorm", impact: "Exterior plate delayed 22 minutes and moved after interview coverage.", callChanged: false, notes: "Resolved without overtime." },
    update: { callChanged: false },
  });

  const audit = await prisma.projectAuditRun.upsert({
    where: { id: exampleId("audit") },
    create: { id: exampleId("audit"), tenantId, projectId: project.id, generatedBy: "example-seed", status: "open", summary: "Project is ready for pre-production review with one client-claims blocker and one safety mitigation still open.", readinessScore: 84, riskLevel: "caution", sourceRecords: ["project", "tasks", "schedule", "safety", "budget"], counts: { risks: 1, blockers: 1, decisions: 1 } },
    update: { summary: "Project is ready for pre-production review with one client-claims blocker and one safety mitigation still open.", readinessScore: 84 },
  });
  await prisma.projectRisk.upsert({
    where: { id: exampleId("command-risk") },
    create: { id: exampleId("command-risk"), tenantId, projectId: project.id, auditRunId: audit.id, findingKey: "claims-before-script-lock", title: "Product claim not locked", category: "creative", severity: "high", probability: "likely", impact: "Could force edit replacement and delay client review.", reason: "The current script contains a spoken performance claim awaiting written approval.", evidence: ["Task: Lock approved product claims", "Script v1: Client Review"], recommendedAction: "Obtain one approved claims sheet and attach it to the script before production lock.", ownerLabel: "Maya Chen", dueDate: d("2026-08-05T17:00:00.000Z") },
    update: { status: "open", dueDate: d("2026-08-05T17:00:00.000Z") },
  });
  await prisma.projectBlocker.upsert({
    where: { id: exampleId("command-blocker") },
    create: { id: exampleId("command-blocker"), tenantId, projectId: project.id, auditRunId: audit.id, findingKey: "script-claim-approval", title: "Claims approval blocks script lock", severity: "high", reason: "The host line cannot be marked production-ready without written client approval.", ownerLabel: "Maya Chen", dueDate: d("2026-08-05T17:00:00.000Z"), affectedPhase: "pre_pro", requiredBefore: "shoot", sourceRecord: { type: "task", id: exampleId("task-claims") } },
    update: { status: "open" },
  });
  await prisma.projectDecision.upsert({
    where: { id: exampleId("command-decision") },
    create: { id: exampleId("command-decision"), tenantId, projectId: project.id, auditRunId: audit.id, findingKey: "macro-coverage-order", title: "Protect morning light or product engineer availability", reason: "The opener needs east-window light while the macro demonstration needs a client engineer.", options: ["Shoot opener first", "Shoot macro first", "Add a prelight day"], recommendedOption: "Shoot opener first", financialImpact: "No direct increase if the engineer arrives by 9:15.", scheduleImpact: "Macro starts 9:30; preserves critical light.", safetyImpact: "No demo work begins without engineer verification.", requiredByDate: d("2026-08-17T17:00:00.000Z"), ownerLabel: "Morgan Ellis", sourceRecords: ["schedule", "shotlist", "safety"] },
    update: { recommendedOption: "Shoot opener first" },
  });

  await prisma.clientPortalConfig.upsert({
    where: { tenantId_projectId: { tenantId, projectId: project.id } },
    create: { id: exampleId("portal-config"), tenantId, projectId: project.id, stage: "client_review", description: "Northstar hero film is in first-round review. Please consolidate comments by Friday.", milestones: [{ label: "Treatment approved", status: "complete" }, { label: "Production complete", status: "complete" }, { label: "Hero film round 1", status: "current" }, { label: "Final delivery", status: "upcoming" }] },
    update: { stage: "client_review" },
  });
  // createdBy is the one "who did this" column here that is NOT a user id. It
  // is a two-valued role: POST /api/admin/portal/[projectId]/tasks writes
  // "producer" and POST /api/portal/projects/[projectId]/tasks writes
  // "client", and four read paths split the board on `createdBy === "client"`.
  // The person's name lives in createdByName beside it. So this row gets the
  // literal the producer route writes, not a member id. An id here would
  // match neither branch and quietly teach the column the wrong shape.
  await prisma.portalTask.upsert({
    where: { id: exampleId("portal-task") },
    create: { id: exampleId("portal-task"), tenantId, projectId: project.id, title: "Approve final product claim wording", description: "Confirm the exact approved wording in the shared claims sheet.", status: "todo", createdBy: "producer", createdByName: "Morgan Ellis", assignedTo: "client", priority: "high", dueDate: d("2026-08-05T17:00:00.000Z") },
    update: { status: "todo", priority: "high", createdBy: "producer" },
  });

  const wrapPacketContent = {
    project: { id: project.id, title: project.name, phase: project.phase ?? "wrap" },
    finalActualStatus: null,
    approvedExtras: [
      {
        id: changeOrder.id,
        title: changeOrder.title,
        number: changeOrder.number,
        status: changeOrder.status,
        approvedAt: null,
      },
    ],
    vendorInvoiceStatus: {
      total: 1,
      byState: {
        pending: 1,
        scheduled: 0,
        paid: 0,
        disputed: 0,
        voided: 0,
        unpaid: 0,
      },
    },
    payrollCloseStatus: null,
    missingDocumentation: ["Missing expendables receipt"],
    collectionNotes: [
      {
        id: exampleId("collection-note"),
        stage: "current",
        amountOutstandingCents: 8_100_000,
        note: "Final 50% balance scheduled after master approval. Fictional training record.",
        followUpAt: "2026-09-19T15:00:00.000Z",
      },
    ],
    unresolvedRights: [],
    deliveryLog: [],
    archiveLocations: [
      {
        id: exampleId("archive-primary"),
        kind: "drive",
        label: "Northstar Primary Archive (Example)",
        path: "EXAMPLE_DRIVE/2026/Northstar_Launch",
        preserveSet: ["masters", "archive_note"],
        verifiedAt: "2026-09-08T15:00:00.000Z",
      },
    ],
    billingRecommendation: { ready: false, blockingCount: 1, warningCount: 1 },
    compiledAt: "2026-09-08T15:00:00.000Z",
  };
  await prisma.wrapPacket.upsert({
    where: { tenantId_projectId_version: { tenantId, projectId: project.id, version: 1 } },
    create: { id: exampleId("wrap-packet"), tenantId, projectId: project.id, version: 1, contentJson: wrapPacketContent, compiledByUserId: membership.clerkUserId, notes: "Fictional closeout packet for training." },
    update: { contentJson: wrapPacketContent, notes: "Fictional closeout packet for training.", compiledByUserId: membership.clerkUserId },
  });
  // Owner is an AuthUser id, so the example seeds the workspace's own member
  // and the Owner column reads their name. It used to seed the literal string
  // "example-producer", which the table printed as "User example-" and which
  // taught every new workspace that a field labelled "user ID" wanted a name
  // typed into it. Re-asserted on update so workspaces seeded before this get
  // the correct value on their next reseed.
  await prisma.openIssue.upsert({
    where: { id: exampleId("wrap-issue") },
    create: { id: exampleId("wrap-issue"), tenantId, projectId: project.id, title: "Missing expendables receipt", description: "Fictional $86.40 expendables receipt still needs to be attached before final actualization.", severity: "low", status: "open", ownerUserId: membership.clerkUserId },
    update: { status: "open", ownerUserId: membership.clerkUserId },
  });
  await prisma.collectionNote.upsert({
    where: { id: exampleId("collection-note") },
    create: { id: exampleId("collection-note"), tenantId, projectId: project.id, stage: "current", amountOutstandingCents: 8_100_000, invoiceSentAt: d("2026-09-04T17:00:00.000Z"), followUpAt: d("2026-09-19T15:00:00.000Z"), note: "Final 50% balance scheduled after master approval. Fictional training record.", ownerUserId: membership.clerkUserId },
    update: { amountOutstandingCents: 8_100_000, ownerUserId: membership.clerkUserId },
  });
  await prisma.learningCapture.upsert({
    where: { tenantId_projectId: { tenantId, projectId: project.id } },
    create: { id: exampleId("learning"), tenantId, projectId: project.id, whatWorked: "Protecting the east-window opener before interview coverage kept the visual promise without extending the day.", whatFailed: "Macro product demonstrations were scheduled like ordinary inserts.", hiddenMultiplier: "Each technical claim required a client verification pause.", pricingAssumptionWrong: "Macro setup and verification time was underweighted by roughly 20 minutes per setup.", whatChangesNextTime: "Require the claims sheet before script lock and budget a dedicated technical-prep block.", capturedByUserId: membership.clerkUserId },
    update: { whatChangesNextTime: "Require the claims sheet before script lock and budget a dedicated technical-prep block.", capturedByUserId: membership.clerkUserId },
  });
  await prisma.archiveRecord.upsert({
    where: { id: exampleId("archive-primary") },
    create: { id: exampleId("archive-primary"), tenantId, projectId: project.id, kind: "drive", label: "Northstar Primary Archive (Example)", path: "EXAMPLE_DRIVE/2026/Northstar_Launch", preserveSet: EXAMPLE_ARCHIVE_PRESERVE_SET, verifiedAt: d("2026-09-08T15:00:00.000Z"), verifiedByUserId: membership.clerkUserId, notes: "Fictional path. Cloud mirror verification is part of the walkthrough exercise." },
    update: { preserveSet: EXAMPLE_ARCHIVE_PRESERVE_SET, verifiedAt: d("2026-09-08T15:00:00.000Z"), verifiedByUserId: membership.clerkUserId },
  });

  // The Northstar walkthrough above is a completed job dated Aug 2026, so it
  // never shows on the Calendar's current or next week. This gives the
  // Calendar its own upcoming holds, dated relative to when the seed runs.
  const now = new Date();
  await seedExampleCalendarHolds(tenantId, exampleId, now);

  // Then every example job's full record set: Harbor & Pine and Ridgeline in
  // full, and everything the walkthrough above leaves empty (lib/example-jobs).
  await seedExampleJobs(tenantId, exampleId, membership.clerkUserId, now);

  // The working budget was written before its estimate existed. Milestone
  // billing on the invoicing page stays switched off until a budget carries an
  // accepted estimate and a locked baseline, so link them now. Removal clears
  // acceptedEstimateId before it deletes (lib/example-project-removal.ts).
  await prisma.projectBudget.update({
    where: { id: workingBudget.id },
    data: {
      acceptedEstimateId: exampleId("ns-estimate"),
      baselineLockedAt: d("2026-07-14T16:00:00.000Z"),
    },
  });

  return project.id;
}
