/**
 * Harbor & Pine Spring Spot (Example): a live pre-production job.
 *
 * A Dallas specialty coffee roaster launching a spring cold-brew blend with a
 * :30 broadcast + online commercial, cutdowns, and a local creator package.
 * Agency: Saltwater Creative (Example). The project itself and its Calendar
 * ScheduleDay holds (tech scout, shoot day 1, shoot day 2) already exist,
 * written by lib/example-calendar-seed.ts; this spec fills in everything a
 * real pre-production job would carry around them, plus its own PAST camera
 * and look test day at the roastery so the project has one wrapped shoot day
 * to show DPR, hot costs, crew pay, and a delivered look-test grade.
 *
 * See lib/example-jobs/types.ts for the contract every spec keeps.
 */
import { Prisma } from "@prisma/client";

import { REVIEW_LINK_CONTENT_TYPE } from "../review-space";
import { rightsWindowLookaheads } from "./rights-lookaheads";
import type { ExampleJobRows, ExampleJobSpec } from "./types";

const ASSET = (file: string) => `/example-project/harbor-pine/${file}`;

export const harborPineJob: ExampleJobSpec = (ctx) => {
  const { id, day, at, now, userId, templateIds, clientIds } = ctx;
  const projectId = id("project-harbor-pine");
  const clientId = clientIds.harborPine;
  const clientName = "Harbor & Pine Coffee (Example)";

  // A rolling-window-safe instant: fixed to `now`, never to the week's
  // Monday, so a surface reading "in the last N days" / "in the next N days"
  // is satisfied no matter which weekday the seed runs on (rule 7).
  const nowOffset = (ms: number) => new Date(now.getTime() + ms);
  const DAY_MS = 86_400_000;

  const cafeLocationId = id("hp-location-cafe");
  const roasteryLocationId = id("hp-location-roastery");
  const scoutDayId = id("cal-harbor-scout");
  const shootDay1Id = id("cal-harbor-day-1");
  const shootDay2Id = id("cal-harbor-day-2");
  const testDayId = id("hp-day-camera-test");

  // ---------------------------------------------------------------------
  // People: client contact, crew, cast, vendor contacts
  // ---------------------------------------------------------------------

  const clientPersonId = id("hp-person-client");
  const contactId = id("hp-contact-client");

  const CREW = [
    { key: "director", name: "Marisol Ibarra", role: "Director", day: 285_000, kit: 0, city: "Austin", phone: "0151", testDay: true },
    { key: "dp", name: "Grant Whitfield", role: "Director of Photography", day: 225_000, kit: 90_000, city: "Dallas", phone: "0152", testDay: true },
    { key: "1ac", name: "Devon Pruitt", role: "1st Assistant Camera", day: 95_000, kit: 25_000, city: "Dallas", phone: "0153", testDay: true },
    { key: "gaffer", name: "Terrence Boyd", role: "Gaffer", day: 100_000, kit: 40_000, city: "Dallas", phone: "0154", testDay: true },
    { key: "keygrip", name: "Hollis Nakagawa", role: "Key Grip", day: 95_000, kit: 35_000, city: "Dallas", phone: "0155", testDay: true },
    { key: "pd", name: "Wren Calloway", role: "Production Designer", day: 110_000, kit: 20_000, city: "Dallas", phone: "0156", testDay: true },
    { key: "foodstylist", name: "Odette Marchetti", role: "Food Stylist", day: 90_000, kit: 30_000, city: "Fort Worth", phone: "817 555 0114", testDay: false },
    { key: "sound", name: "Desmond Achebe", role: "Production Sound Mixer", day: 105_000, kit: 55_000, city: "Dallas", phone: "0157", testDay: true },
    { key: "pm", name: "Callie Fenwick", role: "Producer / PM", day: 150_000, kit: 0, city: "Dallas", phone: "0158", testDay: true },
  ] as const;
  const phoneOf = (last4: string) => (last4.startsWith("817") ? `+1 ${last4}` : `+1 214 555 ${last4}`);
  const emailOf = (name: string) => `${name.toLowerCase().replace(/[^a-z]+/g, ".")}@example.invalid`;
  const crewPersonId = (key: string) => id(`hp-person-crew-${key}`);
  const crewMemberId = (key: string) => id(`hp-crew-${key}`);
  const projectCrewId = (key: string) => id(`hp-project-crew-${key}`);

  const CAST = [
    { key: "barista", name: "Naomi Strand", role: "PRINCIPAL" as const, fee: 250_000, phone: "0159" },
    { key: "customer", name: "Percy Odom", role: "FEATURED_EXTRA" as const, fee: 65_000, phone: "0160" },
  ] as const;
  const castPersonId = (key: string) => id(`hp-person-cast-${key}`);
  const castMemberId = (key: string) => id(`hp-cast-${key}`);
  const projectCastId = (key: string) => id(`hp-project-cast-${key}`);

  const creatorPersonId = id("hp-person-cast-creator");
  const creatorCastMemberId = id("hp-cast-creator");
  const creatorProjectCastId = id("hp-project-cast-creator");

  const VENDORS = [
    { key: "bigd", name: "Big D Cinema Rentals (Example)", category: "Camera & Lighting Rental", categoryKey: "camera", tax: "LLC_S_CORPORATION", contact: "Marcus Kwan", phone: "0163" },
    { key: "trinity", name: "Trinity Table Catering (Example)", category: "Catering", categoryKey: "catering", tax: "LLC_PARTNERSHIP", contact: "Lena Ford", phone: "0164" },
    { key: "bishop", name: "Bishop Arts Prop House (Example)", category: "Props & Wardrobe", categoryKey: null, tax: "INDIVIDUAL", contact: "Simone Ruiz", phone: "0165" },
  ] as const;
  const vendorId = (key: string) => id(`hp-vendor-${key}`);
  const vendorContactId = (key: string) => id(`hp-vendor-contact-${key}`);
  const vendorContactPersonId = (key: string) => id(`hp-person-vendor-${key}`);

  // ---------------------------------------------------------------------
  // Estimate / budget line categories (shared by Estimate and BudgetLineItem)
  // ---------------------------------------------------------------------

  const BUDGET_LINES = [
    { key: "a", category: "A", description: "Pre-production, scouting, and wrap", amount: 450_000 },
    { key: "b", category: "B", description: "Shooting crew: 9 department heads across test day and 2 shoot days", amount: 2_150_000 },
    { key: "c", category: "C", description: "Cast, talent, and creator package", amount: 600_000 },
    { key: "d", category: "D", description: "Travel and living", amount: 180_000 },
    { key: "e", category: "E", description: "Props, wardrobe, and food styling", amount: 220_000 },
    { key: "f", category: "F", description: "Studio and location fees", amount: 480_000 },
    { key: "g", category: "G", description: "Camera, lighting, and grip equipment", amount: 1_240_000 },
    { key: "h", category: "H", description: "Post-production: edit, color, mix, captions, masters", amount: 3_200_000 },
    { key: "i", category: "I", description: "Insurance, production fee, and other", amount: 380_000 },
  ] as const;
  const CONTRACTED_BASE_CENTS = 11_800_000;
  const INTERNAL_BUDGET_CENTS = 8_900_000;

  const budgetLineIdFor = (key: string) => id(`hp-budget-line-${key}`);

  // ---------------------------------------------------------------------
  // Scope packet: scopeSnapshot, its children, the deliverable matrix, and
  // the three bid scenarios. The snapshot's createdAt sits before the
  // estimate's own (set explicitly below) so the Assistant Producer
  // chronology in lib/project-engine/ai-meta.ts never reads it as stale.
  // ---------------------------------------------------------------------
  const scopeSnapshotId = id("hp-scope-snapshot");
  const scopeSnapshotCreatedAt = day(-18);
  const scopeSummary =
    "A :30 broadcast and online commercial launching Harbor & Pine's spring cold-brew blend, with cutdowns and a local creator package.";

  const SCOPE_ASSUMPTIONS = [
    "Both shoot days run in Dallas, TX with no travel days beyond the director's flight.",
    "Talent, crew, and creator content rights match the terms already signed in the deal memos and releases.",
    "Cafe and roastery locations stay available on the confirmed shoot dates with no weather-driven reschedule.",
  ];
  const SCOPE_EXCLUSIONS = [
    "Paid media buying and placement, handled separately by Saltwater Creative.",
    "Additional cutdowns beyond the four :06 bumpers, which require a change order.",
    "Talent travel outside the Dallas metro area.",
  ];
  const SCOPE_RISKS: { text: string; severity: "low" | "medium" | "high"; mitigation: string | null }[] = [
    {
      text: "Cold-brew claim wording is not yet legally cleared, risking a reshoot of the barista's line.",
      severity: "high",
      mitigation: "Lock the claims sheet with legal before shoot day 1.",
    },
    {
      text: "Roastery forklift traffic could delay camera moves on the process coverage day.",
      severity: "medium",
      mitigation: null,
    },
  ];
  const DELIVERABLE_MATRIX_ROWS = [
    { platform: "broadcast", aspect: "16:9", runtime: "0:30", language: "en", versions: 1, legalCopy: "Client legal must approve the exact cold-brew claim wording before broadcast traffic." },
    { platform: "paid_social", aspect: "16:9", runtime: "0:15", language: "en", versions: 1, legalCopy: null },
    { platform: "paid_social", aspect: "16:9", runtime: "0:06", language: "en", versions: 3, legalCopy: null },
    { platform: "paid_social", aspect: "9:16", runtime: "0:15", language: "en", versions: 1, legalCopy: null },
    { platform: "other", aspect: "4:5", runtime: "n/a", language: "en", versions: 8, legalCopy: null },
    { platform: "internal", aspect: "16:9", runtime: "1:30", language: "en", versions: 1, legalCopy: null },
  ];
  const BID_SCENARIOS: { label: "A" | "B" | "C"; title: string; description: string; totalCents: number }[] = [
    {
      label: "A",
      title: "Lean cut package",
      description: "One broadcast master and a single social cutdown only, no bumpers or creator package.",
      totalCents: 9_500_000,
    },
    {
      label: "B",
      title: "Full spring launch package",
      description: "The accepted scope: two shoot days, the full deliverable set, and the local creator package.",
      totalCents: CONTRACTED_BASE_CENTS,
    },
    {
      label: "C",
      title: "Extended social package",
      description: "Adds a second local creator and two additional cutdowns for expanded paid social flighting.",
      totalCents: 14_200_000,
    },
  ];

  return {
    // -------------------------------------------------------------------
    // person / crewMember / castMember / contact
    // -------------------------------------------------------------------
    personFollowUp: [
      {
        create: {
          id: id("hp-followup-shot-list"),
          personId: clientPersonId,
          title: "Get Priya's sign-off on the shot list before the tech scout (Example)",
          type: "check_in",
          dueAt: day(1),
          createdBy: userId,
        },
      },
      {
        create: {
          id: id("hp-followup-weekly"),
          personId: clientPersonId,
          title: "Weekly status call with Priya (Example)",
          type: "call",
          dueAt: day(4),
          recurringDays: 7,
          createdBy: userId,
        },
      },
    ],
    person: [
      {
        create: {
          id: clientPersonId,
          displayName: "Priya Shah",
          primaryEmail: "priya.shah@example.invalid",
          phoneMobile: phoneOf("0150"),
          city: "Dallas",
          state: "TX",
          pocketHook: "Fictional client contact for the Harbor & Pine example project only",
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
          gearNotes: "Fictional training profile for the Harbor & Pine example. Rates and equipment are examples only.",
        },
      })),
      ...CAST.map((c) => ({
        create: {
          id: castPersonId(c.key),
          displayName: c.name,
          primaryEmail: emailOf(c.name),
          phoneMobile: phoneOf(c.phone),
          city: "Dallas",
          state: "TX",
        },
      })),
      {
        create: {
          id: creatorPersonId,
          displayName: "Yasmin Ortiz",
          primaryEmail: "yasmin.ortiz@example.invalid",
          phoneMobile: phoneOf("0161"),
          city: "Dallas",
          state: "TX",
          instagramHandle: "@yasminbrews",
          pocketHook: "Fictional local coffee creator for the Harbor & Pine example project only",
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
        notes: "Fictional crew record for the Harbor & Pine example.",
      },
    })),
    castMember: [
      ...CAST.map((c) => ({
        create: {
          id: castMemberId(c.key),
          personId: castPersonId(c.key),
          name: c.name,
          email: emailOf(c.name),
          phone: phoneOf(c.phone),
          city: "Dallas",
          state: "TX",
          unionStatus: "NON_UNION" as const,
          notes: "Fictional on-camera talent for the Harbor & Pine example.",
        },
      })),
      {
        create: {
          id: creatorCastMemberId,
          personId: creatorPersonId,
          name: "Yasmin Ortiz",
          email: "yasmin.ortiz@example.invalid",
          phone: phoneOf("0161"),
          city: "Dallas",
          state: "TX",
          unionStatus: "NON_UNION" as const,
          instagramHandle: "@yasminbrews",
          tiktokHandle: "@yasminbrews",
          primaryPlatform: "INSTAGRAM" as const,
          followerCount: 42_000,
          engagementRate: 4.8,
          contentNiche: "Coffee and specialty drinks",
          influencerTier: "MICRO" as const,
          notes: "Fictional local coffee creator for the Harbor & Pine example.",
        },
      },
    ],
    contact: [
      {
        create: {
          id: contactId,
          personId: clientPersonId,
          clientId,
          name: "Priya Shah",
          company: clientName,
          role: "Marketing Director",
          email: "priya.shah@example.invalid",
          phone: phoneOf("0150"),
          nextAction: "Confirm final cold-brew claim wording before shoot week",
          notes: "Fictional contact. Approves cuts on behalf of the brand team.",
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
        preferred: v.key === "bigd",
        // Filed under the workspace's example vendor categories, with a W-9 on file.
        categoryId: v.categoryKey ? id(`ws-category-${v.categoryKey}`) : null,
        w9OnFile: true,
        taxClassification: v.tax,
        notes: "Fictional vendor created only for the Harbor & Pine example project.",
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
          name: "Harbor & Pine Spring Spot (Example)",
          isExample: false,
          status: "pre_production",
          phase: "pre_pro",
          projectType: "commercial",
          agency: "Saltwater Creative (Example)",
          description:
            "Fictional :30 broadcast and online spring cold-brew launch commercial for a Dallas specialty coffee roaster, with cutdowns and a local creator package.",
          notes: "TRAINING PROJECT: fictional job that exists to show a live pre-production example. All people, companies, rates, and documents are fictional.",
          deliverableNotes:
            ":30 broadcast master, :15 cutdown, three :06 bumpers, one 9:16 social cut, eight still pulls. 13-week broadcast cycle, 12 months paid social.",
          shootLocation: "Dallas, TX",
          startDate: day(8),
          endDate: day(9),
          budgetLowCents: 11_200_000,
          budgetHighCents: 12_400_000,
          director: "Marisol Ibarra (Example)",
          producer: "Callie Fenwick (Example)",
          poNumber: "HP-2026-0142",
          color: "#C9A227",
          deletedAt: null,
        },
      },
    ],
    projectMember: [{ create: { id: id("hp-project-member"), projectId, userId, addedById: userId } }],
    projectCrew: CREW.map((c) => ({
      create: {
        id: projectCrewId(c.key),
        projectId,
        crewMemberId: crewMemberId(c.key),
        name: c.name,
        role: c.role,
        dayRateCents: c.day,
        kitFeeCents: c.kit,
        bookingStatus: "booked" as const,
        notes: "Rate locked for the camera test and both shoot days. Fictional example only.",
      },
    })),
    projectCast: [
      {
        create: {
          id: projectCastId("barista"),
          projectId,
          castMemberId: castMemberId("barista"),
          bookingStatus: "CONFIRMED" as const,
          characterName: "Lead Barista",
          roleType: "PRINCIPAL" as const,
          paymentStructure: "FLAT_FEE" as const,
          totalFeeCents: 250_000,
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
          id: projectCastId("customer"),
          projectId,
          castMemberId: castMemberId("customer"),
          bookingStatus: "CONFIRMED" as const,
          characterName: "Regular Customer",
          roleType: "FEATURED_EXTRA" as const,
          paymentStructure: "FLAT_FEE" as const,
          totalFeeCents: 65_000,
          w9Status: "RECEIVED" as const,
          usageTerritory: "United States",
          usageDuration: "13-week broadcast cycle, 12 months paid social",
          usageDurationStart: "FIRST_POST_DATE" as const,
          organicSocialAllowed: true,
          paidSocialAllowed: true,
          broadcastAllowed: true,
          releaseFormStatus: "SIGNED" as const,
          notes: "Fictional featured extra, cafe interiors day.",
        },
      },
      {
        create: {
          id: creatorProjectCastId,
          projectId,
          castMemberId: creatorCastMemberId,
          bookingStatus: "CONFIRMED" as const,
          characterName: "Local coffee creator",
          roleType: "INFLUENCER" as const,
          bookingSource: "SOCIAL_MEDIA" as const,
          paymentStructure: "FLAT_FEE" as const,
          totalFeeCents: 180_000,
          w9Status: "RECEIVED" as const,
          hasDeliverables: true,
          contentApprovalRequired: true,
          talkingPoints: "Cold-steeped 48 hours. Small-batch Dallas roastery. New for spring.",
          requiredHashtags: "#HarborAndPineExample #SpringColdBrewExample",
          usageTerritory: "United States",
          usageDuration: "6 months from first post",
          usageDurationStart: "FIRST_POST_DATE" as const,
          organicSocialAllowed: true,
          paidSocialAllowed: true,
          whitelistingPermitted: true,
          contentOwnership: "CREATOR_OWNS_BRAND_LICENSE" as const,
          exclusivityType: "CATEGORY" as const,
          exclusivityCategory: "Coffee and cold-brew beverages",
          exclusivityWindow: "30 days after go-live",
          releaseFormStatus: "SIGNED" as const,
          ndaRequired: true,
          ndaSigned: false,
          travelRequired: false,
          notes: "Fictional creator deal: two Instagram Reels and one TikTok.",
        },
      },
    ],
    influencerDeliverable: [
      {
        create: {
          id: id("hp-influencer-reel-1"),
          projectCastId: creatorProjectCastId,
          platform: "INSTAGRAM" as const,
          format: "IG_REEL" as const,
          description: "Reel 1: cafe morning routine with the spring cold-brew.",
          durationSpec: ":30-:45",
          aspectRatio: "9:16",
          talkingPoints: "Cold-steeped 48 hours. New for spring.",
          requiredHashtags: "#HarborAndPineExample #SpringColdBrewExample",
          requiredDisclosure: "#ad",
          draftDueDate: day(11),
          goLiveDate: day(14),
          status: "BRIEFED" as const,
        },
      },
      {
        create: {
          id: id("hp-influencer-reel-2"),
          projectCastId: creatorProjectCastId,
          platform: "INSTAGRAM" as const,
          format: "IG_REEL" as const,
          description: "Reel 2: latte-art pour, closer product macro.",
          durationSpec: ":20-:30",
          aspectRatio: "9:16",
          requiredHashtags: "#HarborAndPineExample #SpringColdBrewExample",
          requiredDisclosure: "#ad",
          draftDueDate: day(12),
          goLiveDate: day(16),
          status: "BRIEFED" as const,
        },
      },
      {
        create: {
          id: id("hp-influencer-tiktok-1"),
          projectCastId: creatorProjectCastId,
          platform: "TIKTOK" as const,
          format: "TIKTOK" as const,
          description: "TikTok: quick-cut cold-brew taste test at the roastery.",
          durationSpec: ":15-:25",
          aspectRatio: "9:16",
          requiredHashtags: "#HarborAndPineExample #SpringColdBrewExample",
          requiredDisclosure: "#ad",
          draftDueDate: day(12),
          goLiveDate: day(17),
          status: "BRIEFED" as const,
        },
      },
    ],

    // -------------------------------------------------------------------
    // location / locationPhoto / locationAgreement / projectLocation
    // -------------------------------------------------------------------
    location: [
      {
        create: {
          id: cafeLocationId,
          name: "Deep Ellum Corner Cafe (Example)",
          address: "2618 Elm Street (Example)",
          city: "Dallas",
          state: "TX",
          zip: "75226",
          region: "DFW",
          description: "Fictional hero cafe interior with storefront windows, espresso bar, and street-facing patio.",
          contactName: "Reggie Vance",
          contactEmail: "reggie.vance@example.invalid",
          contactPhone: phoneOf("0162"),
          amenities: ["street parking", "practical power", "storefront windows"],
          dayRateCents: 180_000,
          status: "CONFIRMED",
          notes: "Training location only. Do not contact or travel to this address.",
        },
      },
      {
        create: {
          id: roasteryLocationId,
          name: "Harbor & Pine Roastery (Example)",
          address: "4410 Singleton Boulevard (Example)",
          city: "Dallas",
          state: "TX",
          zip: "75212",
          region: "DFW",
          description: "Fictional warehouse roastery with a loading dock, roasting drum floor, and forklift traffic.",
          contactName: "Priya Shah",
          contactEmail: "priya.shah@example.invalid",
          contactPhone: phoneOf("0150"),
          amenities: ["loading dock", "forklift access", "three-phase power"],
          dayRateCents: 140_000,
          status: "CONFIRMED",
          notes: "Training location only. Do not contact or travel to this address.",
        },
      },
    ],
    locationPhoto: [
      { create: { id: id("hp-location-photo-cafe"), locationId: cafeLocationId, url: ASSET("location-cafe.jpg"), caption: "Deep Ellum Corner Cafe, storefront and espresso bar", sortOrder: 0 } },
      { create: { id: id("hp-location-photo-roastery"), locationId: roasteryLocationId, url: ASSET("location-roastery.jpg"), caption: "Harbor & Pine Roastery, drum roaster on the production floor", sortOrder: 0 } },
    ],
    locationAgreement: [
      { create: { id: id("hp-location-agreement-cafe"), locationId: cafeLocationId, fileName: "deep-ellum-cafe-agreement.html", fileUrl: ASSET("location-agreement-cafe.html"), fileType: "text/html", status: "SIGNED" } },
      { create: { id: id("hp-location-agreement-roastery"), locationId: roasteryLocationId, fileName: "harbor-pine-roastery-agreement.html", fileUrl: ASSET("location-agreement-roastery.html"), fileType: "text/html", status: "SIGNED" } },
    ],
    projectLocation: [
      {
        create: {
          id: id("hp-project-location-cafe"),
          projectId,
          locationId: cafeLocationId,
          role: "Hero cafe interior, latte-art macro, hero pour",
          status: "CONFIRMED",
          shootStartAt: day(8),
          shootEndAt: day(8),
          notes: "Keep the storefront windows unblocked until 10:00 for morning light.",
        },
      },
      {
        create: {
          id: id("hp-project-location-roastery"),
          projectId,
          locationId: roasteryLocationId,
          role: "Roastery process coverage and exterior dusk hero",
          status: "CONFIRMED",
          shootStartAt: day(9),
          shootEndAt: day(9),
          notes: "Coordinate forklift traffic with the roastery floor lead before each take.",
        },
      },
    ],

    // -------------------------------------------------------------------
    // projectEquipment
    // -------------------------------------------------------------------
    projectEquipment: [
      { create: { id: id("hp-equipment-camera"), projectId, name: "Cinema Camera Package (A/B bodies)", category: "Camera", quantity: 2, dailyRateCents: 140_000, notes: "Matched A/B bodies with media and power." } },
      { create: { id: id("hp-equipment-lenses"), projectId, name: "24-70mm zoom + 100mm macro set", category: "Lenses", quantity: 1, dailyRateCents: 45_000, notes: "Macro required for latte-art and pour detail." } },
      { create: { id: id("hp-equipment-lighting"), projectId, name: "LED lighting + grip package", category: "Lighting", quantity: 1, dailyRateCents: 120_000, notes: "Warm practicals for the cafe, cool fill for the roastery dusk exterior." } },
      { create: { id: id("hp-equipment-sound"), projectId, name: "Boom + wireless lavalier package", category: "Sound", quantity: 1, dailyRateCents: 30_000, notes: "Espresso machine noise floor is high; plan for ADR on hero lines." } },
    ],

    // -------------------------------------------------------------------
    // booking: one PERSON booking per crew member and per cast member on
    // this project (ProjectCrew / ProjectCast rows above).
    // -------------------------------------------------------------------
    booking: [
      ...CREW.map((c) => ({
        create: {
          id: id(`hp-booking-crew-${c.key}`),
          projectId,
          resourceType: "PERSON" as const,
          resourceId: crewPersonId(c.key),
          crewMemberId: crewMemberId(c.key),
          status: "CONFIRMED" as const,
          startsAt: c.testDay ? day(-3) : day(8),
          endsAt: c.testDay ? day(9) : day(8),
          rateCents: c.day * (c.testDay ? 3 : 1),
          currency: "USD",
          notes: c.testDay
            ? "Fictional booking across the camera test and both shoot days."
            : "Fictional booking for shoot day 1, cafe interiors and food styling.",
        },
      })),
      {
        create: {
          id: id("hp-booking-cast-barista"),
          projectId,
          resourceType: "PERSON",
          resourceId: castPersonId("barista"),
          castMemberId: castMemberId("barista"),
          status: "CONFIRMED",
          startsAt: day(8),
          endsAt: day(8),
          rateCents: 250_000,
          currency: "USD",
          notes: "Fictional booking for the lead barista, shoot day 1.",
        },
      },
      {
        create: {
          id: id("hp-booking-cast-customer"),
          projectId,
          resourceType: "PERSON",
          resourceId: castPersonId("customer"),
          castMemberId: castMemberId("customer"),
          status: "CONFIRMED",
          startsAt: day(8),
          endsAt: day(8),
          rateCents: 65_000,
          currency: "USD",
          notes: "Fictional booking for the featured extra, shoot day 1.",
        },
      },
      {
        create: {
          id: id("hp-booking-cast-creator"),
          projectId,
          resourceType: "PERSON",
          resourceId: creatorPersonId,
          castMemberId: creatorCastMemberId,
          status: "CONFIRMED",
          startsAt: day(8),
          endsAt: day(9),
          rateCents: 180_000,
          currency: "USD",
          notes: "Fictional booking for the local creator, present across both shoot days.",
        },
      },
    ],

    // -------------------------------------------------------------------
    // scheduleDay (only the test day; the tech scout and shoot days are the
    // Calendar's own ScheduleDay rows, referenced by id) / assignments
    // -------------------------------------------------------------------
    scheduleDay: [
      {
        create: {
          id: testDayId,
          projectId,
          date: day(-3),
          startTime: "08:00",
          wrapTime: "14:00",
          locationId: roasteryLocationId,
          locationName: "Harbor & Pine Roastery (Example)",
          locationAddress: "4410 Singleton Boulevard (Example), Dallas, TX 75212",
          label: "Camera and look test",
          holdStatus: "confirmed",
          notes: "Camera, lighting, and espresso-bar look test ahead of the spring shoot.",
        },
      },
    ],
    scheduleCrewAssignment: CREW.filter((c) => c.testDay).map((c) => ({
      create: {
        id: id(`hp-schedule-crew-${c.key}`),
        scheduleDayId: testDayId,
        crewMemberId: crewMemberId(c.key),
        name: c.name,
        role: c.role,
        callTime: "08:00",
        rateCents: c.day,
      },
    })),
    scheduleEquipmentAssignment: [
      { create: { id: id("hp-schedule-equipment-camera"), scheduleDayId: testDayId, itemName: "Cinema camera package + macro set", category: "Camera", quantity: 1, dailyRateCents: 185_000, notes: "Load-in at 07:30 through the roastery loading dock." } },
      { create: { id: id("hp-schedule-equipment-lighting"), scheduleDayId: testDayId, itemName: "LED lighting + grip package", category: "Lighting", quantity: 1, dailyRateCents: 120_000, notes: "Test warm cafe practicals side by side with roastery daylight balance." } },
    ],

    // -------------------------------------------------------------------
    // callSheet + children (test day: sent/confirmed; day 1: draft)
    // -------------------------------------------------------------------
    callSheet: [
      {
        create: {
          id: id("hp-call-sheet-test"),
          projectId,
          scheduleDayId: testDayId,
          shootDate: day(-3),
          callTime: "8:00 AM",
          wrapTime: "2:00 PM",
          locationId: roasteryLocationId,
          locationName: "Harbor & Pine Roastery (Example)",
          locationAddress: "4410 Singleton Boulevard (Example), Dallas, TX 75212",
          parkingNotes: "Crew parking along the north loading apron. Keep the forklift lane clear.",
          weatherSummary: "Overcast, light rain by midday",
          weatherTemp: "58°F",
          sunrise: "7:02 AM",
          sunset: "7:38 PM",
          lunchTime: "12:00 PM",
          hospitalName: "Deep Ellum Regional Medical Center (Example)",
          hospitalAddress: "1500 Training Way (Example), Dallas, TX",
          hospitalPhone: phoneOf("0167"),
          hospitalDistance: "6 minutes",
          status: "confirmed",
          generalNotes: "All records and contact details on this call sheet are fictional training data.",
          specialInstructions: "Forklift traffic active on the roastery floor. Camera and grip stay clear of the marked lane.",
          equipmentCamera: "A/B cinema bodies, 24-70mm zoom, 100mm macro",
          equipmentLighting: "LED package, negative fill, practical dimmer kit",
          equipmentGrip: "C-stands, doorway dolly, low-mode kit",
          equipmentNotes: "Verify espresso machine steam wand is cool before any macro insert.",
        },
      },
      {
        create: {
          id: id("hp-call-sheet-day1"),
          projectId,
          scheduleDayId: shootDay1Id,
          shootDate: day(8),
          callTime: "7:00 AM",
          wrapTime: "7:00 PM",
          locationId: cafeLocationId,
          locationName: "Deep Ellum Corner Cafe (Example)",
          locationAddress: "2618 Elm Street (Example), Dallas, TX 75226",
          parkingNotes: "Crew parking one block east. Keep the storefront curb clear for the grip truck.",
          weatherSummary: "Partly cloudy",
          weatherTemp: "71°F",
          sunrise: "7:00 AM",
          sunset: "7:42 PM",
          lunchTime: "1:00 PM",
          hospitalName: "Deep Ellum Regional Medical Center (Example)",
          hospitalAddress: "1500 Training Way (Example), Dallas, TX",
          hospitalPhone: phoneOf("0167"),
          hospitalDistance: "4 minutes",
          status: "draft",
          generalNotes: "All records and contact details on this call sheet are fictional training data.",
          specialInstructions: "Confirm espresso machine is de-energized before any steam-wand macro insert.",
          equipmentCamera: "A/B cinema bodies, 24-70mm zoom, 100mm macro",
          equipmentLighting: "LED package, 8x negative fill",
          equipmentGrip: "C-stands, doorway dolly, cable ramps for the public floor",
          equipmentNotes: "Cable-cover every run across the customer walkway.",
        },
      },
    ],
    crewCall: [
      ...CREW.filter((c) => c.testDay).map((c) => ({
        create: {
          id: id(`hp-crew-call-test-${c.key}`),
          callSheetId: id("hp-call-sheet-test"),
          crewMemberId: crewMemberId(c.key),
          name: c.name,
          role: c.role,
          callTime: "8:00 AM",
        },
      })),
      ...CREW.map((c) => ({
        create: {
          id: id(`hp-crew-call-day1-${c.key}`),
          callSheetId: id("hp-call-sheet-day1"),
          crewMemberId: crewMemberId(c.key),
          name: c.name,
          role: c.role,
          callTime: c.key === "foodstylist" ? "6:30 AM" : "7:00 AM",
          notes: c.key === "foodstylist" ? "Early call to stage latte-art props before doors open." : null,
        },
      })),
    ],
    callSheetKeyContact: [
      { create: { id: id("hp-callsheet-keycontact-test"), callSheetId: id("hp-call-sheet-test"), role: "Producer", name: "Callie Fenwick", phone: phoneOf("0158"), email: "callie.fenwick@example.invalid" } },
      { create: { id: id("hp-callsheet-keycontact-day1"), callSheetId: id("hp-call-sheet-day1"), role: "Producer", name: "Callie Fenwick", phone: phoneOf("0158"), email: "callie.fenwick@example.invalid" } },
    ],
    callSheetCastCall: [
      { create: { id: id("hp-callsheet-castcall-day1-barista"), callSheetId: id("hp-call-sheet-day1"), castMemberId: castMemberId("barista"), characterName: "Lead Barista", actorName: "Naomi Strand", pickupTime: "6:30 AM", hmuCall: "6:45 AM", onSetCall: "7:30 AM", scenes: "1, 2, 3", notes: "Espresso apron and branded pin provided by wardrobe." } },
      { create: { id: id("hp-callsheet-castcall-day1-customer"), callSheetId: id("hp-call-sheet-day1"), castMemberId: castMemberId("customer"), characterName: "Regular Customer", actorName: "Percy Odom", pickupTime: null, hmuCall: "8:00 AM", onSetCall: "9:00 AM", scenes: "2", notes: "Self-arrival, street parking validated." } },
    ],
    callSheetMeal: [
      { create: { id: id("hp-callsheet-meal-test"), callSheetId: id("hp-call-sheet-test"), meal: "Lunch", time: "12:00 PM", vendor: "Trinity Table Catering (Example)", notes: "Vegetarian option labeled separately." } },
      { create: { id: id("hp-callsheet-meal-day1"), callSheetId: id("hp-call-sheet-day1"), meal: "Lunch", time: "1:00 PM", vendor: "Trinity Table Catering (Example)", notes: "Vegetarian and dairy-free options labeled separately." } },
    ],
    callSheetVehicle: [
      { create: { id: id("hp-callsheet-vehicle-day1"), callSheetId: id("hp-call-sheet-day1"), vehicle: "Grip truck, 5-ton", assignment: "Equipment load-in and load-out", driver: "Alex Kim (Example)" } },
    ],
    callSheetNote: [
      { create: { id: id("hp-callsheet-note-test"), callSheetId: id("hp-call-sheet-test"), body: "Confirm de-energized steam wand with the roastery floor lead before macro coverage.", checked: true } },
      { create: { id: id("hp-callsheet-note-day1"), callSheetId: id("hp-call-sheet-day1"), body: "Confirm cold-brew claim wording sheet is on set before the hero pour setup.", checked: false } },
    ],
    callSheetEmergencyContact: [
      { create: { id: id("hp-callsheet-emergency-test-producer"), callSheetId: id("hp-call-sheet-test"), sortOrder: 0, label: "Producer", info: "Callie Fenwick, +1 214 555 0158" } },
      { create: { id: id("hp-callsheet-emergency-test-er"), callSheetId: id("hp-call-sheet-test"), sortOrder: 1, label: "Nearest emergency room (6 minutes)", info: "Deep Ellum Regional Medical Center (Example), +1 214 555 0167" } },
      { create: { id: id("hp-callsheet-emergency-day1"), callSheetId: id("hp-call-sheet-day1"), sortOrder: 0, label: "Nearest emergency room (4 minutes)", info: "Deep Ellum Regional Medical Center (Example), +1 214 555 0167" } },
    ],

    // -------------------------------------------------------------------
    // talentCallSheet / talentCall (day 1)
    // -------------------------------------------------------------------
    talentCallSheet: [
      {
        create: {
          id: id("hp-talent-callsheet-day1"),
          projectId,
          scheduleDayId: shootDay1Id,
          shootDate: day(8),
          generalCallTime: "7:30 AM",
          wrapTime: "7:00 PM",
          locationName: "Deep Ellum Corner Cafe (Example)",
          locationAddress: "2618 Elm Street (Example), Dallas, TX 75226",
          locationId: cafeLocationId,
          talentEntrance: "Rear kitchen door",
          parkingNotes: "Street parking one block east; validated by production.",
          holdingLocation: "Back office, converted to a talent holding room",
          mealInfo: "Lunch at 1:00 PM, vegetarian and dairy-free options available",
          wardrobeNotes: "Branded apron and pin for the lead barista, provided by wardrobe.",
          generalNotes: "Fictional training talent call sheet.",
          hospitalName: "Deep Ellum Regional Medical Center (Example)",
          hospitalAddress: "1500 Training Way (Example), Dallas, TX",
          hospitalPhone: phoneOf("0167"),
          hospitalDistance: "4 minutes",
          brandRepName: "Priya Shah",
          brandRepPhone: phoneOf("0150"),
          status: "draft",
        },
      },
    ],
    talentCall: [
      { create: { id: id("hp-talent-call-barista"), talentCallSheetId: id("hp-talent-callsheet-day1"), castMemberId: castMemberId("barista"), name: "Naomi Strand", characterName: "Lead Barista", roleType: "PRINCIPAL", callTime: "6:30 AM", hmuTime: "6:45 AM", onSetTime: "7:30 AM", scenes: "1, 2, 3" } },
      { create: { id: id("hp-talent-call-customer"), talentCallSheetId: id("hp-talent-callsheet-day1"), castMemberId: castMemberId("customer"), name: "Percy Odom", characterName: "Regular Customer", roleType: "FEATURED_EXTRA", callTime: "8:00 AM", hmuTime: "8:00 AM", onSetTime: "9:00 AM", scenes: "2" } },
    ],

    // -------------------------------------------------------------------
    // shotList / shot / shotCastAssignment
    // -------------------------------------------------------------------
    shotList: [
      { create: { id: id("hp-shotlist-day1"), projectId, scheduleDayId: shootDay1Id, locationId: cafeLocationId, title: "Day 1: Cafe Coverage", sceneNumber: "1-3", description: "Cafe interiors, latte-art macro, and the hero pour.", workflowStatus: "PLANNING" } },
      { create: { id: id("hp-shotlist-day2"), projectId, scheduleDayId: shootDay2Id, locationId: roasteryLocationId, title: "Day 2: Roastery + Exterior Dusk", sceneNumber: "4-5", description: "Roastery process coverage and the exterior dusk hero.", workflowStatus: "PLANNING" } },
    ],
    shot: [
      { create: { id: id("hp-shot-1a"), shotListId: id("hp-shotlist-day1"), locationId: cafeLocationId, shotNumber: "1A", size: "WS", movement: "Static", angle: "Eye Level", lens: "24mm", description: "Cafe interior opener as morning light fills the storefront windows.", notes: "Shoot first for window light.", completed: false, sortOrder: 0 } },
      { create: { id: id("hp-shot-2b"), shotListId: id("hp-shotlist-day1"), locationId: cafeLocationId, shotNumber: "2B", size: "ECU", movement: "Static", angle: "High", lens: "100mm macro", description: "Latte-art macro as the pattern sets in the cup.", notes: "Blocked until the barista confirms a clean pour on the first take.", completed: false, sortOrder: 1, blockingNotes: "Requires a de-energized steam wand check before camera moves in." } },
      { create: { id: id("hp-shot-3a"), shotListId: id("hp-shotlist-day1"), locationId: cafeLocationId, shotNumber: "3A", size: "MFS", movement: "Push In", angle: "Eye Level", lens: "50mm", description: "Hero pour of the spring cold-brew to camera.", completed: false, sortOrder: 2 } },
      { create: { id: id("hp-shot-5a"), shotListId: id("hp-shotlist-day2"), locationId: roasteryLocationId, shotNumber: "5A", size: "WS", movement: "Tracking", angle: "Eye Level", lens: "35mm", description: "Roasting drum in motion on the roastery floor.", notes: "Coordinate with the floor lead; forklift traffic active.", completed: false, sortOrder: 0 } },
      { create: { id: id("hp-shot-6a"), shotListId: id("hp-shotlist-day2"), locationId: roasteryLocationId, shotNumber: "6A", size: "WS", movement: "Static", angle: "Low", lens: "24mm", description: "Exterior dusk hero of the roastery loading dock.", completed: false, sortOrder: 1 } },
    ],
    shotCastAssignment: [
      { create: { id: id("hp-shotcast-barista-3a"), shotId: id("hp-shot-3a"), projectCastId: projectCastId("barista"), notes: "Barista delivers the hero pour to camera." } },
    ],

    // -------------------------------------------------------------------
    // shootDaySchedule / scheduleBlock (day 1)
    // -------------------------------------------------------------------
    shootDaySchedule: [
      {
        create: {
          id: id("hp-shootday-schedule-day1"),
          projectId,
          scheduleDayId: shootDay1Id,
          callSheetId: id("hp-call-sheet-day1"),
          talentCallSheetId: id("hp-talent-callsheet-day1"),
          title: "Day 1 live schedule",
          status: "DRAFT",
          notes: "Training schedule with representative production blocks.",
        },
      },
    ],
    scheduleBlock: [
      { create: { id: id("hp-block-call"), shootDayScheduleId: id("hp-shootday-schedule-day1"), blockType: "CREW_CALL", startTime: "07:00", endTime: "07:30", title: "Crew call and breakfast", sortOrder: 0 } },
      { create: { id: id("hp-block-safety"), shootDayScheduleId: id("hp-shootday-schedule-day1"), blockType: "SAFETY_MEETING", startTime: "07:30", endTime: "07:45", title: "Safety briefing: steam, cables, public floor", sortOrder: 1 } },
      { create: { id: id("hp-block-hero"), shootDayScheduleId: id("hp-shootday-schedule-day1"), blockType: "SHOT", startTime: "08:00", endTime: "09:30", title: "Cafe interior opener", sortOrder: 2, shotId: id("hp-shot-1a"), locationId: cafeLocationId } },
      { create: { id: id("hp-block-macro"), shootDayScheduleId: id("hp-shootday-schedule-day1"), blockType: "SHOT", startTime: "09:45", endTime: "11:15", title: "Latte-art macro", sortOrder: 3, shotId: id("hp-shot-2b"), locationId: cafeLocationId } },
      { create: { id: id("hp-block-lunch"), shootDayScheduleId: id("hp-shootday-schedule-day1"), blockType: "MEAL_BREAK", startTime: "13:00", endTime: "14:00", title: "Lunch", sortOrder: 4 } },
      { create: { id: id("hp-block-wrap"), shootDayScheduleId: id("hp-shootday-schedule-day1"), blockType: "WRAP_LOAD_OUT", startTime: "18:30", endTime: "19:00", title: "Media verify and load-out", sortOrder: 5 } },
    ],

    // -------------------------------------------------------------------
    // taskBoard / task / taskChecklistItem
    // -------------------------------------------------------------------
    taskBoard: [{ create: { id: id("hp-taskboard"), projectId, columns: ["To Do", "In Progress", "Review", "Done"] } }],
    task: [
      { create: { id: id("hp-task-claims"), boardId: id("hp-taskboard"), title: "Lock cold-brew claim wording", description: "Fictional training task.", status: "In Progress", position: 0, priority: "critical", department: "Client", dueDate: day(2), isCritical: true } },
      { create: { id: id("hp-task-wardrobe"), boardId: id("hp-taskboard"), title: "Approve barista wardrobe and apron branding", description: "Fictional training task.", status: "Review", position: 1, priority: "high", department: "Creative", dueDate: day(4), isCritical: false } },
      { create: { id: id("hp-task-forklift"), boardId: id("hp-taskboard"), title: "Confirm roastery forklift spotter certification", description: "Fictional training task.", status: "To Do", position: 2, priority: "high", department: "Production", dueDate: day(6), isCritical: false } },
      { create: { id: id("hp-task-creatorbrief"), boardId: id("hp-taskboard"), title: "Send content brief to the local creator", description: "Fictional training task.", status: "Done", position: 3, priority: "medium", department: "Creative", dueDate: day(-5), isCritical: false } },
      { create: { id: id("hp-task-media"), boardId: id("hp-taskboard"), title: "Prepare media offload plan for both shoot days", description: "Fictional training task.", status: "To Do", position: 4, priority: "medium", department: "Camera", dueDate: day(7), isCritical: false } },
    ],
    taskChecklistItem: [
      { create: { id: id("hp-taskcheck-claims"), taskId: id("hp-task-claims"), text: "Confirm legal cleared the exact \"cold-steeped 48 hours\" wording", completed: false } },
    ],

    // -------------------------------------------------------------------
    // safetyPlan + children
    // -------------------------------------------------------------------
    safetyPlan: [
      {
        create: {
          id: id("hp-safety-plan"),
          projectId,
          hospitalName: "Deep Ellum Regional Medical Center (Example)",
          hospitalAddress: "1500 Training Way (Example), Dallas, TX",
          hospitalPhone: phoneOf("0167"),
          hospitalDistance: "6 minutes",
          evacuationPlan: "Exit through the roastery loading dock or the cafe's rear kitchen door and assemble in the marked crew parking area.",
          emergencyContacts: [
            { name: "Callie Fenwick", role: "Producer", phone: phoneOf("0158") },
            { name: "Terrence Boyd", role: "Gaffer, set electrical lead", phone: phoneOf("0154") },
            { name: "Priya Shah", role: "Location contact, Harbor & Pine Roastery", phone: phoneOf("0150") },
            { name: "Deep Ellum Regional Medical Center (Example)", role: "Nearest emergency room (6 minutes)", phone: phoneOf("0167") },
          ],
          insuranceNotes: "Fictional general-liability and rented-equipment coverage example.",
          briefingDocument: "Review steam-wand, cable, and forklift-traffic controls at the 7:30 safety meeting.",
          notes: "Training data only.",
        },
      },
    ],
    safetyRisk: [
      { create: { id: id("hp-safety-risk-steam"), safetyPlanId: id("hp-safety-plan"), sequence: "Espresso bar macro coverage", description: "Steam wands and hot liquids near camera and talent.", severity: "HIGH", mitigation: "Camera confirms a de-energized steam wand before any macro insert; barista handles all hot equipment.", status: "MITIGATED", sortOrder: 0 } },
      { create: { id: id("hp-safety-risk-cables"), safetyPlanId: id("hp-safety-plan"), sequence: "Cafe interior coverage", description: "Cables and stands in a public, occupied cafe.", severity: "MEDIUM", mitigation: "Cable-cover every run across the customer walkway and post a PA at the door during moves.", status: "IDENTIFIED", sortOrder: 1 } },
      { create: { id: id("hp-safety-risk-forklift"), safetyPlanId: id("hp-safety-plan"), sequence: "Roastery floor coverage", description: "Active forklift traffic on the roastery floor during camera moves.", severity: "HIGH", mitigation: "Certified forklift spotter present for all crew and camera positions on the floor.", status: "MITIGATED", sortOrder: 2 } },
    ],
    safetyEquipment: [
      { create: { id: id("hp-safety-equipment-extinguisher"), safetyPlanId: id("hp-safety-plan"), item: "Fire extinguisher, ABC 5lb", quantity: 2, sourced: true, assignedTo: "Key Grip" } },
      { create: { id: id("hp-safety-equipment-firstaid"), safetyPlanId: id("hp-safety-plan"), item: "First-aid kit, on-set", quantity: 1, sourced: true, assignedTo: "Producer" } },
    ],
    safetyCertification: [
      { create: { id: id("hp-safety-cert-forklift"), safetyPlanId: id("hp-safety-plan"), crewMemberId: crewMemberId("keygrip"), personName: "Hollis Nakagawa", certType: "Forklift spotter", certNumber: "EX-FLS-4471", expirationDate: nowOffset(300 * DAY_MS) } },
      { create: { id: id("hp-safety-cert-firstaid"), safetyPlanId: id("hp-safety-plan"), crewMemberId: crewMemberId("pm"), personName: "Callie Fenwick", certType: "First Aid / CPR", certNumber: "EX-FA-1182", expirationDate: nowOffset(500 * DAY_MS) } },
    ],
    safetyFile: [
      { create: { id: id("hp-safety-file-briefing"), safetyPlanId: id("hp-safety-plan"), category: "OTHER", fileName: "harbor-pine-safety-briefing.md", fileUrl: ASSET("safety-briefing.md"), fileType: "text/markdown", notes: "Fictional safety briefing notes for the camera test and both shoot days." } },
      { create: { id: id("hp-safety-file-insurance"), safetyPlanId: id("hp-safety-plan"), category: "INSURANCE", fileName: "harbor-pine-insurance-summary.md", fileUrl: ASSET("insurance-summary.md"), fileType: "text/markdown", notes: "Fictional certificate of insurance summary for the camera test and both shoot days." } },
    ],

    // -------------------------------------------------------------------
    // brief / treatment / treatmentSlide / script / referenceItem
    // -------------------------------------------------------------------
    brief: [
      {
        create: {
          id: id("hp-brief"),
          createdAt: ctx.projectCreatedAt.harborPine,
          updatedAt: ctx.projectCreatedAt.harborPine,
          clientId,
          projectId,
          status: "promoted",
          title: "Harbor & Pine Spring Spot (Example)",
          summary: "A :30 broadcast and online commercial launching Harbor & Pine's spring cold-brew blend, with cutdowns and a local creator package.",
          rawText:
            "Harbor & Pine Coffee is launching a spring cold-brew blend and wants a :30 broadcast and online commercial that feels like a real Deep Ellum morning: cold-steeped 48 hours, small-batch roasted, poured slow. We want the hero cafe, a look at the roastery, and a local creator to carry it onto social. Agency is Saltwater Creative. Deliverables: :30 master, :15 cutdown, three :06 bumpers, a vertical social cut, and still pulls. Budget target is roughly $118,000.",
          market: "Dallas, TX",
          projectTypeHint: "commercial",
          agency: "Saltwater Creative (Example)",
          targetStartDate: day(8),
          targetEndDate: day(9),
          contactId,
          createdById: userId,
          source: "UPLOAD",
          clientName,
          primaryContactName: "Priya Shah",
          primaryContactEmail: "priya.shah@example.invalid",
          primaryContactPhone: phoneOf("0150"),
          budgetKnown: true,
          budgetHintCents: CONTRACTED_BASE_CENTS,
        },
      },
    ],
    treatment: [
      {
        create: {
          id: id("hp-treatment"),
          projectId,
          version: 1,
          title: "Harbor & Pine: Spring, Poured Slow",
          status: "APPROVED",
          content: "A warm, tactile spring launch built from steam, condensation, and the ritual of a slow pour.",
          createdBy: "example-seed",
          clientName,
          partnershipCredit: "Saltwater Creative (Example) x Harbor & Pine Coffee (Example)",
          directorName: "Marisol Ibarra",
          directorRole: "Director",
          tagline: "Spring finds its temperature.",
        },
      },
    ],
    treatmentSlide: [
      {
        create: {
          id: id("hp-treatment-cover"),
          treatmentId: id("hp-treatment"),
          slotKey: "cover",
          layoutType: "COVER",
          sortOrder: 0,
          kicker: "Harbor & Pine, spring cold brew",
          heading: "Spring finds its temperature",
          body: "A :30 launch film built from steam, ice, and the ritual of the pour.",
          content: {
            titleTop: "Spring",
            titleAccent: "Finds Its",
            titleBottom: "Temperature",
            primaryTagline: "A cold-brew launch film for Harbor & Pine Coffee (Example)",
            secondaryTagline: "Directed by Marisol Ibarra (Example) for Saltwater Creative (Example)",
          },
        },
      },
      {
        create: {
          id: id("hp-treatment-stats"),
          treatmentId: id("hp-treatment"),
          slotKey: "stats",
          layoutType: "STATS_COLUMN",
          sortOrder: 1,
          kicker: "By the numbers",
          heading: "What spring is made of",
          body: "Steeped slow, roasted close, poured local.",
          content: {
            stats: [
              { num: "48", label: "Hours cold-steeped" },
              { num: "2", label: "Dallas locations" },
              { num: "1", label: "New spring blend" },
            ],
          },
        },
      },
      {
        create: {
          id: id("hp-treatment-numbered"),
          treatmentId: id("hp-treatment"),
          slotKey: "numbered",
          layoutType: "NUMBERED_LIST",
          sortOrder: 2,
          kicker: "The story",
          heading: "Three beats, one pour",
          body: "Steam meets ice, the pour finds the cup, the regular finds something new.",
          content: {
            items: [
              "Open on steam meeting ice at the espresso bar",
              "Follow the pour from roastery to cup",
              "Land on the regular who never orders the same thing twice",
            ],
            tagline: "Three beats, one pour.",
          },
        },
      },
      {
        create: {
          id: id("hp-treatment-testitems"),
          treatmentId: id("hp-treatment"),
          slotKey: "principles",
          layoutType: "TEST_ITEMS",
          sortOrder: 3,
          kicker: "Creative principles",
          heading: "What the camera protects",
          body: "Contrast, craft, and a real Deep Ellum morning.",
          content: {
            items: [
              { header: "Warmth vs. cold", tagline: "Contrast is the story", desc: "Steam and hot ceramic against the ice-forward cold-brew glass." },
              { header: "Hands, not faces", tagline: "Craft first", desc: "Tactile process detail before we ever land on Naomi's face." },
              { header: "Regulars, not actors", tagline: "Neighborhood feel", desc: "Cast reads like the actual Deep Ellum morning crowd." },
            ],
            safetyNote: "No open flame near the espresso bar during the steam beauty shots.",
          },
        },
      },
      {
        create: {
          id: id("hp-treatment-three"),
          treatmentId: id("hp-treatment"),
          slotKey: "vision",
          layoutType: "THREE_COLUMN",
          sortOrder: 4,
          kicker: "Visual language",
          heading: "Look, sound, pace",
          body: "Warm practicals, tactile sound, a patient camera.",
          content: {
            columns: [
              { title: "Look", text: "Warm practicals against cool morning light, high contrast on steam and condensation." },
              { title: "Sound", text: "Grinder, steam wand, pour, ice, a single acoustic guitar cue." },
              { title: "Pace", text: "Patient opens, a quicker cut through the roastery, settle again on the pour." },
            ],
          },
        },
      },
      {
        create: {
          id: id("hp-treatment-schedule"),
          treatmentId: id("hp-treatment"),
          slotKey: "schedule",
          layoutType: "SCHEDULE_GRID",
          sortOrder: 5,
          kicker: "Production calendar",
          heading: "Prep to shoot",
          body: "One camera test, one scout, two shoot days.",
          content: {
            prep: [
              { title: "Camera and look test", date: day(-3).toISOString().slice(0, 10), desc: "Roastery floor, steam and lighting reference" },
              { title: "Tech scout", date: day(3).toISOString().slice(0, 10), desc: "Walk both locations with full department heads" },
            ],
            shoot: [
              { title: "Shoot day 1", date: day(8).toISOString().slice(0, 10), desc: "Deep Ellum Corner Cafe: interiors, latte-art macro, hero pour" },
              { title: "Shoot day 2", date: day(9).toISOString().slice(0, 10), desc: "Harbor & Pine Roastery: process, exterior dusk" },
            ],
            safetyNote: "Forklift traffic active in the roastery during both prep and shoot.",
          },
        },
      },
      {
        create: {
          id: id("hp-treatment-location"),
          treatmentId: id("hp-treatment"),
          slotKey: "locations",
          layoutType: "LOCATION_THREE_COL",
          sortOrder: 6,
          kicker: "Where we shoot",
          heading: "Two Dallas locations",
          body: "A hero cafe and the roastery floor.",
          content: {
            columns: [
              { title: "Deep Ellum Corner Cafe (Example)", text: "Hero cafe interior, espresso bar, and the latte-art macro sequence." },
              { title: "Harbor & Pine Roastery (Example)", text: "Green coffee intake, roasting drum, and the exterior dusk hero." },
              { title: "Base camp", text: "Crew parking and holding staged at the roastery loading dock." },
            ],
          },
        },
      },
      {
        create: {
          id: id("hp-treatment-closing"),
          treatmentId: id("hp-treatment"),
          slotKey: "closing",
          layoutType: "CLOSING",
          sortOrder: 7,
          kicker: "The promise",
          heading: "Cold brew, warm welcome",
          body: "Harbor & Pine, spring 2026.",
          content: {
            closingHeading: "Cold brew,",
            closingHeadingLine2: "warm welcome.",
          },
        },
      },
    ],
    script: [
      {
        create: {
          id: id("hp-script"),
          projectId,
          version: 1,
          title: ":30 Harbor & Pine Spring Cold Brew",
          status: "PRODUCTION_SCRIPT",
          content:
            "OPEN ON: Steam curls off the espresso bar as morning light fills the cafe windows.\n\nVO: Some things are worth doing slow.\n\nHands finish a careful latte pour. The pattern sets.\n\nCUT TO: The roastery floor, the drum turning, green coffee becoming something else.\n\nBARISTA: Cold-steeped forty-eight hours. Small batch, right here in Dallas.\n\nEND FRAME: Harbor & Pine. Spring, poured slow.",
          revisionNotes: "Client must confirm the exact cold-brew claim wording before lock.",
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
      { create: { id: id("hp-reference-mood"), projectId, title: "Spring steam and citrus light", category: "MOOD", description: "Warm practicals, cool morning fill, steam and condensation as the visual signature.", sourceAttribution: "Fictional internal training reference", fileUrl: ASSET("mood-board.jpg"), fileType: "image/jpeg" } },
      { create: { id: id("hp-reference-inspiration"), projectId, title: "Competitive cold-brew launch reference", category: "REFERENCE", description: "Reference purpose: pacing and product-hero framing, not imitation.", sourceAttribution: "Fictional internal training reference", fileUrl: ASSET("reference-inspiration.jpg"), fileType: "image/jpeg" } },
      { create: { id: id("hp-reference-storyboard-1"), projectId, title: "Frame 1: cafe interior opener", category: "STORYBOARD", description: "Morning light fills the storefront windows.", sortOrder: 0, fileUrl: ASSET("storyboard-01-cafe-open.jpg"), fileType: "image/jpeg" } },
      { create: { id: id("hp-reference-storyboard-2"), projectId, title: "Frame 2: latte-art macro", category: "STORYBOARD", description: "Macro on the pattern as it sets in the cup.", sortOrder: 1, fileUrl: ASSET("storyboard-02-latte-art.jpg"), fileType: "image/jpeg" } },
      { create: { id: id("hp-reference-storyboard-3"), projectId, title: "Frame 3: roastery exterior dusk", category: "STORYBOARD", description: "Wide hero of the loading dock at dusk.", sortOrder: 2, fileUrl: ASSET("storyboard-03-roastery-dusk.jpg"), fileType: "image/jpeg" } },
      { create: { id: id("hp-reference-brief"), projectId, title: "Approved creative brief", category: "BRIEF", description: "Approved fictional creative brief for the spring cold-brew launch.", fileUrl: ASSET("creative-brief.md"), fileType: "text/markdown" } },
      { create: { id: id("hp-reference-notes"), projectId, title: "Call sheet and prep notes", category: "OTHER", description: "Shoot-week training notes.", fileUrl: ASSET("call-sheet-notes.md"), fileType: "text/markdown" } },
    ],

    // -------------------------------------------------------------------
    // cinematographyPlan + version + action + gearSuggestion
    // -------------------------------------------------------------------
    cinematographyPlan: [
      { create: { id: id("hp-cinema-plan"), projectId, title: "Harbor & Pine visual execution plan", status: "ACTIVE", activeVersionId: id("hp-cinema-plan-v1") } },
    ],
    cinematographyPlanVersion: [
      {
        create: {
          id: id("hp-cinema-plan-v1"),
          planId: id("hp-cinema-plan"),
          version: 1,
          content: {
            title: "Harbor & Pine visual execution plan v1",
            look: "Warm practical light in the cafe against cool morning fill; steam and condensation as texture; the roastery reads cooler and more industrial, warming only at the exterior dusk hero.",
            cameraAndLensing: "24-70mm zoom as the core coverage lens, 100mm macro for latte-art and pour detail, 35mm for roastery process movement.",
            lighting: "Practical dimmer kit and negative fill in the cafe; roastery uses available daylight through the loading dock with a single warm kicker for the dusk hero.",
            rawOutput: "Fictional visual-execution plan for the Harbor & Pine spring cold-brew launch.",
            status: "revised",
            audience: "internal",
            needsDpConfirmation: true,
            includedInProductionBook: true,
          },
        },
      },
    ],
    cinematographyPlanAction: [
      {
        create: {
          id: id("hp-cinema-action"),
          planId: id("hp-cinema-plan"),
          actionType: "dp_gaffer",
          payload: {
            title: "Confirm espresso-bar practical dimming",
            detail: "Review the practical dimmer plan and negative-fill placement against the camera test footage before the shoot-day prelight.",
            targetRole: "DP / gaffer",
            sourceText: "Practical dimmer kit and negative fill in the cafe.",
            taskId: null,
          },
          status: "proposed",
        },
      },
    ],
    cinematographyGearSuggestion: [
      {
        create: {
          id: id("hp-cinema-gear"),
          planId: id("hp-cinema-plan"),
          name: "100mm Macro Lens",
          rationale: `pe-cinematography-gear:${JSON.stringify({
            category: "Lenses",
            quantity: 1,
            dailyRate: 450,
            notes: "Required for the latte-art and hero-pour macro coverage.",
            projectEquipmentId: id("hp-equipment-lenses"),
            taskId: null,
          })}`,
          status: "suggested",
        },
      },
    ],

    // -------------------------------------------------------------------
    // travelBooking / lodgingBooking (director travels in for the shoot)
    // -------------------------------------------------------------------
    travelBooking: [
      {
        create: {
          id: id("hp-travel-director"),
          projectId,
          crewMemberId: crewMemberId("director"),
          scheduleDayId: shootDay1Id,
          travelerType: "crew",
          travelerName: "Marisol Ibarra",
          mode: "Flight",
          confirmationNumber: "EXAMPLEHP1",
          carrier: "Example Air",
          fromLocation: "Austin",
          toLocation: "Dallas",
          departAt: at(7, "18:00"),
          arriveAt: at(7, "19:10"),
          costCents: 42_000,
          notes: "Fictional itinerary. Hotel pickup assigned on arrival.",
        },
      },
    ],
    lodgingBooking: [
      {
        create: {
          id: id("hp-lodging-director"),
          projectId,
          crewMemberId: crewMemberId("director"),
          travelerType: "crew",
          travelerName: "Marisol Ibarra",
          hotelName: "Harbor District Hotel (Example)",
          address: "900 Example Avenue, Dallas, TX 75226",
          confirmationNumber: "EXAMPLEHP-HTL-9",
          checkInAt: day(7),
          checkOutAt: day(10),
          nightlyRateCents: 21_000,
          totalCostCents: 63_000,
          notes: "Fictional lodging record for the director, three nights.",
        },
      },
    ],

    // -------------------------------------------------------------------
    // mediaDrive
    // -------------------------------------------------------------------
    mediaDrive: [
      { create: { id: id("hp-media-drive-test"), projectId, scheduleDayId: testDayId, label: "CAM-A-TEST-001", format: "exFAT", capacity: "2 TB", cameraSource: "A Camera", shootDay: "Camera test", backupStatus: "MIRRORED", recipient: "Post Supervisor", notes: "Checksum-verified camera-test master. Fictional media record." } },
    ],

    // -------------------------------------------------------------------
    // deliverable / deliverableVersion / reviewNote / versionVariant / trafficPackage /
    // deliveryReceipt / rightsWindow
    // -------------------------------------------------------------------
    deliverable: [
      { create: { id: id("hp-deliverable-broadcast"), projectId, title: ":30 Broadcast Master", description: "Spring cold-brew launch, broadcast and online master.", format: "ProRes 422 HQ + H.264", duration: "00:30", platform: "Broadcast / Web", status: "NOT_STARTED", deliverySpecs: { aspectRatio: "16:9", resolution: "1920x1080", captions: true, cleanTextMaster: true }, dueDate: day(20), clientVisible: true, sortOrder: 0 } },
      { create: { id: id("hp-deliverable-cutdown"), projectId, title: ":15 Cutdown", description: "Fifteen-second broadcast and social cutdown.", format: "H.264", duration: "00:15", platform: "Broadcast / Paid Social", status: "NOT_STARTED", deliverySpecs: { aspectRatio: "16:9", captions: true }, dueDate: day(21), clientVisible: true, sortOrder: 1 } },
      { create: { id: id("hp-deliverable-bumpers"), projectId, title: "Three :06 Bumpers", description: "Three six-second bumpers for pre-roll and social.", format: "H.264", duration: "3 x 00:06", platform: "Paid Social", status: "NOT_STARTED", deliverySpecs: { aspectRatio: "16:9", captions: true }, dueDate: day(21), clientVisible: true, sortOrder: 2 } },
      { create: { id: id("hp-deliverable-social"), projectId, title: "9:16 Social Cut", description: "Vertical cut for Stories and Reels placements.", format: "H.264", duration: "00:15", platform: "Paid Social", status: "NOT_STARTED", deliverySpecs: { aspectRatio: "9:16", resolution: "1080x1920", captions: true }, dueDate: day(21), clientVisible: true, sortOrder: 3 } },
      { create: { id: id("hp-deliverable-stills"), projectId, title: "8 Still Pulls", description: "Eight still frame pulls for social and print support.", format: "JPEG / TIFF", platform: "Social / Print", status: "NOT_STARTED", dueDate: day(22), clientVisible: true, sortOrder: 4 } },
      {
        create: {
          id: id("hp-deliverable-looktest"),
          projectId,
          title: "Camera and Look Test Reference",
          description: "Internal look and camera test reference from the roastery test day.",
          format: "ProRes 422 LT",
          duration: "00:90",
          platform: "Internal",
          status: "DELIVERED",
          deliverySpecs: { aspectRatio: "16:9", resolution: "1920x1080" },
          dueDate: day(-2),
          deliveredAt: nowOffset(-2 * DAY_MS),
          clientVisible: true,
          notes: "Delivered to the agency for look and lighting sign-off ahead of the shoot.",
          sortOrder: 5,
        },
      },
    ],
    deliverableVersion: [
      { create: { id: id("hp-deliverable-review-looktest-v1"), deliverableId: id("hp-deliverable-looktest"), versionNumber: 1, fileName: "vimeo.com", blobUrl: "https://vimeo.com/76979871", contentType: REVIEW_LINK_CONTENT_TYPE, frameRate: 24, uploadedByName: "Callie Fenwick (Example)", decision: "APPROVED", decidedByName: "Priya Shah", decidedAt: day(-2) } },
    ],
    reviewNote: [
      { create: { id: id("hp-deliverable-review-looktest-v1-note"), deliverableVersionId: id("hp-deliverable-review-looktest-v1"), timeMs: null, body: "Look and lighting approved for the spring shoot.", authorKind: "CLIENT", authorName: "Priya Shah" } },
    ],
    versionVariant: [
      {
        create: {
          id: id("hp-version-broadcast-v1"),
          deliverableId: id("hp-deliverable-broadcast"),
          projectId,
          label: "Broadcast Master Rough Cut",
          runtimeSeconds: 30,
          aspectRatio: "16:9",
          language: "en",
          legalState: "pending_review",
          rightsState: "internal",
          deliveryLane: "broadcast",
          status: "wip",
          versionTag: "v01",
          notes: "Awaiting dailies from both shoot days before the first assembly.",
        },
      },
      {
        create: {
          id: id("hp-version-cutdown-v1"),
          deliverableId: id("hp-deliverable-cutdown"),
          projectId,
          label: "Cutdown Rough Cut",
          runtimeSeconds: 15,
          aspectRatio: "16:9",
          language: "en",
          legalState: "pending_review",
          rightsState: "internal",
          deliveryLane: "paid_social",
          status: "wip",
          versionTag: "v01",
          notes: "Trimmed from the broadcast assembly; currently running nine frames long.",
        },
      },
      {
        create: {
          id: id("hp-version-bumpers-v1"),
          deliverableId: id("hp-deliverable-bumpers"),
          projectId,
          label: "Bumpers Rough Cut",
          runtimeSeconds: 6,
          aspectRatio: "16:9",
          language: "en",
          legalState: "pending_review",
          rightsState: "internal",
          deliveryLane: "paid_social",
          status: "wip",
          versionTag: "v01",
          notes: "First of three six-second cuts, awaiting the other two.",
        },
      },
      {
        create: {
          id: id("hp-version-social-v1"),
          deliverableId: id("hp-deliverable-social"),
          projectId,
          label: "9:16 Social Cut Rough",
          runtimeSeconds: 15,
          aspectRatio: "9:16",
          language: "en",
          legalState: "pending_review",
          rightsState: "internal",
          deliveryLane: "paid_social",
          status: "wip",
          versionTag: "v01",
          notes: "Vertical reframe of the broadcast rough cut.",
        },
      },
      {
        create: {
          id: id("hp-version-stills-v1"),
          deliverableId: id("hp-deliverable-stills"),
          projectId,
          label: "Still Pulls Selects",
          runtimeSeconds: 0,
          aspectRatio: "4:5",
          language: "en",
          legalState: "pending_review",
          rightsState: "internal",
          deliveryLane: "web",
          status: "wip",
          versionTag: "v01",
          notes: "First pass of eight frame pulls for social and print.",
        },
      },
      {
        create: {
          id: id("hp-version-looktest-v2"),
          deliverableId: id("hp-deliverable-looktest"),
          projectId,
          label: "Look Test Grade v2",
          runtimeSeconds: 90,
          aspectRatio: "16:9",
          language: "en",
          legalState: "internal",
          rightsState: "internal",
          deliveryLane: "internal",
          status: "delivered",
          versionTag: "v02",
          fileName: "hp-looktest-v2.mov",
          notes: "Second grading pass on the roastery camera-test footage.",
        },
      },
    ],
    qCPass: [
      { create: { id: id("hp-qcpass-broadcast"), versionVariantId: id("hp-version-broadcast-v1"), round: "assembly", result: "pending", reviewerName: "Callie Fenwick", checklist: [{ item: "Dailies synced", ok: true }, { item: "Rough assembly complete", ok: false }] } },
      { create: { id: id("hp-qcpass-cutdown"), versionVariantId: id("hp-version-cutdown-v1"), round: "assembly", result: "failed", reviewerName: "Callie Fenwick", checklist: [{ item: "Runtime matches broadcast trim", ok: false }], notes: "Fifteen-second cutdown ran nine frames long against the broadcast trim; needs a re-cut.", completedAt: day(-1) } },
      { create: { id: id("hp-qcpass-bumpers"), versionVariantId: id("hp-version-bumpers-v1"), round: "assembly", result: "pending", reviewerName: "Callie Fenwick", checklist: [{ item: "First bumper cut", ok: true }, { item: "All three bumpers cut", ok: false }] } },
      { create: { id: id("hp-qcpass-social"), versionVariantId: id("hp-version-social-v1"), round: "assembly", result: "pending", reviewerName: "Callie Fenwick", checklist: [{ item: "Vertical reframe complete", ok: true }, { item: "Captions burned in", ok: false }] } },
      { create: { id: id("hp-qcpass-stills"), versionVariantId: id("hp-version-stills-v1"), round: "assembly", result: "pending", reviewerName: "Callie Fenwick", checklist: [{ item: "Eight frames pulled", ok: true }, { item: "Color pass on stills", ok: false }] } },
      { create: { id: id("hp-qcpass-looktest"), versionVariantId: id("hp-version-looktest-v2"), round: "finish", result: "passed", reviewerName: "Priya Shah", checklist: [{ item: "Look and lighting reviewed", ok: true }, { item: "Agency sign-off received", ok: true }], completedAt: nowOffset(-2 * DAY_MS) } },
    ],
    trafficPackage: [
      {
        create: {
          id: id("hp-traffic-looktest"),
          versionVariantId: id("hp-version-looktest-v2"),
          destination: "Saltwater Creative (Example) agency review link",
          fileUrl: ASSET("look-test-package-notes.md"),
          fileName: "look-test-package-notes.md",
          packagedAt: nowOffset(-2 * DAY_MS),
          notes: "Packaged look-test grade v2 for agency review.",
        },
      },
    ],
    deliveryReceipt: [
      {
        create: {
          id: id("hp-delivery-receipt-looktest"),
          trafficPackageId: id("hp-traffic-looktest"),
          deliveredAt: nowOffset(-2 * DAY_MS),
          destination: "Saltwater Creative (Example) agency review link",
          confirmationToken: "EX-HP-DELIVERY-9284",
          confirmationSource: "manual",
          notes: "Fictional delivery receipt for the look-test grade.",
        },
      },
    ],
    rightsWindow: [
      { create: { id: id("hp-rights-broadcast"), deliverableId: id("hp-deliverable-broadcast"), projectId, mediaScope: "Broadcast, all formats", territory: "United States", startsAt: day(8), endsAt: day(8 + 91), notes: "13-week broadcast cycle." } },
      { create: { id: id("hp-rights-cutdown"), deliverableId: id("hp-deliverable-cutdown"), projectId, mediaScope: "Broadcast and paid social cutdown", territory: "United States", startsAt: day(8), endsAt: day(8 + 91), notes: "13-week broadcast cycle, matches the :30 master." } },
      { create: { id: id("hp-rights-bumpers"), deliverableId: id("hp-deliverable-bumpers"), projectId, mediaScope: "Paid social bumpers", territory: "United States", startsAt: day(8), endsAt: day(8 + 365), notes: "12 months paid social." } },
      { create: { id: id("hp-rights-social"), deliverableId: id("hp-deliverable-social"), projectId, mediaScope: "Paid social", territory: "United States", startsAt: day(8), endsAt: day(8 + 365), notes: "12 months paid social." } },
      { create: { id: id("hp-rights-stills"), deliverableId: id("hp-deliverable-stills"), projectId, mediaScope: "Social and print stills", territory: "United States", startsAt: day(8), endsAt: day(8 + 365), notes: "12 months paid social and print support." } },
      { create: { id: id("hp-rights-looktest"), deliverableId: id("hp-deliverable-looktest"), projectId, mediaScope: "Internal look-test review", territory: "Internal only", startsAt: day(-3), endsAt: nowOffset(20 * DAY_MS), notes: "Internal review window for the camera and look test grade." } },
    ],

    // The 60, 30 and 7 day alerts the app writes with every window.
    expirationEvent: rightsWindowLookaheads(ctx, [
      "hp-rights-broadcast",
      "hp-rights-cutdown",
      "hp-rights-bumpers",
      "hp-rights-social",
      "hp-rights-stills",
      "hp-rights-looktest",
    ]),

    // -------------------------------------------------------------------
    // projectFile
    // -------------------------------------------------------------------
    projectFile: [
      { create: { id: id("hp-file-proposal"), projectId, category: "OTHER", fileName: "harbor-pine-proposal.html", fileSize: 3200, fileType: "text/html", blobUrl: ASSET("harbor-pine-proposal.html"), uploadedBy: "producer", uploadedByName: "Production Engine", notes: "@proposal:source\nApproved fictional production proposal." } },
      { create: { id: id("hp-file-brief"), projectId, category: "OTHER", fileName: "harbor-pine-creative-brief.md", fileSize: 1400, fileType: "text/markdown", blobUrl: ASSET("creative-brief.md"), uploadedBy: "producer", uploadedByName: "Production Engine", notes: "Approved fictional creative brief." } },
      { create: { id: id("hp-file-nda"), projectId, category: "NDA", fileName: "harbor-pine-nda-summary.md", fileSize: 900, fileType: "text/markdown", blobUrl: ASSET("nda-summary.md"), uploadedBy: "producer", uploadedByName: "Production Engine", notes: "Fictional NDA summary for the local creator." } },
      { create: { id: id("hp-file-locationrelease"), projectId, category: "RELEASE_LOCATION", fileName: "harbor-pine-location-release-notes.md", fileSize: 900, fileType: "text/markdown", blobUrl: ASSET("location-release-notes.md"), uploadedBy: "producer", uploadedByName: "Production Engine", notes: "Fictional location release summary for both locations." } },
      { create: { id: id("hp-file-insurance"), projectId, category: "INSURANCE", fileName: "harbor-pine-insurance-summary.md", fileSize: 900, fileType: "text/markdown", blobUrl: ASSET("insurance-summary.md"), uploadedBy: "producer", uploadedByName: "Production Engine", notes: "Fictional certificate of insurance summary." } },
    ],

    // -------------------------------------------------------------------
    // estimate / estimateLineItem
    // -------------------------------------------------------------------
    estimate: [
      {
        create: {
          id: id("hp-estimate"),
          briefId: id("hp-brief"),
          clientId,
          contactId,
          projectId,
          estimateNumber: "EX-HP-EST-001",
          title: "Harbor & Pine Spring Cold Brew, :30 Launch Film",
          status: "ACCEPTED",
          viewToken: ctx.viewToken(),
          createdAt: day(-17),
          shootDays: 2,
          shootStartDate: day(8),
          shootEndDate: day(9),
          notes: "Fictional accepted estimate for the Harbor & Pine example project.",
          totalCents: CONTRACTED_BASE_CENTS,
        },
      },
    ],
    estimateLineItem: [
      { create: { id: id("hp-estimateline-crew"), estimateId: id("hp-estimate"), name: "Production crew, 9 across the test day and 2 shoot days", category: "CREW", rateType: "FLAT", unitRateCents: 2_150_000, lineTotalCents: 2_150_000, sortOrder: 0 } },
      { create: { id: id("hp-estimateline-talent"), estimateId: id("hp-estimate"), name: "On-camera talent and creator package", category: "TALENT", rateType: "FLAT", unitRateCents: 600_000, lineTotalCents: 600_000, sortOrder: 1 } },
      { create: { id: id("hp-estimateline-gear"), estimateId: id("hp-estimate"), name: "Camera, lighting, and grip package", category: "GEAR", rateType: "FLAT", unitRateCents: 1_240_000, lineTotalCents: 1_240_000, sortOrder: 2 } },
      { create: { id: id("hp-estimateline-location"), estimateId: id("hp-estimate"), name: "Cafe and roastery location fees", category: "LOCATION", rateType: "FLAT", unitRateCents: 480_000, lineTotalCents: 480_000, sortOrder: 3 } },
      { create: { id: id("hp-estimateline-post"), estimateId: id("hp-estimate"), name: "Edit, color, mix, captions, and masters", category: "POST", rateType: "FLAT", unitRateCents: 3_200_000, lineTotalCents: 3_200_000, sortOrder: 4 } },
      { create: { id: id("hp-estimateline-productionfee"), estimateId: id("hp-estimate"), name: "Production management and agency fee", category: "PRODUCTION_FEE", rateType: "FLAT", unitRateCents: 4_130_000, lineTotalCents: 4_130_000, sortOrder: 5 } },
    ],

    // -------------------------------------------------------------------
    // scopeSnapshot + scopeAssumption / scopeExclusion / scopeRisk /
    // deliverableMatrix / bidScenario: the scope packet behind the brief.
    // -------------------------------------------------------------------
    scopeSnapshot: [
      {
        create: {
          id: scopeSnapshotId,
          briefId: id("hp-brief"),
          version: 1,
          status: "READY",
          confidence: "high",
          summary: scopeSummary,
          market: "Dallas, TX",
          projectType: "commercial",
          shootDays: 2,
          estimateId: id("hp-estimate"),
          supersededById: null,
          createdAt: scopeSnapshotCreatedAt,
          payload: {
            title: "Harbor & Pine Spring Spot (Example)",
            summary: scopeSummary,
            market: "Dallas, TX",
            projectType: "commercial",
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
              estimateStub: { shootDays: 2, projectType: "commercial" },
            })),
          },
        },
      },
    ],
    scopeAssumption: SCOPE_ASSUMPTIONS.map((text, index) => ({
      create: { id: id(`hp-scope-assumption-${index}`), scopeSnapshotId, text, sortOrder: index },
    })),
    scopeExclusion: SCOPE_EXCLUSIONS.map((text, index) => ({
      create: { id: id(`hp-scope-exclusion-${index}`), scopeSnapshotId, text, sortOrder: index },
    })),
    scopeRisk: SCOPE_RISKS.map((r, index) => ({
      create: { id: id(`hp-scope-risk-${index}`), scopeSnapshotId, text: r.text, severity: r.severity, mitigation: r.mitigation },
    })),
    deliverableMatrix: [
      { create: { id: id("hp-deliverable-matrix"), scopeSnapshotId, rows: DELIVERABLE_MATRIX_ROWS } },
    ],
    bidScenario: BID_SCENARIOS.map((s) => ({
      create: {
        id: id(`hp-bidscenario-${s.label.toLowerCase()}`),
        briefId: id("hp-brief"),
        label: s.label,
        title: s.title,
        description: s.description,
        estimateId: s.label === "B" ? id("hp-estimate") : null,
        totalCents: s.totalCents,
      },
    })),

    // -------------------------------------------------------------------
    // budget / budgetLine (condensed handoff) / projectBudget / budgetLineItem
    // -------------------------------------------------------------------
    budget: [{ create: { id: id("hp-base-budget"), projectId, subtotalCents: INTERNAL_BUDGET_CENTS, totalCents: CONTRACTED_BASE_CENTS } }],
    budgetLine: [
      { create: { id: id("hp-base-budget-line"), budgetId: id("hp-base-budget"), sortIndex: 0, name: "Production package", category: "Labor", department: "Production", rateType: "flat", quantity: 1, days: 1, unitRateCents: INTERNAL_BUDGET_CENTS, estimateCents: INTERNAL_BUDGET_CENTS, notes: "Condensed handoff line; detailed working budget below." } },
    ],
    projectBudget: [
      {
        create: {
          id: id("hp-working-budget"),
          projectId,
          notes: "Fictional working budget for the Harbor & Pine example.",
          contingencyBps: 500,
          insuranceBps: 150,
          productionFeeBps: 1200,
          contractedBaseCents: CONTRACTED_BASE_CENTS,
          internalBudgetCents: INTERNAL_BUDGET_CENTS,
          billingTermsJson: {
            version: 1,
            milestones: [
              { key: "deposit", label: "Deposit", percentBps: 5000, dueOffsetDays: 0 },
              { key: "production", label: "Production milestone", percentBps: 3000, dueOffsetDays: 0 },
              { key: "final", label: "Final delivery", percentBps: 2000, dueOffsetDays: 15 },
            ],
          },
          marginTargetBps: 2500,
          acceptedEstimateId: id("hp-estimate"),
          baselineLockedAt: day(-16),
        },
      },
    ],
    budgetLineItem: BUDGET_LINES.map((l, index) => ({
      create: {
        id: budgetLineIdFor(l.key),
        budgetId: id("hp-working-budget"),
        category: l.category,
        description: l.description,
        unitRateCents: l.amount,
        quantity: new Prisma.Decimal(1),
        days: new Prisma.Decimal(1),
        actualCents: l.key === "g" ? 1_245_000 : null,
        sortOrder: index,
        notes: "Fictional example values.",
      },
    })),

    // -------------------------------------------------------------------
    // fundingStatus / fundingMilestone
    // -------------------------------------------------------------------
    fundingStatus: [
      { create: { id: id("hp-funding"), projectId, poNumber: "HP-2026-0142", poCoveragePercent: 100, depositReceived: true, depositAmountCents: 5_900_000, notes: "50% deposit received. Production milestone invoiced; final balance due at delivery." } },
    ],
    fundingMilestone: [
      { create: { id: id("hp-funding-deposit"), fundingStatusId: id("hp-funding"), kind: "deposit", label: "50% deposit", amountCents: 5_900_000, dueDate: day(-14), triggered: true, triggeredAt: day(-12) } },
      { create: { id: id("hp-funding-production"), fundingStatusId: id("hp-funding"), kind: "mid_flight", label: "Production milestone", amountCents: 3_540_000, dueDate: day(13), triggered: true, triggeredAt: day(-2) } },
      { create: { id: id("hp-funding-final"), fundingStatusId: id("hp-funding"), kind: "delivery", label: "Final delivery balance", amountCents: 2_360_000, dueDate: day(23), triggered: false } },
    ],

    // -------------------------------------------------------------------
    // changeOrder / scopeChange / costExposure / overageRequest
    // -------------------------------------------------------------------
    changeOrder: [
      {
        create: {
          id: id("hp-change-order"),
          projectId,
          number: "CO-HP-001",
          title: "Add a fourth :06 bumper",
          status: "approved",
          summary: "Adds one additional :06 bumper cut for a secondary retail promotion.",
          clientPriceDeltaCents: 45_000,
          submittedAt: day(-5),
          approvedAt: day(-3),
        },
      },
    ],
    scopeChange: [
      { create: { id: id("hp-scope-change-bumper"), changeOrderId: id("hp-change-order"), description: "Add a fourth :06 bumper cut for a secondary retail promotion.", delta: { field: "bumper_count", from: 3, to: 4, unit: "bumpers" } } },
    ],
    costExposure: [
      { create: { id: id("hp-cost-exposure-bumper"), changeOrderId: id("hp-change-order"), label: "Additional edit and QC time for the fourth bumper", lowCents: 30_000, highCents: 55_000 } },
    ],
    overageRequest: [
      {
        create: {
          id: id("hp-overage-props"),
          projectId,
          currentStep: "producer_review",
          amountCents: 18_500,
          label: "Extra prop rental for the hero-pour reset",
          description: "A second cup and saucer set was needed to reset the hero pour between takes.",
          budgetLineItemId: budgetLineIdFor("e"),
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
          id: id("hp-invoice-deposit"),
          number: "EX-HP-001",
          projectId,
          contactId,
          status: "paid",
          subtotalCents: 5_900_000,
          totalCents: 5_900_000,
          issuedAt: day(-14),
          dueAt: day(-7),
          paidAt: day(-12),
          isDeposit: true,
          billingMilestoneKey: "deposit",
          billingScheduleVersion: 1,
          notes: "Fictional 50% production deposit.",
          memo: "Training example, no payment due.",
        },
      },
      {
        create: {
          id: id("hp-invoice-production"),
          number: "EX-HP-002",
          projectId,
          contactId,
          status: "sent",
          subtotalCents: 3_540_000,
          totalCents: 3_540_000,
          issuedAt: day(-2),
          dueAt: day(13),
          billingMilestoneKey: "production",
          billingScheduleVersion: 1,
          notes: "Fictional production milestone invoice.",
          memo: "Training example, not yet due.",
        },
      },
    ],
    clientInvoiceLineItem: [
      { create: { id: id("hp-invoice-line-deposit"), invoiceId: id("hp-invoice-deposit"), description: "50% production deposit, Harbor & Pine Spring Spot", quantity: new Prisma.Decimal(1), unitAmountCents: 5_900_000, amountCents: 5_900_000 } },
      { create: { id: id("hp-invoice-line-production"), invoiceId: id("hp-invoice-production"), description: "Production milestone, Harbor & Pine Spring Spot", quantity: new Prisma.Decimal(1), unitAmountCents: 3_540_000, amountCents: 3_540_000 } },
    ],
    clientInvoicePayment: [
      { create: { id: id("hp-invoice-payment-deposit"), invoiceId: id("hp-invoice-deposit"), kind: "RECEIPT", amountCents: 5_900_000, receivedAt: day(-12), method: "ACH", reference: "EX-HP-ACH-2291", note: "Fictional training receipt.", idempotencyKey: id("hp-invoice-payment-deposit"), payloadHash: id("hp-invoice-payment-deposit") } },
    ],
    reimbursableExpense: [
      {
        create: {
          id: id("hp-reimbursable-props"),
          projectId,
          description: "Backup cup and saucer set for the hero-pour reset",
          amountCents: 14_275,
          category: "Props",
          vendorName: "Bishop Arts Prop House (Example)",
          incurredAt: day(-2),
          budgetLineItemId: budgetLineIdFor("e"),
          createdByUserId: userId,
        },
      },
    ],

    // -------------------------------------------------------------------
    // document / permit / hold / insuranceRequest / cOIRecord / calendarEvent
    // -------------------------------------------------------------------
    document: [
      { create: { id: id("hp-doc-dealmemo-dp"), templateId: templateIds["crew-deal-memo"], projectId, projectCrewId: projectCrewId("dp"), personId: crewPersonId("dp"), status: "COMPLETED", formData: { crewName: "Grant Whitfield", role: "Director of Photography", rate: "225000", workDates: "camera test day and both shoot days", terms: "Kit fee included per day worked." }, recipientName: "Grant Whitfield", recipientEmail: "grant.whitfield@example.invalid", completedAt: day(-16) } },
      { create: { id: id("hp-doc-dealmemo-gaffer"), templateId: templateIds["crew-deal-memo"], projectId, projectCrewId: projectCrewId("gaffer"), personId: crewPersonId("gaffer"), status: "DRAFT", formData: { crewName: "Terrence Boyd", role: "Gaffer" }, recipientName: "Terrence Boyd", recipientEmail: "terrence.boyd@example.invalid" } },
      { create: { id: id("hp-doc-talentrelease-barista"), templateId: templateIds["talent-release"], projectId, personId: castPersonId("barista"), status: "COMPLETED", formData: { talentName: "Naomi Strand", productionName: "Harbor & Pine Spring Spot (Example)", shootDate: day(8).toISOString().slice(0, 10), usageRights: "13-week broadcast cycle, 12 months paid social, United States." }, recipientName: "Naomi Strand", recipientEmail: "naomi.strand@example.invalid", completedAt: day(-9) } },
      { create: { id: id("hp-doc-locationrelease-cafe"), templateId: templateIds["location-release"], projectId, status: "COMPLETED", formData: { ownerName: "Reggie Vance", locationDescription: "Deep Ellum Corner Cafe (Example)", shootDates: day(8).toISOString().slice(0, 10), conditions: "Preserve storefront windows unblocked until 10:00 AM." }, recipientName: "Reggie Vance", recipientEmail: "reggie.vance@example.invalid", completedAt: day(-10) } },
      { create: { id: id("hp-doc-nda-creator"), templateId: templateIds.nda, projectId, personId: creatorPersonId, status: "SENT", formData: { effectiveDate: day(-6).toISOString().slice(0, 10), receivingPartyName: "Yasmin Ortiz", scope: "Unreleased spring cold-brew blend and campaign creative." }, recipientName: "Yasmin Ortiz", recipientEmail: "yasmin.ortiz@example.invalid" } },
      { create: { id: id("hp-doc-crewinvoice-dp"), templateId: templateIds["crew-invoice"], projectId, projectCrewId: projectCrewId("dp"), personId: crewPersonId("dp"), status: "COMPLETED", formData: { role: "Director of Photography", workDates: day(-3).toISOString().slice(0, 10), daysWorked: "1", dayRate: "225000", kitFee: "90000", totalPayment: "315000", crewName: "Grant Whitfield", invoiceNumber: "HP-CI-DP-01", paymentMethod: "ach", paymentDetails: "Direct deposit on file." }, completedAt: day(-1) } },
      { create: { id: id("hp-doc-crewinvoice-gaffer"), templateId: templateIds["crew-invoice"], projectId, projectCrewId: projectCrewId("gaffer"), personId: crewPersonId("gaffer"), status: "COMPLETED", formData: { role: "Gaffer", workDates: day(-3).toISOString().slice(0, 10), daysWorked: "1", dayRate: "100000", kitFee: "40000", totalPayment: "140000", crewName: "Terrence Boyd", invoiceNumber: "HP-CI-GAF-01", paymentMethod: "ach", paymentDetails: "Direct deposit on file." }, completedAt: day(-1) } },
      { create: { id: id("hp-doc-crewinvoice-sound"), templateId: templateIds["crew-invoice"], projectId, projectCrewId: projectCrewId("sound"), personId: crewPersonId("sound"), status: "COMPLETED", formData: { role: "Production Sound Mixer", workDates: day(-3).toISOString().slice(0, 10), daysWorked: "1", dayRate: "105000", kitFee: "55000", totalPayment: "160000", crewName: "Desmond Achebe", invoiceNumber: "HP-CI-SND-01", paymentMethod: "ach", paymentDetails: "Direct deposit on file." }, completedAt: day(-1) } },
      { create: { id: id("hp-doc-crewinvoice-keygrip"), templateId: templateIds["crew-invoice"], projectId, projectCrewId: projectCrewId("keygrip"), personId: crewPersonId("keygrip"), status: "COMPLETED", formData: { role: "Key Grip", workDates: day(-3).toISOString().slice(0, 10), daysWorked: "1", dayRate: "95000", kitFee: "35000", totalPayment: "130000", crewName: "Hollis Nakagawa", invoiceNumber: "HP-CI-KG-01", paymentMethod: "check", paymentDetails: "Mailed check, address on file." }, completedAt: day(-1) } },
    ],
    permit: [
      { create: { id: id("hp-permit-cafe"), projectId, projectLocationId: id("hp-project-location-cafe"), locationId: cafeLocationId, kind: "FILM", authority: "Deep Ellum Corner Cafe (Example)", jurisdiction: "Private property", name: "Interior filming authorization", status: "approved", feeCents: 0, submittedAt: day(-11), approvedAt: day(-9), expiresAt: day(20) } },
      { create: { id: id("hp-permit-roastery"), projectId, projectLocationId: id("hp-project-location-roastery"), locationId: roasteryLocationId, kind: "FILM", authority: "City of Dallas (Example)", jurisdiction: "Commercial warehouse district", name: "Roastery filming and forklift-floor access", status: "pending", feeCents: 15_000, submittedAt: day(1) } },
    ],
    permitRequirement: [
      { create: { id: id("hp-permitreq-cafe-1"), permitId: id("hp-permit-cafe"), label: "Submit cafe interior filming request", sortOrder: 0, dueAt: day(-12), completed: true, completedAt: day(-11), notes: "Fictional filing with the cafe owner." } },
      { create: { id: id("hp-permitreq-cafe-2"), permitId: id("hp-permit-cafe"), label: "Confirm storefront window access hours", sortOrder: 1, dueAt: day(-9), completed: true, completedAt: day(-9), notes: "Owner confirmed the storefront windows stay clear until 10:00 AM." } },
      { create: { id: id("hp-permitreq-cafe-3"), permitId: id("hp-permit-cafe"), label: "Post signed permit copy on set", sortOrder: 2, dueAt: day(7), completed: false, notes: "Fictional reminder for the day-of paperwork binder." } },
      { create: { id: id("hp-permitreq-roastery-1"), permitId: id("hp-permit-roastery"), label: "Submit forklift-access application", sortOrder: 0, dueAt: day(1), completed: true, completedAt: day(1), notes: "Fictional filing with the city permit office." } },
      { create: { id: id("hp-permitreq-roastery-2"), permitId: id("hp-permit-roastery"), label: "Provide certificate of insurance to the city", sortOrder: 1, dueAt: day(5), completed: false, notes: "Fictional pending requirement ahead of approval." } },
      { create: { id: id("hp-permitreq-roastery-3"), permitId: id("hp-permit-roastery"), label: "Schedule city inspector walk-through", sortOrder: 2, dueAt: day(7), completed: false, notes: "Fictional pending requirement ahead of approval." } },
    ],
    hold: [
      { create: { id: id("hp-hold-location"), projectId, locationId: cafeLocationId, resourceType: "LOCATION", resourceId: cafeLocationId, status: "confirmed", startDate: day(8), endDate: day(9), reason: "Fictional confirmed hold for the hero cafe interior." } },
      { create: { id: id("hp-hold-crew"), projectId, crewMemberId: crewMemberId("foodstylist"), resourceType: "PERSON", resourceId: crewMemberId("foodstylist"), status: "pending", startDate: day(8), endDate: day(8), reason: "Fictional pending first hold on the food stylist for latte-art day." } },
    ],
    insuranceRequest: [
      { create: { id: id("hp-insurance-request"), projectId, triggerKind: "standard", description: "General liability plus a roastery forklift-traffic endorsement.", requestedAt: day(-6) } },
    ],
    cOIRecord: [
      { create: { id: id("hp-coi-record"), projectId, holderName: "Harbor & Pine Roastery LLC (Example)", status: "certificate_received", namedInsureds: [{ name: "Harbor & Pine Coffee (Example)", kind: "Additional Insured" }], requestedAt: day(-6), issuedAt: day(-4), certificateReceivedAt: day(-4), expiresAt: day(361) } },
    ],
    calendarEvent: [
      { create: { id: id("hp-calendar-event-test"), projectId, title: "Harbor & Pine: Camera and Look Test", description: "Fictional camera and look test at the roastery.", location: "Harbor & Pine Roastery (Example)", startAt: day(-3), endAt: at(-3, "14:00"), color: "#C9A227" } },
      { create: { id: id("hp-calendar-event-shoot"), projectId, title: "Harbor & Pine: Shoot Days", description: "Fictional two-day spring cold-brew shoot.", location: "Deep Ellum Corner Cafe (Example) / Harbor & Pine Roastery (Example)", startAt: day(8), endAt: at(9, "19:00"), color: "#C9A227" } },
    ],

    // -------------------------------------------------------------------
    // vendorQuote / vendorQuoteLineItem / vendorCommitment / purchaseOrder /
    // vendorInvoice / crewInvoice
    // -------------------------------------------------------------------
    vendorQuote: [
      { create: { id: id("hp-vendor-quote-bigd"), vendorId: vendorId("bigd"), projectId, briefId: id("hp-brief"), quoteNumber: "BD-Q-2216", status: "converted", subtotalCents: 620_000, totalCents: 620_000, notes: "Fictional two-day camera, lighting, and grip package quote." } },
    ],
    vendorQuoteLineItem: [
      { create: { id: id("hp-vendor-quote-line-1"), quoteId: id("hp-vendor-quote-bigd"), description: "Camera and lighting package, 2 shoot days", quantity: new Prisma.Decimal(2), unitRateCents: 280_000, lineTotalCents: 560_000, sortOrder: 0 } },
      { create: { id: id("hp-vendor-quote-line-2"), quoteId: id("hp-vendor-quote-bigd"), description: "Grip and expendables package", quantity: new Prisma.Decimal(1), unitRateCents: 60_000, lineTotalCents: 60_000, sortOrder: 1 } },
    ],
    vendorCommitment: [
      { create: { id: id("hp-vendor-commitment-bigd-test"), vendorId: vendorId("bigd"), projectId, status: "fulfilled", description: "Camera and lighting package, camera test day", startDate: day(-3), endDate: day(-3), rateCents: 185_000 } },
      { create: { id: id("hp-vendor-commitment-bigd-shoot"), vendorId: vendorId("bigd"), projectId, status: "booked", description: "Camera, lighting, and grip package, both shoot days", startDate: day(8), endDate: day(9), rateCents: 620_000, vendorQuoteId: id("hp-vendor-quote-bigd") } },
      { create: { id: id("hp-vendor-commitment-trinity"), vendorId: vendorId("trinity"), projectId, status: "booked", description: "Catering, both shoot days", startDate: day(8), endDate: day(9), rateCents: 180_000 } },
      { create: { id: id("hp-vendor-commitment-bishop"), vendorId: vendorId("bishop"), projectId, status: "booked", description: "Coffee props and wardrobe supply", startDate: day(-5), endDate: day(9), rateCents: 64_000 } },
    ],
    purchaseOrder: [
      { create: { id: id("hp-po-bigd-test"), commitmentId: id("hp-vendor-commitment-bigd-test"), projectId, number: "EX-HP-PO-001", status: "issued", amountCents: 185_000, issuedAt: day(-4), issuedByUserId: userId } },
      { create: { id: id("hp-po-trinity"), commitmentId: id("hp-vendor-commitment-trinity"), projectId, number: "EX-HP-PO-002", status: "issued", amountCents: 180_000, issuedAt: day(-2), issuedByUserId: userId } },
      { create: { id: id("hp-po-bishop"), commitmentId: id("hp-vendor-commitment-bishop"), projectId, number: "EX-HP-PO-003", status: "issued", amountCents: 64_000, issuedAt: day(-5), issuedByUserId: userId } },
    ],
    vendorInvoice: [
      { create: { id: id("hp-vendor-invoice-bigd-test"), purchaseOrderId: id("hp-po-bigd-test"), vendorId: vendorId("bigd"), invoiceNumber: "BD-INV-3391", invoiceDate: day(-2), dueDate: day(13), amountCents: 185_000, budgetLineItemId: budgetLineIdFor("g"), notes: "Fictional vendor invoice for the camera test day package." } },
      { create: { id: id("hp-vendor-invoice-trinity"), purchaseOrderId: id("hp-po-trinity"), vendorId: vendorId("trinity"), invoiceNumber: "TT-INV-0552", invoiceDate: day(-1), dueDate: day(7), amountCents: 90_000, notes: "Fictional 50% catering deposit invoice." } },
      { create: { id: id("hp-vendor-invoice-bishop"), purchaseOrderId: id("hp-po-bishop"), vendorId: vendorId("bishop"), invoiceNumber: "BAP-INV-1187", invoiceDate: day(-1), dueDate: day(14), amountCents: 64_000, budgetLineItemId: budgetLineIdFor("e"), notes: "Fictional prop and wardrobe supply invoice." } },
    ],
    vendorPaymentStatus: [
      { create: { id: id("hp-vendorpayment-bigd-test"), vendorInvoiceId: id("hp-vendor-invoice-bigd-test"), state: "paid", paidAt: day(-1), method: "ACH", reference: "BD-PAY-9931", notes: "Fictional payment for the camera test day rental." } },
      { create: { id: id("hp-vendorpayment-trinity"), vendorInvoiceId: id("hp-vendor-invoice-trinity"), state: "scheduled", scheduledAt: day(6), notes: "Fictional scheduled payment for the catering deposit." } },
      { create: { id: id("hp-vendorpayment-bishop"), vendorInvoiceId: id("hp-vendor-invoice-bishop"), state: "pending", notes: "Fictional invoice awaiting production approval before payment." } },
    ],
    crewInvoice: [
      { create: { id: id("hp-crewinvoice-dp"), documentId: id("hp-doc-crewinvoice-dp"), crewMemberId: crewMemberId("dp"), paymentMethod: "ACH", status: "PAID", paidAt: day(-1) } },
      { create: { id: id("hp-crewinvoice-gaffer"), documentId: id("hp-doc-crewinvoice-gaffer"), crewMemberId: crewMemberId("gaffer"), paymentMethod: "ACH", status: "PAID", paidAt: day(-1) } },
      { create: { id: id("hp-crewinvoice-sound"), documentId: id("hp-doc-crewinvoice-sound"), crewMemberId: crewMemberId("sound"), paymentMethod: "ACH", status: "PAID", paidAt: day(-1) } },
      { create: { id: id("hp-crewinvoice-keygrip"), documentId: id("hp-doc-crewinvoice-keygrip"), crewMemberId: crewMemberId("keygrip"), paymentMethod: "CHECK", status: "PAID", paidAt: day(-1) } },
    ],

    // -------------------------------------------------------------------
    // dailyProductionReport / dPRSetup / hotCostEntry / setIssue /
    // weatherEvent / hotCostSnapshot
    // -------------------------------------------------------------------
    dailyProductionReport: [
      {
        create: {
          id: id("hp-dpr-test"),
          projectId,
          callSheetId: id("hp-call-sheet-test"),
          shootDate: day(-3),
          status: "wrapped",
          startedAt: at(-3, "08:02"),
          wrappedAt: at(-3, "14:10"),
          wrappedByUserId: userId,
          pressurePoints: ["Espresso-bar practical dimming reference", "Roastery daylight balance"],
          morningNotes: "Crew call on time. Roastery loading dock clear for load-in.",
          lunchCheckNotes: "Both look-test setups complete before lunch.",
          wrapNotes: "Camera and look test wrapped clean; grade v2 sent to the agency for review.",
          setupsPlanned: 2,
          setupsCompleted: 2,
        },
      },
    ],
    dPRSetup: [
      { create: { id: id("hp-dpr-setup-1"), dprId: id("hp-dpr-test"), label: "Roastery floor camera and look reference", plannedAt: at(-3, "08:30"), actualStartAt: at(-3, "08:40"), actualEndAt: at(-3, "10:30"), completed: true, notes: "Baseline daylight balance reference for the roastery." } },
      { create: { id: id("hp-dpr-setup-2"), dprId: id("hp-dpr-test"), label: "Espresso-bar side-by-side lighting test", plannedAt: at(-3, "11:00"), actualStartAt: at(-3, "11:10"), actualEndAt: at(-3, "13:30"), completed: true, notes: "Compared two practical-dimming levels against the macro lens." } },
    ],
    hotCostEntry: [
      { create: { id: id("hp-hotcost-gear"), dprId: id("hp-dpr-test"), projectId, category: "extra_gear", department: "Camera", label: "Additional macro lens for the hero-pour reset", amountCents: 18_500, approved: true, approvedByUserId: userId, approvedAt: at(-3, "13:00"), occurredAt: at(-3, "10:45"), notes: "Approved to preserve the macro coverage plan. Fictional example." } },
      { create: { id: id("hp-hotcost-safety"), dprId: id("hp-dpr-test"), projectId, category: "safety_related", department: "Production", label: "Added forklift spotter for the roastery walk-through", amountCents: 22_000, approved: true, approvedByUserId: userId, approvedAt: at(-3, "09:00"), occurredAt: at(-3, "08:50"), notes: "Fictional safety add for forklift traffic during the test." } },
    ],
    setIssue: [
      { create: { id: id("hp-setissue-test"), dprId: id("hp-dpr-test"), projectId, severity: "warning", title: "Espresso-machine steam valve intermittently over-pressurizing", description: "The house espresso machine's steam valve ran hot during the second setup; resolved before any camera-adjacent take.", occurredAt: at(-3, "11:20"), resolvedAt: at(-3, "11:45"), resolvedByUserId: userId } },
    ],
    weatherEvent: [
      { create: { id: id("hp-weatherevent-test"), dprId: id("hp-dpr-test"), projectId, occurredAt: at(-3, "12:15"), condition: "Overcast turning to light rain", impact: "Delayed the exterior loading-dock reference shot by 20 minutes.", callChanged: false, notes: "Resolved without a call change." } },
    ],
    hotCostSnapshot: [
      {
        create: {
          id: id("hp-hotcost-snapshot"),
          projectId,
          capturedAt: day(-1),
          capturedByUserId: userId,
          estimateTotalCents: INTERNAL_BUDGET_CENTS,
          committedTotalCents: 8_669_000,
          actualTotalCents: 185_000,
          forecastTotalCents: 8_950_000,
          varianceTotalCents: 50_000,
          byDepartment: { Camera: 203_500, Production: 22_000, Art: 64_000, Post: 0 },
          notes: "Fictional snapshot taken after the camera test day.",
        },
      },
    ],

    // -------------------------------------------------------------------
    // commitmentLedgerEntry / revenueLedgerEntry / actualizationEntry
    // -------------------------------------------------------------------
    commitmentLedgerEntry: [
      { create: { id: id("hp-ledger-commit-bigdtest"), projectId, sourceType: "vendor_commitment", sourceId: id("hp-vendor-commitment-bigd-test"), vendorCommitmentId: id("hp-vendor-commitment-bigd-test"), lifecycleStage: "paid", department: "Camera", label: "Big D Cinema Rentals: camera test day package", amountCents: 185_000, occurredAt: day(-4), paidAt: day(-1) } },
      { create: { id: id("hp-ledger-commit-bigdshoot"), projectId, sourceType: "vendor_commitment", sourceId: id("hp-vendor-commitment-bigd-shoot"), vendorCommitmentId: id("hp-vendor-commitment-bigd-shoot"), lifecycleStage: "committed", department: "Camera", label: "Big D Cinema Rentals: both shoot days package", amountCents: 620_000, occurredAt: day(-1), dueDate: day(13) } },
      { create: { id: id("hp-ledger-commit-trinity"), projectId, sourceType: "vendor_commitment", sourceId: id("hp-vendor-commitment-trinity"), vendorCommitmentId: id("hp-vendor-commitment-trinity"), lifecycleStage: "invoiced", department: "Production", label: "Trinity Table Catering: both shoot days", amountCents: 180_000, occurredAt: day(-1), dueDate: day(7) } },
      { create: { id: id("hp-ledger-commit-bishop"), projectId, sourceType: "vendor_commitment", sourceId: id("hp-vendor-commitment-bishop"), vendorCommitmentId: id("hp-vendor-commitment-bishop"), lifecycleStage: "invoiced", department: "Art", label: "Bishop Arts Prop House: coffee props and wardrobe", amountCents: 64_000, occurredAt: day(-1), dueDate: day(14) } },
      { create: { id: id("hp-ledger-commit-hotcost"), projectId, sourceType: "hot_cost", sourceId: id("hp-hotcost-gear"), hotCostEntryId: id("hp-hotcost-gear"), lifecycleStage: "paid", department: "Camera", label: "Additional macro lens, camera test day", amountCents: 18_500, occurredAt: at(-3, "10:45"), paidAt: day(-1) } },
      { create: { id: id("hp-ledger-commit-changeorder"), projectId, sourceType: "change_order", sourceId: id("hp-change-order"), changeOrderId: id("hp-change-order"), lifecycleStage: "committed", department: "Post", label: "Fourth :06 bumper edit and QC exposure", amountCents: 42_500, occurredAt: day(-3) } },
    ],
    revenueLedgerEntry: [
      { create: { id: id("hp-ledger-revenue-deposit"), projectId, sourceType: "client_invoice", sourceId: id("hp-invoice-deposit"), clientInvoiceId: id("hp-invoice-deposit"), lifecycleStage: "paid", category: "deposit", label: "Deposit invoice EX-HP-001", amountCents: 5_900_000, occurredAt: day(-14), paidAt: day(-12) } },
      { create: { id: id("hp-ledger-revenue-production"), projectId, sourceType: "client_invoice", sourceId: id("hp-invoice-production"), clientInvoiceId: id("hp-invoice-production"), lifecycleStage: "invoiced", category: "milestone", label: "Production milestone invoice EX-HP-002", amountCents: 3_540_000, occurredAt: day(-2), expectedAt: day(13) } },
      { create: { id: id("hp-ledger-revenue-final"), projectId, sourceType: "funding_milestone", sourceId: id("hp-funding-final"), fundingMilestoneId: id("hp-funding-final"), lifecycleStage: "expected", category: "milestone", label: "Final delivery milestone", amountCents: 2_360_000, occurredAt: day(-16), expectedAt: day(23) } },
    ],
    actualizationEntry: [
      { create: { id: id("hp-actualization-camera"), projectId, budgetLineItemId: budgetLineIdFor("g"), vendorInvoiceId: id("hp-vendor-invoice-bigd-test"), department: "Camera", label: "Camera test day rental vs. actual", estimateCents: 180_000, actualCents: 185_000, varianceCents: 5_000, status: "reconciled", reconciledAt: day(-2), reconciledByUserId: userId } },
      { create: { id: id("hp-actualization-props"), projectId, budgetLineItemId: budgetLineIdFor("e"), reimbursableExpenseId: id("hp-reimbursable-props"), department: "Art", label: "Props purchase vs. coded estimate", estimateCents: 15_000, actualCents: 14_275, varianceCents: -725, status: "open" } },
    ],

    // -------------------------------------------------------------------
    // projectAuditRun / projectRisk / projectBlocker / projectDecision
    // -------------------------------------------------------------------
    projectAuditRun: [
      { create: { id: id("hp-audit"), projectId, generatedBy: "example-seed", status: "open", summary: "Project is ready for the shoot with one client claims-language blocker and one safety mitigation still open.", readinessScore: 82, riskLevel: "caution", sourceRecords: ["project", "tasks", "schedule", "safety", "budget"], counts: { risks: 1, blockers: 1, decisions: 1 } } },
    ],
    projectRisk: [
      { create: { id: id("hp-risk-claims"), projectId, auditRunId: id("hp-audit"), findingKey: "cold-brew-claim-wording", title: "Cold-brew claim wording not locked", category: "creative", severity: "high", probability: "likely", impact: "Could force a reshoot of the barista's line if legal requires a wording change.", reason: "The script contains a spoken cold-brew claim awaiting written legal approval.", evidence: ["Task: Lock cold-brew claim wording", "Script v1: Production Script"], recommendedAction: "Obtain one approved claims sheet and attach it to the script before shoot day 1.", ownerLabel: "Priya Shah", dueDate: day(2) } },
    ],
    projectBlocker: [
      { create: { id: id("hp-blocker-forklift"), projectId, auditRunId: id("hp-audit"), findingKey: "roastery-forklift-cert", title: "Forklift spotter certification not yet confirmed", severity: "high", reason: "Roastery floor coverage cannot proceed without a confirmed forklift spotter certification on file.", ownerLabel: "Callie Fenwick", dueDate: day(6), affectedPhase: "pre_pro", requiredBefore: "shoot", sourceRecord: { type: "task", id: id("hp-task-forklift") } } },
    ],
    projectDecision: [
      { create: { id: id("hp-decision-schedule"), projectId, auditRunId: id("hp-audit"), findingKey: "cafe-coverage-order", title: "Protect morning window light or the food stylist's early call", reason: "The cafe opener needs early morning window light, while latte-art styling needs the food stylist staged and ready.", options: ["Shoot the opener first", "Stage styling first", "Add a pre-light hour"], recommendedOption: "Shoot the opener first", financialImpact: "No increase if styling is staged by 6:30 AM.", scheduleImpact: "Opener starts 8:00 AM; preserves the critical window light.", safetyImpact: "No hot-liquid work begins before the safety briefing.", requiredByDate: day(7), ownerLabel: "Callie Fenwick", sourceRecords: ["schedule", "shotlist", "safety"] } },
    ],

    // -------------------------------------------------------------------
    // clientPortalConfig / portalTask / portalAsset / clientAccessCode
    // -------------------------------------------------------------------
    clientPortalConfig: [
      { create: { id: id("hp-portal-config"), projectId, stage: "client_review", description: "Harbor & Pine spring spot is in pre-production. The camera and look test is approved; please confirm cold-brew claim wording ahead of shoot week.", milestones: [{ label: "Treatment approved", status: "complete" }, { label: "Camera and look test", status: "complete" }, { label: "Shoot days", status: "current" }, { label: "Final delivery", status: "upcoming" }] } },
    ],
    portalTask: [
      { create: { id: id("hp-portal-task"), projectId, title: "Confirm final cold-brew claim wording", description: "Approve the exact wording in the shared claims sheet before shoot day 1.", status: "todo", createdBy: "producer", createdByName: "Callie Fenwick", assignedTo: "client", priority: "high", dueDate: day(2) } },
      { create: { id: id("hp-portal-task-request"), projectId, title: "Send additional still exports for a retail flyer", description: "Client is asking for two extra still pulls sized for an in-store flyer, beyond the eight already scoped.", status: "todo", createdBy: "client", createdByName: "Priya Shah", assignedTo: "producer", priority: "normal", dueDate: day(10) } },
    ],
    portalAsset: [
      { create: { id: id("hp-portal-asset"), projectId, stage: "client_review", fileName: "look-test-frame-grab.jpg", fileSize: 138088, fileType: "image/jpeg", blobUrl: ASSET("look-test-frame-grab.jpg"), uploadedBy: "producer", uploadedByName: "Production Engine" } },
    ],
    clientAccessCode: [
      { create: { id: id("hp-access-code"), code: ctx.accessCode(), projectId, label: "Harbor & Pine client portal access", maxUses: 25 } },
    ],
    clientUser: [
      {
        create: {
          id: id("hp-clientuser-priya"),
          email: "priya.shah@harbor-pine-coffee.example",
          name: "Priya Shah",
          company: clientName,
          role: "primary",
          passwordHash: null,
          lastLoginAt: nowOffset(-2 * DAY_MS),
        },
      },
    ],
    clientProjectAccess: [
      { create: { id: id("hp-clientaccess-priya"), clientUserId: id("hp-clientuser-priya"), projectId, role: "viewer" } },
    ],

    // -------------------------------------------------------------------
    // vendorCloseout / payrollCloseout
    // -------------------------------------------------------------------
    vendorCloseout: [
      { create: { id: id("hp-vendor-closeout-bigdtest"), vendorCommitmentId: id("hp-vendor-commitment-bigd-test"), state: "reconciled", finalInvoiceCents: 185_000, expectedVsActualCents: 5_000, closedByUserId: userId, closedAt: day(-1), notes: "Fictional closeout for the camera test day rental." } },
    ],
    payrollCloseout: [
      { create: { id: id("hp-payroll-closeout"), projectId, state: "timecards_final", payrollVendorName: "Fictional Payroll Co. (Example)", totalPaidCents: 745_000, timecardsFinalizedAt: day(-1), notes: "Camera test day timecards finalized; shoot-day payroll still open." } },
    ],

    // -------------------------------------------------------------------
    // wrapPacket / openIssue / collectionNote / learningCapture / archiveRecord
    // -------------------------------------------------------------------
    wrapPacket: (() => {
      const contentJson = {
        project: { id: projectId, title: "Harbor & Pine Spring Spot (Example)", phase: "pre_pro" },
        finalActualStatus: null,
        approvedExtras: [
          { id: id("hp-change-order"), title: "Add a fourth :06 bumper", number: "CO-HP-001", status: "approved", approvedAt: day(-3).toISOString() },
        ],
        vendorInvoiceStatus: { total: 3, byState: { pending: 2, scheduled: 0, paid: 1, disputed: 0, voided: 0, unpaid: 0 } },
        payrollCloseStatus: "timecards_final",
        missingDocumentation: ["Missing forklift spotter certification upload"],
        collectionNotes: [
          { id: id("hp-collection-note"), stage: "current", amountOutstandingCents: 5_900_000, note: "Production milestone invoiced; final balance due at delivery. Fictional training record.", followUpAt: day(13).toISOString() },
        ],
        unresolvedRights: [],
        deliveryLog: [
          { id: id("hp-delivery-receipt-looktest"), destination: "Saltwater Creative (Example) agency review link", deliveredAt: nowOffset(-2 * DAY_MS).toISOString() },
        ],
        archiveLocations: [
          { id: id("hp-archive-record"), kind: "drive", label: "Harbor & Pine Primary Archive (Example)", path: "EXAMPLE_DRIVE/2026/Harbor_Pine_Spring", preserveSet: ["masters", "archive_note"], verifiedAt: day(-1).toISOString() },
        ],
        billingRecommendation: { ready: false, blockingCount: 1, warningCount: 1 },
        compiledAt: day(-1).toISOString(),
      };
      return [{ create: { id: id("hp-wrap-packet"), projectId, version: 1, contentJson, compiledByUserId: userId, notes: "Fictional wrap-in-progress packet summarizing the camera test day and the upcoming shoot." } }];
    })(),
    openIssue: [
      { create: { id: id("hp-open-issue"), projectId, title: "Missing forklift spotter certification upload", description: "Fictional open item: the forklift spotter certification is confirmed verbally but not yet uploaded to the safety file.", severity: "medium", status: "open", ownerUserId: userId } },
    ],
    collectionNote: [
      { create: { id: id("hp-collection-note"), projectId, stage: "current", amountOutstandingCents: 5_900_000, invoiceSentAt: day(-2), followUpAt: day(13), note: "Production milestone invoiced; final balance due at delivery. Fictional training record.", ownerUserId: userId } },
    ],
    learningCapture: [
      { create: { id: id("hp-learning-capture"), projectId, whatWorked: "Running the camera and look test at the roastery caught the daylight-balance mismatch before the shoot days.", whatFailed: "The espresso machine's steam valve was not checked against the macro lens plan ahead of time.", hiddenMultiplier: "Every hot-liquid setup required a safety pause the schedule had not budgeted for.", pricingAssumptionWrong: "Macro reset time for the hero pour was underweighted by roughly 15 minutes per take.", whatChangesNextTime: "Add a dedicated hot-liquid safety check to the schedule template before any espresso-bar macro setup.", capturedByUserId: userId } },
    ],
    archiveRecord: [
      { create: { id: id("hp-archive-record"), projectId, kind: "drive", label: "Harbor & Pine Primary Archive (Example)", path: "EXAMPLE_DRIVE/2026/Harbor_Pine_Spring", preserveSet: ["masters", "archive_note"], verifiedAt: day(-1), verifiedByUserId: userId, notes: "Fictional path. Cloud mirror verification is part of the training exercise." } },
    ],
  } satisfies ExampleJobRows;
};
