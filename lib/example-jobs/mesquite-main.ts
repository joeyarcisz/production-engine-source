/**
 * Mesquite & Main Store Reopening Campaign (Example): a CLOSED job.
 *
 * A family-owned North Texas hardware chain's flagship remodel reopening: a
 * :30 broadcast spot plus a :15 cutdown, six 9:16 social verticals, and 20
 * in-store stills. Two shoot days (the flagship store in McKinney and a
 * customer's home workshop in Plano) after a tech scout, then post, delivery,
 * air, full payment, and close. Every table this spec touches carries its
 * TERMINAL state: sent call sheets, paid invoices, closed commitments, a
 * compiled wrap packet, an access code still open for a look back. This is
 * what a real finished job looks like sitting in the Production Book months
 * later.
 *
 * lib/example-calendar-seed.ts already wrote this project's client and a
 * placeholder Project row (closed, deleted, no ScheduleDay holds: this job
 * has no calendar future to show). This spec overrides that Project row with
 * the full one below and writes every ScheduleDay itself.
 *
 * See lib/example-jobs/types.ts for the contract every spec keeps.
 */
import { Prisma } from "@prisma/client";

import { EXAMPLE_CLIENT_LOGOS } from "../example-project";
import { REVIEW_LINK_CONTENT_TYPE } from "../review-space";
import { rightsWindowLookaheads } from "./rights-lookaheads";
import type { ExampleJobRows, ExampleJobSpec } from "./types";

const ASSET = (file: string) => `/example-project/mesquite-main/${file}`;

export const mesquiteMainJob: ExampleJobSpec = (ctx) => {
  const { id, day, at, now, userId, templateIds, clientIds } = ctx;
  const projectId = id("project-mesquite-main");
  const clientId = clientIds.mesquiteMain;
  const clientName = "Mesquite & Main Hardware (Example)";

  // A rolling-window-safe instant: fixed to `now`, never to the week's
  // Monday (rule 7 in lib/example-jobs/types.ts).
  const nowOffset = (ms: number) => new Date(now.getTime() + ms);
  const DAY_MS = 86_400_000;

  const flagshipLocationId = id("mm-location-flagship");
  const workshopLocationId = id("mm-location-workshop");
  const scoutDayId = id("mm-day-scout");
  const shootDay1Id = id("mm-day-1");
  const shootDay2Id = id("mm-day-2");

  // ---------------------------------------------------------------------
  // People: client contact, crew, cast, vendor contacts
  // ---------------------------------------------------------------------

  const clientPersonId = id("mm-person-client");
  const contactId = id("mm-contact-client");

  const CREW = [
    { key: "director", name: "Dana Whitfield", role: "Director", day: 150_000, kit: 0, city: "Austin", phone: "0170", scoutDay: false },
    { key: "dp", name: "Marcus Ilenoyi", role: "Director of Photography", day: 140_000, kit: 50_000, city: "Dallas", phone: "0171", scoutDay: true },
    { key: "1ac", name: "Skylar Voss", role: "1st Assistant Camera", day: 70_000, kit: 15_000, city: "Dallas", phone: "0172", scoutDay: false },
    { key: "gaffer", name: "Boone Castellano", role: "Gaffer", day: 75_000, kit: 25_000, city: "Dallas", phone: "0173", scoutDay: true },
    { key: "keygrip", name: "Renata Osei", role: "Key Grip", day: 70_000, kit: 20_000, city: "Fort Worth", phone: "0174", scoutDay: true },
    { key: "sound", name: "Felix Marchetti", role: "Production Sound Mixer", day: 75_000, kit: 30_000, city: "Dallas", phone: "0175", scoutDay: false },
    { key: "artdirector", name: "Junia Blackwood", role: "Art Director", day: 80_000, kit: 10_000, city: "Dallas", phone: "0176", scoutDay: true },
    { key: "hmu", name: "Corinne Ashby", role: "Hair and Makeup", day: 65_000, kit: 15_000, city: "Plano", phone: "0177", scoutDay: false },
    { key: "pm", name: "Theo Ramirez", role: "Producer / PM", day: 110_000, kit: 0, city: "Dallas", phone: "0178", scoutDay: true },
    { key: "pa", name: "Winnie Song", role: "Production Assistant", day: 45_000, kit: 0, city: "Dallas", phone: "0179", scoutDay: false },
  ] as const;
  const phoneOf = (last4: string) => `+1 214 555 ${last4}`;
  const emailOf = (name: string) => `${name.toLowerCase().replace(/[^a-z]+/g, ".")}@example.invalid`;
  const crewPersonId = (key: string) => id(`mm-person-crew-${key}`);
  const crewMemberId = (key: string) => id(`mm-crew-${key}`);
  const projectCrewId = (key: string) => id(`mm-project-crew-${key}`);
  const daysWorked = (scoutDay: boolean) => (scoutDay ? 3 : 2);

  const CAST = [
    { key: "storeemployee", name: "Marisol Vega", role: "PRINCIPAL" as const, fee: 180_000, phone: "0181", city: "McKinney" },
    { key: "homeowner", name: "Gerald Okafor", role: "FEATURED_EXTRA" as const, fee: 90_000, phone: "0182", city: "Plano" },
  ] as const;
  const castPersonId = (key: string) => id(`mm-person-cast-${key}`);
  const castMemberId = (key: string) => id(`mm-cast-${key}`);
  const projectCastId = (key: string) => id(`mm-project-cast-${key}`);

  const voPersonId = id("mm-person-cast-vo");
  const voCastMemberId = id("mm-cast-vo");
  const voProjectCastId = id("mm-project-cast-vo");

  const VENDORS = [
    { key: "lonestar", name: "Lone Star Camera Rentals (Example)", category: "Camera & Lighting Rental", categoryKey: "camera", tax: "LLC_S_CORPORATION" as const, contact: "Dolores Kim", phone: "0184", amount: 300_000 },
    { key: "brazos", name: "Brazos Grip & Electric (Example)", category: "Grip and Electric Rental", categoryKey: "grip-electric", tax: "LLC_PARTNERSHIP" as const, contact: "Hank Delatorre", phone: "0185", amount: 205_000 },
    { key: "bluebonnet", name: "Blue Bonnet Catering (Example)", category: "Catering", categoryKey: "catering", tax: "INDIVIDUAL" as const, contact: "Marisela Duarte", phone: "0186", amount: 45_000 },
    { key: "cedarcreek", name: "Cedar Creek Post (Example)", category: "Post-Production: Color and Mix", categoryKey: null, tax: "LLC_S_CORPORATION" as const, contact: "Owen Pratt", phone: "0187", amount: 930_000 },
  ] as const;
  const vendorId = (key: string) => id(`mm-vendor-${key}`);
  const vendorContactId = (key: string) => id(`mm-vendor-contact-${key}`);
  const vendorContactPersonId = (key: string) => id(`mm-person-vendor-${key}`);

  // ---------------------------------------------------------------------
  // Money: contracted total, one approved change order, internal budget,
  // final actual cost. Every downstream line, invoice, payment, milestone,
  // commitment, ledger entry, and actualization entry adds up to these.
  // ---------------------------------------------------------------------
  const CONTRACTED_BASE_CENTS = 6_850_000; // $68,500 estimate and contracted total
  const CO_DELTA_CENTS = 420_000; // +$4,200 change order
  const BILLED_TOTAL_CENTS = CONTRACTED_BASE_CENTS + CO_DELTA_CENTS; // $72,700
  const DEPOSIT_CENTS = CONTRACTED_BASE_CENTS / 2; // 3,425,000, 50% of contracted
  const FINAL_CENTS = BILLED_TOTAL_CENTS - DEPOSIT_CENTS; // 3,845,000, balance + CO
  const INTERNAL_BUDGET_CENTS = 5_480_000; // ~$54,800 internal working budget

  const BUDGET_LINES = [
    { key: "a", category: "A", description: "Pre-production, tech scout, and wrap", amount: 350_000, actual: 330_000 },
    { key: "b", category: "B", description: "Shooting crew: 10 across the tech scout and 2 shoot days", amount: 2_670_000, actual: 2_670_000 },
    { key: "c", category: "C", description: "Cast, talent, and VO", amount: 380_000, actual: 380_000 },
    { key: "d", category: "D", description: "Travel and living", amount: 60_000, actual: 55_000 },
    { key: "e", category: "E", description: "Props, signage, and wardrobe", amount: 130_000, actual: 140_000 },
    { key: "f", category: "F", description: "Location fees", amount: 150_000, actual: 150_000 },
    { key: "g", category: "G", description: "Camera, lighting, and grip equipment", amount: 500_000, actual: 505_000 },
    { key: "h", category: "H", description: "Post-production: edit, color, mix, captions, masters", amount: 1_050_000, actual: 930_000 },
    { key: "i", category: "I", description: "Insurance, production fee, and other", amount: 190_000, actual: 155_000 },
  ] as const;
  const budgetLineIdFor = (key: string) => id(`mm-budget-line-${key}`);

  // ---------------------------------------------------------------------
  // Scope packet: scopeSnapshot, its children, the deliverable matrix, and
  // the three bid scenarios. The snapshot's createdAt sits before the
  // estimate's own.
  // ---------------------------------------------------------------------
  const scopeSnapshotId = id("mm-scope-snapshot");
  const scopeSnapshotCreatedAt = day(-112);
  const scopeSummary =
    "A :30 broadcast spot and :15 cutdown announcing Mesquite & Main's remodeled flagship store, with six 9:16 social verticals and 20 in-store stills.";

  const SCOPE_ASSUMPTIONS = [
    "Both shoot days run in the Dallas-Fort Worth metro with no crew travel beyond the director's flight.",
    "The flagship store remodel is substantially complete before the shoot date.",
    "Talent, crew, and location terms match the terms already signed in the deal memos and releases.",
  ];
  const SCOPE_EXCLUSIONS = [
    "Paid media buying and placement, handled directly by Mesquite & Main's marketing team.",
    "Additional social verticals beyond the six delivered, which require a change order.",
    "Crew or talent travel outside the Dallas-Fort Worth metro area.",
  ];
  const SCOPE_RISKS: { text: string; severity: "low" | "medium" | "high"; mitigation: string | null }[] = [
    {
      text: "Flagship remodel punch-list work might not finish before the shoot date, exposing unfinished sections on camera.",
      severity: "high",
      mitigation: "Lock the shot list to completed sections and schedule a walk-through two days before the shoot.",
    },
    {
      text: "The home workshop location depends on one homeowner's schedule with no backup date.",
      severity: "medium",
      mitigation: null,
    },
  ];
  const DELIVERABLE_MATRIX_ROWS = [
    { platform: "broadcast", aspect: "16:9", runtime: "0:30", language: "en", versions: 1, legalCopy: "Client legal must approve reopening promotion wording before broadcast traffic." },
    { platform: "broadcast", aspect: "16:9", runtime: "0:15", language: "en", versions: 1, legalCopy: null },
    { platform: "paid_social", aspect: "9:16", runtime: "0:15", language: "en", versions: 4, legalCopy: null },
    { platform: "other", aspect: "4:5", runtime: "n/a", language: "en", versions: 20, legalCopy: null },
    { platform: "internal", aspect: "16:9", runtime: "1:00", language: "en", versions: 1, legalCopy: null },
  ];
  const BID_SCENARIOS: { label: "A" | "B" | "C"; title: string; description: string; totalCents: number }[] = [
    {
      label: "A",
      title: "Lean broadcast package",
      description: "One broadcast master only, no cutdown, social verticals, or stills.",
      totalCents: 5_200_000,
    },
    {
      label: "B",
      title: "Full reopening package",
      description: "The accepted scope: two shoot days, the full deliverable set, no social cutdown.",
      totalCents: CONTRACTED_BASE_CENTS,
    },
    {
      label: "C",
      title: "Extended social package",
      description: "Adds the :15 cutdown and two additional social verticals for expanded paid social flighting.",
      totalCents: 7_600_000,
    },
  ];

  return {
    // -------------------------------------------------------------------
    // person / crewMember / castMember / contact
    // -------------------------------------------------------------------
    personFollowUp: [
      {
        create: {
          id: id("mm-followup-casestudy"),
          personId: clientPersonId,
          title: "Ask Rosa for a case study and testimonial on the reopening campaign (Example)",
          type: "check_in",
          dueAt: day(7),
          createdBy: userId,
        },
      },
    ],
    person: [
      {
        create: {
          id: clientPersonId,
          displayName: "Rosa Delgado",
          primaryEmail: "rosa.delgado@example.invalid",
          phoneMobile: phoneOf("0180"),
          city: "McKinney",
          state: "TX",
          pocketHook: "Fictional client contact for the Mesquite & Main example project only",
        },
      },
      ...CREW.map((c) => ({
        create: {
          id: crewPersonId(c.key),
          displayName: c.name,
          primaryEmail: emailOf(c.name),
          phoneMobile: phoneOf(c.phone),
          city: c.city,
          state: "TX",
          dayRateCents: c.day,
          kitFeeCents: c.kit,
          gearNotes: "Fictional training profile for the Mesquite & Main example. Rates and equipment are examples only.",
        },
      })),
      ...CAST.map((c) => ({
        create: {
          id: castPersonId(c.key),
          displayName: c.name,
          primaryEmail: emailOf(c.name),
          phoneMobile: phoneOf(c.phone),
          city: c.city,
          state: "TX",
        },
      })),
      {
        create: {
          id: voPersonId,
          displayName: "Trevor Lindqvist",
          primaryEmail: "trevor.lindqvist@example.invalid",
          phoneMobile: phoneOf("0183"),
          city: "Dallas",
          state: "TX",
          pocketHook: "Fictional voice-over artist for the Mesquite & Main example project only",
        },
      },
      ...VENDORS.map((v) => ({
        create: {
          id: vendorContactPersonId(v.key),
          displayName: v.contact,
          primaryEmail: emailOf(v.contact),
          phoneMobile: phoneOf(v.phone),
          city: "Dallas",
          state: "TX",
        },
      })),
    ],
    crewMember: CREW.map((c) => ({
      create: {
        id: crewMemberId(c.key),
        personId: crewPersonId(c.key),
        name: c.name,
        email: emailOf(c.name),
        phone: phoneOf(c.phone),
        role: c.role,
        dayRateCents: c.day,
        kitFeeCents: c.kit,
        city: c.city,
        state: "TX",
        w9OnFile: true,
        taxClassification: "INDIVIDUAL",
        ndaOnFile: true,
        notes: "Fictional crew record for the Mesquite & Main example. Job closed and paid in full.",
      },
    })),
    castMember: [
      {
        create: {
          id: castMemberId("storeemployee"),
          personId: castPersonId("storeemployee"),
          name: "Marisol Vega",
          email: emailOf("Marisol Vega"),
          phone: phoneOf("0181"),
          city: "McKinney",
          state: "TX",
          unionStatus: "NON_UNION" as const,
          notes: "Fictional on-camera talent, a flagship store associate.",
        },
      },
      {
        create: {
          id: castMemberId("homeowner"),
          personId: castPersonId("homeowner"),
          name: "Gerald Okafor",
          email: emailOf("Gerald Okafor"),
          phone: phoneOf("0182"),
          city: "Plano",
          state: "TX",
          unionStatus: "NON_UNION" as const,
          instagramHandle: "@geraldbuildsstuff",
          primaryPlatform: "INSTAGRAM" as const,
          followerCount: 6_200,
          engagementRate: 3.1,
          contentNiche: "Home workshop and woodworking projects",
          influencerTier: "NANO" as const,
          notes: "Fictional featured talent and a nano-influencer who documents his own workshop builds; one organic post included in his deal.",
        },
      },
      {
        create: {
          id: voCastMemberId,
          personId: voPersonId,
          name: "Trevor Lindqvist",
          email: "trevor.lindqvist@example.invalid",
          phone: phoneOf("0183"),
          city: "Dallas",
          state: "TX",
          unionStatus: "NON_UNION" as const,
          notes: "Fictional voice-over artist. Recorded lines in a studio session, not present on either shoot day.",
        },
      },
    ],
    contact: [
      {
        create: {
          id: contactId,
          personId: clientPersonId,
          clientId,
          name: "Rosa Delgado",
          company: clientName,
          role: "Marketing Director",
          email: "rosa.delgado@example.invalid",
          phone: phoneOf("0180"),
          nextAction: "Send the case study and testimonial ask",
          notes: "Fictional contact. Approved every cut on behalf of the ownership family.",
        },
      },
    ],

    // -------------------------------------------------------------------
    // vendor / vendorContact
    // -------------------------------------------------------------------
    vendor: VENDORS.map((v) => ({
      create: {
        id: vendorId(v.key),
        name: v.name,
        category: v.category,
        contactName: v.contact,
        email: emailOf(v.contact),
        phone: phoneOf(v.phone),
        city: "Dallas",
        state: "TX",
        preferred: v.key === "lonestar",
        categoryId: v.categoryKey ? id(`ws-category-${v.categoryKey}`) : null,
        w9OnFile: true,
        taxClassification: v.tax,
        notes: "Fictional vendor created only for the Mesquite & Main example project. Paid in full and closed out.",
      },
    })),
    vendorContact: VENDORS.map((v) => ({
      create: {
        id: vendorContactId(v.key),
        personId: vendorContactPersonId(v.key),
        vendorId: vendorId(v.key),
        roleLabel: "Booking contact",
        isPrimary: true,
      },
    })),

    // -------------------------------------------------------------------
    // project / projectMember / projectCrew / projectCast / influencerDeliverable
    // -------------------------------------------------------------------
    project: [
      {
        create: {
          id: projectId,
          clientId,
          clientName,
          contactId,
          name: "Mesquite & Main Store Reopening Campaign (Example)",
          clientLogoUrl: EXAMPLE_CLIENT_LOGOS.mesquiteMain,
          isExample: false,
          status: "closed",
          phase: "closed",
          closedAt: day(-5),
          deletedAt: day(-5),
          projectType: "broadcast + social campaign",
          poNumber: "EX-MM-CLIENTPO-001",
          agency: null,
          description:
            "Fictional :30 broadcast spot and :15 cutdown announcing Mesquite & Main Hardware's remodeled flagship store, with six 9:16 social verticals and 20 in-store stills.",
          notes: "TRAINING PROJECT: all people, companies, rates, documents, and events are fictional.",
          deliverableNotes:
            ":30 broadcast master, :15 cutdown, six 9:16 social verticals, twenty in-store stills. 13-week broadcast cycle, 12 months paid social, 90-day in-store stills window.",
          shootLocation: "McKinney, TX / Plano, TX",
          startDate: day(-75),
          endDate: day(-74),
          budgetLowCents: 6_600_000,
          budgetHighCents: 7_400_000,
          director: "Dana Whitfield (Example)",
          producer: "Theo Ramirez (Example)",
          color: "#B5653A",
        },
      },
    ],
    projectMember: [{ create: { id: id("mm-project-member"), projectId, userId, addedById: userId } }],
    projectCrew: CREW.map((c) => ({
      create: {
        id: projectCrewId(c.key),
        projectId,
        crewMemberId: crewMemberId(c.key),
        name: c.name,
        role: c.role,
        dayRateCents: c.day,
        kitFeeCents: c.kit,
        bookingStatus: "paid" as const,
        notes: "Job closed. Paid in full. Fictional example only.",
      },
    })),
    projectCast: [
      {
        create: {
          id: projectCastId("storeemployee"),
          projectId,
          castMemberId: castMemberId("storeemployee"),
          bookingStatus: "CONFIRMED" as const,
          characterName: "Flagship Store Associate",
          roleType: "PRINCIPAL" as const,
          paymentStructure: "FLAT_FEE" as const,
          totalFeeCents: 180_000,
          w9Status: "RECEIVED" as const,
          contentApprovalRequired: true,
          usageTerritory: "United States",
          usageDuration: "13-week broadcast cycle, 12 months paid social",
          usageDurationStart: "FIRST_POST_DATE" as const,
          organicSocialAllowed: true,
          paidSocialAllowed: true,
          broadcastAllowed: true,
          releaseFormStatus: "SIGNED" as const,
          travelRequired: false,
          notes: "Fictional principal talent, on camera both shoot days.",
        },
      },
      {
        create: {
          id: projectCastId("homeowner"),
          projectId,
          castMemberId: castMemberId("homeowner"),
          bookingStatus: "CONFIRMED" as const,
          characterName: "Home Workshop Customer",
          roleType: "FEATURED_EXTRA" as const,
          bookingSource: "SOCIAL_MEDIA" as const,
          paymentStructure: "FLAT_FEE" as const,
          totalFeeCents: 90_000,
          w9Status: "RECEIVED" as const,
          hasDeliverables: true,
          contentApprovalRequired: true,
          talkingPoints: "Built with materials from the remodeled flagship. Finished the project in a weekend.",
          requiredHashtags: "#MesquiteAndMainExample",
          usageTerritory: "United States",
          usageDuration: "13-week broadcast cycle, 12 months paid social",
          usageDurationStart: "FIRST_POST_DATE" as const,
          organicSocialAllowed: true,
          paidSocialAllowed: true,
          broadcastAllowed: true,
          releaseFormStatus: "SIGNED" as const,
          notes: "Fictional featured talent, workshop day. Also shares one organic post of his finished project.",
        },
      },
      {
        create: {
          id: voProjectCastId,
          projectId,
          castMemberId: voCastMemberId,
          bookingStatus: "CONFIRMED" as const,
          characterName: "Voice Over",
          roleType: "VOICE_OVER" as const,
          paymentStructure: "FLAT_FEE" as const,
          totalFeeCents: 110_000,
          w9Status: "RECEIVED" as const,
          usageTerritory: "United States",
          usageDuration: "13-week broadcast cycle, 12 months paid social",
          usageDurationStart: "FIRST_POST_DATE" as const,
          organicSocialAllowed: true,
          paidSocialAllowed: true,
          broadcastAllowed: true,
          releaseFormStatus: "SIGNED" as const,
          travelRequired: false,
          notes: "Fictional voice-over artist, recorded in a studio session during post.",
        },
      },
    ],
    influencerDeliverable: [
      {
        create: {
          id: id("mm-influencer-post-1"),
          projectCastId: projectCastId("homeowner"),
          platform: "INSTAGRAM" as const,
          format: "IG_FEED_POST" as const,
          description: "One organic post: the finished home workshop build, built with flagship materials.",
          durationSpec: "n/a",
          aspectRatio: "4:5",
          talkingPoints: "Built with materials from the remodeled flagship store.",
          requiredHashtags: "#MesquiteAndMainExample",
          requiredDisclosure: "#ad",
          draftDueDate: day(-45),
          goLiveDate: day(-30),
          status: "CLOSED" as const,
        },
      },
    ],

    // -------------------------------------------------------------------
    // location / locationPhoto / locationAgreement / projectLocation
    // -------------------------------------------------------------------
    location: [
      {
        create: {
          id: flagshipLocationId,
          name: "Mesquite & Main Flagship Store (Example)",
          address: "1420 Redbud Commons (Example)",
          city: "McKinney",
          state: "TX",
          zip: "75069",
          region: "DFW",
          description: "Fictional remodeled flagship hardware store with a new storefront, reorganized aisles, and a loading dock.",
          contactName: "Glenn Ashworth",
          contactEmail: "glenn.ashworth@example.invalid",
          contactPhone: phoneOf("0189"),
          amenities: ["customer parking lot", "loading dock", "retail floor power"],
          dayRateCents: 0,
          status: "WRAPPED",
          notes: "Training location only. Do not contact or travel to this address. Client-owned property, no location fee.",
        },
      },
      {
        create: {
          id: workshopLocationId,
          name: "Customer Home Workshop (Example)",
          address: "2207 Bell Meadow Drive (Example)",
          city: "Plano",
          state: "TX",
          zip: "75075",
          region: "DFW",
          description: "Fictional finished home workshop, garage conversion with a customer's completed woodworking project.",
          contactName: "Gerald Okafor",
          contactEmail: "gerald.okafor@example.invalid",
          contactPhone: phoneOf("0182"),
          amenities: ["driveway parking", "garage power", "quiet residential street"],
          dayRateCents: 150_000,
          status: "WRAPPED",
          notes: "Training location only. Do not contact or travel to this address.",
        },
      },
    ],
    locationPhoto: [
      { create: { id: id("mm-location-photo-flagship"), locationId: flagshipLocationId, url: ASSET("location-flagship.jpg"), caption: "Mesquite & Main flagship store, main aisle", sortOrder: 0 } },
      { create: { id: id("mm-location-photo-workshop"), locationId: workshopLocationId, url: ASSET("location-workshop.jpg"), caption: "Customer home workshop, pegboard wall and bench", sortOrder: 0 } },
    ],
    locationAgreement: [
      { create: { id: id("mm-location-agreement-flagship"), locationId: flagshipLocationId, fileName: "flagship-location-agreement.html", fileUrl: ASSET("location-agreement-flagship.html"), fileType: "text/html", status: "SIGNED" } },
      { create: { id: id("mm-location-agreement-workshop"), locationId: workshopLocationId, fileName: "workshop-location-agreement.html", fileUrl: ASSET("location-agreement-workshop.html"), fileType: "text/html", status: "SIGNED" } },
    ],
    projectLocation: [
      {
        create: {
          id: id("mm-project-location-flagship"),
          projectId,
          locationId: flagshipLocationId,
          role: "Flagship reveal, aisle coverage, and reopening signage",
          status: "RELEASED",
          shootStartAt: day(-75),
          shootEndAt: day(-75),
          notes: "Storefront signage installed the morning of the shoot.",
        },
      },
      {
        create: {
          id: id("mm-project-location-workshop"),
          projectId,
          locationId: workshopLocationId,
          role: "Customer testimonial and finished workshop project",
          status: "RELEASED",
          shootStartAt: day(-74),
          shootEndAt: day(-74),
          notes: "Coordinate driveway parking with the homeowner before load-in.",
        },
      },
    ],

    // -------------------------------------------------------------------
    // projectEquipment
    // -------------------------------------------------------------------
    projectEquipment: [
      { create: { id: id("mm-equipment-camera"), projectId, name: "Cinema Camera Package (A/B bodies)", category: "Camera", quantity: 2, dailyRateCents: 130_000, notes: "Matched A/B bodies with media and power." } },
      { create: { id: id("mm-equipment-lenses"), projectId, name: "24-70mm zoom + 35mm prime set", category: "Lenses", quantity: 1, dailyRateCents: 40_000, notes: "Prime lens for the workshop interview coverage." } },
      { create: { id: id("mm-equipment-lighting"), projectId, name: "LED lighting + grip package", category: "Lighting", quantity: 1, dailyRateCents: 110_000, notes: "Daylight-balanced kit for the storefront and garage interior." } },
      { create: { id: id("mm-equipment-sound"), projectId, name: "Boom + wireless lavalier package", category: "Sound", quantity: 1, dailyRateCents: 28_000, notes: "Two wireless channels for the associate and the homeowner." } },
    ],

    // -------------------------------------------------------------------
    // booking: one PERSON booking per crew member and per cast member.
    // -------------------------------------------------------------------
    booking: [
      ...CREW.map((c) => ({
        create: {
          id: id(`mm-booking-crew-${c.key}`),
          projectId,
          resourceType: "PERSON" as const,
          resourceId: crewPersonId(c.key),
          crewMemberId: crewMemberId(c.key),
          status: "CONFIRMED" as const,
          startsAt: c.scoutDay ? day(-80) : day(-75),
          endsAt: day(-74),
          rateCents: c.day * daysWorked(c.scoutDay),
          currency: "USD",
          notes: c.scoutDay
            ? "Fictional booking across the tech scout and both shoot days."
            : "Fictional booking for both shoot days.",
        },
      })),
      {
        create: {
          id: id("mm-booking-cast-storeemployee"),
          projectId,
          resourceType: "PERSON",
          resourceId: castPersonId("storeemployee"),
          castMemberId: castMemberId("storeemployee"),
          status: "CONFIRMED",
          startsAt: day(-75),
          endsAt: day(-75),
          rateCents: 180_000,
          currency: "USD",
          notes: "Fictional booking for the flagship store associate, shoot day 1.",
        },
      },
      {
        create: {
          id: id("mm-booking-cast-homeowner"),
          projectId,
          resourceType: "PERSON",
          resourceId: castPersonId("homeowner"),
          castMemberId: castMemberId("homeowner"),
          status: "CONFIRMED",
          startsAt: day(-74),
          endsAt: day(-74),
          rateCents: 90_000,
          currency: "USD",
          notes: "Fictional booking for the home workshop customer, shoot day 2.",
        },
      },
      {
        create: {
          id: id("mm-booking-cast-vo"),
          projectId,
          resourceType: "PERSON",
          resourceId: voPersonId,
          castMemberId: voCastMemberId,
          status: "CONFIRMED",
          startsAt: day(-73),
          endsAt: day(-73),
          rateCents: 110_000,
          currency: "USD",
          notes: "Fictional booking for the voice-over studio session during post.",
        },
      },
    ],

    // -------------------------------------------------------------------
    // scheduleDay (tech scout + both shoot days) / assignments
    // -------------------------------------------------------------------
    scheduleDay: [
      {
        create: {
          id: scoutDayId,
          projectId,
          date: day(-80),
          startTime: "09:00",
          wrapTime: "13:00",
          locationId: flagshipLocationId,
          locationName: "Mesquite & Main Flagship Store (Example)",
          locationAddress: "1420 Redbud Commons (Example), McKinney, TX 75069",
          label: "Tech scout",
          holdStatus: "confirmed",
          notes: "Walked both locations with camera, gaffer, key grip, art, and production.",
        },
      },
      {
        create: {
          id: shootDay1Id,
          projectId,
          date: day(-75),
          startTime: "07:00",
          wrapTime: "18:00",
          locationId: flagshipLocationId,
          locationName: "Mesquite & Main Flagship Store (Example)",
          locationAddress: "1420 Redbud Commons (Example), McKinney, TX 75069",
          label: "Shoot day 1: flagship reveal",
          holdStatus: "confirmed",
          notes: "Storefront reveal, aisle coverage, and in-store stills.",
        },
      },
      {
        create: {
          id: shootDay2Id,
          projectId,
          date: day(-74),
          startTime: "07:00",
          wrapTime: "16:00",
          locationId: workshopLocationId,
          locationName: "Customer Home Workshop (Example)",
          locationAddress: "2207 Bell Meadow Drive (Example), Plano, TX 75075",
          label: "Shoot day 2: home workshop",
          holdStatus: "confirmed",
          notes: "Customer testimonial and finished workshop project coverage.",
        },
      },
    ],
    scheduleCrewAssignment: CREW.filter((c) => c.scoutDay).map((c) => ({
      create: {
        id: id(`mm-schedule-crew-${c.key}`),
        scheduleDayId: scoutDayId,
        crewMemberId: crewMemberId(c.key),
        name: c.name,
        role: c.role,
        callTime: "09:00",
        rateCents: c.day,
      },
    })),
    scheduleEquipmentAssignment: [
      { create: { id: id("mm-schedule-equipment-camera"), scheduleDayId: scoutDayId, itemName: "Cinema camera package + prime set", category: "Camera", quantity: 1, dailyRateCents: 170_000, notes: "Walked both locations to confirm coverage plan." } },
      { create: { id: id("mm-schedule-equipment-lighting"), scheduleDayId: scoutDayId, itemName: "LED lighting + grip package", category: "Lighting", quantity: 1, dailyRateCents: 110_000, notes: "Tested daylight balance against the garage interior." } },
    ],

    // -------------------------------------------------------------------
    // callSheet + children (both shoot days, sent)
    // -------------------------------------------------------------------
    callSheet: [
      {
        create: {
          id: id("mm-call-sheet-day1"),
          projectId,
          scheduleDayId: shootDay1Id,
          shootDate: day(-75),
          callTime: "7:00 AM",
          wrapTime: "6:00 PM",
          locationId: flagshipLocationId,
          locationName: "Mesquite & Main Flagship Store (Example)",
          locationAddress: "1420 Redbud Commons (Example), McKinney, TX 75069",
          parkingNotes: "Crew parking along the north side of the customer lot. Keep the loading dock lane clear.",
          weatherSummary: "Clear",
          weatherTemp: "74°F",
          sunrise: "7:12 AM",
          sunset: "7:34 PM",
          lunchTime: "12:30 PM",
          hospitalName: "Redbud Regional Medical Center (Example)",
          hospitalAddress: "1500 Training Way (Example), McKinney, TX",
          hospitalPhone: phoneOf("0188"),
          hospitalDistance: "5 minutes",
          status: "sent",
          generalNotes: "All records and contact details on this call sheet are fictional training data.",
          specialInstructions: "Reopening signage installed at 6:30 AM. Keep the customer entrance clear until doors open at 9:00 AM.",
          equipmentCamera: "A/B cinema bodies, 24-70mm zoom, 35mm prime",
          equipmentLighting: "LED package, daylight-balanced fill",
          equipmentGrip: "C-stands, doorway dolly, cable ramps for the retail floor",
          equipmentNotes: "Cable-cover every run across the customer walkway.",
        },
      },
      {
        create: {
          id: id("mm-call-sheet-day2"),
          projectId,
          scheduleDayId: shootDay2Id,
          shootDate: day(-74),
          callTime: "7:00 AM",
          wrapTime: "4:00 PM",
          locationId: workshopLocationId,
          locationName: "Customer Home Workshop (Example)",
          locationAddress: "2207 Bell Meadow Drive (Example), Plano, TX 75075",
          parkingNotes: "Crew parking on the street. Keep the driveway clear for the grip truck.",
          weatherSummary: "Partly cloudy",
          weatherTemp: "70°F",
          sunrise: "7:11 AM",
          sunset: "7:33 PM",
          lunchTime: "12:00 PM",
          hospitalName: "Bell Meadow Community Hospital (Example)",
          hospitalAddress: "800 Training Way (Example), Plano, TX",
          hospitalPhone: phoneOf("0188"),
          hospitalDistance: "7 minutes",
          status: "sent",
          generalNotes: "All records and contact details on this call sheet are fictional training data.",
          specialInstructions: "Garage door stays open for daylight fill until the interview setup.",
          equipmentCamera: "A/B cinema bodies, 35mm prime",
          equipmentLighting: "LED package, negative fill",
          equipmentGrip: "C-stands, low-mode kit",
          equipmentNotes: "Quiet residential street. Keep generator noise to a minimum.",
        },
      },
    ],
    crewCall: CREW.flatMap((c) => [
      {
        create: {
          id: id(`mm-crew-call-day1-${c.key}`),
          callSheetId: id("mm-call-sheet-day1"),
          crewMemberId: crewMemberId(c.key),
          name: c.name,
          role: c.role,
          callTime: c.key === "hmu" ? "6:30 AM" : "7:00 AM",
          notes: c.key === "hmu" ? "Early call to prep the store associate before doors open." : null,
        },
      },
      {
        create: {
          id: id(`mm-crew-call-day2-${c.key}`),
          callSheetId: id("mm-call-sheet-day2"),
          crewMemberId: crewMemberId(c.key),
          name: c.name,
          role: c.role,
          callTime: "7:00 AM",
        },
      },
    ]),
    callSheetKeyContact: [
      { create: { id: id("mm-callsheet-keycontact-day1"), callSheetId: id("mm-call-sheet-day1"), role: "Producer", name: "Theo Ramirez", phone: phoneOf("0178"), email: "theo.ramirez@example.invalid" } },
      { create: { id: id("mm-callsheet-keycontact-day2"), callSheetId: id("mm-call-sheet-day2"), role: "Producer", name: "Theo Ramirez", phone: phoneOf("0178"), email: "theo.ramirez@example.invalid" } },
    ],
    callSheetCastCall: [
      { create: { id: id("mm-callsheet-castcall-day1"), callSheetId: id("mm-call-sheet-day1"), castMemberId: castMemberId("storeemployee"), characterName: "Flagship Store Associate", actorName: "Marisol Vega", pickupTime: null, hmuCall: "6:45 AM", onSetCall: "7:30 AM", scenes: "1, 2, 3", notes: "Branded apron provided by wardrobe." } },
      { create: { id: id("mm-callsheet-castcall-day2"), callSheetId: id("mm-call-sheet-day2"), castMemberId: castMemberId("homeowner"), characterName: "Home Workshop Customer", actorName: "Gerald Okafor", pickupTime: null, hmuCall: "8:00 AM", onSetCall: "8:30 AM", scenes: "4, 5", notes: "Self-arrival, own residence." } },
    ],
    callSheetMeal: [
      { create: { id: id("mm-callsheet-meal-day1"), callSheetId: id("mm-call-sheet-day1"), meal: "Lunch", time: "12:30 PM", vendor: "Blue Bonnet Catering (Example)", notes: "Vegetarian option labeled separately." } },
      { create: { id: id("mm-callsheet-meal-day2"), callSheetId: id("mm-call-sheet-day2"), meal: "Lunch", time: "12:00 PM", vendor: "Blue Bonnet Catering (Example)", notes: "Boxed lunches, residential street." } },
    ],
    callSheetVehicle: [
      { create: { id: id("mm-callsheet-vehicle-day1"), callSheetId: id("mm-call-sheet-day1"), vehicle: "Grip truck, 5-ton", assignment: "Equipment load-in and load-out", driver: "Alex Kim (Example)" } },
    ],
    callSheetNote: [
      { create: { id: id("mm-callsheet-note-day1"), callSheetId: id("mm-call-sheet-day1"), body: "Confirm reopening signage is installed and level before the storefront reveal shot.", checked: true } },
      { create: { id: id("mm-callsheet-note-day2"), callSheetId: id("mm-call-sheet-day2"), body: "Confirm homeowner's finished project is staged before the interview setup.", checked: true } },
    ],
    callSheetEmergencyContact: [
      { create: { id: id("mm-callsheet-emergency-day1"), callSheetId: id("mm-call-sheet-day1"), sortOrder: 0, label: "Nearest emergency room (5 minutes)", info: "Redbud Regional Medical Center (Example), +1 214 555 0188" } },
      { create: { id: id("mm-callsheet-emergency-day2"), callSheetId: id("mm-call-sheet-day2"), sortOrder: 0, label: "Nearest emergency room (7 minutes)", info: "Bell Meadow Community Hospital (Example), +1 214 555 0188" } },
    ],

    // -------------------------------------------------------------------
    // talentCallSheet / talentCall (both days, sent)
    // -------------------------------------------------------------------
    talentCallSheet: [
      {
        create: {
          id: id("mm-talent-callsheet-day1"),
          projectId,
          scheduleDayId: shootDay1Id,
          shootDate: day(-75),
          generalCallTime: "7:30 AM",
          wrapTime: "6:00 PM",
          locationName: "Mesquite & Main Flagship Store (Example)",
          locationAddress: "1420 Redbud Commons (Example), McKinney, TX 75069",
          locationId: flagshipLocationId,
          talentEntrance: "Employee entrance, rear of store",
          parkingNotes: "Employee lot, validated by production.",
          holdingLocation: "Break room, converted to a talent holding room",
          mealInfo: "Lunch at 12:30 PM, vegetarian option available",
          wardrobeNotes: "Branded apron for the store associate, provided by wardrobe.",
          generalNotes: "Fictional training talent call sheet.",
          hospitalName: "Redbud Regional Medical Center (Example)",
          hospitalAddress: "1500 Training Way (Example), McKinney, TX",
          hospitalPhone: phoneOf("0188"),
          hospitalDistance: "5 minutes",
          brandRepName: "Rosa Delgado",
          brandRepPhone: phoneOf("0180"),
          status: "sent",
        },
      },
      {
        create: {
          id: id("mm-talent-callsheet-day2"),
          projectId,
          scheduleDayId: shootDay2Id,
          shootDate: day(-74),
          generalCallTime: "8:00 AM",
          wrapTime: "4:00 PM",
          locationName: "Customer Home Workshop (Example)",
          locationAddress: "2207 Bell Meadow Drive (Example), Plano, TX 75075",
          locationId: workshopLocationId,
          talentEntrance: "Front door",
          parkingNotes: "Own residence.",
          holdingLocation: "Living room, converted to a talent holding room",
          mealInfo: "Lunch at 12:00 PM, boxed lunches",
          wardrobeNotes: "Homeowner wears his own clothing, confirmed with wardrobe.",
          generalNotes: "Fictional training talent call sheet.",
          hospitalName: "Bell Meadow Community Hospital (Example)",
          hospitalAddress: "800 Training Way (Example), Plano, TX",
          hospitalPhone: phoneOf("0188"),
          hospitalDistance: "7 minutes",
          brandRepName: "Rosa Delgado",
          brandRepPhone: phoneOf("0180"),
          status: "sent",
        },
      },
    ],
    talentCall: [
      { create: { id: id("mm-talent-call-storeemployee"), talentCallSheetId: id("mm-talent-callsheet-day1"), castMemberId: castMemberId("storeemployee"), name: "Marisol Vega", characterName: "Flagship Store Associate", roleType: "PRINCIPAL", callTime: "6:45 AM", hmuTime: "6:45 AM", onSetTime: "7:30 AM", scenes: "1, 2, 3" } },
      { create: { id: id("mm-talent-call-homeowner"), talentCallSheetId: id("mm-talent-callsheet-day2"), castMemberId: castMemberId("homeowner"), name: "Gerald Okafor", characterName: "Home Workshop Customer", roleType: "FEATURED_EXTRA", callTime: "8:00 AM", hmuTime: "8:00 AM", onSetTime: "8:30 AM", scenes: "4, 5" } },
    ],

    // -------------------------------------------------------------------
    // shotList / shot / shotCastAssignment
    // -------------------------------------------------------------------
    shotList: [
      { create: { id: id("mm-shotlist-day1"), projectId, scheduleDayId: shootDay1Id, locationId: flagshipLocationId, title: "Day 1: Flagship Reveal", sceneNumber: "1-3", description: "Storefront reveal, aisle coverage, and the associate's line.", workflowStatus: "DELIVERED" } },
      { create: { id: id("mm-shotlist-day2"), projectId, scheduleDayId: shootDay2Id, locationId: workshopLocationId, title: "Day 2: Home Workshop", sceneNumber: "4-5", description: "Customer testimonial and finished workshop project.", workflowStatus: "DELIVERED" } },
    ],
    shot: [
      { create: { id: id("mm-shot-1a"), shotListId: id("mm-shotlist-day1"), locationId: flagshipLocationId, shotNumber: "1A", size: "WS", movement: "Static", angle: "Low", lens: "24mm", description: "Storefront reveal as the new signage catches morning light.", completed: true, sortOrder: 0 } },
      { create: { id: id("mm-shot-2a"), shotListId: id("mm-shotlist-day1"), locationId: flagshipLocationId, shotNumber: "2A", size: "MS", movement: "Tracking", angle: "Eye Level", lens: "35mm", description: "Aisle coverage as customers browse the reorganized floor.", completed: true, sortOrder: 1 } },
      { create: { id: id("mm-shot-3a"), shotListId: id("mm-shotlist-day1"), locationId: flagshipLocationId, shotNumber: "3A", size: "MCU", movement: "Static", angle: "Eye Level", lens: "50mm", description: "Store associate delivers the reopening line to camera.", completed: true, sortOrder: 2 } },
      { create: { id: id("mm-shot-4a"), shotListId: id("mm-shotlist-day2"), locationId: workshopLocationId, shotNumber: "4A", size: "WS", movement: "Static", angle: "Eye Level", lens: "24mm", description: "Wide of the finished home workshop project.", completed: true, sortOrder: 0 } },
      { create: { id: id("mm-shot-5a"), shotListId: id("mm-shotlist-day2"), locationId: workshopLocationId, shotNumber: "5A", size: "MCU", movement: "Push In", angle: "Eye Level", lens: "35mm", description: "Homeowner's testimonial on the finished project.", completed: true, sortOrder: 1 } },
    ],
    shotCastAssignment: [
      { create: { id: id("mm-shotcast-storeemployee-3a"), shotId: id("mm-shot-3a"), projectCastId: projectCastId("storeemployee"), notes: "Store associate delivers the reopening line." } },
      { create: { id: id("mm-shotcast-homeowner-5a"), shotId: id("mm-shot-5a"), projectCastId: projectCastId("homeowner"), notes: "Homeowner delivers the finished-project testimonial." } },
    ],

    // -------------------------------------------------------------------
    // shootDaySchedule / scheduleBlock (both days)
    // -------------------------------------------------------------------
    shootDaySchedule: [
      { create: { id: id("mm-shootday-schedule-day1"), projectId, scheduleDayId: shootDay1Id, callSheetId: id("mm-call-sheet-day1"), talentCallSheetId: id("mm-talent-callsheet-day1"), title: "Day 1 live schedule", status: "LIVE", notes: "Executed as scheduled." } },
      { create: { id: id("mm-shootday-schedule-day2"), projectId, scheduleDayId: shootDay2Id, callSheetId: id("mm-call-sheet-day2"), talentCallSheetId: id("mm-talent-callsheet-day2"), title: "Day 2 live schedule", status: "LIVE", notes: "Executed as scheduled." } },
    ],
    scheduleBlock: [
      { create: { id: id("mm-block-day1-call"), shootDayScheduleId: id("mm-shootday-schedule-day1"), blockType: "CREW_CALL", startTime: "07:00", endTime: "07:30", title: "Crew call and breakfast", sortOrder: 0 } },
      { create: { id: id("mm-block-day1-safety"), shootDayScheduleId: id("mm-shootday-schedule-day1"), blockType: "SAFETY_MEETING", startTime: "07:30", endTime: "07:45", title: "Safety briefing: forklift and cable routes", sortOrder: 1 } },
      { create: { id: id("mm-block-day1-reveal"), shootDayScheduleId: id("mm-shootday-schedule-day1"), blockType: "SHOT", startTime: "08:00", endTime: "09:30", title: "Storefront reveal", sortOrder: 2, shotId: id("mm-shot-1a"), locationId: flagshipLocationId } },
      { create: { id: id("mm-block-day1-aisle"), shootDayScheduleId: id("mm-shootday-schedule-day1"), blockType: "SHOT", startTime: "09:45", endTime: "12:00", title: "Aisle coverage", sortOrder: 3, shotId: id("mm-shot-2a"), locationId: flagshipLocationId } },
      { create: { id: id("mm-block-day1-lunch"), shootDayScheduleId: id("mm-shootday-schedule-day1"), blockType: "MEAL_BREAK", startTime: "12:30", endTime: "13:15", title: "Lunch", sortOrder: 4 } },
      { create: { id: id("mm-block-day1-wrap"), shootDayScheduleId: id("mm-shootday-schedule-day1"), blockType: "WRAP_LOAD_OUT", startTime: "17:30", endTime: "18:00", title: "Media verify and load-out", sortOrder: 5 } },
      { create: { id: id("mm-block-day2-call"), shootDayScheduleId: id("mm-shootday-schedule-day2"), blockType: "CREW_CALL", startTime: "07:00", endTime: "07:30", title: "Crew call", sortOrder: 0 } },
      { create: { id: id("mm-block-day2-testimonial"), shootDayScheduleId: id("mm-shootday-schedule-day2"), blockType: "SHOT", startTime: "09:00", endTime: "11:30", title: "Homeowner testimonial", sortOrder: 1, shotId: id("mm-shot-5a"), locationId: workshopLocationId } },
      { create: { id: id("mm-block-day2-lunch"), shootDayScheduleId: id("mm-shootday-schedule-day2"), blockType: "MEAL_BREAK", startTime: "12:00", endTime: "12:45", title: "Lunch", sortOrder: 2 } },
      { create: { id: id("mm-block-day2-wrap"), shootDayScheduleId: id("mm-shootday-schedule-day2"), blockType: "WRAP_LOAD_OUT", startTime: "15:30", endTime: "16:00", title: "Media verify and load-out", sortOrder: 3 } },
    ],

    // -------------------------------------------------------------------
    // taskBoard / task / taskChecklistItem
    // -------------------------------------------------------------------
    taskBoard: [{ create: { id: id("mm-taskboard"), projectId, columns: ["To Do", "In Progress", "Review", "Done"] } }],
    task: [
      { create: { id: id("mm-task-signage"), boardId: id("mm-taskboard"), title: "Confirm reopening signage installed before the reveal shot", description: "Fictional training task.", status: "Done", position: 0, priority: "high", department: "Production", dueDate: day(-75), isCritical: true } },
      { create: { id: id("mm-task-claims"), boardId: id("mm-taskboard"), title: "Lock reopening promotion claim wording with legal", description: "Fictional training task.", status: "Done", position: 1, priority: "critical", department: "Client", dueDate: day(-78), isCritical: true } },
      { create: { id: id("mm-task-voscript"), boardId: id("mm-taskboard"), title: "Send VO script to Trevor ahead of the studio session", description: "Fictional training task.", status: "Done", position: 2, priority: "medium", department: "Post", dueDate: day(-74), isCritical: false } },
      { create: { id: id("mm-task-traffic"), boardId: id("mm-taskboard"), title: "Deliver masters to the station traffic desk", description: "Fictional training task.", status: "Done", position: 3, priority: "high", department: "Post", dueDate: day(-44), isCritical: false } },
      { create: { id: id("mm-task-wrap"), boardId: id("mm-taskboard"), title: "Compile the wrap packet and close the project", description: "Fictional training task.", status: "Done", position: 4, priority: "medium", department: "Production", dueDate: day(-5), isCritical: false } },
    ],
    taskChecklistItem: [
      { create: { id: id("mm-taskcheck-claims"), taskId: id("mm-task-claims"), text: "Confirm legal cleared the exact reopening promotion wording", completed: true } },
    ],

    // -------------------------------------------------------------------
    // safetyPlan + children
    // -------------------------------------------------------------------
    safetyPlan: [
      {
        create: {
          id: id("mm-safety-plan"),
          projectId,
          hospitalName: "Redbud Regional Medical Center (Example)",
          hospitalAddress: "1500 Training Way (Example), McKinney, TX",
          hospitalPhone: phoneOf("0188"),
          hospitalDistance: "5 minutes",
          evacuationPlan: "Exit through the customer entrance or loading dock and assemble in the marked crew parking area.",
          emergencyContacts: [
            { name: "Theo Ramirez", role: "Producer", phone: phoneOf("0178") },
            { name: "Boone Castellano", role: "Gaffer, set electrical lead", phone: phoneOf("0173") },
            { name: "Glenn Ashworth", role: "Flagship store manager", phone: phoneOf("0189") },
            { name: "Redbud Regional Medical Center (Example)", role: "Nearest emergency room (5 minutes)", phone: phoneOf("0188") },
          ],
          insuranceNotes: "Fictional general-liability and rented-equipment coverage example.",
          briefingDocument: "Review forklift-traffic and cable routes at the 7:30 safety meeting.",
          notes: "Training data only. Both shoot days completed without incident.",
        },
      },
    ],
    safetyRisk: [
      { create: { id: id("mm-safety-risk-forklift"), safetyPlanId: id("mm-safety-plan"), sequence: "Flagship aisle coverage", description: "Stockroom forklift and pallet-jack traffic near camera positions.", severity: "HIGH", mitigation: "Certified forklift spotter present for all camera moves near the stockroom.", status: "MITIGATED", sortOrder: 0 } },
      { create: { id: id("mm-safety-risk-cables"), safetyPlanId: id("mm-safety-plan"), sequence: "Flagship interior coverage", description: "Cables and stands in a public, occupied retail floor.", severity: "MEDIUM", mitigation: "Cable-cover every run across the customer walkway.", status: "MITIGATED", sortOrder: 1 } },
      { create: { id: id("mm-safety-risk-tools"), safetyPlanId: id("mm-safety-plan"), sequence: "Home workshop coverage", description: "Power tools and workshop equipment near camera and talent.", severity: "MEDIUM", mitigation: "Homeowner powered down all tools before any camera-adjacent take.", status: "ACCEPTED", sortOrder: 2 } },
    ],
    safetyEquipment: [
      { create: { id: id("mm-safety-equipment-extinguisher"), safetyPlanId: id("mm-safety-plan"), item: "Fire extinguisher, ABC 5lb", quantity: 2, sourced: true, assignedTo: "Key Grip" } },
      { create: { id: id("mm-safety-equipment-firstaid"), safetyPlanId: id("mm-safety-plan"), item: "First-aid kit, on-set", quantity: 1, sourced: true, assignedTo: "Producer" } },
    ],
    safetyCertification: [
      { create: { id: id("mm-safety-cert-forklift"), safetyPlanId: id("mm-safety-plan"), crewMemberId: crewMemberId("keygrip"), personName: "Renata Osei", certType: "Forklift spotter", certNumber: "EX-FLS-5521", expirationDate: nowOffset(300 * DAY_MS) } },
      { create: { id: id("mm-safety-cert-firstaid"), safetyPlanId: id("mm-safety-plan"), crewMemberId: crewMemberId("pm"), personName: "Theo Ramirez", certType: "First Aid / CPR", certNumber: "EX-FA-2287", expirationDate: nowOffset(400 * DAY_MS) } },
    ],
    safetyFile: [
      { create: { id: id("mm-safety-file-briefing"), safetyPlanId: id("mm-safety-plan"), category: "OTHER", fileName: "mesquite-main-safety-briefing.md", fileUrl: ASSET("safety-briefing.md"), fileType: "text/markdown", notes: "Fictional safety briefing notes for both shoot days." } },
      { create: { id: id("mm-safety-file-insurance"), safetyPlanId: id("mm-safety-plan"), category: "INSURANCE", fileName: "mesquite-main-insurance-summary.md", fileUrl: ASSET("insurance-summary.md"), fileType: "text/markdown", notes: "Fictional certificate of insurance summary for both shoot days." } },
    ],

    // -------------------------------------------------------------------
    // brief / treatment / treatmentSlide / script / referenceItem
    // -------------------------------------------------------------------
    brief: [
      {
        create: {
          id: id("mm-brief"),
          createdAt: ctx.projectCreatedAt.mesquiteMain,
          updatedAt: ctx.projectCreatedAt.mesquiteMain,
          clientId,
          projectId,
          status: "promoted",
          title: "Mesquite & Main Store Reopening Campaign (Example)",
          summary: scopeSummary,
          rawText:
            "Mesquite & Main Hardware just finished remodeling our McKinney flagship and we want to announce it with a :30 broadcast spot and a :15 cutdown, plus social verticals and in-store stills. We want the storefront reveal, a real store associate, and a customer testimonial from someone who built something with our materials. Deliverables: :30 master, :15 cutdown, six 9:16 verticals, twenty still pulls. Budget target is roughly $68,500.",
          market: "North Texas",
          projectTypeHint: "broadcast + social campaign",
          agency: null,
          targetStartDate: day(-75),
          targetEndDate: day(-74),
          contactId,
          createdById: userId,
          source: "UPLOAD",
          clientName,
          primaryContactName: "Rosa Delgado",
          primaryContactEmail: "rosa.delgado@example.invalid",
          primaryContactPhone: phoneOf("0180"),
          budgetKnown: true,
          budgetHintCents: CONTRACTED_BASE_CENTS,
        },
      },
    ],
    treatment: [
      {
        create: {
          id: id("mm-treatment"),
          projectId,
          version: 1,
          title: "Mesquite & Main: Rebuilt By The Neighborhood",
          status: "APPROVED",
          content: "A warm, grounded reopening film built from craft, daylight, and real North Texas customers.",
          createdBy: "example-seed",
          clientName,
          partnershipCredit: "Mesquite & Main Hardware (Example)",
          directorName: "Dana Whitfield",
          directorRole: "Director",
          tagline: "Rebuilt by the neighborhood.",
        },
      },
    ],
    treatmentSlide: [
      {
        create: {
          id: id("mm-treatment-cover"),
          treatmentId: id("mm-treatment"),
          slotKey: "cover",
          layoutType: "COVER",
          sortOrder: 0,
          kicker: "Mesquite & Main, flagship reopening",
          heading: "Rebuilt by the neighborhood",
          body: "A :30 reopening film built from craft, daylight, and real North Texas customers.",
          content: {
            titleTop: "Rebuilt",
            titleAccent: "By The",
            titleBottom: "Neighborhood",
            primaryTagline: "A flagship reopening film for Mesquite & Main Hardware (Example)",
            secondaryTagline: "Directed by Dana Whitfield (Example)",
          },
        },
      },
      {
        create: {
          id: id("mm-treatment-stats"),
          treatmentId: id("mm-treatment"),
          slotKey: "stats",
          layoutType: "STATS_COLUMN",
          sortOrder: 1,
          kicker: "By the numbers",
          heading: "What the reopening is made of",
          body: "Fourteen stores, one remodel, one neighborhood.",
          content: {
            stats: [
              { num: "14", label: "North Texas stores" },
              { num: "2", label: "shoot days" },
              { num: "1", label: "remodeled flagship" },
            ],
          },
        },
      },
      {
        create: {
          id: id("mm-treatment-numbered"),
          treatmentId: id("mm-treatment"),
          slotKey: "numbered",
          layoutType: "NUMBERED_LIST",
          sortOrder: 2,
          kicker: "The story",
          heading: "Three beats, one reopening",
          body: "The reveal, the aisle, the finished project.",
          content: {
            items: [
              "Open on the flagship's new facade at first light",
              "Follow a store associate through the remodeled aisles",
              "Land on a customer's finished home workshop project",
            ],
            tagline: "Three beats, one reopening.",
          },
        },
      },
      {
        create: {
          id: id("mm-treatment-testitems"),
          treatmentId: id("mm-treatment"),
          slotKey: "principles",
          layoutType: "TEST_ITEMS",
          sortOrder: 3,
          kicker: "Creative principles",
          heading: "What the camera protects",
          body: "Craft, contrast, and a real North Texas morning.",
          content: {
            items: [
              { header: "Craft vs. convenience", tagline: "Contrast is the story", desc: "Hand tools and finished woodwork against the store's organized new aisles." },
              { header: "Neighbors, not actors", tagline: "Local feel", desc: "Cast reads like the real North Texas customers and staff." },
              { header: "Daylight first", tagline: "Practical light", desc: "Storefront and workshop both lean on natural daylight, not stage lighting." },
            ],
            safetyNote: "Stockroom forklift traffic stays clear of camera positions at all times.",
          },
        },
      },
      {
        create: {
          id: id("mm-treatment-three"),
          treatmentId: id("mm-treatment"),
          slotKey: "vision",
          layoutType: "THREE_COLUMN",
          sortOrder: 4,
          kicker: "Visual language",
          heading: "Look, sound, pace",
          body: "Warm daylight, tactile sound, a patient camera.",
          content: {
            columns: [
              { title: "Look", text: "Warm daylight against the store's new signage colors, handheld texture in the workshop." },
              { title: "Sound", text: "Register beeps, hand tools, a warm acoustic cue." },
              { title: "Pace", text: "Patient store open, a quicker workshop montage, settle on the reopening line." },
            ],
          },
        },
      },
      {
        create: {
          id: id("mm-treatment-schedule"),
          treatmentId: id("mm-treatment"),
          slotKey: "schedule",
          layoutType: "SCHEDULE_GRID",
          sortOrder: 5,
          kicker: "Production calendar",
          heading: "Scout to shoot",
          body: "One tech scout, two shoot days.",
          content: {
            prep: [{ title: "Tech scout", date: day(-80).toISOString().slice(0, 10), desc: "Walk both locations with camera, gaffer, key grip, art, and production" }],
            shoot: [
              { title: "Shoot day 1", date: day(-75).toISOString().slice(0, 10), desc: "Flagship store, McKinney: reopening reveal and associate coverage" },
              { title: "Shoot day 2", date: day(-74).toISOString().slice(0, 10), desc: "Customer home workshop, Plano: finished-project testimonial" },
            ],
            safetyNote: "Stockroom forklift traffic active during both prep and shoot.",
          },
        },
      },
      {
        create: {
          id: id("mm-treatment-location"),
          treatmentId: id("mm-treatment"),
          slotKey: "locations",
          layoutType: "LOCATION_THREE_COL",
          sortOrder: 6,
          kicker: "Where we shot",
          heading: "Two North Texas locations",
          body: "A remodeled flagship and a finished home workshop.",
          content: {
            columns: [
              { title: "Mesquite & Main Flagship Store (Example)", text: "Remodeled aisles, new signage, and the reopening reveal." },
              { title: "Customer Home Workshop (Example)", text: "A finished project built with materials from the store." },
              { title: "Base camp", text: "Crew parking and holding staged at the flagship's loading dock." },
            ],
          },
        },
      },
      {
        create: {
          id: id("mm-treatment-closing"),
          treatmentId: id("mm-treatment"),
          slotKey: "closing",
          layoutType: "CLOSING",
          sortOrder: 7,
          kicker: "The promise",
          heading: "Rebuilt for good",
          body: "Mesquite & Main, reopened.",
          content: {
            closingHeading: "Rebuilt",
            closingHeadingLine2: "for the neighborhood.",
          },
        },
      },
    ],
    script: [
      {
        create: {
          id: id("mm-script"),
          projectId,
          version: 1,
          title: ":30 Mesquite & Main Reopening",
          status: "FINAL_ARCHIVE",
          content:
            "OPEN ON: First light catches the flagship's new signage as the doors unlock.\n\nVO: Some things are worth rebuilding right.\n\nA store associate walks the reorganized aisles, restocking the shelves by hand.\n\nCUT TO: A home workshop, a finished project resting on sawhorses.\n\nCUSTOMER: Built it myself, with everything I needed from right down the road.\n\nEND FRAME: Mesquite & Main. Rebuilt by the neighborhood.",
          revisionNotes: "Final locked script. Client legal approved the reopening promotion wording before the shoot.",
          pageCount: 1,
          runtimeSeconds: 30,
          speakingRoleCount: 2,
          locationCount: 2,
          voNeeded: true,
          source: "promoted-brief",
          createdBy: "example-seed",
        },
      },
    ],
    referenceItem: [
      { create: { id: id("mm-reference-mood"), projectId, title: "Morning light and hand tools", category: "MOOD", description: "Warm daylight, tactile hardware and woodgrain textures as the visual signature.", sourceAttribution: "Fictional internal training reference", fileUrl: ASSET("mood-board.jpg"), fileType: "image/jpeg" } },
      { create: { id: id("mm-reference-inspiration"), projectId, title: "Competitive hardware reopening reference", category: "REFERENCE", description: "Reference purpose: pacing and storefront framing, not imitation.", sourceAttribution: "Fictional internal training reference", fileUrl: ASSET("reference-inspiration.jpg"), fileType: "image/jpeg" } },
      { create: { id: id("mm-reference-storyboard-1"), projectId, title: "Frame 1: flagship storefront reveal", category: "STORYBOARD", description: "First light catches the new signage.", sortOrder: 0, fileUrl: ASSET("storyboard-01-flagship-open.jpg"), fileType: "image/jpeg" } },
      { create: { id: id("mm-reference-storyboard-2"), projectId, title: "Frame 2: workshop finished project", category: "STORYBOARD", description: "Wide of the finished home workshop project.", sortOrder: 1, fileUrl: ASSET("storyboard-02-workshop-project.jpg"), fileType: "image/jpeg" } },
      { create: { id: id("mm-reference-storyboard-3"), projectId, title: "Frame 3: closing signage lockup", category: "STORYBOARD", description: "End frame on the reopening signage.", sortOrder: 2, fileUrl: ASSET("storyboard-03-closing-signage.jpg"), fileType: "image/jpeg" } },
      { create: { id: id("mm-reference-brief"), projectId, title: "Approved creative brief", category: "BRIEF", description: "Approved fictional creative brief for the flagship reopening.", fileUrl: ASSET("creative-brief.md"), fileType: "text/markdown" } },
      { create: { id: id("mm-reference-notes"), projectId, title: "Call sheet and prep notes", category: "OTHER", description: "Shoot-week training notes.", fileUrl: ASSET("call-sheet-notes.md"), fileType: "text/markdown" } },
    ],

    // -------------------------------------------------------------------
    // cinematographyPlan + version + action + gearSuggestion
    // -------------------------------------------------------------------
    cinematographyPlan: [
      { create: { id: id("mm-cinema-plan"), projectId, title: "Mesquite & Main visual execution plan", status: "ACTIVE", activeVersionId: id("mm-cinema-plan-v1") } },
    ],
    cinematographyPlanVersion: [
      {
        create: {
          id: id("mm-cinema-plan-v1"),
          planId: id("mm-cinema-plan"),
          version: 1,
          content: {
            title: "Mesquite & Main visual execution plan v1",
            look: "Warm daylight through the storefront windows; the workshop reads warmer still, sawdust catching the garage-door light.",
            cameraAndLensing: "24-70mm zoom as the core coverage lens, 35mm prime for the workshop interview.",
            lighting: "Daylight-balanced LED fill in the store; the workshop uses available garage-door daylight with a single warm kicker.",
            rawOutput: "Fictional visual-execution plan for the Mesquite & Main reopening campaign.",
            status: "final",
            audience: "internal",
            needsDpConfirmation: false,
            includedInProductionBook: true,
          },
        },
      },
    ],
    cinematographyPlanAction: [
      {
        create: {
          id: id("mm-cinema-action"),
          planId: id("mm-cinema-plan"),
          actionType: "dp_gaffer",
          payload: {
            title: "Confirm storefront daylight fill plan",
            detail: "Reviewed the daylight-balanced fill plan against the tech scout reference before the shoot-day prelight.",
            targetRole: "DP / gaffer",
            sourceText: "Daylight-balanced LED fill in the store.",
            taskId: null,
          },
          status: "completed",
        },
      },
    ],
    cinematographyGearSuggestion: [
      {
        create: {
          id: id("mm-cinema-gear"),
          planId: id("mm-cinema-plan"),
          name: "35mm Prime Lens",
          rationale: `pe-cinematography-gear:${JSON.stringify({
            category: "Lenses",
            quantity: 1,
            dailyRate: 400,
            notes: "Used for the workshop interview coverage.",
            projectEquipmentId: id("mm-equipment-lenses"),
            taskId: null,
          })}`,
          status: "confirmed",
        },
      },
    ],

    // -------------------------------------------------------------------
    // travelBooking / lodgingBooking (director travels in for the shoot)
    // -------------------------------------------------------------------
    travelBooking: [
      {
        create: {
          id: id("mm-travel-director"),
          projectId,
          crewMemberId: crewMemberId("director"),
          scheduleDayId: shootDay1Id,
          travelerType: "crew",
          travelerName: "Dana Whitfield",
          mode: "Flight",
          confirmationNumber: "EXAMPLEMM1",
          carrier: "Example Air",
          fromLocation: "Austin",
          toLocation: "Dallas",
          departAt: at(-76, "18:00"),
          arriveAt: at(-76, "19:10"),
          costCents: 38_000,
          notes: "Fictional itinerary. Completed in the past.",
        },
      },
    ],
    lodgingBooking: [
      {
        create: {
          id: id("mm-lodging-director"),
          projectId,
          crewMemberId: crewMemberId("director"),
          travelerType: "crew",
          travelerName: "Dana Whitfield",
          hotelName: "McKinney Junction Hotel (Example)",
          address: "300 Example Avenue, McKinney, TX 75069",
          confirmationNumber: "EXAMPLEMM-HTL-2",
          checkInAt: day(-76),
          checkOutAt: day(-74),
          nightlyRateCents: 15_000,
          totalCostCents: 30_000,
          notes: "Fictional lodging record for the director, two nights. Completed in the past.",
        },
      },
    ],

    // -------------------------------------------------------------------
    // mediaDrive
    // -------------------------------------------------------------------
    mediaDrive: [
      { create: { id: id("mm-media-drive-day1"), projectId, scheduleDayId: shootDay1Id, label: "CAM-A-MM-001", format: "exFAT", capacity: "2 TB", cameraSource: "A Camera", shootDay: "Shoot day 1", backupStatus: "SHIPPED", recipient: "Cedar Creek Post (Example)", notes: "Checksum-verified master, shipped to the post house. Fictional media record." } },
      { create: { id: id("mm-media-drive-day2"), projectId, scheduleDayId: shootDay2Id, label: "CAM-A-MM-002", format: "exFAT", capacity: "2 TB", cameraSource: "A Camera", shootDay: "Shoot day 2", backupStatus: "SHIPPED", recipient: "Cedar Creek Post (Example)", notes: "Checksum-verified master, shipped to the post house. Fictional media record." } },
    ],

    // -------------------------------------------------------------------
    // deliverable / deliverableVersion / reviewNote / versionVariant / qCPass /
    // trafficPackage / deliveryReceipt / rightsWindow
    // -------------------------------------------------------------------
    deliverable: [
      { create: { id: id("mm-deliverable-broadcast"), projectId, title: ":30 Broadcast Master", description: "Flagship reopening announcement, broadcast and online master.", format: "ProRes 422 HQ + H.264", duration: "00:30", platform: "Broadcast / Web", status: "DELIVERED", deliverySpecs: { aspectRatio: "16:9", resolution: "1920x1080", captions: true, cleanTextMaster: true }, dueDate: day(-44), deliveredAt: day(-44), clientVisible: true, sortOrder: 0 } },
      { create: { id: id("mm-deliverable-cutdown"), projectId, title: ":15 Cutdown", description: "Fifteen-second broadcast cutdown, added by change order.", format: "H.264", duration: "00:15", platform: "Broadcast", status: "DELIVERED", deliverySpecs: { aspectRatio: "16:9", captions: true }, dueDate: day(-44), deliveredAt: day(-44), clientVisible: true, sortOrder: 1 } },
      { create: { id: id("mm-deliverable-social"), projectId, title: "Six 9:16 Social Verticals", description: "Six vertical cuts for Stories and Reels placements, two added by change order.", format: "H.264", duration: "6 x 00:15", platform: "Paid Social", status: "DELIVERED", deliverySpecs: { aspectRatio: "9:16", resolution: "1080x1920", captions: true }, dueDate: day(-42), deliveredAt: day(-42), clientVisible: true, sortOrder: 2 } },
      { create: { id: id("mm-deliverable-stills"), projectId, title: "20 In-Store Stills", description: "Twenty still frame pulls for in-store signage and print support.", format: "JPEG / TIFF", platform: "In-Store / Print", status: "DELIVERED", dueDate: day(-42), deliveredAt: day(-42), clientVisible: true, sortOrder: 3 } },
    ],
    deliverableVersion: [
      { create: { id: id("mm-deliverable-review-broadcast-1-v1"), deliverableId: id("mm-deliverable-broadcast"), versionNumber: 1, fileName: "vimeo.com", blobUrl: "https://vimeo.com/76979871", contentType: REVIEW_LINK_CONTENT_TYPE, frameRate: 24, uploadedByName: "Theo Ramirez (Example)", decision: "REVISION_REQUESTED", decidedByName: "Rosa Delgado", decidedAt: day(-46) } },
      { create: { id: id("mm-deliverable-review-broadcast-2-v2"), deliverableId: id("mm-deliverable-broadcast"), versionNumber: 2, fileName: "vimeo.com", blobUrl: "https://vimeo.com/76979871", contentType: REVIEW_LINK_CONTENT_TYPE, frameRate: 24, uploadedByName: "Theo Ramirez (Example)", decision: "APPROVED", decidedByName: "Rosa Delgado", decidedAt: day(-45) } },
      { create: { id: id("mm-deliverable-review-social-v1"), deliverableId: id("mm-deliverable-social"), versionNumber: 1, fileName: "vimeo.com", blobUrl: "https://vimeo.com/76979871", contentType: REVIEW_LINK_CONTENT_TYPE, frameRate: 24, uploadedByName: "Theo Ramirez (Example)", decision: "APPROVED", decidedByName: "Rosa Delgado", decidedAt: day(-43) } },
    ],
    reviewNote: [
      { create: { id: id("mm-deliverable-review-broadcast-1-v1-note"), deliverableVersionId: id("mm-deliverable-review-broadcast-1-v1"), timeMs: null, body: "Requested a tighter cut on the aisle coverage before the storefront reveal.", authorKind: "CLIENT", authorName: "Rosa Delgado" } },
      { create: { id: id("mm-deliverable-review-broadcast-2-v2-note"), deliverableVersionId: id("mm-deliverable-review-broadcast-2-v2"), timeMs: null, body: "Final approved. Cleared for the station traffic desk.", authorKind: "CLIENT", authorName: "Rosa Delgado" } },
      { create: { id: id("mm-deliverable-review-social-v1-note"), deliverableVersionId: id("mm-deliverable-review-social-v1"), timeMs: null, body: "Approved with the two change-order verticals included.", authorKind: "CLIENT", authorName: "Rosa Delgado" } },
    ],
    versionVariant: [
      { create: { id: id("mm-version-broadcast-final"), deliverableId: id("mm-deliverable-broadcast"), projectId, label: "Broadcast Master Final", runtimeSeconds: 30, aspectRatio: "16:9", language: "en", legalState: "cleared", rightsState: "release_safe", deliveryLane: "broadcast", status: "delivered", versionTag: "v03", fileName: "mm-broadcast-final.mov", notes: "Final approved master, delivered to the station traffic desk." } },
      { create: { id: id("mm-version-cutdown-final"), deliverableId: id("mm-deliverable-cutdown"), projectId, label: "Cutdown Final", runtimeSeconds: 15, aspectRatio: "16:9", language: "en", legalState: "cleared", rightsState: "release_safe", deliveryLane: "broadcast", status: "delivered", versionTag: "v02", fileName: "mm-cutdown-final.mov", notes: "Change-order cutdown, final approved." } },
      { create: { id: id("mm-version-social-final"), deliverableId: id("mm-deliverable-social"), projectId, label: "Social Verticals Final", runtimeSeconds: 15, aspectRatio: "9:16", language: "en", legalState: "cleared", rightsState: "release_safe", deliveryLane: "paid_social", status: "delivered", versionTag: "v02", fileName: "mm-social-final.mov", notes: "Six verticals, final approved and delivered." } },
      { create: { id: id("mm-version-stills-final"), deliverableId: id("mm-deliverable-stills"), projectId, label: "Still Pulls Final", runtimeSeconds: 0, aspectRatio: "4:5", language: "en", legalState: "cleared", rightsState: "release_safe", deliveryLane: "in_store", status: "delivered", versionTag: "v01", fileName: "mm-stills-final.zip", notes: "Twenty final frame pulls delivered for in-store and print." } },
    ],
    qCPass: [
      { create: { id: id("mm-qcpass-broadcast"), versionVariantId: id("mm-version-broadcast-final"), round: "finish", result: "passed", reviewerName: "Theo Ramirez", checklist: [{ item: "Runtime and aspect confirmed", ok: true }, { item: "Captions burned in", ok: true }, { item: "Clean text master delivered", ok: true }], completedAt: day(-44) } },
      { create: { id: id("mm-qcpass-cutdown"), versionVariantId: id("mm-version-cutdown-final"), round: "finish", result: "passed", reviewerName: "Theo Ramirez", checklist: [{ item: "Runtime confirmed", ok: true }, { item: "Captions burned in", ok: true }], completedAt: day(-44) } },
      { create: { id: id("mm-qcpass-social"), versionVariantId: id("mm-version-social-final"), round: "finish", result: "passed", reviewerName: "Theo Ramirez", checklist: [{ item: "All six verticals cut", ok: true }, { item: "Captions burned in", ok: true }], completedAt: day(-42) } },
      { create: { id: id("mm-qcpass-stills"), versionVariantId: id("mm-version-stills-final"), round: "finish", result: "passed", reviewerName: "Theo Ramirez", checklist: [{ item: "Twenty frames pulled", ok: true }, { item: "Color pass on stills", ok: true }], completedAt: day(-42) } },
    ],
    trafficPackage: [
      { create: { id: id("mm-traffic-broadcast"), versionVariantId: id("mm-version-broadcast-final"), destination: "Station traffic desk (Example)", fileUrl: ASSET("traffic-package-notes.md"), fileName: "traffic-package-notes.md", packagedAt: day(-44), notes: "Packaged the broadcast master for station traffic." } },
      { create: { id: id("mm-traffic-cutdown"), versionVariantId: id("mm-version-cutdown-final"), destination: "Station traffic desk (Example)", fileUrl: ASSET("traffic-package-notes.md"), fileName: "traffic-package-notes.md", packagedAt: day(-44), notes: "Packaged the :15 cutdown alongside the master for station traffic." } },
      { create: { id: id("mm-traffic-social"), versionVariantId: id("mm-version-social-final"), destination: "Client social team (Example)", fileUrl: ASSET("traffic-package-notes.md"), fileName: "traffic-package-notes.md", packagedAt: day(-42), notes: "Six verticals, captioned, sent to the client's social team." } },
      { create: { id: id("mm-traffic-stills"), versionVariantId: id("mm-version-stills-final"), destination: "Client marketing and print vendor (Example)", fileUrl: ASSET("traffic-package-notes.md"), fileName: "traffic-package-notes.md", packagedAt: day(-42), notes: "Twenty stills as JPEG and print TIFF, sent for in-store signage." } },
    ],
    deliveryReceipt: [
      { create: { id: id("mm-delivery-receipt-broadcast"), trafficPackageId: id("mm-traffic-broadcast"), deliveredAt: day(-44), destination: "Station traffic desk (Example)", confirmationToken: "EX-MM-DELIVERY-4471", confirmationSource: "manual", notes: "Fictional delivery receipt confirmed by the station traffic desk." } },
      { create: { id: id("mm-delivery-receipt-cutdown"), trafficPackageId: id("mm-traffic-cutdown"), deliveredAt: day(-44), destination: "Station traffic desk (Example)", confirmationToken: "EX-MM-DELIVERY-4472", confirmationSource: "manual", notes: "Fictional delivery receipt confirmed by the station traffic desk." } },
      { create: { id: id("mm-delivery-receipt-social"), trafficPackageId: id("mm-traffic-social"), deliveredAt: day(-42), destination: "Client social team (Example)", confirmationToken: "EX-MM-DELIVERY-4473", confirmationSource: "manual", notes: "Fictional receipt: the client's social lead confirmed all six verticals." } },
      { create: { id: id("mm-delivery-receipt-stills"), trafficPackageId: id("mm-traffic-stills"), deliveredAt: day(-42), destination: "Client marketing and print vendor (Example)", confirmationToken: "EX-MM-DELIVERY-4474", confirmationSource: "manual", notes: "Fictional receipt: the print vendor confirmed the twenty stills." } },
    ],
    rightsWindow: [
      { create: { id: id("mm-rights-broadcast"), deliverableId: id("mm-deliverable-broadcast"), projectId, mediaScope: "Broadcast, all formats", territory: "United States", startsAt: day(-30), endsAt: day(61), notes: "13-week broadcast cycle from the on-air date." } },
      { create: { id: id("mm-rights-cutdown"), deliverableId: id("mm-deliverable-cutdown"), projectId, mediaScope: "Broadcast cutdown", territory: "United States", startsAt: day(-30), endsAt: day(61), notes: "13-week broadcast cycle, matches the :30 master." } },
      { create: { id: id("mm-rights-social"), deliverableId: id("mm-deliverable-social"), projectId, mediaScope: "Paid and organic social verticals", territory: "United States", startsAt: day(-30), endsAt: day(335), notes: "12 months paid and organic social." } },
      { create: { id: id("mm-rights-stills"), deliverableId: id("mm-deliverable-stills"), projectId, mediaScope: "In-store and print stills", territory: "United States", startsAt: day(-70), endsAt: day(20), notes: "90-day in-store stills window. A renewal offer went to the client ahead of expiration." } },
    ],

    // The 60, 30 and 7 day alerts the app writes with every window.
    expirationEvent: rightsWindowLookaheads(ctx, [
      "mm-rights-broadcast",
      "mm-rights-cutdown",
      "mm-rights-social",
      "mm-rights-stills",
    ]),

    // -------------------------------------------------------------------
    // projectFile
    // -------------------------------------------------------------------
    projectFile: [
      { create: { id: id("mm-file-proposal"), projectId, category: "OTHER", fileName: "mesquite-main-proposal.html", fileSize: 3100, fileType: "text/html", blobUrl: ASSET("proposal.html"), uploadedBy: "producer", uploadedByName: "Production Engine", notes: "@proposal:source\nApproved fictional production proposal." } },
      { create: { id: id("mm-file-brief"), projectId, category: "OTHER", fileName: "mesquite-main-creative-brief.md", fileSize: 1300, fileType: "text/markdown", blobUrl: ASSET("creative-brief.md"), uploadedBy: "producer", uploadedByName: "Production Engine", notes: "Approved fictional creative brief." } },
      { create: { id: id("mm-file-nda"), projectId, category: "NDA", fileName: "mesquite-main-nda-summary.md", fileSize: 850, fileType: "text/markdown", blobUrl: ASSET("nda-summary.md"), uploadedBy: "producer", uploadedByName: "Production Engine", notes: "Fictional NDA summary, unreleased reopening campaign." } },
      { create: { id: id("mm-file-talentrelease"), projectId, category: "RELEASE_TALENT", fileName: "mesquite-main-talent-release-notes.md", fileSize: 900, fileType: "text/markdown", blobUrl: ASSET("nda-summary.md"), uploadedBy: "producer", uploadedByName: "Production Engine", notes: "Fictional talent release summary for both on-camera cast." } },
      { create: { id: id("mm-file-locationrelease"), projectId, category: "RELEASE_LOCATION", fileName: "mesquite-main-location-release-notes.md", fileSize: 900, fileType: "text/markdown", blobUrl: ASSET("location-release-notes.md"), uploadedBy: "producer", uploadedByName: "Production Engine", notes: "Fictional location release summary for both locations." } },
      { create: { id: id("mm-file-insurance"), projectId, category: "INSURANCE", fileName: "mesquite-main-insurance-summary.md", fileSize: 900, fileType: "text/markdown", blobUrl: ASSET("insurance-summary.md"), uploadedBy: "producer", uploadedByName: "Production Engine", notes: "Fictional certificate of insurance summary." } },
      { create: { id: id("mm-file-finalinvoice"), projectId, category: "CONTRACT", fileName: "mesquite-main-final-invoice-notes.md", fileSize: 700, fileType: "text/markdown", blobUrl: ASSET("call-sheet-notes.md"), uploadedBy: "client", uploadedByName: "Rosa Delgado", notes: "Fictional client acknowledgement of the final invoice and change order." } },
    ],

    // -------------------------------------------------------------------
    // estimate / estimateLineItem
    // -------------------------------------------------------------------
    estimate: [
      {
        create: {
          id: id("mm-estimate"),
          briefId: id("mm-brief"),
          clientId,
          contactId,
          projectId,
          estimateNumber: "EX-MM-EST-001",
          title: "Mesquite & Main Flagship Reopening, :30 Launch Film",
          status: "ACCEPTED",
          viewToken: null,
          createdAt: day(-111),
          shootDays: 2,
          shootStartDate: day(-75),
          shootEndDate: day(-74),
          notes: "Fictional accepted estimate for the Mesquite & Main example project. Closed and paid in full.",
          totalCents: CONTRACTED_BASE_CENTS,
        },
      },
    ],
    estimateLineItem: [
      { create: { id: id("mm-estimateline-crew"), estimateId: id("mm-estimate"), name: "Production crew, 10 across the tech scout and 2 shoot days", category: "CREW", rateType: "FLAT", unitRateCents: 2_150_000, lineTotalCents: 2_150_000, sortOrder: 0 } },
      { create: { id: id("mm-estimateline-talent"), estimateId: id("mm-estimate"), name: "On-camera talent and VO", category: "TALENT", rateType: "FLAT", unitRateCents: 400_000, lineTotalCents: 400_000, sortOrder: 1 } },
      { create: { id: id("mm-estimateline-gear"), estimateId: id("mm-estimate"), name: "Camera, lighting, and grip package", category: "GEAR", rateType: "FLAT", unitRateCents: 950_000, lineTotalCents: 950_000, sortOrder: 2 } },
      { create: { id: id("mm-estimateline-location"), estimateId: id("mm-estimate"), name: "Flagship and workshop location fees", category: "LOCATION", rateType: "FLAT", unitRateCents: 180_000, lineTotalCents: 180_000, sortOrder: 3 } },
      { create: { id: id("mm-estimateline-post"), estimateId: id("mm-estimate"), name: "Edit, color, mix, captions, and masters", category: "POST", rateType: "FLAT", unitRateCents: 1_890_000, lineTotalCents: 1_890_000, sortOrder: 4 } },
      { create: { id: id("mm-estimateline-productionfee"), estimateId: id("mm-estimate"), name: "Production management fee", category: "PRODUCTION_FEE", rateType: "FLAT", unitRateCents: 1_280_000, lineTotalCents: 1_280_000, sortOrder: 5 } },
    ],

    // -------------------------------------------------------------------
    // scopeSnapshot + scopeAssumption / scopeExclusion / scopeRisk /
    // deliverableMatrix / bidScenario
    // -------------------------------------------------------------------
    scopeSnapshot: [
      {
        create: {
          id: scopeSnapshotId,
          briefId: id("mm-brief"),
          version: 1,
          status: "READY",
          confidence: "high",
          summary: scopeSummary,
          market: "North Texas",
          projectType: "broadcast + social campaign",
          shootDays: 2,
          estimateId: id("mm-estimate"),
          supersededById: null,
          createdAt: scopeSnapshotCreatedAt,
          payload: {
            title: "Mesquite & Main Store Reopening Campaign (Example)",
            summary: scopeSummary,
            market: "North Texas",
            projectType: "broadcast + social campaign",
            shootDays: 2,
            confidence: "high",
            assumptions: SCOPE_ASSUMPTIONS.map((text) => ({ text })),
            exclusions: SCOPE_EXCLUSIONS.map((text) => ({ text })),
            risks: SCOPE_RISKS.map((r) => (r.mitigation ? { text: r.text, severity: r.severity, mitigation: r.mitigation } : { text: r.text, severity: r.severity })),
            deliverableMatrix: { rows: DELIVERABLE_MATRIX_ROWS },
            bidScenarios: BID_SCENARIOS.map((s) => ({
              label: s.label,
              title: s.title,
              description: s.description,
              estimateStub: { shootDays: 2, projectType: "broadcast + social campaign" },
            })),
          },
        },
      },
    ],
    scopeAssumption: SCOPE_ASSUMPTIONS.map((text, index) => ({
      create: { id: id(`mm-scope-assumption-${index}`), scopeSnapshotId, text, sortOrder: index },
    })),
    scopeExclusion: SCOPE_EXCLUSIONS.map((text, index) => ({
      create: { id: id(`mm-scope-exclusion-${index}`), scopeSnapshotId, text, sortOrder: index },
    })),
    scopeRisk: SCOPE_RISKS.map((r, index) => ({
      create: { id: id(`mm-scope-risk-${index}`), scopeSnapshotId, text: r.text, severity: r.severity, mitigation: r.mitigation },
    })),
    deliverableMatrix: [
      { create: { id: id("mm-deliverable-matrix"), scopeSnapshotId, rows: DELIVERABLE_MATRIX_ROWS } },
    ],
    bidScenario: BID_SCENARIOS.map((s) => ({
      create: {
        id: id(`mm-bidscenario-${s.label.toLowerCase()}`),
        briefId: id("mm-brief"),
        label: s.label,
        title: s.title,
        description: s.description,
        estimateId: s.label === "B" ? id("mm-estimate") : null,
        totalCents: s.totalCents,
      },
    })),

    // -------------------------------------------------------------------
    // budget / budgetLine (condensed handoff) / projectBudget / budgetLineItem
    // -------------------------------------------------------------------
    budget: [{ create: { id: id("mm-base-budget"), projectId, subtotalCents: INTERNAL_BUDGET_CENTS, totalCents: CONTRACTED_BASE_CENTS } }],
    budgetLine: [
      { create: { id: id("mm-base-budget-line"), budgetId: id("mm-base-budget"), sortIndex: 0, name: "Production package", category: "Labor", department: "Production", rateType: "flat", quantity: 1, days: 1, unitRateCents: INTERNAL_BUDGET_CENTS, estimateCents: INTERNAL_BUDGET_CENTS, notes: "Condensed handoff line; detailed working budget below." } },
    ],
    projectBudget: [
      {
        create: {
          id: id("mm-working-budget"),
          projectId,
          notes: "Fictional working budget for the Mesquite & Main example. Job closed and reconciled.",
          contingencyBps: 500,
          insuranceBps: 150,
          productionFeeBps: 1200,
          contractedBaseCents: CONTRACTED_BASE_CENTS,
          internalBudgetCents: INTERNAL_BUDGET_CENTS,
          billingTermsJson: {
            version: 1,
            milestones: [
              { key: "deposit", label: "Deposit", percentBps: 5000, dueOffsetDays: 0 },
              { key: "final", label: "Final delivery balance plus change order", percentBps: 5000, dueOffsetDays: 30 },
            ],
          },
          marginTargetBps: 2500,
          acceptedEstimateId: id("mm-estimate"),
          baselineLockedAt: day(-110),
        },
      },
    ],
    budgetLineItem: BUDGET_LINES.map((l, index) => ({
      create: {
        id: budgetLineIdFor(l.key),
        budgetId: id("mm-working-budget"),
        category: l.category,
        description: l.description,
        unitRateCents: l.amount,
        quantity: new Prisma.Decimal(1),
        days: new Prisma.Decimal(1),
        actualCents: l.actual,
        sortOrder: index,
        notes: "Fictional example values. Job closed and reconciled.",
      },
    })),

    // -------------------------------------------------------------------
    // fundingStatus / fundingMilestone
    // -------------------------------------------------------------------
    fundingStatus: [
      { create: { id: id("mm-funding"), projectId, poNumber: "EX-MM-CLIENTPO-001", poCoveragePercent: 100, depositReceived: true, depositAmountCents: DEPOSIT_CENTS, notes: "Deposit and final balance both received. Job closed and paid in full." } },
    ],
    fundingMilestone: [
      { create: { id: id("mm-funding-deposit"), fundingStatusId: id("mm-funding"), kind: "deposit", label: "50% deposit", amountCents: DEPOSIT_CENTS, dueDate: day(-109), triggered: true, triggeredAt: day(-108) } },
      { create: { id: id("mm-funding-final"), fundingStatusId: id("mm-funding"), kind: "delivery", label: "Final delivery balance plus change order", amountCents: FINAL_CENTS, dueDate: day(-33), triggered: true, triggeredAt: day(-12) } },
    ],

    // -------------------------------------------------------------------
    // changeOrder / scopeChange / costExposure / overageRequest
    // -------------------------------------------------------------------
    changeOrder: [
      {
        create: {
          id: id("mm-change-order"),
          projectId,
          number: "CO-MM-001",
          title: "Add the :15 cutdown and two extra verticals",
          status: "approved",
          summary: "Adds a :15 broadcast cutdown and two additional 9:16 social verticals for expanded flighting.",
          clientPriceDeltaCents: CO_DELTA_CENTS,
          submittedAt: day(-72),
          approvedAt: day(-70),
        },
      },
    ],
    scopeChange: [
      { create: { id: id("mm-scope-change-social"), changeOrderId: id("mm-change-order"), description: "Add a :15 cutdown and two more 9:16 verticals, from four to six.", delta: { field: "vertical_count", from: 4, to: 6, unit: "verticals" } } },
    ],
    costExposure: [
      { create: { id: id("mm-cost-exposure-social"), changeOrderId: id("mm-change-order"), label: "Additional edit, color, and QC time for the cutdown and two verticals", lowCents: 380_000, highCents: 460_000 } },
    ],
    overageRequest: [
      {
        create: {
          id: id("mm-overage-props"),
          projectId,
          currentStep: "approved",
          amountCents: 10_000,
          label: "Extra staging props and window decals for the reopening signage",
          description: "A second run of window decals and staging props was needed to reset the storefront reveal shot.",
          budgetLineItemId: budgetLineIdFor("e"),
          resolvedAt: day(-73),
          resolution: "Approved by producer, billed within existing contingency.",
          resolvedByUserId: userId,
          openedByUserId: userId,
        },
      },
    ],

    // -------------------------------------------------------------------
    // clientInvoice / clientInvoiceLineItem / clientInvoicePayment /
    // reimbursableExpense
    // -------------------------------------------------------------------
    clientInvoice: [
      {
        create: {
          id: id("mm-invoice-deposit"),
          number: "EX-MM-001",
          projectId,
          contactId,
          status: "paid",
          subtotalCents: DEPOSIT_CENTS,
          totalCents: DEPOSIT_CENTS,
          issuedAt: day(-109),
          dueAt: day(-102),
          paidAt: day(-108),
          isDeposit: true,
          billingMilestoneKey: "deposit",
          billingScheduleVersion: 1,
          notes: "Fictional 50% production deposit.",
          memo: "Training example, no payment due.",
        },
      },
      {
        create: {
          id: id("mm-invoice-final"),
          number: "EX-MM-002",
          projectId,
          contactId,
          status: "paid",
          subtotalCents: FINAL_CENTS,
          totalCents: FINAL_CENTS,
          issuedAt: day(-40),
          dueAt: day(-33),
          paidAt: day(-12),
          isDeposit: false,
          billingMilestoneKey: "final",
          billingScheduleVersion: 1,
          notes: "Fictional final balance invoice, including change order CO-MM-001.",
          memo: "Training example, no payment due.",
        },
      },
    ],
    clientInvoiceLineItem: [
      { create: { id: id("mm-invoice-line-deposit"), invoiceId: id("mm-invoice-deposit"), description: "50% production deposit, Mesquite & Main Store Reopening Campaign", quantity: new Prisma.Decimal(1), unitAmountCents: DEPOSIT_CENTS, amountCents: DEPOSIT_CENTS } },
      { create: { id: id("mm-invoice-line-final-balance"), invoiceId: id("mm-invoice-final"), description: "Balance due, contracted total", quantity: new Prisma.Decimal(1), unitAmountCents: DEPOSIT_CENTS, amountCents: DEPOSIT_CENTS } },
      { create: { id: id("mm-invoice-line-final-co"), invoiceId: id("mm-invoice-final"), description: "Change order CO-MM-001: add the :15 cutdown and two extra verticals", quantity: new Prisma.Decimal(1), unitAmountCents: CO_DELTA_CENTS, amountCents: CO_DELTA_CENTS } },
    ],
    clientInvoicePayment: [
      { create: { id: id("mm-invoice-payment-deposit"), invoiceId: id("mm-invoice-deposit"), kind: "RECEIPT", amountCents: DEPOSIT_CENTS, receivedAt: day(-108), method: "ACH", reference: "EX-MM-ACH-1120", note: "Fictional training receipt.", idempotencyKey: id("mm-invoice-payment-deposit"), payloadHash: id("mm-invoice-payment-deposit") } },
      { create: { id: id("mm-invoice-payment-final"), invoiceId: id("mm-invoice-final"), kind: "RECEIPT", amountCents: FINAL_CENTS, receivedAt: day(-12), method: "ACH", reference: "EX-MM-ACH-1187", note: "Fictional training receipt. Paid in full.", idempotencyKey: id("mm-invoice-payment-final"), payloadHash: id("mm-invoice-payment-final") } },
    ],
    reimbursableExpense: [
      { create: { id: id("mm-reimbursable-signage"), projectId, description: "Reopening banner and window decals for the flagship storefront", amountCents: 95_000, category: "Props", vendorName: "Brazos Grip & Electric (Example)", incurredAt: day(-75), budgetLineItemId: budgetLineIdFor("e"), createdByUserId: userId } },
      { create: { id: id("mm-reimbursable-props"), projectId, description: "Replacement staging props for the in-store product shots", amountCents: 45_000, category: "Props", vendorName: "Brazos Grip & Electric (Example)", incurredAt: day(-74), budgetLineItemId: budgetLineIdFor("e"), createdByUserId: userId } },
    ],

    // -------------------------------------------------------------------
    // document / permit / hold / insuranceRequest / cOIRecord / calendarEvent
    // -------------------------------------------------------------------
    document: [
      ...CREW.map((c) => ({
        create: {
          id: id(`mm-doc-dealmemo-${c.key}`),
          templateId: templateIds["crew-deal-memo"],
          projectId,
          projectCrewId: projectCrewId(c.key),
          personId: crewPersonId(c.key),
          status: "COMPLETED" as const,
          formData: { crewName: c.name, role: c.role, rate: String(c.day), workDates: c.scoutDay ? "tech scout and both shoot days" : "both shoot days", terms: "Kit fee included per day worked." },
          recipientName: c.name,
          recipientEmail: emailOf(c.name),
          completedAt: day(-106),
        },
      })),
      ...CREW.map((c) => ({
        create: {
          id: id(`mm-doc-crewinvoice-${c.key}`),
          templateId: templateIds["crew-invoice"],
          projectId,
          projectCrewId: projectCrewId(c.key),
          personId: crewPersonId(c.key),
          status: "COMPLETED" as const,
          formData: {
            role: c.role,
            workDates: (c.scoutDay ? day(-80) : day(-75)).toISOString().slice(0, 10),
            daysWorked: String(daysWorked(c.scoutDay)),
            dayRate: String(c.day),
            kitFee: String(c.kit),
            totalPayment: String(c.day * daysWorked(c.scoutDay)),
            crewName: c.name,
            invoiceNumber: `MM-CI-${c.key.toUpperCase()}-01`,
            paymentMethod: "ach",
            paymentDetails: "Direct deposit on file.",
          },
          completedAt: day(-7),
        },
      })),
      { create: { id: id("mm-doc-talentrelease-storeemployee"), templateId: templateIds["talent-release"], projectId, personId: castPersonId("storeemployee"), status: "COMPLETED", formData: { talentName: "Marisol Vega", productionName: "Mesquite & Main Store Reopening Campaign (Example)", shootDate: day(-75).toISOString().slice(0, 10), usageRights: "13-week broadcast cycle, 12 months paid social, United States." }, recipientName: "Marisol Vega", recipientEmail: emailOf("Marisol Vega"), completedAt: day(-104) } },
      { create: { id: id("mm-doc-talentrelease-homeowner"), templateId: templateIds["talent-release"], projectId, personId: castPersonId("homeowner"), status: "COMPLETED", formData: { talentName: "Gerald Okafor", productionName: "Mesquite & Main Store Reopening Campaign (Example)", shootDate: day(-74).toISOString().slice(0, 10), usageRights: "13-week broadcast cycle, 12 months paid social, United States." }, recipientName: "Gerald Okafor", recipientEmail: emailOf("Gerald Okafor"), completedAt: day(-103) } },
      { create: { id: id("mm-doc-icavo"), templateId: templateIds["independent-contractor-agreement"], projectId, personId: voPersonId, status: "COMPLETED", formData: { contractorName: "Trevor Lindqvist", role: "Voice Over Artist", rate: "110000", workDates: day(-73).toISOString().slice(0, 10) }, recipientName: "Trevor Lindqvist", recipientEmail: "trevor.lindqvist@example.invalid", completedAt: day(-103) } },
      { create: { id: id("mm-doc-locationrelease-flagship"), templateId: templateIds["location-release"], projectId, status: "COMPLETED", formData: { ownerName: "Glenn Ashworth", locationDescription: "Mesquite & Main Flagship Store (Example)", shootDates: day(-75).toISOString().slice(0, 10), conditions: "Reopening signage installed before doors open." }, recipientName: "Glenn Ashworth", recipientEmail: "glenn.ashworth@example.invalid", completedAt: day(-105) } },
      { create: { id: id("mm-doc-locationrelease-workshop"), templateId: templateIds["location-release"], projectId, status: "COMPLETED", formData: { ownerName: "Gerald Okafor", locationDescription: "Customer Home Workshop (Example)", shootDates: day(-74).toISOString().slice(0, 10), conditions: "Garage door stays open for daylight fill." }, recipientName: "Gerald Okafor", recipientEmail: "gerald.okafor@example.invalid", completedAt: day(-103) } },
      { create: { id: id("mm-doc-nda-homeowner"), templateId: templateIds.nda, projectId, personId: castPersonId("homeowner"), status: "COMPLETED", formData: { effectiveDate: day(-104).toISOString().slice(0, 10), receivingPartyName: "Gerald Okafor", scope: "Unreleased flagship remodel and reopening campaign creative." }, recipientName: "Gerald Okafor", recipientEmail: "gerald.okafor@example.invalid", completedAt: day(-103) } },
    ],
    permit: [
      { create: { id: id("mm-permit-flagship"), projectId, projectLocationId: id("mm-project-location-flagship"), locationId: flagshipLocationId, kind: "FILM", authority: "Mesquite & Main Flagship Store (Example)", jurisdiction: "Private property", name: "Interior and storefront filming authorization", status: "approved", feeCents: 0, submittedAt: day(-90), approvedAt: day(-85), expiresAt: day(-60) } },
      { create: { id: id("mm-permit-workshop"), projectId, projectLocationId: id("mm-project-location-workshop"), locationId: workshopLocationId, kind: "FILM", authority: "City of Plano (Example)", jurisdiction: "Residential district", name: "Residential filming authorization", status: "approved", feeCents: 10_000, submittedAt: day(-90), approvedAt: day(-85), expiresAt: day(-60) } },
    ],
    permitRequirement: [
      { create: { id: id("mm-permitreq-flagship-1"), permitId: id("mm-permit-flagship"), label: "Submit flagship interior filming request", sortOrder: 0, dueAt: day(-92), completed: true, completedAt: day(-90), notes: "Fictional filing with the store owner." } },
      { create: { id: id("mm-permitreq-flagship-2"), permitId: id("mm-permit-flagship"), label: "Confirm reopening signage install window", sortOrder: 1, dueAt: day(-80), completed: true, completedAt: day(-80), notes: "Signage confirmed for the morning of the shoot." } },
      { create: { id: id("mm-permitreq-workshop-1"), permitId: id("mm-permit-workshop"), label: "Submit residential filming application", sortOrder: 0, dueAt: day(-92), completed: true, completedAt: day(-90), notes: "Fictional filing with the city permit office." } },
      { create: { id: id("mm-permitreq-workshop-2"), permitId: id("mm-permit-workshop"), label: "Provide certificate of insurance to the city", sortOrder: 1, dueAt: day(-87), completed: true, completedAt: day(-86), notes: "Fictional COI filed ahead of approval." } },
    ],
    hold: [
      { create: { id: id("mm-hold-flagship"), projectId, locationId: flagshipLocationId, resourceType: "LOCATION", resourceId: flagshipLocationId, status: "released", startDate: day(-75), endDate: day(-75), reason: "Fictional hold for the flagship store, released after wrap." } },
      { create: { id: id("mm-hold-workshop"), projectId, locationId: workshopLocationId, resourceType: "LOCATION", resourceId: workshopLocationId, status: "released", startDate: day(-74), endDate: day(-74), reason: "Fictional hold for the home workshop, released after wrap." } },
    ],
    insuranceRequest: [
      { create: { id: id("mm-insurance-request"), projectId, triggerKind: "standard", description: "General liability plus a stockroom forklift-traffic endorsement.", requestedAt: day(-95) } },
    ],
    cOIRecord: [
      { create: { id: id("mm-coi-record"), projectId, holderName: "Mesquite & Main Hardware LLC (Example)", status: "certificate_received", namedInsureds: [{ name: "Mesquite & Main Hardware (Example)", kind: "Additional Insured" }], requestedAt: day(-95), issuedAt: day(-90), certificateReceivedAt: day(-90), expiresAt: day(270) } },
    ],
    calendarEvent: [
      { create: { id: id("mm-calendar-event-scout"), projectId, title: "Mesquite & Main: Tech Scout", description: "Fictional tech scout at the flagship and workshop.", location: "McKinney, TX / Plano, TX", startAt: day(-80), endAt: at(-80, "13:00"), color: "#B5653A" } },
      { create: { id: id("mm-calendar-event-shoot"), projectId, title: "Mesquite & Main: Shoot Days", description: "Fictional two-day reopening campaign shoot.", location: "Mesquite & Main Flagship Store (Example) / Customer Home Workshop (Example)", startAt: day(-75), endAt: at(-74, "16:00"), color: "#B5653A" } },
    ],

    // -------------------------------------------------------------------
    // vendorQuote / vendorQuoteLineItem / vendorCommitment / purchaseOrder /
    // vendorInvoice / crewInvoice
    // -------------------------------------------------------------------
    vendorQuote: VENDORS.map((v) => ({
      create: {
        id: id(`mm-vendor-quote-${v.key}`),
        vendorId: vendorId(v.key),
        projectId,
        briefId: id("mm-brief"),
        quoteNumber: `${v.key.slice(0, 3).toUpperCase()}-Q-1001`,
        status: "converted",
        subtotalCents: v.amount,
        totalCents: v.amount,
        notes: `Fictional accepted quote for ${v.name}.`,
      },
    })),
    vendorQuoteLineItem: VENDORS.map((v) => ({
      create: {
        id: id(`mm-vendor-quote-line-${v.key}`),
        quoteId: id(`mm-vendor-quote-${v.key}`),
        description: `${v.category}, both shoot days`,
        quantity: new Prisma.Decimal(1),
        unitRateCents: v.amount,
        lineTotalCents: v.amount,
        sortOrder: 0,
      },
    })),
    vendorCommitment: VENDORS.map((v) => ({
      create: {
        id: id(`mm-vendor-commitment-${v.key}`),
        vendorId: vendorId(v.key),
        projectId,
        status: "fulfilled",
        description: `${v.category}, both shoot days`,
        startDate: day(-75),
        endDate: day(-74),
        rateCents: v.amount,
        vendorQuoteId: id(`mm-vendor-quote-${v.key}`),
      },
    })),
    purchaseOrder: VENDORS.map((v, index) => ({
      create: {
        id: id(`mm-po-${v.key}`),
        commitmentId: id(`mm-vendor-commitment-${v.key}`),
        projectId,
        number: `EX-MM-PO-00${index + 1}`,
        status: "closed",
        amountCents: v.amount,
        issuedAt: day(-77),
        issuedByUserId: userId,
      },
    })),
    vendorInvoice: [
      { create: { id: id("mm-vendor-invoice-lonestar"), purchaseOrderId: id("mm-po-lonestar"), vendorId: vendorId("lonestar"), invoiceNumber: "LS-INV-2291", invoiceDate: day(-73), dueDate: day(-59), amountCents: 300_000, budgetLineItemId: budgetLineIdFor("g"), notes: "Fictional vendor invoice for the camera and lighting package." } },
      { create: { id: id("mm-vendor-invoice-brazos"), purchaseOrderId: id("mm-po-brazos"), vendorId: vendorId("brazos"), invoiceNumber: "BG-INV-0871", invoiceDate: day(-73), dueDate: day(-59), amountCents: 205_000, budgetLineItemId: budgetLineIdFor("g"), notes: "Fictional vendor invoice for the grip and electric package." } },
      { create: { id: id("mm-vendor-invoice-bluebonnet"), purchaseOrderId: id("mm-po-bluebonnet"), vendorId: vendorId("bluebonnet"), invoiceNumber: "BB-INV-0442", invoiceDate: day(-73), dueDate: day(-59), amountCents: 45_000, budgetLineItemId: budgetLineIdFor("a"), notes: "Fictional catering invoice for both shoot days." } },
      { create: { id: id("mm-vendor-invoice-cedarcreek"), purchaseOrderId: id("mm-po-cedarcreek"), vendorId: vendorId("cedarcreek"), invoiceNumber: "CC-INV-1183", invoiceDate: day(-45), dueDate: day(-31), amountCents: 930_000, budgetLineItemId: budgetLineIdFor("h"), notes: "Fictional post-production invoice: edit, color, mix, and masters." } },
    ],
    vendorPaymentStatus: [
      { create: { id: id("mm-vendorpayment-lonestar"), vendorInvoiceId: id("mm-vendor-invoice-lonestar"), state: "paid", paidAt: day(-58), method: "ACH", reference: "LS-PAY-3312", notes: "Fictional payment for the camera and lighting rental." } },
      { create: { id: id("mm-vendorpayment-brazos"), vendorInvoiceId: id("mm-vendor-invoice-brazos"), state: "paid", paidAt: day(-58), method: "ACH", reference: "BG-PAY-0981", notes: "Fictional payment for the grip and electric rental." } },
      { create: { id: id("mm-vendorpayment-bluebonnet"), vendorInvoiceId: id("mm-vendor-invoice-bluebonnet"), state: "paid", paidAt: day(-58), method: "CHECK", reference: "BB-PAY-0512", notes: "Fictional payment for catering." } },
      { create: { id: id("mm-vendorpayment-cedarcreek"), vendorInvoiceId: id("mm-vendor-invoice-cedarcreek"), state: "paid", paidAt: day(-30), method: "ACH", reference: "CC-PAY-2217", notes: "Fictional payment for post-production." } },
    ],
    crewInvoice: CREW.map((c) => ({
      create: {
        id: id(`mm-crewinvoice-${c.key}`),
        documentId: id(`mm-doc-crewinvoice-${c.key}`),
        crewMemberId: crewMemberId(c.key),
        paymentMethod: "ACH",
        status: "PAID",
        paidAt: day(-7),
      },
    })),

    // -------------------------------------------------------------------
    // dailyProductionReport / dPRSetup / hotCostEntry / setIssue /
    // weatherEvent / hotCostSnapshot
    // -------------------------------------------------------------------
    dailyProductionReport: [
      {
        create: {
          id: id("mm-dpr-day1"),
          projectId,
          callSheetId: id("mm-call-sheet-day1"),
          shootDate: day(-75),
          status: "wrapped",
          startedAt: at(-75, "07:02"),
          wrappedAt: at(-75, "18:05"),
          wrappedByUserId: userId,
          pressurePoints: ["Reopening signage install timing", "Stockroom forklift traffic"],
          morningNotes: "Crew call on time. Signage installed and level before the reveal setup.",
          lunchCheckNotes: "Storefront reveal and aisle coverage complete before lunch.",
          wrapNotes: "Flagship day wrapped clean; media shipped to Cedar Creek Post.",
          setupsPlanned: 3,
          setupsCompleted: 3,
        },
      },
      {
        create: {
          id: id("mm-dpr-day2"),
          projectId,
          callSheetId: id("mm-call-sheet-day2"),
          shootDate: day(-74),
          status: "wrapped",
          startedAt: at(-74, "07:03"),
          wrappedAt: at(-74, "16:10"),
          wrappedByUserId: userId,
          pressurePoints: ["Homeowner's schedule, no backup date"],
          morningNotes: "Crew call on time. Homeowner's finished project staged and ready.",
          lunchCheckNotes: "Testimonial setup complete before lunch.",
          wrapNotes: "Workshop day wrapped clean; media shipped to Cedar Creek Post.",
          setupsPlanned: 2,
          setupsCompleted: 2,
        },
      },
    ],
    dPRSetup: [
      { create: { id: id("mm-dpr-setup-1"), dprId: id("mm-dpr-day1"), label: "Storefront reveal", plannedAt: at(-75, "08:00"), actualStartAt: at(-75, "08:00"), actualEndAt: at(-75, "09:30"), completed: true, notes: "First light on the new signage." } },
      { create: { id: id("mm-dpr-setup-2"), dprId: id("mm-dpr-day1"), label: "Aisle coverage", plannedAt: at(-75, "09:45"), actualStartAt: at(-75, "09:50"), actualEndAt: at(-75, "12:00"), completed: true, notes: "Reorganized retail floor coverage." } },
      { create: { id: id("mm-dpr-setup-3"), dprId: id("mm-dpr-day1"), label: "Store associate line", plannedAt: at(-75, "14:00"), actualStartAt: at(-75, "14:10"), actualEndAt: at(-75, "15:30"), completed: true, notes: "Reopening line delivered to camera." } },
      { create: { id: id("mm-dpr-setup-4"), dprId: id("mm-dpr-day2"), label: "Workshop wide", plannedAt: at(-74, "08:30"), actualStartAt: at(-74, "08:35"), actualEndAt: at(-74, "09:30"), completed: true, notes: "Finished project wide coverage." } },
      { create: { id: id("mm-dpr-setup-5"), dprId: id("mm-dpr-day2"), label: "Homeowner testimonial", plannedAt: at(-74, "09:45"), actualStartAt: at(-74, "09:50"), actualEndAt: at(-74, "11:30"), completed: true, notes: "Testimonial coverage, two takes." } },
    ],
    hotCostEntry: [
      { create: { id: id("mm-hotcost-gear"), dprId: id("mm-dpr-day1"), projectId, category: "extra_gear", department: "Camera", label: "Extra c-stand and expendables run for signage mounting", amountCents: 5_000, approved: true, approvedByUserId: userId, approvedAt: at(-75, "08:15"), occurredAt: at(-75, "07:45"), notes: "Approved to secure the reopening signage for the reveal shot. Fictional example." } },
      { create: { id: id("mm-hotcost-props"), dprId: id("mm-dpr-day1"), projectId, category: "creative_add", department: "Art", label: "Extra staging props and window decals for the reopening signage", amountCents: 10_000, approved: true, approvedByUserId: userId, approvedAt: at(-75, "09:00"), occurredAt: at(-75, "08:50"), notes: "Fictional prop add to reset the storefront reveal shot." } },
    ],
    setIssue: [
      { create: { id: id("mm-setissue-day1"), dprId: id("mm-dpr-day1"), projectId, severity: "warning", title: "Reopening signage arrived one panel short", description: "The vinyl signage vendor shipped one panel short; a spare panel from the print run covered the gap before the reveal shot.", occurredAt: at(-75, "07:30"), resolvedAt: at(-75, "07:55"), resolvedByUserId: userId } },
    ],
    weatherEvent: [
      { create: { id: id("mm-weatherevent-day1"), dprId: id("mm-dpr-day1"), projectId, occurredAt: at(-75, "11:00"), condition: "Clear, high haze", impact: "No impact to the shooting schedule.", callChanged: false, notes: "Resolved without a call change." } },
    ],
    hotCostSnapshot: [
      {
        create: {
          id: id("mm-hotcost-snapshot"),
          projectId,
          capturedAt: day(-6),
          capturedByUserId: userId,
          estimateTotalCents: INTERNAL_BUDGET_CENTS,
          committedTotalCents: 5_315_000,
          actualTotalCents: 5_315_000,
          forecastTotalCents: 5_315_000,
          varianceTotalCents: -165_000,
          byDepartment: { Camera: 505_000, Production: 2_670_000, Art: 140_000, Post: 930_000 },
          notes: "Fictional final snapshot taken at close-out. Job came in under the internal budget.",
        },
      },
    ],

    // -------------------------------------------------------------------
    // commitmentLedgerEntry / revenueLedgerEntry / actualizationEntry
    // -------------------------------------------------------------------
    commitmentLedgerEntry: [
      { create: { id: id("mm-ledger-commit-lonestar"), projectId, sourceType: "vendor_commitment", sourceId: id("mm-vendor-commitment-lonestar"), vendorCommitmentId: id("mm-vendor-commitment-lonestar"), lifecycleStage: "paid", department: "Camera", label: "Lone Star Camera Rentals: camera and lighting package", amountCents: 300_000, occurredAt: day(-77), paidAt: day(-58) } },
      { create: { id: id("mm-ledger-commit-brazos"), projectId, sourceType: "vendor_commitment", sourceId: id("mm-vendor-commitment-brazos"), vendorCommitmentId: id("mm-vendor-commitment-brazos"), lifecycleStage: "paid", department: "Camera", label: "Brazos Grip & Electric: grip and electric package", amountCents: 205_000, occurredAt: day(-77), paidAt: day(-58) } },
      { create: { id: id("mm-ledger-commit-bluebonnet"), projectId, sourceType: "vendor_commitment", sourceId: id("mm-vendor-commitment-bluebonnet"), vendorCommitmentId: id("mm-vendor-commitment-bluebonnet"), lifecycleStage: "paid", department: "Production", label: "Blue Bonnet Catering: both shoot days", amountCents: 45_000, occurredAt: day(-77), paidAt: day(-58) } },
      { create: { id: id("mm-ledger-commit-cedarcreek"), projectId, sourceType: "vendor_commitment", sourceId: id("mm-vendor-commitment-cedarcreek"), vendorCommitmentId: id("mm-vendor-commitment-cedarcreek"), lifecycleStage: "paid", department: "Post", label: "Cedar Creek Post: edit, color, and mix", amountCents: 930_000, occurredAt: day(-45), paidAt: day(-30) } },
      { create: { id: id("mm-ledger-commit-changeorder"), projectId, sourceType: "change_order", sourceId: id("mm-change-order"), changeOrderId: id("mm-change-order"), lifecycleStage: "paid", department: "Post", label: "Change order CO-MM-001: cutdown and two extra verticals", amountCents: CO_DELTA_CENTS, occurredAt: day(-70), paidAt: day(-12) } },
      { create: { id: id("mm-ledger-commit-hotcost-gear"), projectId, sourceType: "hot_cost", sourceId: id("mm-hotcost-gear"), hotCostEntryId: id("mm-hotcost-gear"), lifecycleStage: "paid", department: "Camera", label: "Extra c-stand and expendables, signage mounting", amountCents: 5_000, occurredAt: at(-75, "07:45"), paidAt: day(-58) } },
      { create: { id: id("mm-ledger-commit-hotcost-props"), projectId, sourceType: "hot_cost", sourceId: id("mm-hotcost-props"), hotCostEntryId: id("mm-hotcost-props"), lifecycleStage: "paid", department: "Art", label: "Extra staging props and window decals", amountCents: 10_000, occurredAt: at(-75, "08:50"), paidAt: day(-58) } },
      { create: { id: id("mm-ledger-commit-crewinvoice-director"), projectId, sourceType: "crew_invoice", sourceId: id("mm-crewinvoice-director"), crewInvoiceId: id("mm-crewinvoice-director"), lifecycleStage: "paid", department: "Production", label: "Dana Whitfield, director", amountCents: 300_000, occurredAt: day(-75), paidAt: day(-7) } },
      { create: { id: id("mm-ledger-commit-crewinvoice-dp"), projectId, sourceType: "crew_invoice", sourceId: id("mm-crewinvoice-dp"), crewInvoiceId: id("mm-crewinvoice-dp"), lifecycleStage: "paid", department: "Camera", label: "Marcus Ilenoyi, director of photography", amountCents: 570_000, occurredAt: day(-74), paidAt: day(-7) } },
      { create: { id: id("mm-ledger-commit-payroll-batch"), projectId, sourceType: "manual", sourceId: id("mm-payroll-closeout"), lifecycleStage: "paid", department: "Production", label: "Payroll batch: 1st AC, gaffer, key grip, sound, art director, HMU, PM, PA", amountCents: 1_800_000, occurredAt: day(-74), paidAt: day(-7) } },
    ],
    revenueLedgerEntry: [
      { create: { id: id("mm-ledger-revenue-deposit"), projectId, sourceType: "client_invoice", sourceId: id("mm-invoice-deposit"), clientInvoiceId: id("mm-invoice-deposit"), lifecycleStage: "paid", category: "deposit", label: "Deposit invoice EX-MM-001", amountCents: DEPOSIT_CENTS, occurredAt: day(-109), paidAt: day(-108) } },
      { create: { id: id("mm-ledger-revenue-final"), projectId, sourceType: "client_invoice", sourceId: id("mm-invoice-final"), clientInvoiceId: id("mm-invoice-final"), lifecycleStage: "paid", category: "milestone", label: "Final invoice EX-MM-002", amountCents: FINAL_CENTS, occurredAt: day(-40), paidAt: day(-12) } },
    ],
    actualizationEntry: [
      { create: { id: id("mm-actualization-crew"), projectId, budgetLineItemId: budgetLineIdFor("b"), department: "Production", label: "Crew payroll vs. estimate", estimateCents: 2_670_000, actualCents: 2_670_000, varianceCents: 0, status: "reconciled", reconciledAt: day(-6), reconciledByUserId: userId } },
      { create: { id: id("mm-actualization-gear"), projectId, budgetLineItemId: budgetLineIdFor("g"), vendorInvoiceId: id("mm-vendor-invoice-lonestar"), department: "Camera", label: "Camera, lighting, and grip rentals vs. estimate", estimateCents: 500_000, actualCents: 505_000, varianceCents: 5_000, status: "reconciled", reconciledAt: day(-6), reconciledByUserId: userId } },
      { create: { id: id("mm-actualization-post"), projectId, budgetLineItemId: budgetLineIdFor("h"), vendorInvoiceId: id("mm-vendor-invoice-cedarcreek"), department: "Post", label: "Post-production vs. estimate", estimateCents: 1_050_000, actualCents: 930_000, varianceCents: -120_000, status: "reconciled", reconciledAt: day(-6), reconciledByUserId: userId } },
      { create: { id: id("mm-actualization-props"), projectId, budgetLineItemId: budgetLineIdFor("e"), reimbursableExpenseId: id("mm-reimbursable-signage"), department: "Art", label: "Props and signage vs. coded estimate", estimateCents: 130_000, actualCents: 140_000, varianceCents: 10_000, status: "reconciled", reconciledAt: day(-6), reconciledByUserId: userId } },
    ],

    // -------------------------------------------------------------------
    // projectAuditRun / projectRisk / projectBlocker / projectDecision
    // -------------------------------------------------------------------
    projectAuditRun: [
      { create: { id: id("mm-audit"), projectId, generatedBy: "example-seed", status: "resolved", summary: "Project delivered, billed, and closed. Both flagged risks resolved before wrap.", readinessScore: 100, riskLevel: "low", sourceRecords: ["project", "tasks", "schedule", "safety", "budget"], counts: { risks: 1, blockers: 1, decisions: 1 } } },
    ],
    projectRisk: [
      { create: { id: id("mm-risk-remodel"), projectId, auditRunId: id("mm-audit"), findingKey: "flagship-remodel-punchlist", title: "Flagship remodel punch-list work not confirmed complete", category: "production", severity: "high", probability: "unlikely", impact: "Could expose unfinished sections on camera.", reason: "The remodel's punch-list completion was pending as of the tech scout.", evidence: ["Task: Confirm reopening signage installed before the reveal shot", "Tech scout notes"], recommendedAction: "Walk the flagship two days before the shoot to confirm every section is camera-ready.", ownerLabel: "Rosa Delgado", dueDate: day(-77), status: "resolved" } },
    ],
    projectBlocker: [
      { create: { id: id("mm-blocker-claims"), projectId, auditRunId: id("mm-audit"), findingKey: "reopening-claim-wording", title: "Reopening promotion claim wording not yet cleared", severity: "high", reason: "The script contains a spoken reopening promotion claim awaiting written legal approval.", ownerLabel: "Rosa Delgado", dueDate: day(-78), affectedPhase: "pre_pro", requiredBefore: "shoot", sourceRecord: { type: "task", id: id("mm-task-claims") }, status: "resolved" } },
    ],
    projectDecision: [
      { create: { id: id("mm-decision-schedule"), projectId, auditRunId: id("mm-audit"), findingKey: "flagship-coverage-order", title: "Protect morning storefront light or the associate's early call", reason: "The storefront reveal needed early morning light, while the associate needed HMU staged and ready.", options: ["Shoot the reveal first", "Stage HMU first", "Add a pre-light hour"], recommendedOption: "Shoot the reveal first", financialImpact: "No increase if HMU is staged by 6:45 AM.", scheduleImpact: "Reveal starts 8:00 AM; preserves the morning window light.", safetyImpact: "No forklift movement begins before the safety briefing.", requiredByDate: day(-76), ownerLabel: "Theo Ramirez", sourceRecords: ["schedule", "shotlist", "safety"], status: "decided" } },
    ],

    // -------------------------------------------------------------------
    // clientPortalConfig / portalTask / portalAsset / clientAccessCode
    // -------------------------------------------------------------------
    clientPortalConfig: [
      { create: { id: id("mm-portal-config"), projectId, stage: "delivered", description: "The Mesquite & Main reopening campaign is delivered, on air, and closed. Final assets are posted below.", milestones: [{ label: "Treatment approved", status: "complete" }, { label: "Shoot days", status: "complete" }, { label: "Final delivery", status: "complete" }, { label: "On air", status: "complete" }] } },
    ],
    portalTask: [
      { create: { id: id("mm-portal-task-signoff"), projectId, title: "Approve the final broadcast master", description: "Approve the final cut ahead of the station traffic deadline.", status: "done", createdBy: "producer", createdByName: "Theo Ramirez", assignedTo: "client", priority: "high", dueDate: day(-47) } },
      { create: { id: id("mm-portal-task-request"), projectId, title: "Send the case study photos from the reopening weekend", description: "Client asked for a few extra behind-the-scenes stills for their internal newsletter.", status: "done", createdBy: "client", createdByName: "Rosa Delgado", assignedTo: "producer", priority: "normal", dueDate: day(-38) } },
    ],
    portalAsset: [
      { create: { id: id("mm-portal-asset-broadcast"), projectId, stage: "delivered", fileName: "broadcast-final-frame.jpg", fileSize: 334960, fileType: "image/jpeg", blobUrl: ASSET("portal-final-frame.jpg"), uploadedBy: "producer", uploadedByName: "Production Engine" } },
      { create: { id: id("mm-portal-asset-stills"), projectId, stage: "delivered", fileName: "in-store-stills-preview.jpg", fileSize: 334960, fileType: "image/jpeg", blobUrl: ASSET("portal-final-frame.jpg"), uploadedBy: "producer", uploadedByName: "Production Engine" } },
    ],
    clientAccessCode: [
      { create: { id: id("mm-access-code"), code: ctx.accessCode(), projectId, label: "Mesquite & Main client portal access", maxUses: 25, expiresAt: day(46) } },
    ],
    clientUser: [
      {
        create: {
          id: id("mm-clientuser-rosa"),
          email: "rosa.delgado@mesquite-and-main.example",
          name: "Rosa Delgado",
          company: clientName,
          role: "primary",
          passwordHash: null,
          lastLoginAt: day(-12),
        },
      },
    ],
    clientProjectAccess: [
      { create: { id: id("mm-clientaccess-rosa"), clientUserId: id("mm-clientuser-rosa"), projectId, role: "viewer" } },
    ],

    // -------------------------------------------------------------------
    // vendorCloseout / payrollCloseout
    // -------------------------------------------------------------------
    vendorCloseout: VENDORS.map((v) => ({
      create: {
        id: id(`mm-vendor-closeout-${v.key}`),
        vendorCommitmentId: id(`mm-vendor-commitment-${v.key}`),
        state: "closed",
        finalInvoiceCents: v.amount,
        expectedVsActualCents: 0,
        closedByUserId: userId,
        closedAt: day(-7),
        notes: `Fictional closeout for ${v.name}. Paid in full.`,
      },
    })),
    payrollCloseout: [
      { create: { id: id("mm-payroll-closeout"), projectId, state: "closed", payrollVendorName: "Fictional Payroll Co. (Example)", totalPaidCents: 2_670_000, timecardsFinalizedAt: day(-8), payrollIssuedAt: day(-7), closedAt: day(-7), closedByUserId: userId, notes: "All ten crew timecards finalized and paid. Payroll closed." } },
    ],

    // -------------------------------------------------------------------
    // wrapPacket / openIssue / collectionNote / learningCapture / archiveRecord
    // -------------------------------------------------------------------
    wrapPacket: (() => {
      const contentJson = {
        project: { id: projectId, title: "Mesquite & Main Store Reopening Campaign (Example)", phase: "wrap" },
        finalActualStatus: "under_budget",
        approvedExtras: [
          { id: id("mm-change-order"), title: "Add the :15 cutdown and two extra verticals", number: "CO-MM-001", status: "approved", approvedAt: day(-70).toISOString() },
        ],
        vendorInvoiceStatus: { total: 4, byState: { pending: 0, scheduled: 0, paid: 4, disputed: 0, voided: 0, unpaid: 0 } },
        payrollCloseStatus: "closed",
        missingDocumentation: [],
        collectionNotes: [
          { id: id("mm-collection-note"), stage: "paid", amountOutstandingCents: 0, note: "Deposit and final balance both received. Nothing outstanding. Fictional training record.", followUpAt: null },
        ],
        unresolvedRights: [],
        deliveryLog: [
          { id: id("mm-delivery-receipt-broadcast"), destination: "Station traffic desk (Example)", deliveredAt: day(-44).toISOString() },
        ],
        archiveLocations: [
          { id: id("mm-archive-record"), kind: "drive", label: "Mesquite & Main Primary Archive (Example)", path: "EXAMPLE_DRIVE/2026/Mesquite_Main_Reopening", preserveSet: ["budget", "cos", "matrix", "rights", "schedule", "dprs", "delivery_log", "masters", "archive_note"], verifiedAt: day(-8).toISOString() },
        ],
        billingRecommendation: { ready: true, blockingCount: 0, warningCount: 0 },
        compiledAt: day(-5).toISOString(),
      };
      return [{ create: { id: id("mm-wrap-packet"), projectId, version: 1, contentJson, compiledByUserId: userId, notes: "Fictional final wrap packet. Job delivered, billed, paid, and closed." } }];
    })(),
    openIssue: [
      { create: { id: id("mm-open-issue"), projectId, title: "Signage vendor short-shipped one panel", description: "Fictional resolved item: the vinyl signage vendor shipped one panel short; covered by a spare panel from the print run before the reveal shot.", severity: "low", status: "resolved", ownerUserId: userId, resolvedAt: day(-75), resolvedByUserId: userId } },
    ],
    collectionNote: [
      { create: { id: id("mm-collection-note"), projectId, stage: "paid", amountOutstandingCents: 0, invoiceSentAt: day(-40), paidAt: day(-12), note: "Deposit and final balance both received in full. Nothing outstanding. Fictional training record.", ownerUserId: userId } },
    ],
    learningCapture: [
      { create: { id: id("mm-learning-capture"), projectId, whatWorked: "Running the tech scout with only department heads, not the full crew, kept pre-production costs down without slowing the shoot.", whatFailed: "The reopening signage vendor's short shipment was not caught until the morning of the shoot.", hiddenMultiplier: "The stockroom forklift-spotter requirement added a recurring safety-pause the schedule had not budgeted for.", pricingAssumptionWrong: "Signage and staging props ran about 8% over the coded line, mostly from the reshoot-ready spare panel.", whatChangesNextTime: "Confirm signage vendor delivery a full day ahead, with a spare-panel buffer built into the props line by default.", capturedByUserId: userId } },
    ],
    archiveRecord: [
      { create: { id: id("mm-archive-record"), projectId, kind: "drive", label: "Mesquite & Main Primary Archive (Example)", path: "EXAMPLE_DRIVE/2026/Mesquite_Main_Reopening", preserveSet: ["budget", "cos", "matrix", "rights", "schedule", "dprs", "delivery_log", "masters", "archive_note"], verifiedAt: day(-8), verifiedByUserId: userId, notes: "Fictional path. Camera originals and masters retained for 7 years per the standard retention policy." } },
    ],
  } satisfies ExampleJobRows;
};
