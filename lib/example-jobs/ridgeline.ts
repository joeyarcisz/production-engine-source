/**
 * Ridgeline Trail Catalog (Example): full example job data.
 *
 * An outdoor apparel brand's spring/summer catalog shoot, IN PRODUCTION: the
 * studio product day is done (Fort Worth), and two Cedar Bluff Trailhead
 * location days are ahead. Every id here carries the "rl-" prefix (see
 * lib/example-jobs/types.ts). Dates are all relative to ctx.day / ctx.at /
 * ctx.now so the job stays current no matter when a workspace is seeded.
 *
 * The Calendar's four Ridgeline hold days (lib/example-calendar-seed.ts) are
 * referenced here, never rewritten: cal-ridgeline-scout (day 4, location
 * scout), cal-ridgeline-day-1 (day 8, second hold), cal-ridgeline-pickup (day
 * 10, released), cal-ridgeline-day-2 (day 15, pencil). This file's own
 * ScheduleDay, rl-day-studio, is the past studio day (day -5).
 */
import { Prisma } from "@prisma/client";

import { REVIEW_LINK_CONTENT_TYPE } from "../review-space";
import { rightsWindowLookaheads } from "./rights-lookaheads";
import type { ExampleJobSpec } from "./types";

const PROJECT_KEY = "project-ridgeline";

export const ridgelineJob: ExampleJobSpec = (ctx) => {
  const { id, day, at, now, userId, templateIds, clientIds } = ctx;
  const projectId = id(PROJECT_KEY);
  const asset = (file: string) => `/example-project/ridgeline/${file}`;
  const rollingDate = (daysFromNow: number) => new Date(now.getTime() + daysFromNow * 86_400_000);

  // ---------------------------------------------------------------------
  // People, crew, cast
  // ---------------------------------------------------------------------
  const clientPersonId = id("rl-person-client");
  const contactId = id("rl-contact-client");

  const crewSeeds = [
    { key: "photographer", name: "Nadia Castellanos (Example)", role: "Photographer / Creative Director", day: 180_000, kit: 45_000, studioOnly: true },
    { key: "digital-tech", name: "Owen Petrakis (Example)", role: "Digital Tech", day: 85_000, kit: 15_000, studioOnly: true },
    { key: "motion-dp", name: "Trevor Lindqvist (Example)", role: "Motion DP", day: 165_000, kit: 55_000, studioOnly: false },
    { key: "first-ac", name: "Priya Narayan (Example)", role: "1st AC", day: 75_000, kit: 20_000, studioOnly: false },
    { key: "gaffer", name: "Deshawn Okafor (Example)", role: "Gaffer", day: 90_000, kit: 30_000, studioOnly: false },
    { key: "wardrobe", name: "Bex Sorensen (Example)", role: "Wardrobe Stylist", day: 65_000, kit: 10_000, studioOnly: false },
    { key: "hmu", name: "Camille Duarte (Example)", role: "Hair / Makeup", day: 70_000, kit: 12_000, studioOnly: false },
    { key: "producer", name: "Dana Whitfield (Example)", role: "Producer", day: 95_000, kit: 0, studioOnly: false },
    { key: "pa", name: "Jonah Ferris (Example)", role: "Production Assistant", day: 35_000, kit: 0, studioOnly: false },
  ] as const;

  const castSeeds = [
    { key: "model-a", name: "Elena Cho (Example)", role: "Agency Model" },
    { key: "model-b", name: "Marcus Boyd (Example)", role: "Agency Model" },
  ] as const;

  const creatorId = id("rl-cast-creator");
  const creatorPersonId = id("rl-person-creator");

  const person: NonNullable<ReturnType<ExampleJobSpec>["person"]> = [
    {
      create: {
        id: clientPersonId,
        displayName: "Whitney Sargent (Example)",
        primaryEmail: "whitney.sargent@example.invalid",
        phoneMobile: "+1 817 555 0142",
        city: "Fort Worth",
        state: "TX",
        pocketHook: "Fictional client contact for training only.",
      },
    },
    ...crewSeeds.map((seed) => ({
      create: {
        id: id(`rl-person-${seed.key}`),
        displayName: seed.name,
        primaryEmail: `${seed.key.replace(/-/g, ".")}@example.invalid`,
        city: "Fort Worth",
        state: "TX",
        dayRateCents: seed.day,
        kitFeeCents: seed.kit,
        gearNotes: "Fictional training profile. Rates and equipment are examples only.",
      },
    })),
    ...castSeeds.map((seed) => ({
      create: {
        id: id(`rl-person-${seed.key}`),
        displayName: seed.name,
        primaryEmail: `${seed.key.replace(/-/g, ".")}@example.invalid`,
        city: "Austin",
        state: "TX",
      },
    })),
    {
      create: {
        id: creatorPersonId,
        displayName: "Riley Bennett (Example)",
        primaryEmail: "riley.bennett@example.invalid",
        city: "Boulder",
        state: "CO",
        instagramHandle: "ridgeline.trailrun.example",
      },
    },
    {
      create: {
        id: id("rl-person-vendor-studio"),
        displayName: "Casey Reyes (Example)",
        primaryEmail: "casey.reyes@example.invalid",
        phoneMobile: "+1 817 555 0161",
        city: "Fort Worth",
        state: "TX",
        isVendor: true,
      },
    },
    {
      create: {
        id: id("rl-person-vendor-grip"),
        displayName: "Terry Vance (Example)",
        primaryEmail: "terry.vance@example.invalid",
        phoneMobile: "+1 817 555 0173",
        city: "Fort Worth",
        state: "TX",
        isVendor: true,
      },
    },
    {
      create: {
        id: id("rl-person-vendor-courier"),
        displayName: "Alexis Moreau (Example)",
        primaryEmail: "alexis.moreau@example.invalid",
        phoneMobile: "+1 817 555 0184",
        city: "Fort Worth",
        state: "TX",
        isVendor: true,
      },
    },
  ];

  const crewMember = crewSeeds.map((seed) => ({
    create: {
      id: id(`rl-crew-${seed.key}`),
      personId: id(`rl-person-${seed.key}`),
      name: seed.name,
      email: `${seed.key.replace(/-/g, ".")}@example.invalid`,
      role: seed.role,
      dayRateCents: seed.day,
      kitFeeCents: seed.kit,
      city: "Fort Worth",
      state: "TX",
      w9OnFile: true,
      taxClassification: "INDIVIDUAL" as const,
      ndaOnFile: true,
      notes: "Fictional crew record, Ridgeline Trail Catalog example.",
    },
  }));

  const castMember: NonNullable<ReturnType<ExampleJobSpec>["castMember"]> = [
    ...castSeeds.map((seed) => ({
      create: {
        id: id(`rl-cast-${seed.key}`),
        personId: id(`rl-person-${seed.key}`),
        name: seed.name,
        email: `${seed.key.replace(/-/g, ".")}@example.invalid`,
        city: "Austin",
        state: "TX",
        unionStatus: "NON_UNION" as const,
        notes: "Fictional agency model for training only.",
      },
    })),
    {
      create: {
        id: creatorId,
        personId: creatorPersonId,
        name: "Riley Bennett (Example)",
        email: "riley.bennett@example.invalid",
        city: "Boulder",
        state: "CO",
        unionStatus: "NON_UNION",
        instagramHandle: "ridgeline.trailrun.example",
        primaryPlatform: "INSTAGRAM",
        followerCount: 48_000,
        engagementRate: 3.8,
        contentNiche: "Trail running and outdoor fitness",
        influencerTier: "MICRO",
        notes: "Fictional trail-running creator for training only.",
      },
    },
  ];

  const contact: NonNullable<ReturnType<ExampleJobSpec>["contact"]> = [
    {
      create: {
        id: contactId,
        personId: clientPersonId,
        clientId: clientIds.ridgeline,
        name: "Whitney Sargent (Example)",
        company: "Ridgeline Outdoor (Example)",
        role: "Brand Director",
        email: "whitney.sargent@example.invalid",
        phone: "+1 817 555 0142",
        nextAction: "Review studio selects contact sheet",
        notes: "Fictional contact. Prefers one consolidated review response per round.",
      },
    },
  ];

  // ---------------------------------------------------------------------
  // Vendors
  // ---------------------------------------------------------------------
  const vendorStudioId = id("rl-vendor-studio");
  const vendorGripId = id("rl-vendor-grip");
  const vendorCourierId = id("rl-vendor-courier");

  const vendor: NonNullable<ReturnType<ExampleJobSpec>["vendor"]> = [
    { create: { id: vendorStudioId, name: "Northside Photo Studio (Example)", category: "Studio Rental", contactName: "Casey Reyes (Example)", email: "casey.reyes@example.invalid", phone: "+1 817 555 0161", city: "Fort Worth", state: "TX", preferred: true, w9OnFile: true, taxClassification: "S_CORPORATION", notes: "Fictional daylight studio with product table and skylights." } },
    { create: { id: vendorGripId, name: "Metroplex Grip & Lighting (Example)", category: "Grip & Lighting Rental", contactName: "Terry Vance (Example)", email: "terry.vance@example.invalid", phone: "+1 817 555 0173", city: "Fort Worth", state: "TX", preferred: false, categoryId: id("ws-category-grip-electric"), w9OnFile: true, taxClassification: "LLC_S_CORPORATION", notes: "Fictional rental house, camera and lighting packages." } },
    { create: { id: vendorCourierId, name: "Cedar Courier Wardrobe Services (Example)", category: "Wardrobe Courier", contactName: "Alexis Moreau (Example)", email: "alexis.moreau@example.invalid", phone: "+1 817 555 0184", city: "Fort Worth", state: "TX", preferred: false, categoryId: id("ws-category-courier"), w9OnFile: true, taxClassification: "INDIVIDUAL", notes: "Fictional same-day wardrobe sample courier." } },
  ];

  const vendorContact: NonNullable<ReturnType<ExampleJobSpec>["vendorContact"]> = [
    { create: { id: id("rl-vendorcontact-studio"), personId: id("rl-person-vendor-studio"), vendorId: vendorStudioId, roleLabel: "Studio Manager", isPrimary: true } },
    { create: { id: id("rl-vendorcontact-grip"), personId: id("rl-person-vendor-grip"), vendorId: vendorGripId, roleLabel: "Rental Account Rep", isPrimary: true } },
    { create: { id: id("rl-vendorcontact-courier"), personId: id("rl-person-vendor-courier"), vendorId: vendorCourierId, roleLabel: "Dispatcher", isPrimary: true } },
  ];

  // ---------------------------------------------------------------------
  // Project + membership + crew/cast bookings
  // ---------------------------------------------------------------------
  const project: NonNullable<ReturnType<ExampleJobSpec>["project"]> = [
    {
      create: {
        id: projectId,
        clientId: clientIds.ridgeline,
        clientName: "Ridgeline Outdoor (Example)",
        contactId,
        name: "Ridgeline Trail Catalog (Example)",
        isExample: false,
        status: "production",
        phase: "shoot",
        projectType: "catalog: stills + motion",
        agency: "Ridgeline Outdoor In-House Creative (Example)",
        description:
          "Spring/summer trail catalog shoot for an outdoor apparel brand: e-commerce product stills, lifestyle stills on trail, and three short motion loops, blending a Fort Worth studio day with two Cedar Bluff Trailhead location days.",
        notes: "TRAINING PROJECT: all people, companies, rates, documents, and events are fictional.",
        deliverableNotes: "60 e-comm selects, 24 lifestyle selects, three :15 motion loops (1:1 and 9:16), and a spring/summer lookbook PDF.",
        shootLocation: "Fort Worth, TX (studio) and Cedar Bluff Ranch, TX (location)",
        startDate: day(-5),
        endDate: day(16),
        budgetLowCents: 7_000_000,
        budgetHighCents: 8_200_000,
        director: "Nadia Castellanos (Example)",
        producer: "Dana Whitfield (Example)",
        poNumber: "EX-RL-CLIENTPO-001",
        color: "#7FA36B",
      },
    },
  ];

  const projectMember: NonNullable<ReturnType<ExampleJobSpec>["projectMember"]> = [
    { create: { id: id("rl-project-member"), projectId, userId, addedById: userId } },
  ];

  const projectCrew: NonNullable<ReturnType<ExampleJobSpec>["projectCrew"]> = crewSeeds.map((seed) => ({
    create: {
      id: id(`rl-project-crew-${seed.key}`),
      projectId,
      crewMemberId: id(`rl-crew-${seed.key}`),
      name: seed.name,
      role: seed.role,
      dayRateCents: seed.day,
      kitFeeCents: seed.kit,
      bookingStatus: seed.studioOnly ? "paid" : "booked",
      notes: seed.studioOnly ? "Studio day only, complete and paid." : "Booked through both location days.",
    },
  }));

  const projectCastModelA = id("rl-project-cast-model-a");
  const projectCastModelB = id("rl-project-cast-model-b");
  const projectCastCreator = id("rl-project-cast-creator");

  const projectCast: NonNullable<ReturnType<ExampleJobSpec>["projectCast"]> = [
    {
      create: {
        id: projectCastModelA,
        projectId,
        castMemberId: id("rl-cast-model-a"),
        bookingStatus: "CONFIRMED",
        bookingSource: "AGENCY",
        characterName: "Studio on-model talent",
        roleType: "PRINCIPAL",
        paymentStructure: "FLAT_FEE",
        totalFeeCents: 180_000,
        w9Status: "RECEIVED",
        contentApprovalRequired: true,
        usageTerritory: "United States",
        usageDuration: "2 years from first use",
        usageDurationStart: "FIRST_POST_DATE",
        organicSocialAllowed: true,
        paidSocialAllowed: true,
        brandWebsiteAllowed: true,
        releaseFormStatus: "SIGNED",
        travelRequired: false,
        notes: "Fictional agency model, studio on-model e-comm coverage.",
      },
    },
    {
      create: {
        id: projectCastModelB,
        projectId,
        castMemberId: id("rl-cast-model-b"),
        bookingStatus: "CONFIRMED",
        bookingSource: "AGENCY",
        characterName: "Trail lifestyle talent",
        roleType: "PRINCIPAL",
        paymentStructure: "FLAT_FEE",
        totalFeeCents: 220_000,
        w9Status: "RECEIVED",
        contentApprovalRequired: true,
        usageTerritory: "United States",
        usageDuration: "2 years from first use",
        usageDurationStart: "FIRST_POST_DATE",
        organicSocialAllowed: true,
        paidSocialAllowed: true,
        brandWebsiteAllowed: true,
        releaseFormStatus: "SIGNED",
        travelRequired: true,
        lodgingDetails: "One night, hotel near Cedar Bluff Ranch.",
        notes: "Fictional agency model, trail lifestyle coverage on location days.",
      },
    },
    {
      create: {
        id: projectCastCreator,
        projectId,
        castMemberId: creatorId,
        bookingStatus: "CONFIRMED",
        bookingSource: "SOCIAL_MEDIA",
        characterName: "Trail-runner creator",
        roleType: "INFLUENCER",
        paymentStructure: "FLAT_FEE",
        totalFeeCents: 250_000,
        w9Status: "RECEIVED",
        hasDeliverables: true,
        contentApprovalRequired: true,
        maxRevisionRounds: 2,
        draftReviewSLA: "48 hours",
        usageTerritory: "United States",
        usageDuration: "6 months from first post",
        usageDurationStart: "FIRST_POST_DATE",
        organicSocialAllowed: true,
        paidSocialAllowed: true,
        whitelistingPermitted: true,
        contentOwnership: "CREATOR_OWNS_BRAND_LICENSE",
        exclusivityType: "CATEGORY",
        exclusivityCategory: "Outdoor apparel",
        exclusivityWindow: "90 days after final post",
        ftcDisclosureRequired: true,
        releaseFormStatus: "SIGNED",
        travelRequired: true,
        lodgingDetails: "One night, hotel near Cedar Bluff Ranch.",
        notes: "Fictional creator deal: 3 Instagram feed posts and 1 Story set.",
      },
    },
  ];

  const influencerDeliverable: NonNullable<ReturnType<ExampleJobSpec>["influencerDeliverable"]> = [
    { create: { id: id("rl-influencer-post-1"), projectCastId: projectCastCreator, platform: "INSTAGRAM", format: "IG_FEED_POST", description: "Trail-running action post, day 1 coverage.", requiredDisclosure: "#ad", draftDueDate: day(20), goLiveDate: day(24), status: "BRIEFED" } },
    { create: { id: id("rl-influencer-post-2"), projectCastId: projectCastCreator, platform: "INSTAGRAM", format: "IG_FEED_POST", description: "Camp lifestyle post, day 1 coverage.", requiredDisclosure: "#ad", draftDueDate: day(21), goLiveDate: day(26), status: "BRIEFED" } },
    { create: { id: id("rl-influencer-post-3"), projectCastId: projectCastCreator, platform: "INSTAGRAM", format: "IG_FEED_POST", description: "River-overlook post, day 2 coverage.", requiredDisclosure: "#ad", draftDueDate: day(22), goLiveDate: day(28), status: "BRIEFED" } },
    { create: { id: id("rl-influencer-story"), projectCastId: projectCastCreator, platform: "INSTAGRAM", format: "IG_STORY", description: "Behind-the-scenes Story set across both location days.", requiredDisclosure: "#ad", draftDueDate: day(20), goLiveDate: day(23), status: "BRIEFED" } },
  ];

  // ---------------------------------------------------------------------
  // Locations
  // ---------------------------------------------------------------------
  const locationStudioId = id("rl-location-studio");
  const locationTrailheadId = id("rl-location-trailhead");

  const location: NonNullable<ReturnType<ExampleJobSpec>["location"]> = [
    {
      create: {
        id: locationStudioId,
        name: "Northside Photo Studio (Example)",
        address: "4820 Example Commerce Row",
        city: "Fort Worth",
        state: "TX",
        zip: "76107",
        region: "DFW",
        description: "Fictional daylight photo studio with a product table, skylights, and loading dock.",
        contactName: "Casey Reyes (Example)",
        contactEmail: "casey.reyes@example.invalid",
        contactPhone: "+1 817 555 0161",
        amenities: ["skylights", "product table", "loading dock", "parking"],
        dayRateCents: 180_000,
        status: "CONFIRMED",
        notes: "Training location only. Do not contact or travel to this address.",
      },
    },
    {
      create: {
        id: locationTrailheadId,
        name: "Cedar Bluff Trailhead (Example)",
        address: "County Road 4410 (private ranch access)",
        city: "Weatherford",
        state: "TX",
        zip: "76088",
        region: "DFW",
        description: "Fictional private ranch trail with a camp clearing and a river overlook.",
        contactName: "Ranch access coordinator (Example)",
        contactEmail: "ranch.access@example.invalid",
        contactPhone: "+1 817 555 0190",
        amenities: ["ranch road vehicle staging", "camp clearing", "river overlook"],
        dayRateCents: 120_000,
        status: "SCOUTING",
        notes: "Training location only. Do not contact or travel to this address. Access pending the location scout.",
      },
    },
  ];

  const locationPhoto: NonNullable<ReturnType<ExampleJobSpec>["locationPhoto"]> = [
    { create: { id: id("rl-location-photo-studio-1"), locationId: locationStudioId, url: asset("location-studio-interior.jpg"), caption: "Studio interior, plaster flats and white floor.", sortOrder: 0 } },
    { create: { id: id("rl-location-photo-studio-2"), locationId: locationStudioId, url: asset("location-studio-product-table.jpg"), caption: "Walnut product table set for the flat-lay pass.", sortOrder: 1 } },
    { create: { id: id("rl-location-photo-trailhead-1"), locationId: locationTrailheadId, url: asset("location-trailhead-overlook.jpg"), caption: "River overlook from the access road.", sortOrder: 0 } },
    { create: { id: id("rl-location-photo-trailhead-2"), locationId: locationTrailheadId, url: asset("location-trailhead-camp.jpg"), caption: "Camp clearing and A-frame shelter near the ranch road.", sortOrder: 1 } },
  ];

  const locationAgreement: NonNullable<ReturnType<ExampleJobSpec>["locationAgreement"]> = [
    { create: { id: id("rl-location-agreement-studio"), locationId: locationStudioId, fileName: "location-agreement-studio.html", fileUrl: asset("location-agreement-studio.html"), fileType: "text/html", status: "SIGNED" } },
    { create: { id: id("rl-location-agreement-trailhead"), locationId: locationTrailheadId, fileName: "location-agreement-trailhead.html", fileUrl: asset("location-agreement-trailhead.html"), fileType: "text/html", status: "SENT" } },
  ];

  const projectLocation: NonNullable<ReturnType<ExampleJobSpec>["projectLocation"]> = [
    { create: { id: id("rl-project-location-studio"), projectId, locationId: locationStudioId, role: "Studio product day", status: "CONFIRMED", shootStartAt: day(-5), shootEndAt: day(-5), notes: "Product table stayed lit and locked between setups." } },
    { create: { id: id("rl-project-location-trailhead"), projectId, locationId: locationTrailheadId, role: "Lifestyle location days", status: "SCOUTING", shootStartAt: day(8), shootEndAt: day(16), notes: "Awaiting the location scout to confirm trail access and vehicle staging." } },
  ];

  const projectEquipment: NonNullable<ReturnType<ExampleJobSpec>["projectEquipment"]> = [
    { create: { id: id("rl-equipment-camera"), projectId, name: "Stills + Motion Camera Package", category: "Camera", quantity: 2, dailyRateCents: 145_000, notes: "A/B bodies, media, and power." } },
    { create: { id: id("rl-equipment-lenses"), projectId, name: "24/50/85mm Prime Set", category: "Lenses", quantity: 1, dailyRateCents: 65_000, notes: "Core lens spine for stills and motion." } },
    { create: { id: id("rl-equipment-macro"), projectId, name: "100mm Macro Lens", category: "Lenses", quantity: 1, dailyRateCents: 25_000, notes: "Product detail and texture macro." } },
    { create: { id: id("rl-equipment-lighting"), projectId, name: "LED Lighting + Grip Package", category: "Lighting", quantity: 1, dailyRateCents: 95_000, notes: "Studio day motivated fill and negative fill." } },
    { create: { id: id("rl-equipment-motion"), projectId, name: "Gimbal + Field Monitor Package", category: "Motion", quantity: 1, dailyRateCents: 55_000, notes: "Trail running and camp motion coverage." } },
  ];

  // ---------------------------------------------------------------------
  // Bookings: one PERSON booking per crew member and per cast member
  // ---------------------------------------------------------------------
  const booking: NonNullable<ReturnType<ExampleJobSpec>["booking"]> = [
    ...crewSeeds.map((seed) => ({
      create: {
        id: id(`rl-booking-${seed.key}`),
        projectId,
        resourceType: "PERSON" as const,
        resourceId: id(`rl-person-${seed.key}`),
        crewMemberId: id(`rl-crew-${seed.key}`),
        status: seed.studioOnly ? ("CONFIRMED" as const) : ("BOOKED" as const),
        startsAt: day(-5),
        endsAt: seed.studioOnly ? day(-5) : day(15),
        rateCents: seed.day * (seed.studioOnly ? 1 : 3),
        currency: "USD",
        notes: seed.studioOnly
          ? "Studio product day, complete and paid."
          : "Studio product day plus both Cedar Bluff Trailhead location days.",
      },
    })),
    {
      create: {
        id: id("rl-booking-cast-model-a"),
        projectId,
        resourceType: "PERSON",
        resourceId: id("rl-person-model-a"),
        castMemberId: id("rl-cast-model-a"),
        status: "CONFIRMED",
        startsAt: day(-5),
        endsAt: day(-5),
        rateCents: 180_000,
        currency: "USD",
        notes: "Studio on-model e-comm coverage, complete and paid.",
      },
    },
    {
      create: {
        id: id("rl-booking-cast-model-b"),
        projectId,
        resourceType: "PERSON",
        resourceId: id("rl-person-model-b"),
        castMemberId: id("rl-cast-model-b"),
        status: "BOOKED",
        startsAt: day(8),
        endsAt: day(15),
        rateCents: 220_000,
        currency: "USD",
        notes: "Trail lifestyle coverage across both location days.",
      },
    },
    {
      create: {
        id: id("rl-booking-cast-creator"),
        projectId,
        resourceType: "PERSON",
        resourceId: creatorPersonId,
        castMemberId: creatorId,
        status: "BOOKED",
        startsAt: day(8),
        endsAt: day(15),
        rateCents: 250_000,
        currency: "USD",
        notes: "Trail-runner creator package across both location days.",
      },
    },
  ];

  // ---------------------------------------------------------------------
  // Schedule: the past studio day (owned) + references to Calendar holds
  // ---------------------------------------------------------------------
  const scheduleDayStudioId = id("rl-day-studio");
  const scheduleDayId1Id = id("cal-ridgeline-day-1");

  const scheduleDay: NonNullable<ReturnType<ExampleJobSpec>["scheduleDay"]> = [
    {
      create: {
        id: scheduleDayStudioId,
        projectId,
        date: day(-5),
        startTime: "07:00",
        wrapTime: "18:00",
        locationId: locationStudioId,
        locationName: "Northside Photo Studio (Example)",
        locationAddress: "4820 Example Commerce Row, Fort Worth, TX 76107",
        label: "Studio product day",
        holdStatus: "confirmed",
        notes: "Flat-lay, on-model e-comm, and detail macro coverage.",
      },
    },
  ];

  const scheduleCrewAssignment: NonNullable<ReturnType<ExampleJobSpec>["scheduleCrewAssignment"]> = crewSeeds.map((seed) => ({
    create: {
      id: id(`rl-assignment-${seed.key}`),
      scheduleDayId: scheduleDayStudioId,
      crewMemberId: id(`rl-crew-${seed.key}`),
      name: seed.name,
      role: seed.role,
      callTime: "07:00",
      rateCents: seed.day,
    },
  }));

  const scheduleEquipmentAssignment: NonNullable<ReturnType<ExampleJobSpec>["scheduleEquipmentAssignment"]> = [
    { create: { id: id("rl-schedule-equipment"), scheduleDayId: scheduleDayStudioId, itemName: "Camera + lighting package", category: "Production", quantity: 1, dailyRateCents: 240_000, notes: "Load-in at 06:30 through the studio loading dock." } },
  ];

  // ---------------------------------------------------------------------
  // Call sheets
  // ---------------------------------------------------------------------
  const callSheetStudioId = id("rl-call-sheet-studio");
  const callSheetDay1Id = id("rl-call-sheet-day-1");

  const callSheet: NonNullable<ReturnType<ExampleJobSpec>["callSheet"]> = [
    {
      create: {
        id: callSheetStudioId,
        projectId,
        scheduleDayId: scheduleDayStudioId,
        shootDate: day(-5),
        callTime: "7:00 AM",
        wrapTime: "6:00 PM",
        locationId: locationStudioId,
        locationName: "Northside Photo Studio (Example)",
        locationAddress: "4820 Example Commerce Row, Fort Worth, TX 76107",
        parkingNotes: "Crew parking in the rear lot. Keep the loading dock clear.",
        weatherSummary: "Sunny",
        weatherTemp: "88°F",
        sunrise: "7:12 AM",
        sunset: "7:48 PM",
        lunchTime: "1:00 PM",
        hospitalName: "Example Regional Medical Center, Fort Worth",
        hospitalAddress: "900 Training Way, Fort Worth, TX",
        hospitalPhone: "+1 817 555 0199",
        hospitalDistance: "9 minutes",
        status: "sent",
        generalNotes: "All records and contact details on this call sheet are fictional training data.",
        specialInstructions: "Confirm de-energized display fixtures before macro coverage.",
        equipmentCamera: "Two bodies, 24/50/85mm primes, 100mm macro",
        equipmentLighting: "LED package, negative fill, practical dimmer kit",
        equipmentGrip: "C-stands, product table rig, overhead frame",
        equipmentNotes: "Verify product table is level before flat-lay pass.",
      },
    },
    {
      create: {
        id: callSheetDay1Id,
        projectId,
        scheduleDayId: scheduleDayId1Id,
        shootDate: day(8),
        callTime: "6:30 AM",
        wrapTime: "6:30 PM",
        locationId: locationTrailheadId,
        locationName: "Cedar Bluff Trailhead (Example)",
        locationAddress: "County Road 4410 (private ranch access), Weatherford, TX 76088",
        parkingNotes: "Vehicle staging on the ranch road only.",
        status: "draft",
        generalNotes: "Draft call sheet, pending location scout confirmation.",
        specialInstructions: "Heat kit and first-aid staged at vehicle staging area.",
      },
    },
  ];

  const crewCall: NonNullable<ReturnType<ExampleJobSpec>["crewCall"]> = [
    ...crewSeeds.map((seed) => ({
      create: {
        id: id(`rl-crew-call-${seed.key}`),
        callSheetId: callSheetStudioId,
        crewMemberId: id(`rl-crew-${seed.key}`),
        name: seed.name,
        role: seed.role,
        callTime: "7:00 AM",
      },
    })),
    { create: { id: id("rl-crew-call-day1-dp"), callSheetId: callSheetDay1Id, crewMemberId: id("rl-crew-motion-dp"), name: "Trevor Lindqvist (Example)", role: "Motion DP", callTime: "6:30 AM" } },
    { create: { id: id("rl-crew-call-day1-gaffer"), callSheetId: callSheetDay1Id, crewMemberId: id("rl-crew-gaffer"), name: "Deshawn Okafor (Example)", role: "Gaffer", callTime: "6:30 AM" } },
  ];

  const callSheetKeyContact: NonNullable<ReturnType<ExampleJobSpec>["callSheetKeyContact"]> = [
    { create: { id: id("rl-call-sheet-contact-studio"), callSheetId: callSheetStudioId, role: "Producer", name: "Dana Whitfield (Example)", phone: "+1 817 555 0100", email: "dana.whitfield@example.invalid" } },
    { create: { id: id("rl-call-sheet-contact-day1"), callSheetId: callSheetDay1Id, role: "Producer", name: "Dana Whitfield (Example)", phone: "+1 817 555 0100", email: "dana.whitfield@example.invalid" } },
  ];

  const callSheetCastCall: NonNullable<ReturnType<ExampleJobSpec>["callSheetCastCall"]> = [
    { create: { id: id("rl-cast-call-studio"), callSheetId: callSheetStudioId, castMemberId: id("rl-cast-model-a"), characterName: "Studio on-model talent", actorName: "Elena Cho (Example)", pickupTime: "6:15 AM", hmuCall: "6:45 AM", onSetCall: "8:00 AM", scenes: "On-model e-comm", notes: "Wardrobe changes between looks." } },
  ];

  const callSheetMeal: NonNullable<ReturnType<ExampleJobSpec>["callSheetMeal"]> = [
    { create: { id: id("rl-call-sheet-lunch"), callSheetId: callSheetStudioId, meal: "Lunch", time: "1:00 PM", vendor: "Fictional Kitchen (Example)", notes: "Vegetarian option labeled separately." } },
  ];

  const callSheetVehicle: NonNullable<ReturnType<ExampleJobSpec>["callSheetVehicle"]> = [
    { create: { id: id("rl-call-sheet-vehicle"), callSheetId: callSheetStudioId, vehicle: "Passenger van, Crew", assignment: "Crew transport from parking to studio dock", driver: "Jonah Ferris (Example)" } },
  ];

  const callSheetNote: NonNullable<ReturnType<ExampleJobSpec>["callSheetNote"]> = [
    { create: { id: id("rl-call-sheet-note"), callSheetId: callSheetStudioId, body: "Confirm de-energized display fixtures with the studio manager before macro setup.", checked: true } },
  ];

  const callSheetEmergencyContact: NonNullable<ReturnType<ExampleJobSpec>["callSheetEmergencyContact"]> = [
    { create: { id: id("rl-call-sheet-emergency-1"), callSheetId: callSheetStudioId, label: "Producer", info: "Dana Whitfield (Example), +1 817 555 0100" } },
    { create: { id: id("rl-call-sheet-emergency-2"), callSheetId: callSheetStudioId, label: "Nearest emergency room", info: "Example Regional Medical Center, Fort Worth, +1 817 555 0199 (9 minutes)" } },
  ];

  // ---------------------------------------------------------------------
  // Talent call sheet, day 1
  // ---------------------------------------------------------------------
  const talentCallSheetId = id("rl-talent-call-sheet-day1");

  const talentCallSheet: NonNullable<ReturnType<ExampleJobSpec>["talentCallSheet"]> = [
    {
      create: {
        id: talentCallSheetId,
        projectId,
        scheduleDayId: scheduleDayId1Id,
        shootDate: day(8),
        generalCallTime: "6:30 AM",
        wrapTime: "6:30 PM",
        locationName: "Cedar Bluff Trailhead (Example)",
        locationAddress: "County Road 4410 (private ranch access), Weatherford, TX 76088",
        locationId: locationTrailheadId,
        talentEntrance: "Ranch road vehicle staging area",
        parkingNotes: "Vehicle staging on the ranch road only.",
        holdingLocation: "Shade canopy near vehicle staging",
        mealInfo: "Trail snacks and water at vehicle staging; hot lunch at midday break.",
        wardrobeNotes: "Spring/summer trail running and camp looks, per the wardrobe rack.",
        generalNotes: "Draft talent call sheet, pending location scout confirmation.",
        weatherSummary: "Warm, high UV",
        hospitalName: "Example Regional Medical Center, Weatherford",
        hospitalAddress: "200 Training Way, Weatherford, TX",
        hospitalPhone: "+1 817 555 0198",
        hospitalDistance: "14 minutes",
        brandRepName: "Whitney Sargent (Example)",
        embargoNotes: "No public posting until the brand's own launch date.",
        approvedHashtags: "#RidgelineOutdoor #ad",
        status: "draft",
      },
    },
  ];

  const talentCall: NonNullable<ReturnType<ExampleJobSpec>["talentCall"]> = [
    { create: { id: id("rl-talent-call-model-b"), talentCallSheetId, castMemberId: id("rl-cast-model-b"), name: "Marcus Boyd (Example)", roleType: "PRINCIPAL", callTime: "6:30 AM", hmuTime: "6:45 AM", onSetTime: "7:30 AM", scenes: "Trail running, camp" } },
    { create: { id: id("rl-talent-call-creator"), talentCallSheetId, castMemberId: creatorId, name: "Riley Bennett (Example)", roleType: "INFLUENCER", callTime: "6:45 AM", onSetTime: "7:30 AM", scenes: "Trail running, camp, river overlook", contentCaptureStart: "7:30 AM", contentCaptureEnd: "6:00 PM", contentCaptureLocation: "Trail, camp, and river overlook", realTimePostingAllowed: false, draftSubmissionDeadline: "48 hours after each shoot day" } },
  ];

  // ---------------------------------------------------------------------
  // Shot lists
  // ---------------------------------------------------------------------
  const shotListStudioId = id("rl-shot-list-studio");
  const shotListDay1Id = id("rl-shot-list-day1");

  const shotList: NonNullable<ReturnType<ExampleJobSpec>["shotList"]> = [
    { create: { id: shotListStudioId, projectId, scheduleDayId: scheduleDayStudioId, locationId: locationStudioId, title: "Studio Product Day Coverage", sceneNumber: "1-3", description: "Flat-lay, on-model e-comm, and detail macro coverage.", workflowStatus: "IN_POST", workflowUpdatedAt: day(-4) } },
    { create: { id: shotListDay1Id, projectId, scheduleDayId: scheduleDayId1Id, locationId: locationTrailheadId, title: "Lifestyle Day 1: Trail, Camp, River Overlook", sceneNumber: "4-6", description: "Trail running action, camp lifestyle, and river-overlook coverage.", workflowStatus: "PLANNING" } },
  ];

  const shotStudioFlatlayId = id("rl-shot-studio-flatlay");
  const shotStudioOnModelId = id("rl-shot-studio-onmodel");
  const shotStudioMacroId = id("rl-shot-studio-macro");
  const shotDay1RunningId = id("rl-shot-day1-running");
  const shotDay1CampId = id("rl-shot-day1-camp");
  const shotDay1RiverId = id("rl-shot-day1-river");

  const shot: NonNullable<ReturnType<ExampleJobSpec>["shot"]> = [
    { create: { id: shotStudioFlatlayId, shotListId: shotListStudioId, locationId: locationStudioId, shotNumber: "1A", size: "MCU", movement: "Static", lens: "50mm", description: "Flat-lay of the spring line on the product table.", completed: true, sortOrder: 0 } },
    { create: { id: shotStudioOnModelId, shotListId: shotListStudioId, locationId: locationStudioId, shotNumber: "2A", size: "MFS", movement: "Static", lens: "85mm", description: "On-model e-comm coverage against the studio wall.", completed: true, sortOrder: 1 } },
    { create: { id: shotStudioMacroId, shotListId: shotListStudioId, locationId: locationStudioId, shotNumber: "3A", size: "ECU", movement: "Static", lens: "100mm macro", description: "Detail macro on stitch and fabric texture.", completed: true, sortOrder: 2 } },
    { create: { id: shotDay1RunningId, shotListId: shotListDay1Id, locationId: locationTrailheadId, shotNumber: "4A", size: "WS", movement: "Tracking", lens: "24mm", description: "Trail-running action, wide tracking follow.", completed: false, sortOrder: 0 } },
    { create: { id: shotDay1CampId, shotListId: shotListDay1Id, locationId: locationTrailheadId, shotNumber: "5A", size: "MS", movement: "Static", lens: "50mm", description: "Camp lifestyle, unposed morning routine.", completed: false, sortOrder: 1 } },
    { create: { id: shotDay1RiverId, shotListId: shotListDay1Id, locationId: locationTrailheadId, shotNumber: "6A", size: "WS", movement: "Push In", lens: "24mm", description: "River-overlook hero, golden-hour push in.", completed: false, sortOrder: 2, blockingNotes: "Keep talent three feet back from the overlook edge." } },
  ];

  const shotCastAssignment: NonNullable<ReturnType<ExampleJobSpec>["shotCastAssignment"]> = [
    { create: { id: id("rl-shot-cast-running"), shotId: shotDay1RunningId, projectCastId: projectCastCreator, notes: "Creator leads the running action." } },
    { create: { id: id("rl-shot-cast-onmodel"), shotId: shotStudioOnModelId, projectCastId: projectCastModelA, notes: "Studio on-model coverage." } },
  ];

  // ---------------------------------------------------------------------
  // Shoot-day schedules
  // ---------------------------------------------------------------------
  const shootScheduleStudioId = id("rl-shoot-schedule-studio");
  const shootScheduleDay1Id = id("rl-shoot-schedule-day1");

  const shootDaySchedule: NonNullable<ReturnType<ExampleJobSpec>["shootDaySchedule"]> = [
    { create: { id: shootScheduleStudioId, projectId, scheduleDayId: scheduleDayStudioId, callSheetId: callSheetStudioId, title: "Studio day live schedule", status: "LIVE", notes: "Completed studio product day." } },
    { create: { id: shootScheduleDay1Id, projectId, scheduleDayId: scheduleDayId1Id, callSheetId: callSheetDay1Id, talentCallSheetId, title: "Day 1 live schedule (golden-hour blocks)", status: "DRAFT", notes: "Golden-hour blocks around trail running, camp, and river overlook." } },
  ];

  const scheduleBlock: NonNullable<ReturnType<ExampleJobSpec>["scheduleBlock"]> = [
    { create: { id: id("rl-block-studio-call"), shootDayScheduleId: shootScheduleStudioId, blockType: "CREW_CALL", startTime: "07:00", endTime: "07:30", title: "Crew call + breakfast", sortOrder: 0 } },
    { create: { id: id("rl-block-studio-safety"), shootDayScheduleId: shootScheduleStudioId, blockType: "SAFETY_MEETING", startTime: "07:30", endTime: "07:45", title: "Safety and product-handling briefing", sortOrder: 1 } },
    { create: { id: id("rl-block-studio-flatlay"), shootDayScheduleId: shootScheduleStudioId, blockType: "SHOT", startTime: "08:00", endTime: "09:30", title: "Flat-lay pass", shotId: shotStudioFlatlayId, locationId: locationStudioId, sortOrder: 2 } },
    { create: { id: id("rl-block-studio-onmodel"), shootDayScheduleId: shootScheduleStudioId, blockType: "SHOT", startTime: "09:45", endTime: "13:00", title: "On-model e-comm pass", shotId: shotStudioOnModelId, locationId: locationStudioId, sortOrder: 3 } },
    { create: { id: id("rl-block-studio-macro"), shootDayScheduleId: shootScheduleStudioId, blockType: "SHOT", startTime: "14:00", endTime: "16:30", title: "Detail macro pass", shotId: shotStudioMacroId, locationId: locationStudioId, sortOrder: 4 } },
    { create: { id: id("rl-block-studio-wrap"), shootDayScheduleId: shootScheduleStudioId, blockType: "WRAP_LOAD_OUT", startTime: "17:30", endTime: "18:00", title: "Media verify + load-out", sortOrder: 5 } },
    { create: { id: id("rl-block-day1-call"), shootDayScheduleId: shootScheduleDay1Id, blockType: "CREW_CALL", startTime: "06:30", endTime: "07:00", title: "Crew + talent call", track: "PRODUCTION", sortOrder: 0 } },
    { create: { id: id("rl-block-day1-safety"), shootDayScheduleId: shootScheduleDay1Id, blockType: "SAFETY_MEETING", startTime: "07:00", endTime: "07:20", title: "Trail, heat, and river-edge safety briefing", track: "PRODUCTION", sortOrder: 1 } },
    { create: { id: id("rl-block-day1-golden-am"), shootDayScheduleId: shootScheduleDay1Id, blockType: "SHOT", startTime: "07:30", endTime: "09:30", title: "Golden-hour trail running", shotId: shotDay1RunningId, locationId: locationTrailheadId, track: "TALENT", sortOrder: 2 } },
    { create: { id: id("rl-block-day1-midday"), shootDayScheduleId: shootScheduleDay1Id, blockType: "MEAL_BREAK", startTime: "12:00", endTime: "13:30", title: "Midday break, shade + hydration", track: "PRODUCTION", sortOrder: 3 } },
    { create: { id: id("rl-block-day1-golden-pm"), shootDayScheduleId: shootScheduleDay1Id, blockType: "SHOT", startTime: "17:00", endTime: "18:30", title: "Golden-hour camp + river overlook", shotId: shotDay1CampId, locationId: locationTrailheadId, track: "TALENT", sortOrder: 4 } },
    { create: { id: id("rl-block-day1-wrap"), shootDayScheduleId: shootScheduleDay1Id, blockType: "WRAP_LOAD_OUT", startTime: "18:30", endTime: "19:00", title: "Wrap + vehicle staging load-out", track: "PRODUCTION", sortOrder: 5 } },
  ];

  // ---------------------------------------------------------------------
  // Tasks
  // ---------------------------------------------------------------------
  const taskBoardId = id("rl-task-board");

  const taskBoard: NonNullable<ReturnType<ExampleJobSpec>["taskBoard"]> = [
    { create: { id: taskBoardId, projectId, columns: ["To Do", "In Progress", "Review", "Done"] } },
  ];

  const taskMediaQcId = id("rl-task-media-qc");

  const task: NonNullable<ReturnType<ExampleJobSpec>["task"]> = [
    { create: { id: id("rl-task-scout-followup"), boardId: taskBoardId, title: "Confirm ranch trail access after scout", description: "Fictional example task.", status: "To Do", position: 0, priority: "high", department: "Production", dueDate: day(4), isCritical: true } },
    { create: { id: id("rl-task-travel"), boardId: taskBoardId, title: "Lock talent travel for location days", description: "Fictional example task.", status: "In Progress", position: 1, priority: "medium", department: "Production", dueDate: day(6), isCritical: false } },
    { create: { id: taskMediaQcId, boardId: taskBoardId, title: "QC and back up studio day media", description: "Fictional example task.", status: "Done", position: 2, priority: "medium", department: "Post", dueDate: day(-4), isCritical: false } },
    { create: { id: id("rl-task-change-order"), boardId: taskBoardId, title: "Approve extra 12 on-model looks change order", description: "Fictional example task.", status: "Review", position: 3, priority: "high", department: "Client", dueDate: day(-6), isCritical: true } },
    { create: { id: id("rl-task-heat-kit"), boardId: taskBoardId, title: "Prep heat safety kit for trail days", description: "Fictional example task.", status: "To Do", position: 4, priority: "high", department: "Production", dueDate: day(7), isCritical: true } },
  ];

  const taskChecklistItem: NonNullable<ReturnType<ExampleJobSpec>["taskChecklistItem"]> = [
    { create: { id: id("rl-task-check-media"), taskId: taskMediaQcId, text: "Confirm checksum match on both camera cards", completed: true } },
  ];

  // ---------------------------------------------------------------------
  // Safety
  // ---------------------------------------------------------------------
  const safetyPlanId = id("rl-safety-plan");

  const safetyPlan: NonNullable<ReturnType<ExampleJobSpec>["safetyPlan"]> = [
    {
      create: {
        id: safetyPlanId,
        projectId,
        hospitalName: "Example Regional Medical Center, Weatherford",
        hospitalAddress: "200 Training Way, Weatherford, TX",
        hospitalPhone: "+1 817 555 0198",
        hospitalDistance: "14 minutes",
        evacuationPlan: "Exit via the ranch road to County Road 4410 and assemble at the vehicle staging area.",
        emergencyContacts: [
          { name: "Dana Whitfield (Example)", role: "Producer", phone: "+1 817 555 0100" },
          { name: "Deshawn Okafor (Example)", role: "Gaffer / set electrical lead", phone: "+1 817 555 0107" },
          { name: "Ranch access coordinator (Example)", role: "Location contact, Cedar Bluff Trailhead", phone: "+1 817 555 0190" },
          { name: "Example Regional Medical Center", role: "Nearest emergency room (14 minutes)", phone: "+1 817 555 0198" },
        ],
        insuranceNotes: "Fictional general-liability and rented-equipment coverage example.",
        briefingDocument: "Review trail footing, heat, and river-overlook edge controls at the 7:00 safety meeting.",
        notes: "Training data only.",
      },
    },
  ];

  const safetyRisk: NonNullable<ReturnType<ExampleJobSpec>["safetyRisk"]> = [
    { create: { id: id("rl-safety-risk-terrain"), safetyPlanId, sequence: "Trail running coverage", description: "Uneven trail terrain with loose rock and roots.", severity: "MEDIUM", mitigation: "Walk the line before talent runs it; crew spotters at known uneven sections.", status: "IDENTIFIED", sortOrder: 0 } },
    { create: { id: id("rl-safety-risk-heat"), safetyPlanId, sequence: "Both location days", description: "High heat and sun exposure across a full outdoor day.", severity: "HIGH", mitigation: "Shade canopy, electrolytes, and scheduled water breaks staged at vehicle staging; heat kit on site.", status: "MITIGATED", sortOrder: 1 } },
    { create: { id: id("rl-safety-risk-river"), safetyPlanId, sequence: "River-overlook hero shot", description: "Unguarded edge at the river overlook.", severity: "HIGH", mitigation: "Keep talent and crew three feet back from the edge; no backing up while framing.", status: "MITIGATED", sortOrder: 2 } },
    { create: { id: id("rl-safety-risk-vehicle"), safetyPlanId, sequence: "Vehicle staging", description: "Vehicle staging and turnaround on a narrow ranch road.", severity: "MEDIUM", mitigation: "One-way traffic pattern with a PA flagging vehicle movement.", status: "IDENTIFIED", sortOrder: 3 } },
  ];

  const safetyEquipment: NonNullable<ReturnType<ExampleJobSpec>["safetyEquipment"]> = [
    { create: { id: id("rl-safety-equipment-firstaid"), safetyPlanId, item: "First-aid kit", quantity: 1, sourced: true, assignedTo: "Jonah Ferris (Example)" } },
    { create: { id: id("rl-safety-equipment-heatkit"), safetyPlanId, item: "Heat safety kit: electrolytes, shade canopy, cooling towels", quantity: 1, sourced: true, assignedTo: "Jonah Ferris (Example)" } },
    { create: { id: id("rl-safety-equipment-traction"), safetyPlanId, item: "Trail traction and ankle-support kit", quantity: 2, sourced: false, notes: "Sourcing before day 1." } },
  ];

  const safetyCertification: NonNullable<ReturnType<ExampleJobSpec>["safetyCertification"]> = [
    { create: { id: id("rl-safety-cert-wfa"), safetyPlanId, crewMemberId: id("rl-crew-producer"), personName: "Dana Whitfield (Example)", certType: "Wilderness First Aid (WFA)", certNumber: "WFA-88213", expirationDate: day(400) } },
  ];

  const safetyFile: NonNullable<ReturnType<ExampleJobSpec>["safetyFile"]> = [
    { create: { id: id("rl-safety-file-map"), safetyPlanId, category: "OTHER", fileName: "safety-access-map.jpg", fileUrl: asset("safety-access-map.jpg"), fileType: "image/jpeg", notes: "Cedar Bluff Trailhead access and hazard map." } },
    { create: { id: id("rl-safety-file-insurance"), safetyPlanId, category: "INSURANCE", fileName: "safety-coi-northside-studio.html", fileUrl: asset("safety-coi-northside-studio.html"), fileType: "text/html", notes: "Certificate of insurance on file for the Northside Photo Studio day." } },
  ];

  // ---------------------------------------------------------------------
  // Brief, treatment, script, references, cinematography
  // ---------------------------------------------------------------------
  const briefId = id("rl-brief");

  const brief: NonNullable<ReturnType<ExampleJobSpec>["brief"]> = [
    {
      create: {
        id: briefId,
        clientId: clientIds.ridgeline,
        createdAt: ctx.projectCreatedAt.ridgeline,
        updatedAt: ctx.projectCreatedAt.ridgeline,
        status: "promoted",
        title: "Ridgeline Trail Catalog (Example)",
        summary: "Spring/summer catalog: e-comm stills, lifestyle stills, and three motion loops.",
        rawText: "Fictional intake brief. Two-part shoot: studio product day plus two trail location days. Deliverables: 60 e-comm selects, 24 lifestyle selects, 3 motion loops, lookbook PDF.",
        market: "Outdoor apparel",
        projectTypeHint: "Catalog: stills + motion",
        agency: "Ridgeline Outdoor In-House Creative (Example)",
        targetStartDate: day(-5),
        targetEndDate: day(16),
        contactId,
        projectId,
        clientName: "Ridgeline Outdoor (Example)",
        primaryContactName: "Whitney Sargent (Example)",
        primaryContactEmail: "whitney.sargent@example.invalid",
        budgetKnown: true,
        budgetHintCents: 7_600_000,
      },
    },
  ];

  const treatmentId = id("rl-treatment");

  const treatment: NonNullable<ReturnType<ExampleJobSpec>["treatment"]> = [
    {
      create: {
        id: treatmentId,
        projectId,
        version: 1,
        title: "Ridgeline: Trail Catalog Visual Story",
        status: "APPROVED",
        content: "A warm, high-altitude trail story built from tactile product detail and unposed lifestyle motion.",
        createdBy: "example-seed",
        clientName: "Ridgeline Outdoor (Example)",
        partnershipCredit: "Ridgeline Outdoor In-House Creative (Example) x Example Production Company",
        directorName: "Nadia Castellanos (Example)",
        directorRole: "Photographer / Director",
        tagline: "Built for the trail. Shot the same way.",
      },
    },
  ];

  const treatmentSlide: NonNullable<ReturnType<ExampleJobSpec>["treatmentSlide"]> = [
    {
      create: {
        id: id("rl-treatment-cover"),
        treatmentId,
        slotKey: "cover",
        layoutType: "COVER",
        sortOrder: 0,
        kicker: "Ridgeline trail catalog",
        heading: "Built for the trail, shot the same way",
        body: "Spring/summer catalog: product stills, lifestyle stills, and three motion loops.",
        content: {
          titleTop: "Ridgeline",
          titleAccent: "Trail Catalog",
          titleBottom: "Spring / Summer",
          primaryTagline: "Built for the trail. Shot the same way.",
          secondaryTagline: "Directed by Nadia Castellanos (Example) for Ridgeline Outdoor (Example)",
        },
      },
    },
    {
      create: {
        id: id("rl-treatment-stats"),
        treatmentId,
        slotKey: "stats",
        layoutType: "STATS_COLUMN",
        sortOrder: 1,
        kicker: "By the numbers",
        heading: "The set",
        body: "Two locations, three coverage families, one catalog.",
        content: {
          stats: [
            { num: "60", label: "e-comm selects" },
            { num: "24", label: "lifestyle selects" },
            { num: "3", label: "motion loops" },
          ],
        },
      },
    },
    {
      create: {
        id: id("rl-treatment-numbered"),
        treatmentId,
        slotKey: "numbered",
        layoutType: "NUMBERED_LIST",
        sortOrder: 2,
        kicker: "Approach",
        heading: "How we shoot it",
        body: "Three principles carried across both shoot days.",
        content: {
          items: [
            "Product stays true to color and texture, never over-styled.",
            "Lifestyle frames favor unposed motion over static lookbook poses.",
            "Motion loops are silent and caption-safe for every placement.",
          ],
          tagline: "Consistent language, studio to trail.",
        },
      },
    },
    {
      create: {
        id: id("rl-treatment-test"),
        treatmentId,
        slotKey: "test-items",
        layoutType: "TEST_ITEMS",
        sortOrder: 3,
        kicker: "Coverage families",
        heading: "Three passes, one story",
        body: "Studio and trail, one continuous visual language.",
        content: {
          items: [
            { header: "Flat-lay", tagline: "Studio", desc: "Clean product-table coverage of the full spring line." },
            { header: "On-model e-comm", tagline: "Studio", desc: "Model-worn coverage against the studio wall." },
            { header: "Trail lifestyle", tagline: "Location", desc: "Unposed running, camp, and river-overlook motion." },
          ],
        },
      },
    },
    {
      create: {
        id: id("rl-treatment-three-col"),
        treatmentId,
        slotKey: "vision",
        layoutType: "THREE_COLUMN",
        sortOrder: 4,
        kicker: "Visual language",
        heading: "Warm trail light, credible product detail",
        body: "High-altitude daylight does the work.",
        content: {
          columns: [
            { title: "Warm trail light", text: "Golden-hour blocks on both location days; studio daylight matched to the same warmth." },
            { title: "Credible texture", text: "Macro on the real stitch and fabric, never a stand-in swatch." },
            { title: "Unposed motion", text: "Running, camp, and overlook frames follow real movement, not a held pose." },
          ],
        },
      },
    },
    {
      create: {
        id: id("rl-treatment-schedule"),
        treatmentId,
        slotKey: "schedule",
        layoutType: "SCHEDULE_GRID",
        sortOrder: 5,
        kicker: "Timeline",
        heading: "Prep to delivery",
        body: "Studio day complete; location days ahead.",
        content: {
          prep: [
            { title: "Brief approved", date: "Day -30", desc: "Scope and budget locked." },
            { title: "Estimate approved", date: "Day -21", desc: "Deposit invoiced." },
          ],
          shoot: [
            { title: "Studio product day", date: "Day -5", desc: "Flat-lay, on-model, macro, complete." },
            { title: "Location day 1", date: "Day 8", desc: "Trail running, camp." },
            { title: "Location day 2", date: "Day 15", desc: "River overlook, pickups." },
          ],
        },
      },
    },
    {
      create: {
        id: id("rl-treatment-location"),
        treatmentId,
        slotKey: "locations",
        layoutType: "LOCATION_THREE_COL",
        sortOrder: 6,
        kicker: "Locations",
        heading: "Studio to trail",
        body: "Two locations, one continuous story.",
        content: {
          columns: [
            { title: "Northside Photo Studio", text: "Fort Worth daylight studio, product table and skylights." },
            { title: "Cedar Bluff Trailhead", text: "Private ranch trail, camp clearing, and river overlook." },
            { title: "Continuity", text: "Warm color temperature carried from studio daylight to trail golden hour." },
          ],
        },
      },
    },
    {
      create: {
        id: id("rl-treatment-closing"),
        treatmentId,
        slotKey: "closing",
        layoutType: "CLOSING",
        sortOrder: 7,
        kicker: "The promise",
        heading: "Closing",
        body: "Gear that belongs on the trail, shown on the trail.",
        content: {
          closingHeading: "Built for the trail,",
          closingHeadingLine2: "shot the same way.",
        },
      },
    },
  ];

  const script: NonNullable<ReturnType<ExampleJobSpec>["script"]> = [
    {
      create: {
        id: id("rl-script"),
        projectId,
        briefId,
        version: 1,
        title: "Ridgeline Motion Loops: Shot Descriptions",
        status: "PRODUCTION_SCRIPT",
        content:
          "LOOP 1, TRAIL RUN: Wide tracking follow as the runner crests a rise into open light. No dialogue.\n\nLOOP 2, CAMP: Static wide, unposed morning routine at the camp clearing. No dialogue.\n\nLOOP 3, RIVER OVERLOOK: Slow push in on the overlook hero frame, golden hour. No dialogue.",
        revisionNotes: "Silent, caption-safe cuts only; no on-camera dialogue in any loop.",
        pageCount: 1,
        runtimeSeconds: 45,
        speakingRoleCount: 0,
        locationCount: 2,
        voNeeded: false,
        source: "example-seed",
        createdBy: "example-seed",
      },
    },
  ];

  const referenceItem: NonNullable<ReturnType<ExampleJobSpec>["referenceItem"]> = [
    { create: { id: id("rl-reference-mood"), projectId, title: "Warm high-altitude trail light", category: "MOOD", description: "Golden-hour direction carried from studio daylight to trail. Reference purpose: lighting continuity, not imitation.", sourceAttribution: "Fictional internal training reference", fileUrl: asset("mood-golden-hour-trail.jpg"), fileType: "image/jpeg", sortOrder: 0 } },
    { create: { id: id("rl-reference-texture"), projectId, title: "Apparel texture and stitch detail", category: "REFERENCE", description: "Macro references for fabric texture and stitch detail on the spring line.", sourceAttribution: "Fictional internal training reference", fileUrl: asset("reference-apparel-texture.jpg"), fileType: "image/jpeg", sortOrder: 0 } },
    { create: { id: id("rl-reference-storyboard-1"), projectId, title: "Trail-running action", category: "STORYBOARD", description: "Wide tracking follow, day 1.", fileUrl: asset("storyboard-trail-running.jpg"), fileType: "image/jpeg", sortOrder: 0 } },
    { create: { id: id("rl-reference-storyboard-2"), projectId, title: "Camp lifestyle", category: "STORYBOARD", description: "Static wide, unposed morning routine, day 1.", fileUrl: asset("storyboard-camp-scene.jpg"), fileType: "image/jpeg", sortOrder: 1 } },
    { create: { id: id("rl-reference-storyboard-3"), projectId, title: "River-overlook hero", category: "STORYBOARD", description: "Slow push in, golden hour, day 2.", fileUrl: asset("storyboard-river-overlook.jpg"), fileType: "image/jpeg", sortOrder: 2 } },
    { create: { id: id("rl-reference-brief"), projectId, title: "Ridgeline creative brief", category: "BRIEF", description: "Approved fictional creative brief.", fileUrl: asset("ridgeline-creative-brief.md"), fileType: "text/markdown", sortOrder: 0 } },
    { create: { id: id("rl-reference-contact-sheet"), projectId, title: "Studio selects contact sheet", category: "OTHER", description: "Contact sheet of the studio day's delivered selects.", fileUrl: asset("contact-sheet-studio-selects.jpg"), fileType: "image/jpeg", sortOrder: 0 } },
  ];

  const cinemaPlanId = id("rl-cinema-plan");
  const cinemaPlanVersionId = id("rl-cinema-plan-v1");

  const cinematographyPlan: NonNullable<ReturnType<ExampleJobSpec>["cinematographyPlan"]> = [
    { create: { id: cinemaPlanId, projectId, title: "Ridgeline visual execution plan", status: "ACTIVE", activeVersionId: cinemaPlanVersionId } },
  ];

  const cinematographyPlanVersion: NonNullable<ReturnType<ExampleJobSpec>["cinematographyPlanVersion"]> = [
    {
      create: {
        id: cinemaPlanVersionId,
        planId: cinemaPlanId,
        version: 1,
        content: {
          title: "Ridgeline visual execution plan v1",
          look: "Warm high-altitude daylight, credible product texture, and unposed trail motion without over-styling the lifestyle frames.",
          cameraAndLensing: "24mm, 50mm, and 85mm primes as the core spine, with 100mm macro for product detail. Gimbal and field monitor for trail-running tracking.",
          lighting: "Studio: motivated daylight through skylights with negative fill. Trail: golden-hour natural light, no artificial fill.",
          rawOutput: "Fictional visual-execution plan for the Ridgeline Trail Catalog training project.",
          status: "revised",
          audience: "internal",
          needsDpConfirmation: true,
          includedInProductionBook: true,
        },
      },
    },
  ];

  const cinematographyPlanAction: NonNullable<ReturnType<ExampleJobSpec>["cinematographyPlanAction"]> = [
    {
      create: {
        id: id("rl-cinema-action"),
        planId: cinemaPlanId,
        actionType: "dp_gaffer",
        payload: {
          title: "Confirm golden-hour block timing",
          detail: "Review sunrise and sunset timing at Cedar Bluff Trailhead before day 1's golden-hour blocks are locked.",
          targetRole: "Motion DP / gaffer",
          sourceText: "Golden-hour natural light, no artificial fill.",
          taskId: null,
        },
        status: "proposed",
      },
    },
  ];

  const cinematographyGearSuggestion: NonNullable<ReturnType<ExampleJobSpec>["cinematographyGearSuggestion"]> = [
    {
      create: {
        id: id("rl-cinema-gear"),
        planId: cinemaPlanId,
        name: "Gimbal + Field Monitor Package",
        rationale: `pe-cinematography-gear:${JSON.stringify({
          category: "Motion",
          quantity: 1,
          dailyRate: 550,
          notes: "Trail-running tracking and camp motion coverage.",
          projectEquipmentId: id("rl-equipment-motion"),
          taskId: null,
        })}`,
        status: "suggested",
      },
    },
  ];

  // ---------------------------------------------------------------------
  // Travel, lodging, media
  // ---------------------------------------------------------------------
  const travelBooking: NonNullable<ReturnType<ExampleJobSpec>["travelBooking"]> = [
    { create: { id: id("rl-travel-model-b"), projectId, castMemberId: id("rl-cast-model-b"), scheduleDayId: scheduleDayId1Id, travelerType: "cast", travelerName: "Marcus Boyd (Example)", mode: "Flight", confirmationNumber: "EXAMPLE9C", carrier: "Example Air", fromLocation: "Austin", toLocation: "Fort Worth", departAt: at(7, "19:00"), arriveAt: at(7, "20:05"), costCents: 41_500, notes: "Fictional itinerary. Hotel pickup assigned." } },
  ];

  const lodgingBooking: NonNullable<ReturnType<ExampleJobSpec>["lodgingBooking"]> = [
    { create: { id: id("rl-lodging-motion-dp"), projectId, crewMemberId: id("rl-crew-motion-dp"), travelerType: "crew", travelerName: "Trevor Lindqvist (Example)", hotelName: "Example Ranch Road Inn", address: "500 Training Way, Weatherford, TX", confirmationNumber: "EXAMPLE-LDG-441", checkInAt: at(7, "20:00"), checkOutAt: at(16, "11:00"), nightlyRateCents: 14_500, totalCostCents: 130_500, notes: "Fictional lodging record for the trailhead location days." } },
  ];

  const mediaDrive: NonNullable<ReturnType<ExampleJobSpec>["mediaDrive"]> = [
    { create: { id: id("rl-media-drive-a"), projectId, scheduleDayId: scheduleDayStudioId, label: "RL-CAM-A-001", format: "exFAT", capacity: "2 TB", cameraSource: "A Camera", shootDay: "Studio product day", backupStatus: "MIRRORED", recipient: "Post Supervisor", notes: "Checksum-verified camera master. Fictional media record." } },
    { create: { id: id("rl-media-drive-b"), projectId, scheduleDayId: scheduleDayStudioId, label: "RL-CAM-A-001-MIRROR", format: "exFAT", capacity: "2 TB", cameraSource: "A Camera (mirror)", shootDay: "Studio product day", backupStatus: "SHIPPED", recipient: "Retouch vendor", notes: "Same-day mirrored backup, shipped for retouch." } },
  ];

  // ---------------------------------------------------------------------
  // Deliverables, versions, traffic, rights
  // ---------------------------------------------------------------------
  const deliverableEcommId = id("rl-deliverable-ecomm");
  const deliverableLifestyleId = id("rl-deliverable-lifestyle");
  const deliverableMotionId = id("rl-deliverable-motion");
  const deliverableLookbookId = id("rl-deliverable-lookbook");

  const deliverable: NonNullable<ReturnType<ExampleJobSpec>["deliverable"]> = [
    { create: { id: deliverableEcommId, projectId, title: "E-Comm Product Selects", description: "60 retouched e-commerce product stills.", format: "TIFF + JPEG", platform: "Web / E-Commerce", status: "IN_REVIEW", deliverySpecs: { count: 60, colorSpace: "sRGB", retouch: "clean, color-accurate" }, dueDate: day(20), notes: "Studio selects in first-round client review.", clientVisible: true, sortOrder: 0 } },
    { create: { id: deliverableLifestyleId, projectId, title: "Lifestyle Trail Selects", description: "24 retouched lifestyle stills from the trail location days.", format: "TIFF + JPEG", platform: "Web / Paid Social", status: "NOT_STARTED", deliverySpecs: { count: 24, colorSpace: "sRGB" }, dueDate: day(30), clientVisible: true, sortOrder: 1 } },
    { create: { id: deliverableMotionId, projectId, title: "Three :15 Motion Loops", description: "Trail-running, camp, and river-overlook motion loops, delivered 1:1 and 9:16.", format: "H.264", duration: "3 x 00:15", platform: "Paid Social", status: "NOT_STARTED", deliverySpecs: { aspectRatios: ["1:1", "9:16"], captions: false }, dueDate: day(35), clientVisible: true, sortOrder: 2 } },
    { create: { id: deliverableLookbookId, projectId, title: "Spring/Summer Lookbook PDF", description: "Brand lookbook combining studio and trail selects.", format: "PDF", platform: "Sales / Retail", status: "NOT_STARTED", dueDate: day(35), clientVisible: true, sortOrder: 3 } },
  ];

  const deliverableEcommVersion1Id = id("rl-deliverable-review-ecomm-v1");

  const deliverableVersion: NonNullable<ReturnType<ExampleJobSpec>["deliverableVersion"]> = [
    { create: { id: deliverableEcommVersion1Id, deliverableId: deliverableEcommId, versionNumber: 1, fileName: "example.com", blobUrl: "https://example.com/e-comm-product-selects", contentType: REVIEW_LINK_CONTENT_TYPE, frameRate: 24, uploadedByName: "Dana Whitfield (Example)", decision: "PENDING" } },
  ];

  const reviewNote: NonNullable<ReturnType<ExampleJobSpec>["reviewNote"]> = [
    { create: { id: id("rl-deliverable-review-ecomm-v1-note"), deliverableVersionId: deliverableEcommVersion1Id, timeMs: null, body: "Consolidate all e-comm select notes into one response on v1.", authorKind: "TEAM", authorName: "Dana Whitfield (Example)", internal: true } },
  ];

  const versionVariantEcommId = id("rl-version-ecomm");
  const versionVariantMotion1x1Id = id("rl-version-motion-1x1");
  const versionVariantMotion9x16Id = id("rl-version-motion-9x16");

  const versionVariantLifestyleId = id("rl-version-lifestyle");
  const versionVariantLookbookId = id("rl-version-lookbook");

  const versionVariant: NonNullable<ReturnType<ExampleJobSpec>["versionVariant"]> = [
    { create: { id: versionVariantEcommId, deliverableId: deliverableEcommId, projectId, label: "E-comm selects, web master", runtimeSeconds: 0, aspectRatio: "N/A", language: "N/A", legalState: "cleared", rightsState: "release_safe", deliveryLane: "ecommerce", status: "delivered", fileName: "rl-ecomm-selects-v1.zip", versionTag: "v01" } },
    { create: { id: versionVariantMotion1x1Id, deliverableId: deliverableMotionId, projectId, label: "Motion loops, 1:1", runtimeSeconds: 15, aspectRatio: "1:1", language: "N/A", legalState: "pending", rightsState: "internal", deliveryLane: "paid_social", status: "wip", versionTag: "v01" } },
    { create: { id: versionVariantMotion9x16Id, deliverableId: deliverableMotionId, projectId, label: "Motion loops, 9:16", runtimeSeconds: 15, aspectRatio: "9:16", language: "N/A", legalState: "pending", rightsState: "internal", deliveryLane: "paid_social", status: "wip", versionTag: "v01" } },
    { create: { id: versionVariantLifestyleId, deliverableId: deliverableLifestyleId, projectId, label: "Lifestyle trail selects, web master", runtimeSeconds: 0, aspectRatio: "4:5", language: "N/A", legalState: "pending", rightsState: "internal", deliveryLane: "paid_social", status: "wip", versionTag: "v01" } },
    { create: { id: versionVariantLookbookId, deliverableId: deliverableLookbookId, projectId, label: "Spring/summer lookbook PDF, v1", runtimeSeconds: 0, aspectRatio: "N/A", language: "English", legalState: "pending", rightsState: "internal", deliveryLane: "in_store", status: "wip", versionTag: "v01" } },
  ];

  const qCPass: NonNullable<ReturnType<ExampleJobSpec>["qCPass"]> = [
    { create: { id: id("rl-qc-ecomm-assembly"), versionVariantId: versionVariantEcommId, round: "assembly", result: "passed", reviewerName: "Owen Petrakis (Example)", checklist: [{ item: "Checksum verified", ok: true }, { item: "Color pass reviewed", ok: true }], completedAt: day(-6) } },
    { create: { id: id("rl-qc-ecomm-client"), versionVariantId: versionVariantEcommId, round: "client_creative", result: "passed", reviewerName: "Whitney Sargent (Example)", checklist: [{ item: "Client selects confirmed", ok: true }], completedAt: day(-3) } },
    { create: { id: id("rl-qc-motion-1x1"), versionVariantId: versionVariantMotion1x1Id, round: "assembly", result: "pending", reviewerName: "Trevor Lindqvist (Example)", checklist: [{ item: "Color pass", ok: false }, { item: "Sound-free caption check", ok: false }], notes: "Awaiting final color pass before assembly review." } },
    { create: { id: id("rl-qc-motion-9x16"), versionVariantId: versionVariantMotion9x16Id, round: "assembly", result: "failed", reviewerName: "Trevor Lindqvist (Example)", checklist: [{ item: "Aspect crop check", ok: false }], notes: "Aspect crop needs adjustment on the river-overlook frame.", completedAt: day(-1) } },
  ];

  const trafficPackageEcommId = id("rl-traffic-ecomm");
  const trafficPackageMotion1x1Id = id("rl-traffic-motion-1x1");
  const trafficPackageMotion9x16Id = id("rl-traffic-motion-9x16");

  const trafficPackage: NonNullable<ReturnType<ExampleJobSpec>["trafficPackage"]> = [
    { create: { id: trafficPackageEcommId, versionVariantId: versionVariantEcommId, destination: "Client portal, web master", fileName: "rl-ecomm-selects-v1.zip", packagedAt: rollingDate(-2) } },
    { create: { id: trafficPackageMotion1x1Id, versionVariantId: versionVariantMotion1x1Id, destination: "Paid social, 1:1 placements", notes: "Pending final cut." } },
    { create: { id: trafficPackageMotion9x16Id, versionVariantId: versionVariantMotion9x16Id, destination: "Paid social, 9:16 placements", notes: "Pending final cut." } },
  ];

  const deliveryReceipt: NonNullable<ReturnType<ExampleJobSpec>["deliveryReceipt"]> = [
    { create: { id: id("rl-delivery-receipt-ecomm"), trafficPackageId: trafficPackageEcommId, deliveredAt: rollingDate(-2), destination: "Client portal", confirmationToken: "EX-RL-DELIVERY-001", confirmationSource: "portal_upload", notes: "Studio selects delivered for first-round review." } },
  ];

  const rightsWindow: NonNullable<ReturnType<ExampleJobSpec>["rightsWindow"]> = [
    { create: { id: id("rl-rights-ecomm-catalog"), deliverableId: deliverableEcommId, projectId, mediaScope: "Catalog and e-commerce", territory: "United States", startsAt: day(-5), endsAt: day(-5 + 730) } },
    { create: { id: id("rl-rights-motion-paidsocial"), deliverableId: deliverableMotionId, projectId, mediaScope: "Paid social", territory: "United States", startsAt: day(-5), endsAt: day(-5 + 180) } },
    { create: { id: id("rl-rights-coop-preview"), deliverableId: deliverableEcommId, projectId, mediaScope: "Retailer co-op preview", territory: "United States", startsAt: day(-5), endsAt: rollingDate(20), renewalTerms: "Confirm with the client before any paid media plan references this window." } },
    { create: { id: id("rl-rights-lifestyle-paidsocial"), deliverableId: deliverableLifestyleId, projectId, mediaScope: "Paid social, North America, 12 months", territory: "United States", startsAt: day(-5), endsAt: day(-5 + 365) } },
    { create: { id: id("rl-rights-lookbook-retail"), deliverableId: deliverableLookbookId, projectId, mediaScope: "Sales and retail collateral, North America, 24 months", territory: "United States", startsAt: day(-5), endsAt: day(-5 + 730) } },
  ];

  // ---------------------------------------------------------------------
  // Files
  // ---------------------------------------------------------------------
  const projectFile: NonNullable<ReturnType<ExampleJobSpec>["projectFile"]> = [
    { create: { id: id("rl-file-brief"), projectId, category: "OTHER", fileName: "ridgeline-creative-brief.md", fileSize: 1400, fileType: "text/markdown", blobUrl: asset("ridgeline-creative-brief.md"), uploadedBy: "producer", uploadedByName: "Production Engine", notes: "Approved fictional creative brief." } },
    { create: { id: id("rl-file-proposal"), projectId, category: "OTHER", fileName: "ridgeline-proposal.html", fileSize: 2600, fileType: "text/html", blobUrl: asset("ridgeline-proposal.html"), uploadedBy: "producer", uploadedByName: "Production Engine", notes: "@proposal:source" } },
    { create: { id: id("rl-file-talent-mediakit"), projectId, category: "OTHER", fileName: "ridgeline-talent-media-kit.md", fileSize: 950, fileType: "text/markdown", blobUrl: asset("ridgeline-talent-media-kit.md"), uploadedBy: "producer", uploadedByName: "Production Engine", castMemberId: creatorId, notes: "Fictional creator media kit." } },
    { create: { id: id("rl-file-wrap-notes"), projectId, category: "OTHER", fileName: "ridgeline-studio-wrap-notes.md", fileSize: 800, fileType: "text/markdown", blobUrl: asset("ridgeline-studio-wrap-notes.md"), uploadedBy: "producer", uploadedByName: "Production Engine", notes: "Fictional studio day wrap notes." } },
  ];

  // ---------------------------------------------------------------------
  // Estimate
  // ---------------------------------------------------------------------
  const estimateId = id("rl-estimate");

  const estimate: NonNullable<ReturnType<ExampleJobSpec>["estimate"]> = [
    {
      create: {
        id: estimateId,
        briefId,
        clientId: clientIds.ridgeline,
        contactId,
        estimateNumber: "EX-RL-EST-001",
        projectId,
        title: "Ridgeline Trail Catalog Estimate (Example)",
        status: "ACCEPTED",
        viewToken: ctx.viewToken(),
        shootDays: 3,
        shootStartDate: day(-5),
        shootEndDate: day(15),
        totalCents: 7_600_000,
        currentVersion: 1,
        createdAt: day(-24),
      },
    },
  ];

  const estimateLineItem: NonNullable<ReturnType<ExampleJobSpec>["estimateLineItem"]> = [
    { create: { id: id("rl-estimate-line-crew"), estimateId, name: "Studio + location photography and motion crew", category: "CREW", rateType: "FLAT", unitRateCents: 2_800_000, quantity: 1, days: 1, lineTotalCents: 2_800_000, sortOrder: 0 } },
    { create: { id: id("rl-estimate-line-talent"), estimateId, name: "Talent: 2 agency models, 1 creator package", category: "TALENT", rateType: "FLAT", unitRateCents: 1_300_000, quantity: 1, days: 1, lineTotalCents: 1_300_000, sortOrder: 1 } },
    { create: { id: id("rl-estimate-line-location"), estimateId, name: "Studio rental, ranch access, and permits", category: "LOCATION", rateType: "FLAT", unitRateCents: 1_000_000, quantity: 1, days: 1, lineTotalCents: 1_000_000, sortOrder: 2 } },
    { create: { id: id("rl-estimate-line-gear"), estimateId, name: "Camera, lighting, grip, and motion gear package", category: "GEAR", rateType: "FLAT", unitRateCents: 1_300_000, quantity: 1, days: 1, lineTotalCents: 1_300_000, sortOrder: 3 } },
    { create: { id: id("rl-estimate-line-post"), estimateId, name: "Post: retouch, color, edit, captions, lookbook layout", category: "POST", rateType: "FLAT", unitRateCents: 900_000, quantity: 1, days: 1, lineTotalCents: 900_000, sortOrder: 4 } },
    { create: { id: id("rl-estimate-line-fee"), estimateId, name: "Production fee, insurance, and contingency", category: "PRODUCTION_FEE", rateType: "PERCENT_OF_TOTAL", unitRateCents: 300_000, quantity: 1, days: 1, lineTotalCents: 300_000, sortOrder: 5 } },
  ];

  // ---------------------------------------------------------------------
  // Scope snapshot: the accepted scope packet behind the estimate
  // ---------------------------------------------------------------------
  const scopeSnapshotId = id("rl-scope-snapshot");
  const scopeSnapshotSummary =
    "Spring/summer catalog: e-comm stills, lifestyle stills, and three motion loops across a studio day and two Cedar Bluff Trailhead location days.";
  const scopeDeliverableRows = [
    { platform: "other", aspect: "N/A", runtime: "N/A", language: "English", versions: 60, legalCopy: null },
    { platform: "paid_social", aspect: "4:5", runtime: "N/A", language: "English", versions: 24, legalCopy: null },
    { platform: "paid_social", aspect: "1:1, 9:16", runtime: "0:15", language: "English", versions: 2, legalCopy: "#ad disclosure required alongside creator content." },
    { platform: "internal", aspect: "N/A", runtime: "N/A", language: "English", versions: 1, legalCopy: null },
  ];

  const scopeSnapshot: NonNullable<ReturnType<ExampleJobSpec>["scopeSnapshot"]> = [
    {
      create: {
        id: scopeSnapshotId,
        briefId,
        version: 1,
        status: "READY",
        confidence: "high",
        summary: scopeSnapshotSummary,
        market: "Outdoor apparel",
        projectType: "Catalog: stills + motion",
        shootDays: 3,
        estimateId,
        supersededById: null,
        createdAt: day(-26),
        payload: {
          title: "Ridgeline Trail Catalog (Example)",
          summary: scopeSnapshotSummary,
          market: "Outdoor apparel",
          projectType: "Catalog: stills + motion",
          shootDays: 3,
          confidence: "high",
          assumptions: [
            { text: "Studio product day is complete; only the two Cedar Bluff Trailhead location days remain." },
            { text: "Wardrobe pulls follow the spring/summer line as delivered by the brand's in-house creative team." },
            { text: "All motion loops are silent, caption-safe cuts with no on-camera dialogue." },
          ],
          exclusions: [
            { text: "No paid media buy or media planning services." },
            { text: "No product retouching beyond standard color and clean-up passes." },
          ],
          risks: [
            { text: "Cedar Bluff Trailhead road-use permit is still pending approval.", severity: "high", mitigation: "Complete the location scout and confirm the road-use permit before day 1 call time." },
            { text: "Golden-hour light windows are tight on both location days.", severity: "medium" },
          ],
          deliverableMatrix: { rows: scopeDeliverableRows },
          bidScenarios: [
            { label: "A", title: "Leaner: single location day", description: "Studio product day plus one condensed Cedar Bluff Trailhead day; drops the second location day and one motion loop.", estimateStub: { shootDays: 2, projectType: "Catalog: stills + motion" } },
            { label: "B", title: "Recommended: full two-location catalog", description: "Studio product day plus two Cedar Bluff Trailhead location days, three motion loops, and the full creator package.", estimateStub: { shootDays: 3, projectType: "Catalog: stills + motion" } },
            { label: "C", title: "Fuller: expanded lifestyle coverage", description: "Adds a third location day at a second trailhead vista and doubles the influencer content package.", estimateStub: { shootDays: 4, projectType: "Catalog: stills + motion" } },
          ],
        },
      },
    },
  ];

  const scopeAssumption: NonNullable<ReturnType<ExampleJobSpec>["scopeAssumption"]> = [
    { create: { id: id("rl-scope-assumption-1"), scopeSnapshotId, text: "Studio product day is complete; only the two Cedar Bluff Trailhead location days remain.", sortOrder: 0 } },
    { create: { id: id("rl-scope-assumption-2"), scopeSnapshotId, text: "Wardrobe pulls follow the spring/summer line as delivered by the brand's in-house creative team.", sortOrder: 1 } },
    { create: { id: id("rl-scope-assumption-3"), scopeSnapshotId, text: "All motion loops are silent, caption-safe cuts with no on-camera dialogue.", sortOrder: 2 } },
  ];

  const scopeExclusion: NonNullable<ReturnType<ExampleJobSpec>["scopeExclusion"]> = [
    { create: { id: id("rl-scope-exclusion-1"), scopeSnapshotId, text: "No paid media buy or media planning services.", sortOrder: 0 } },
    { create: { id: id("rl-scope-exclusion-2"), scopeSnapshotId, text: "No product retouching beyond standard color and clean-up passes.", sortOrder: 1 } },
  ];

  const scopeRisk: NonNullable<ReturnType<ExampleJobSpec>["scopeRisk"]> = [
    { create: { id: id("rl-scope-risk-permit"), scopeSnapshotId, text: "Cedar Bluff Trailhead road-use permit is still pending approval.", severity: "high", mitigation: "Complete the location scout and confirm the road-use permit before day 1 call time." } },
    { create: { id: id("rl-scope-risk-light"), scopeSnapshotId, text: "Golden-hour light windows are tight on both location days.", severity: "medium" } },
  ];

  const deliverableMatrix: NonNullable<ReturnType<ExampleJobSpec>["deliverableMatrix"]> = [
    { create: { id: id("rl-deliverable-matrix"), scopeSnapshotId, rows: scopeDeliverableRows } },
  ];

  const bidScenario: NonNullable<ReturnType<ExampleJobSpec>["bidScenario"]> = [
    { create: { id: id("rl-bid-scenario-a"), briefId, label: "A", title: "Leaner: single location day", description: "Studio product day plus one condensed Cedar Bluff Trailhead day; drops the second location day and one motion loop.", totalCents: 5_900_000 } },
    { create: { id: id("rl-bid-scenario-b"), briefId, label: "B", title: "Recommended: full two-location catalog", description: "Studio product day plus two Cedar Bluff Trailhead location days, three motion loops, and the full creator package.", estimateId, totalCents: 7_600_000 } },
    { create: { id: id("rl-bid-scenario-c"), briefId, label: "C", title: "Fuller: expanded lifestyle coverage", description: "Adds a third location day at a second trailhead vista and doubles the influencer content package.", totalCents: 9_400_000 } },
  ];

  // ---------------------------------------------------------------------
  // Budget
  // ---------------------------------------------------------------------
  const baseBudgetId = id("rl-base-budget");
  const workingBudgetId = id("rl-working-budget");

  const budget: NonNullable<ReturnType<ExampleJobSpec>["budget"]> = [
    { create: { id: baseBudgetId, projectId, subtotalCents: 6_350_000, totalCents: 7_600_000 } },
  ];

  const budgetLine: NonNullable<ReturnType<ExampleJobSpec>["budgetLine"]> = [
    { create: { id: id("rl-base-budget-line"), budgetId: baseBudgetId, sortIndex: 0, name: "Production crew, talent, and gear", category: "Labor", department: "Production", rateType: "flat", quantity: 1, days: 1, unitRateCents: 6_350_000, estimateCents: 6_350_000, notes: "Condensed handoff line; detailed working budget below." } },
  ];

  const projectBudget: NonNullable<ReturnType<ExampleJobSpec>["projectBudget"]> = [
    {
      create: {
        id: workingBudgetId,
        projectId,
        notes: "Fictional working budget for the Ridgeline Trail Catalog example.",
        contingencyBps: 400,
        insuranceBps: 200,
        productionFeeBps: 1200,
        contractedBaseCents: 7_600_000,
        internalBudgetCents: 6_350_000,
        billingTermsJson: { depositPercent: 50, midflightPercent: 30, finalPercent: 20, netDays: 15 },
        marginTargetBps: 1600,
        acceptedEstimateId: estimateId,
        baselineLockedAt: day(-20),
      },
    },
  ];

  const budgetLineItemA = id("rl-budget-line-a");
  const budgetLineItemB = id("rl-budget-line-b");
  const budgetLineItemC = id("rl-budget-line-c");
  const budgetLineItemF = id("rl-budget-line-f");
  const budgetLineItemG = id("rl-budget-line-g");
  const budgetLineItemH = id("rl-budget-line-h");
  const budgetLineItemI = id("rl-budget-line-i");

  const budgetLineItem: NonNullable<ReturnType<ExampleJobSpec>["budgetLineItem"]> = [
    { create: { id: budgetLineItemA, budgetId: workingBudgetId, category: "A", description: "Pre-production and wrap", unitRateCents: 300_000, quantity: new Prisma.Decimal(1), days: new Prisma.Decimal(1), sortOrder: 0, notes: "Fictional example values." } },
    { create: { id: budgetLineItemB, budgetId: workingBudgetId, category: "B", description: "Crew labor, studio and location days", unitRateCents: 2_300_000, quantity: new Prisma.Decimal(1), days: new Prisma.Decimal(1), actualCents: 950_000, sortOrder: 1, notes: "Fictional example values." } },
    { create: { id: budgetLineItemC, budgetId: workingBudgetId, category: "C", description: "Talent: agency models, creator package, wardrobe", unitRateCents: 1_000_000, quantity: new Prisma.Decimal(1), days: new Prisma.Decimal(1), actualCents: 180_000, sortOrder: 2, notes: "Fictional example values." } },
    { create: { id: budgetLineItemF, budgetId: workingBudgetId, category: "F", description: "Locations: studio rental, ranch access, permits", unitRateCents: 800_000, quantity: new Prisma.Decimal(1), days: new Prisma.Decimal(1), actualCents: 180_000, sortOrder: 3, notes: "Fictional example values." } },
    { create: { id: budgetLineItemG, budgetId: workingBudgetId, category: "G", description: "Camera, lighting, grip, and motion gear", unitRateCents: 1_000_000, quantity: new Prisma.Decimal(1), days: new Prisma.Decimal(1), actualCents: 210_000, sortOrder: 4, notes: "Fictional example values." } },
    { create: { id: budgetLineItemH, budgetId: workingBudgetId, category: "H", description: "Post: retouch, color, edit, captions, lookbook", unitRateCents: 750_000, quantity: new Prisma.Decimal(1), days: new Prisma.Decimal(1), sortOrder: 5, notes: "Fictional example values." } },
    { create: { id: budgetLineItemI, budgetId: workingBudgetId, category: "I", description: "Insurance and contingency", unitRateCents: 200_000, quantity: new Prisma.Decimal(1), days: new Prisma.Decimal(1), sortOrder: 6, notes: "Fictional example values." } },
  ];

  const fundingStatusId = id("rl-funding");

  const fundingStatus: NonNullable<ReturnType<ExampleJobSpec>["fundingStatus"]> = [
    { create: { id: fundingStatusId, projectId, poNumber: "EX-RL-CLIENTPO-001", poCoveragePercent: 100, depositReceived: true, depositAmountCents: 3_800_000, retentionPercent: 0, notes: "50% deposit received. Remaining 50% billed at the studio-day and final-delivery milestones." } },
  ];

  const fundingMilestone: NonNullable<ReturnType<ExampleJobSpec>["fundingMilestone"]> = [
    { create: { id: id("rl-funding-deposit"), fundingStatusId, kind: "deposit", label: "50% deposit", amountCents: 3_800_000, dueDate: day(-14), triggered: true, triggeredAt: day(-14) } },
    { create: { id: id("rl-funding-progress"), fundingStatusId, kind: "mid_flight", label: "Studio-day progress billing, 30%", amountCents: 2_280_000, dueDate: day(-4), triggered: true, triggeredAt: day(-4) } },
    { create: { id: id("rl-funding-final"), fundingStatusId, kind: "delivery", label: "Final delivery, 20%", amountCents: 1_520_000, dueDate: day(35), triggered: false } },
  ];

  // ---------------------------------------------------------------------
  // Change order, overage
  // ---------------------------------------------------------------------
  const changeOrderId = id("rl-change-order");

  const changeOrder: NonNullable<ReturnType<ExampleJobSpec>["changeOrder"]> = [
    { create: { id: changeOrderId, projectId, number: "CO-RL-001", title: "Add 12 additional on-model looks", status: "approved", summary: "Client added 12 additional on-model e-comm looks during the studio day, bringing the e-comm select count from 48 to 60.", clientPriceDeltaCents: 95_000, submittedAt: day(-5), approvedAt: day(-5) } },
  ];

  const scopeChange: NonNullable<ReturnType<ExampleJobSpec>["scopeChange"]> = [
    { create: { id: id("rl-scope-change"), changeOrderId, description: "Add 12 additional on-model looks to the e-comm still count.", delta: { addedLooks: 12, originalSelectCount: 48, newSelectCount: 60 } } },
  ];

  const costExposure: NonNullable<ReturnType<ExampleJobSpec>["costExposure"]> = [
    { create: { id: id("rl-cost-exposure"), changeOrderId, label: "Additional on-model looks: extra wardrobe changes and digital tech time", lowCents: 80_000, highCents: 110_000 } },
  ];

  const overageRequest: NonNullable<ReturnType<ExampleJobSpec>["overageRequest"]> = [
    { create: { id: id("rl-overage-digital-tech"), projectId, currentStep: "producer_review", amountCents: 42_000, label: "Additional digital tech overtime hours", description: "Digital tech worked two extra hours to process the added on-model looks in real time. Fictional example.", budgetLineItemId: budgetLineItemB, changeOrderId } },
  ];

  // ---------------------------------------------------------------------
  // Client invoices
  // ---------------------------------------------------------------------
  const clientInvoiceDepositId = id("rl-client-invoice-deposit");
  const clientInvoiceProgressId = id("rl-client-invoice-progress");

  const clientInvoice: NonNullable<ReturnType<ExampleJobSpec>["clientInvoice"]> = [
    { create: { id: clientInvoiceDepositId, number: "EX-RL-001", projectId, contactId, status: "paid", subtotalCents: 3_800_000, taxCents: 0, totalCents: 3_800_000, issuedAt: day(-21), dueAt: day(-7), paidAt: day(-14), notes: "Fictional 50% production deposit.", memo: "Training example, no payment due." } },
    { create: { id: clientInvoiceProgressId, number: "EX-RL-002", projectId, contactId, status: "sent", subtotalCents: 2_280_000, taxCents: 0, totalCents: 2_280_000, issuedAt: day(-4), dueAt: day(11), notes: "Fictional studio-day progress billing, 30% of contracted total.", memo: "Training example, partially paid." } },
  ];

  const clientInvoiceLineItem: NonNullable<ReturnType<ExampleJobSpec>["clientInvoiceLineItem"]> = [
    { create: { id: id("rl-invoice-line-deposit"), invoiceId: clientInvoiceDepositId, description: "50% production deposit, Ridgeline Trail Catalog", quantity: new Prisma.Decimal(1), unitAmountCents: 3_800_000, amountCents: 3_800_000 } },
    { create: { id: id("rl-invoice-line-progress"), invoiceId: clientInvoiceProgressId, description: "Studio-day progress billing, Ridgeline Trail Catalog", quantity: new Prisma.Decimal(1), unitAmountCents: 2_280_000, amountCents: 2_280_000 } },
  ];

  const clientInvoicePayment: NonNullable<ReturnType<ExampleJobSpec>["clientInvoicePayment"]> = [
    { create: { id: id("rl-invoice-payment-deposit"), invoiceId: clientInvoiceDepositId, kind: "RECEIPT", amountCents: 3_800_000, receivedAt: day(-14), method: "ACH", reference: "EX-RL-ACH-1001", note: "Fictional training receipt.", idempotencyKey: id("rl-invoice-payment-deposit"), payloadHash: id("rl-invoice-payment-deposit") } },
    { create: { id: id("rl-invoice-payment-progress"), invoiceId: clientInvoiceProgressId, kind: "RECEIPT", amountCents: 1_000_000, receivedAt: day(-1), method: "CARD", reference: "EX-RL-CARD-2210", note: "Fictional partial payment.", idempotencyKey: id("rl-invoice-payment-progress"), payloadHash: id("rl-invoice-payment-progress") } },
  ];

  const reimbursableExpense: NonNullable<ReturnType<ExampleJobSpec>["reimbursableExpense"]> = [
    { create: { id: id("rl-reimbursable-steamer"), projectId, description: "Wardrobe steamer rental, studio day", amountCents: 6_500, category: "Wardrobe", vendorName: "Fictional Rental Co (Example)", incurredAt: day(-5), receiptUrl: asset("ridgeline-studio-wrap-notes.md"), budgetLineItemId: budgetLineItemC } },
    { create: { id: id("rl-reimbursable-snacks"), projectId, description: "Trail snacks and hydration, location days", amountCents: 4_200, category: "Craft Services", vendorName: "Fictional Trailhead Market (Example)", incurredAt: day(7), budgetLineItemId: budgetLineItemA } },
  ];

  // ---------------------------------------------------------------------
  // Documents
  // ---------------------------------------------------------------------
  const documentDealMemoId = id("rl-document-deal-memo-photographer");
  const documentTalentReleaseAId = id("rl-document-talent-release-model-a");
  const documentTalentReleaseCreatorId = id("rl-document-talent-release-creator");
  const documentLocationReleaseStudioId = id("rl-document-location-release-studio");
  const documentLocationReleaseTrailheadId = id("rl-document-location-release-trailhead");
  const documentNdaCourierId = id("rl-document-nda-courier");
  const documentCrewInvoicePhotographerId = id("rl-document-crew-invoice-photographer");
  const documentCrewInvoiceDigitalTechId = id("rl-document-crew-invoice-digital-tech");

  const document: NonNullable<ReturnType<ExampleJobSpec>["document"]> = [
    {
      create: {
        id: documentDealMemoId,
        templateId: templateIds["crew-deal-memo"],
        projectId,
        projectCrewId: id("rl-project-crew-photographer"),
        personId: id("rl-person-photographer"),
        status: "COMPLETED",
        formData: { crewName: "Nadia Castellanos (Example)", role: "Photographer / Creative Director", rate: 1800, workDates: "Studio day (see call sheet)", terms: "Day rate plus $450 kit fee. Fictional training terms." },
        recipientName: "Nadia Castellanos (Example)",
        recipientEmail: "photographer@example.invalid",
        completedAt: day(-6),
      },
    },
    {
      create: {
        id: documentTalentReleaseAId,
        templateId: templateIds["talent-release"],
        projectId,
        personId: id("rl-person-model-a"),
        status: "COMPLETED",
        formData: { talentName: "Elena Cho (Example)", productionName: "Ridgeline Trail Catalog (Example)", shootDate: "Studio product day", usageRights: "Catalog and e-commerce, 2 years; paid social, 6 months." },
        recipientName: "Elena Cho (Example)",
        recipientEmail: "model-a@example.invalid",
        completedAt: day(-5),
      },
    },
    {
      create: {
        id: documentTalentReleaseCreatorId,
        templateId: templateIds["talent-release"],
        projectId,
        personId: creatorPersonId,
        status: "SENT",
        formData: { talentName: "Riley Bennett (Example)", productionName: "Ridgeline Trail Catalog (Example)", shootDate: "Location days", usageRights: "Paid social, 6 months; creator retains ownership, brand holds a license." },
        recipientName: "Riley Bennett (Example)",
        recipientEmail: "riley.bennett@example.invalid",
      },
    },
    {
      create: {
        id: documentLocationReleaseStudioId,
        templateId: templateIds["location-release"],
        projectId,
        status: "COMPLETED",
        formData: { ownerName: "Casey Reyes (Example)", locationDescription: "Northside Photo Studio (Example), Fort Worth, TX", shootDates: "Studio product day", conditions: "Load-in one hour before crew call." },
        recipientName: "Casey Reyes (Example)",
        recipientEmail: "casey.reyes@example.invalid",
        completedAt: day(-10),
      },
    },
    {
      create: {
        id: documentLocationReleaseTrailheadId,
        templateId: templateIds["location-release"],
        projectId,
        status: "DRAFT",
        formData: { ownerName: "Ranch access coordinator (Example)", locationDescription: "Cedar Bluff Trailhead (Example), private ranch trail", shootDates: "Two location days, pending scout", conditions: "Vehicle staging on the ranch road only." },
        recipientName: "Ranch access coordinator (Example)",
        recipientEmail: "ranch.access@example.invalid",
      },
    },
    {
      create: {
        id: documentNdaCourierId,
        templateId: templateIds.nda,
        projectId,
        status: "SENT",
        formData: { effectiveDate: "Studio product day", receivingPartyName: "Cedar Courier Wardrobe Services (Example)", scope: "Unreleased spring/summer line samples and studio imagery." },
        recipientName: "Alexis Moreau (Example)",
        recipientEmail: "alexis.moreau@example.invalid",
      },
    },
    {
      create: {
        id: documentCrewInvoicePhotographerId,
        templateId: templateIds["crew-invoice"],
        projectId,
        projectCrewId: id("rl-project-crew-photographer"),
        personId: id("rl-person-photographer"),
        status: "COMPLETED",
        formData: { role: "Photographer / Creative Director", workDates: "Studio day", daysWorked: 1, dayRate: 1800, kitFee: 450, totalPayment: 2250, crewName: "Nadia Castellanos (Example)", invoiceNumber: "EX-RL-CREW-001", paymentMethod: "ACH", paymentDetails: "Fictional training account." },
        recipientName: "Nadia Castellanos (Example)",
        recipientEmail: "photographer@example.invalid",
        completedAt: day(-3),
      },
    },
    {
      create: {
        id: documentCrewInvoiceDigitalTechId,
        templateId: templateIds["crew-invoice"],
        projectId,
        projectCrewId: id("rl-project-crew-digital-tech"),
        personId: id("rl-person-digital-tech"),
        status: "SENT",
        formData: { role: "Digital Tech", workDates: "Studio day", daysWorked: 1, dayRate: 850, kitFee: 150, overtimeHours: 2, overtimeAmount: 420, totalPayment: 1420, crewName: "Owen Petrakis (Example)", invoiceNumber: "EX-RL-CREW-002", paymentMethod: "ACH", paymentDetails: "Fictional training account." },
        recipientName: "Owen Petrakis (Example)",
        recipientEmail: "digital.tech@example.invalid",
      },
    },
  ];

  // ---------------------------------------------------------------------
  // Permits, holds, insurance, calendar event
  // ---------------------------------------------------------------------
  const permitStudioId = id("rl-permit-studio");
  const permitTrailheadId = id("rl-permit-trailhead");

  const permit: NonNullable<ReturnType<ExampleJobSpec>["permit"]> = [
    { create: { id: permitStudioId, projectId, projectLocationId: id("rl-project-location-studio"), locationId: locationStudioId, kind: "FILM", authority: "Northside Photo Studio (Example)", jurisdiction: "Private property", name: "Interior filming authorization", status: "approved", feeCents: 0, submittedAt: day(-12), approvedAt: day(-10), expiresAt: day(20), notes: "Fictional training permit record." } },
    { create: { id: permitTrailheadId, projectId, projectLocationId: id("rl-project-location-trailhead"), locationId: locationTrailheadId, kind: "road_use", authority: "Cedar Bluff Ranch (Example)", jurisdiction: "Private property", name: "Ranch road vehicle staging authorization", status: "pending", feeCents: 0, submittedAt: day(2), notes: "Pending the location scout." } },
  ];

  const permitRequirement: NonNullable<ReturnType<ExampleJobSpec>["permitRequirement"]> = [
    { create: { id: id("rl-permit-req-studio-coi"), permitId: permitStudioId, label: "Certificate of insurance on file", sortOrder: 0, dueAt: day(-11), completed: true, completedAt: day(-11), notes: "Received before load-in." } },
    { create: { id: id("rl-permit-req-studio-release"), permitId: permitStudioId, label: "Signed studio location release", sortOrder: 1, dueAt: day(-10), completed: true, completedAt: day(-10), notes: "Signed ahead of the studio day." } },
    { create: { id: id("rl-permit-req-trailhead-scout"), permitId: permitTrailheadId, label: "Location scout completed", sortOrder: 0, dueAt: day(4), completed: false, notes: "Scheduled for the location scout." } },
    { create: { id: id("rl-permit-req-trailhead-staging"), permitId: permitTrailheadId, label: "Ranch road vehicle staging plan approved", sortOrder: 1, dueAt: day(6), completed: false, notes: "Pending ranch coordinator sign-off." } },
    { create: { id: id("rl-permit-req-trailhead-release"), permitId: permitTrailheadId, label: "Signed trailhead location release", sortOrder: 2, dueAt: day(8), completed: false, notes: "Release still in draft with the ranch access coordinator." } },
  ];

  const hold: NonNullable<ReturnType<ExampleJobSpec>["hold"]> = [
    { create: { id: id("rl-hold-studio"), projectId, locationId: locationStudioId, resourceType: "LOCATION", resourceId: locationStudioId, status: "confirmed", startDate: day(-5), endDate: day(-5), expiresAt: day(-12), reason: "Fictional confirmed studio-day hold, already used." } },
    { create: { id: id("rl-hold-trailhead"), projectId, locationId: locationTrailheadId, resourceType: "LOCATION", resourceId: locationTrailheadId, status: "pending", startDate: day(8), endDate: day(16), expiresAt: day(3), reason: "Fictional pending ranch trail access hold, awaiting scout confirmation." } },
  ];

  const insuranceRequestId = id("rl-insurance-request-studio");

  const insuranceRequest: NonNullable<ReturnType<ExampleJobSpec>["insuranceRequest"]> = [
    { create: { id: insuranceRequestId, projectId, triggerKind: "vendor_studio_coi", description: "Certificate of insurance required by Northside Photo Studio before load-in.", requestedAt: day(-8), requestedByUserId: userId } },
  ];

  const cOIRecord: NonNullable<ReturnType<ExampleJobSpec>["cOIRecord"]> = [
    { create: { id: id("rl-coi-studio"), projectId, insuranceRequestId, holderName: "Northside Photo Studio (Example)", status: "certificate_received", namedInsureds: ["Example Production Company"], requestedAt: day(-8), issuedAt: day(-6), certificateReceivedAt: day(-6), expiresAt: day(-6 + 365), notes: "Fictional certificate record for training only." } },
  ];

  const calendarEvent: NonNullable<ReturnType<ExampleJobSpec>["calendarEvent"]> = [
    { create: { id: id("rl-calendar-event-studio"), projectId, title: "Ridgeline: Studio Product Day", description: "Fictional guided-example shoot day.", location: "Northside Photo Studio (Example)", startAt: day(-5), endAt: at(-5, "18:00"), color: "#7FA36B" } },
  ];

  // ---------------------------------------------------------------------
  // Vendor quotes, commitments, POs, invoices
  // ---------------------------------------------------------------------
  const vendorQuoteId = id("rl-vendor-quote-grip");

  const vendorQuote: NonNullable<ReturnType<ExampleJobSpec>["vendorQuote"]> = [
    { create: { id: vendorQuoteId, vendorId: vendorGripId, projectId, briefId, quoteNumber: "EX-RL-VQ-001", status: "converted", subtotalCents: 210_000, taxCents: 0, totalCents: 210_000, expiresAt: day(-6), notes: "Fictional grip and lighting quote for the studio day." } },
  ];

  const vendorQuoteLineItem: NonNullable<ReturnType<ExampleJobSpec>["vendorQuoteLineItem"]> = [
    { create: { id: id("rl-vendor-quote-line-grip"), quoteId: vendorQuoteId, description: "LED lighting + grip package, one day", quantity: new Prisma.Decimal(1), unitRateCents: 210_000, lineTotalCents: 210_000, sortOrder: 0 } },
  ];

  const vendorCommitmentStudioId = id("rl-vendor-commitment-studio");
  const vendorCommitmentGripId = id("rl-vendor-commitment-grip");
  const vendorCommitmentCourierId = id("rl-vendor-commitment-courier");

  const vendorCommitment: NonNullable<ReturnType<ExampleJobSpec>["vendorCommitment"]> = [
    { create: { id: vendorCommitmentStudioId, vendorId: vendorStudioId, projectId, status: "fulfilled", description: "Studio day rental, Northside Photo Studio", startDate: day(-5), endDate: day(-5), rateCents: 180_000 } },
    { create: { id: vendorCommitmentGripId, vendorId: vendorGripId, projectId, status: "fulfilled", description: "Grip and lighting package rental, studio day", startDate: day(-5), endDate: day(-5), rateCents: 210_000, vendorQuoteId } },
    { create: { id: vendorCommitmentCourierId, vendorId: vendorCourierId, projectId, status: "booked", description: "Wardrobe sample courier, location days", startDate: day(7), endDate: day(16), rateCents: 45_000 } },
  ];

  const purchaseOrderStudioId = id("rl-po-studio");
  const purchaseOrderGripId = id("rl-po-grip");
  const purchaseOrderCourierId = id("rl-po-courier");

  const purchaseOrder: NonNullable<ReturnType<ExampleJobSpec>["purchaseOrder"]> = [
    { create: { id: purchaseOrderStudioId, commitmentId: vendorCommitmentStudioId, projectId, number: "EX-RL-PO-001", status: "paid", amountCents: 180_000, issuedAt: day(-11), issuedByUserId: userId } },
    { create: { id: purchaseOrderGripId, commitmentId: vendorCommitmentGripId, projectId, number: "EX-RL-PO-002", status: "paid", amountCents: 210_000, issuedAt: day(-11), issuedByUserId: userId } },
    { create: { id: purchaseOrderCourierId, commitmentId: vendorCommitmentCourierId, projectId, number: "EX-RL-PO-003", status: "issued", amountCents: 45_000, issuedAt: day(-2), issuedByUserId: userId } },
  ];

  const vendorInvoiceStudioId = id("rl-vendor-invoice-studio");
  const vendorInvoiceGripId = id("rl-vendor-invoice-grip");
  const vendorInvoiceCourierId = id("rl-vendor-invoice-courier");

  const vendorInvoice: NonNullable<ReturnType<ExampleJobSpec>["vendorInvoice"]> = [
    { create: { id: vendorInvoiceStudioId, purchaseOrderId: purchaseOrderStudioId, vendorId: vendorStudioId, invoiceNumber: "NPS-2201", invoiceDate: day(-5), dueDate: day(9), amountCents: 180_000, budgetLineItemId: budgetLineItemF } },
    { create: { id: vendorInvoiceGripId, purchaseOrderId: purchaseOrderGripId, vendorId: vendorGripId, invoiceNumber: "MGL-5581", invoiceDate: day(-5), dueDate: day(9), amountCents: 210_000, budgetLineItemId: budgetLineItemG } },
    { create: { id: vendorInvoiceCourierId, purchaseOrderId: purchaseOrderCourierId, vendorId: vendorCourierId, invoiceNumber: "CCW-118", invoiceDate: day(-2), dueDate: day(20), amountCents: 45_000, budgetLineItemId: budgetLineItemC } },
  ];

  const vendorPaymentStatus: NonNullable<ReturnType<ExampleJobSpec>["vendorPaymentStatus"]> = [
    { create: { id: id("rl-vendor-payment-studio"), vendorInvoiceId: vendorInvoiceStudioId, state: "paid", paidAt: day(-3), method: "ACH", reference: "EX-RL-ACH-STUDIO-001" } },
    { create: { id: id("rl-vendor-payment-grip"), vendorInvoiceId: vendorInvoiceGripId, state: "paid", paidAt: day(-3), method: "ACH", reference: "EX-RL-ACH-GRIP-002" } },
    { create: { id: id("rl-vendor-payment-courier"), vendorInvoiceId: vendorInvoiceCourierId, state: "scheduled", scheduledAt: day(18) } },
  ];

  const crewInvoicePhotographerId = id("rl-crew-invoice-photographer");
  const crewInvoiceDigitalTechId = id("rl-crew-invoice-digital-tech");

  const crewInvoice: NonNullable<ReturnType<ExampleJobSpec>["crewInvoice"]> = [
    { create: { id: crewInvoicePhotographerId, documentId: documentCrewInvoicePhotographerId, crewMemberId: id("rl-crew-photographer"), paymentMethod: "ACH", status: "PAID", paidAt: day(-3) } },
    { create: { id: crewInvoiceDigitalTechId, documentId: documentCrewInvoiceDigitalTechId, crewMemberId: id("rl-crew-digital-tech"), paymentMethod: "ACH", status: "SENT" } },
  ];

  // ---------------------------------------------------------------------
  // Shoot day: DPR, hot costs, set issues, weather
  // ---------------------------------------------------------------------
  const dprId = id("rl-dpr-studio");

  const dailyProductionReport: NonNullable<ReturnType<ExampleJobSpec>["dailyProductionReport"]> = [
    {
      create: {
        id: dprId,
        projectId,
        callSheetId: callSheetStudioId,
        shootDate: day(-5),
        status: "wrapped",
        startedAt: at(-5, "07:02"),
        wrappedAt: at(-5, "18:20"),
        pressurePoints: ["Added on-model looks mid-day", "Product table relight avoided"],
        morningNotes: "Crew call on time. Product table lit and locked before flat-lay pass.",
        lunchCheckNotes: "Flat-lay and on-model passes complete. Client added 12 looks after lunch.",
        wrapNotes: "All three setup families completed. Digital tech ran two hours over to process the added looks.",
        setupsPlanned: 3,
        setupsCompleted: 3,
      },
    },
  ];

  const dPRSetup: NonNullable<ReturnType<ExampleJobSpec>["dPRSetup"]> = [
    { create: { id: id("rl-dpr-setup-flatlay"), dprId, label: "Flat-lay pass", plannedAt: at(-5, "08:00"), actualStartAt: at(-5, "08:00"), actualEndAt: at(-5, "09:30"), completed: true, shotIds: [shotStudioFlatlayId] } },
    { create: { id: id("rl-dpr-setup-onmodel"), dprId, label: "On-model e-comm pass", plannedAt: at(-5, "09:45"), actualStartAt: at(-5, "09:45"), actualEndAt: at(-5, "13:20"), completed: true, shotIds: [shotStudioOnModelId], notes: "Extended 20 minutes for the added on-model looks." } },
    { create: { id: id("rl-dpr-setup-macro"), dprId, label: "Detail macro pass", plannedAt: at(-5, "14:00"), actualStartAt: at(-5, "14:00"), actualEndAt: at(-5, "16:30"), completed: true, shotIds: [shotStudioMacroId] } },
  ];

  const hotCostEntryId = id("rl-hot-cost-overtime");

  const hotCostEntry: NonNullable<ReturnType<ExampleJobSpec>["hotCostEntry"]> = [
    { create: { id: hotCostEntryId, dprId, projectId, category: "overtime", department: "Digital Imaging", label: "Digital tech overtime, 2 hours", amountCents: 42_000, approved: true, approvedByUserId: userId, approvedAt: at(-5, "16:00"), occurredAt: at(-5, "13:30"), notes: "Approved to process the 12 added on-model looks in real time. Fictional example." } },
  ];

  const setIssue: NonNullable<ReturnType<ExampleJobSpec>["setIssue"]> = [
    { create: { id: id("rl-set-issue-looks"), dprId, projectId, severity: "warning", title: "Extra on-model looks added mid-day", description: "Client added 12 additional on-model looks after lunch, outside the original shot count. Change order opened same day.", occurredAt: at(-5, "13:00"), resolvedAt: at(-5, "13:15"), resolvedByUserId: userId } },
  ];

  const weatherEvent: NonNullable<ReturnType<ExampleJobSpec>["weatherEvent"]> = [
    { create: { id: id("rl-weather-event-studio"), dprId, projectId, occurredAt: at(-5, "10:00"), condition: "Overcast, mild", impact: "No impact; used as a backup natural-light reference through the studio skylights.", callChanged: false, notes: "No schedule change." } },
  ];

  const hotCostSnapshot: NonNullable<ReturnType<ExampleJobSpec>["hotCostSnapshot"]> = [
    {
      create: {
        id: id("rl-hot-cost-snapshot"),
        projectId,
        capturedAt: day(-3),
        capturedByUserId: userId,
        estimateTotalCents: 7_600_000,
        committedTotalCents: 6_900_000,
        actualTotalCents: 1_340_000,
        forecastTotalCents: 7_450_000,
        varianceTotalCents: -150_000,
        byDepartment: { Crew: 2_300_000, Talent: 1_000_000, Locations: 800_000, Equipment: 1_000_000, Post: 750_000, Insurance: 200_000, PrePro: 300_000 },
        notes: "Fictional snapshot captured after the studio day wrapped.",
      },
    },
  ];

  // ---------------------------------------------------------------------
  // Ledgers
  // ---------------------------------------------------------------------
  const projectCrewMotionDpId = id("rl-project-crew-motion-dp");

  const commitmentLedgerEntry: NonNullable<ReturnType<ExampleJobSpec>["commitmentLedgerEntry"]> = [
    { create: { id: id("rl-ledger-commit-studio"), projectId, sourceType: "vendor_commitment", sourceId: vendorCommitmentStudioId, vendorCommitmentId: vendorCommitmentStudioId, lifecycleStage: "paid", department: "Locations", label: "Northside Photo Studio, studio day rental", amountCents: 180_000, occurredAt: day(-5), paidAt: day(-3) } },
    { create: { id: id("rl-ledger-commit-grip"), projectId, sourceType: "vendor_commitment", sourceId: vendorCommitmentGripId, vendorCommitmentId: vendorCommitmentGripId, lifecycleStage: "paid", department: "Equipment", label: "Metroplex Grip & Lighting, studio day package", amountCents: 210_000, occurredAt: day(-5), paidAt: day(-3) } },
    { create: { id: id("rl-ledger-commit-courier"), projectId, sourceType: "vendor_commitment", sourceId: vendorCommitmentCourierId, vendorCommitmentId: vendorCommitmentCourierId, lifecycleStage: "committed", department: "Wardrobe", label: "Cedar Courier Wardrobe Services, location days", amountCents: 45_000, occurredAt: day(-2), dueDate: day(20) } },
    { create: { id: id("rl-ledger-invoice-studio"), projectId, sourceType: "purchase_order", sourceId: purchaseOrderStudioId, purchaseOrderId: purchaseOrderStudioId, lifecycleStage: "paid", department: "Locations", label: "PO EX-RL-PO-001, studio rental", amountCents: 180_000, occurredAt: day(-5), paidAt: day(-3) } },
    { create: { id: id("rl-ledger-invoice-grip"), projectId, sourceType: "vendor_invoice", sourceId: vendorInvoiceStudioId, vendorInvoiceId: vendorInvoiceStudioId, lifecycleStage: "paid", department: "Locations", label: "NPS-2201, paid", amountCents: 180_000, occurredAt: day(-5), paidAt: day(-3) } },
    { create: { id: id("rl-ledger-hotcost"), projectId, sourceType: "hot_cost", sourceId: hotCostEntryId, hotCostEntryId, lifecycleStage: "committed", department: "Digital Imaging", label: "Digital tech overtime, approved", amountCents: 42_000, occurredAt: at(-5, "13:30"), dueDate: day(9) } },
    { create: { id: id("rl-ledger-crewinvoice"), projectId, sourceType: "crew_invoice", sourceId: crewInvoicePhotographerId, crewInvoiceId: crewInvoicePhotographerId, lifecycleStage: "paid", department: "Crew", label: "Nadia Castellanos crew invoice, paid", amountCents: 225_000, occurredAt: day(-5), paidAt: day(-3) } },
    { create: { id: id("rl-ledger-projectcrew"), projectId, sourceType: "project_crew", sourceId: projectCrewMotionDpId, projectCrewId: projectCrewMotionDpId, lifecycleStage: "committed", department: "Crew", label: "Trevor Lindqvist, motion DP booked through location days", amountCents: 220_000, occurredAt: day(-30), dueDate: day(20) } },
  ];

  const revenueLedgerEntry: NonNullable<ReturnType<ExampleJobSpec>["revenueLedgerEntry"]> = [
    { create: { id: id("rl-revenue-deposit"), projectId, sourceType: "client_invoice", sourceId: clientInvoiceDepositId, clientInvoiceId: clientInvoiceDepositId, lifecycleStage: "paid", label: "Deposit invoice EX-RL-001, paid", amountCents: 3_800_000, occurredAt: day(-14), paidAt: day(-14) } },
    { create: { id: id("rl-revenue-progress"), projectId, sourceType: "client_invoice", sourceId: clientInvoiceProgressId, clientInvoiceId: clientInvoiceProgressId, lifecycleStage: "invoiced", label: "Progress invoice EX-RL-002, partially paid", amountCents: 2_280_000, occurredAt: day(-4) } },
    { create: { id: id("rl-revenue-final"), projectId, sourceType: "funding_milestone", sourceId: id("rl-funding-final"), fundingMilestoneId: id("rl-funding-final"), lifecycleStage: "expected", label: "Final delivery milestone", amountCents: 1_520_000, occurredAt: day(35), expectedAt: day(35) } },
  ];

  const actualizationEntry: NonNullable<ReturnType<ExampleJobSpec>["actualizationEntry"]> = [
    { create: { id: id("rl-actualization-studio"), projectId, budgetLineItemId: budgetLineItemF, vendorInvoiceId: vendorInvoiceStudioId, department: "Locations", label: "Northside Photo Studio actual", estimateCents: 180_000, actualCents: 180_000, varianceCents: 0, status: "reconciled", reconciledAt: day(-3), reconciledByUserId: userId } },
    { create: { id: id("rl-actualization-grip"), projectId, budgetLineItemId: budgetLineItemG, vendorInvoiceId: vendorInvoiceGripId, department: "Equipment", label: "Metroplex Grip & Lighting actual", estimateCents: 200_000, actualCents: 210_000, varianceCents: 10_000, status: "open" } },
    { create: { id: id("rl-actualization-courier"), projectId, budgetLineItemId: budgetLineItemC, vendorInvoiceId: vendorInvoiceCourierId, department: "Wardrobe", label: "Cedar Courier Wardrobe Services actual", estimateCents: 45_000, actualCents: 45_000, varianceCents: 0, status: "open" } },
  ];

  // ---------------------------------------------------------------------
  // Command center
  // ---------------------------------------------------------------------
  const auditRunId = id("rl-audit-run");

  const projectAuditRun: NonNullable<ReturnType<ExampleJobSpec>["projectAuditRun"]> = [
    { create: { id: auditRunId, projectId, generatedBy: "example-seed", status: "open", summary: "Studio day complete; ranch trail access and one overage remain open before the location days.", readinessScore: 78, riskLevel: "caution", sourceRecords: ["project", "safety", "budget", "permits"], counts: { risks: 1, blockers: 1, decisions: 1 } } },
  ];

  const projectRisk: NonNullable<ReturnType<ExampleJobSpec>["projectRisk"]> = [
    { create: { id: id("rl-command-risk"), projectId, auditRunId, findingKey: "trailhead-access-pending", title: "Ranch trail access not yet confirmed", category: "location", severity: "high", probability: "possible", impact: "Could delay or relocate both location days if the scout finds an access problem.", reason: "The location scout has not yet occurred and the road-use permit is still pending.", evidence: ["Permit: Ranch road vehicle staging authorization, pending", "Location: Cedar Bluff Trailhead, SCOUTING"], recommendedAction: "Complete the location scout and confirm the road-use permit before day 1.", ownerLabel: "Dana Whitfield (Example)", dueDate: day(4) } },
  ];

  const projectBlocker: NonNullable<ReturnType<ExampleJobSpec>["projectBlocker"]> = [
    { create: { id: id("rl-command-blocker"), projectId, auditRunId, findingKey: "road-use-permit-pending", title: "Road-use permit blocks vehicle staging", severity: "high", reason: "Vehicle staging on the ranch road cannot proceed without the approved road-use permit.", ownerLabel: "Dana Whitfield (Example)", dueDate: day(6), affectedPhase: "shoot", requiredBefore: "shoot", sourceRecord: { type: "permit", id: id("rl-permit-trailhead") } } },
  ];

  const projectDecision: NonNullable<ReturnType<ExampleJobSpec>["projectDecision"]> = [
    { create: { id: id("rl-command-decision"), projectId, auditRunId, findingKey: "trail-order-vs-river-light", title: "Shoot trail running before or after camp coverage", reason: "Golden-hour light favors running at sunrise, but the creator's Story capture needs the camp setup already built.", options: ["Shoot running first", "Build camp first", "Split crew for both at once"], recommendedOption: "Shoot running first", financialImpact: "No increase if camp build starts during the midday break.", scheduleImpact: "Running block holds the 07:30 golden-hour window.", safetyImpact: "No river-overlook work begins until the midday heat break ends.", requiredByDate: day(7), ownerLabel: "Dana Whitfield (Example)", sourceRecords: ["schedule", "shotlist", "safety"] } },
  ];

  // ---------------------------------------------------------------------
  // Portal
  // ---------------------------------------------------------------------
  const clientPortalConfig: NonNullable<ReturnType<ExampleJobSpec>["clientPortalConfig"]> = [
    {
      create: {
        id: id("rl-portal-config"),
        projectId,
        stage: "client_review",
        description: "Studio selects are in first-round review. Location days are ahead pending the trail scout.",
        milestones: [
          { label: "Estimate approved", status: "complete" },
          { label: "Studio product day", status: "complete" },
          { label: "Studio selects review", status: "current" },
          { label: "Location days", status: "upcoming" },
          { label: "Final delivery", status: "upcoming" },
        ],
      },
    },
  ];

  const portalTask: NonNullable<ReturnType<ExampleJobSpec>["portalTask"]> = [
    { create: { id: id("rl-portal-task"), projectId, title: "Review studio selects contact sheet", description: "Consolidate all notes into one response on v1.", status: "todo", createdBy: "producer", createdByName: "Dana Whitfield (Example)", assignedTo: "client", priority: "high", dueDate: day(3) } },
    { create: { id: id("rl-portal-task-producer"), projectId, title: "Confirm the Cedar Bluff road-use permit before day 1", description: "Whitney asked for written confirmation the road-use permit will clear before the location days begin.", status: "todo", createdBy: "client", createdByName: "Whitney Sargent (Example)", assignedTo: "producer", priority: "high", dueDate: day(5) } },
  ];

  const portalAsset: NonNullable<ReturnType<ExampleJobSpec>["portalAsset"]> = [
    { create: { id: id("rl-portal-asset"), projectId, stage: "client_review", fileName: "contact-sheet-studio-selects.jpg", fileSize: 206659, fileType: "image/jpeg", blobUrl: asset("contact-sheet-studio-selects.jpg"), uploadedBy: "producer", uploadedByName: "Production Engine" } },
  ];

  const clientAccessCode: NonNullable<ReturnType<ExampleJobSpec>["clientAccessCode"]> = [
    { create: { id: id("rl-access-code"), code: ctx.accessCode(), projectId, label: "Client review access", expiresAt: day(60), maxUses: 25, useCount: 6 } },
  ];

  const clientUserWhitneyId = id("rl-clientuser-whitney");

  const clientUser: NonNullable<ReturnType<ExampleJobSpec>["clientUser"]> = [
    { create: { id: clientUserWhitneyId, email: "whitney.sargent@ridgeline-outdoor.example", name: "Whitney Sargent (Example)", company: "Ridgeline Outdoor (Example)", role: "primary", passwordHash: null, lastLoginAt: day(-1) } },
  ];

  const clientProjectAccess: NonNullable<ReturnType<ExampleJobSpec>["clientProjectAccess"]> = [
    { create: { id: id("rl-client-access-whitney"), clientUserId: clientUserWhitneyId, projectId, role: "viewer" } },
  ];

  // ---------------------------------------------------------------------
  // Wrap-side records (studio day)
  // ---------------------------------------------------------------------
  const vendorCloseout: NonNullable<ReturnType<ExampleJobSpec>["vendorCloseout"]> = [
    { create: { id: id("rl-vendor-closeout-studio"), vendorCommitmentId: vendorCommitmentStudioId, state: "closed", finalInvoiceCents: 180_000, expectedVsActualCents: 0, closedByUserId: userId, closedAt: day(-2), notes: "Fictional closeout, studio day rental." } },
  ];

  const payrollCloseout: NonNullable<ReturnType<ExampleJobSpec>["payrollCloseout"]> = [
    { create: { id: id("rl-payroll-closeout"), projectId, state: "timecards_final", payrollVendorName: "In-house payroll (Example)", totalPaidCents: 950_000, timecardsFinalizedAt: day(-3), payrollIssuedAt: day(-2), notes: "Studio day payroll processed; location-day crew payroll remains open." } },
  ];

  const collectionNoteId = id("rl-collection-note");
  const archiveRecordId = id("rl-archive-studio");

  const wrapPacketContent = {
    project: { id: projectId, title: "Ridgeline Trail Catalog (Example)", phase: "shoot" },
    finalActualStatus: null,
    approvedExtras: [
      { id: changeOrderId, title: "Add 12 additional on-model looks", number: "CO-RL-001", status: "approved", approvedAt: day(-5).toISOString() },
    ],
    vendorInvoiceStatus: { total: 3, byState: { pending: 1, scheduled: 0, paid: 2, disputed: 0, voided: 0, unpaid: 0 } },
    payrollCloseStatus: "timecards_final",
    missingDocumentation: ["Missing wardrobe steamer rental receipt"],
    collectionNotes: [
      { id: collectionNoteId, stage: "current", amountOutstandingCents: 1_280_000, note: "Progress invoice balance outstanding. Fictional training record.", followUpAt: day(11).toISOString() },
    ],
    unresolvedRights: [],
    deliveryLog: [
      { deliverable: "Studio e-comm selects (round 1)", deliveredAt: rollingDate(-2).toISOString(), destination: "Client portal" },
    ],
    archiveLocations: [
      { id: archiveRecordId, kind: "drive", label: "Ridgeline Studio Day Archive (Example)", path: "EXAMPLE_DRIVE/Ridgeline/StudioDay", preserveSet: ["schedule", "dprs", "masters"], verifiedAt: day(-2).toISOString() },
    ],
    billingRecommendation: { ready: false, blockingCount: 1, warningCount: 1 },
    compiledAt: day(-2).toISOString(),
  };

  const wrapPacket: NonNullable<ReturnType<ExampleJobSpec>["wrapPacket"]> = [
    { create: { id: id("rl-wrap-packet"), projectId, version: 1, contentJson: wrapPacketContent, compiledByUserId: userId, notes: "Fictional partial closeout packet for the completed studio day." } },
  ];

  const openIssue: NonNullable<ReturnType<ExampleJobSpec>["openIssue"]> = [
    { create: { id: id("rl-wrap-issue"), projectId, title: "Missing wardrobe steamer rental receipt", description: "Fictional $65.00 wardrobe steamer receipt still needs to be attached before final actualization.", severity: "low", status: "open", ownerUserId: userId } },
  ];

  const collectionNote: NonNullable<ReturnType<ExampleJobSpec>["collectionNote"]> = [
    { create: { id: collectionNoteId, projectId, stage: "current", amountOutstandingCents: 1_280_000, invoiceSentAt: day(-4), followUpAt: day(11), note: "Progress invoice balance outstanding, due after the studio-day milestone. Fictional training record.", ownerUserId: userId } },
  ];

  const learningCapture: NonNullable<ReturnType<ExampleJobSpec>["learningCapture"]> = [
    { create: { id: id("rl-learning"), projectId, whatWorked: "Keeping the product table lit and locked between setups meant the on-model and macro passes never needed a relight.", whatFailed: "The added on-model looks were not budgeted for extra digital tech time.", hiddenMultiplier: "Each added look needed its own wardrobe change and a fresh tether check.", pricingAssumptionWrong: "Digital tech overtime was underweighted by roughly two hours for a 12-look add.", whatChangesNextTime: "Budget a contingency block for client-added looks on any e-comm day with a live change order.", capturedByUserId: userId } },
  ];

  const archiveRecord: NonNullable<ReturnType<ExampleJobSpec>["archiveRecord"]> = [
    { create: { id: archiveRecordId, projectId, kind: "drive", label: "Ridgeline Studio Day Archive (Example)", path: "EXAMPLE_DRIVE/Ridgeline/StudioDay", preserveSet: ["schedule", "dprs", "masters"], verifiedAt: day(-2), verifiedByUserId: userId, notes: "Fictional path. Location-day captures will be added to this archive after wrap." } },
  ];

  return {
    person,
    personFollowUp: [
      {
        create: {
          id: id("rl-followup-selects"),
          personId: clientPersonId,
          title: "Email Whitney the studio-day selects for approval (Example)",
          type: "email",
          dueAt: day(0),
          createdBy: ctx.userId,
        },
      },
      {
        create: {
          id: id("rl-followup-pickups"),
          personId: id("rl-person-vendor-studio"),
          title: "Ask the studio manager to hold a half day for pickups (Example)",
          type: "call",
          dueAt: day(-1),
          snoozeUntil: day(2),
          createdBy: ctx.userId,
        },
      },
    ],
    crewMember,
    castMember,
    contact,
    vendor,
    vendorContact,
    project,
    projectMember,
    projectCrew,
    projectCast,
    influencerDeliverable,
    location,
    locationPhoto,
    locationAgreement,
    projectLocation,
    projectEquipment,
    booking,
    scheduleDay,
    scheduleCrewAssignment,
    scheduleEquipmentAssignment,
    callSheet,
    crewCall,
    callSheetKeyContact,
    callSheetCastCall,
    callSheetMeal,
    callSheetVehicle,
    callSheetNote,
    callSheetEmergencyContact,
    talentCallSheet,
    talentCall,
    shotList,
    shot,
    shotCastAssignment,
    shootDaySchedule,
    scheduleBlock,
    taskBoard,
    task,
    taskChecklistItem,
    safetyPlan,
    safetyRisk,
    safetyEquipment,
    safetyCertification,
    safetyFile,
    brief,
    treatment,
    treatmentSlide,
    script,
    referenceItem,
    cinematographyPlan,
    cinematographyPlanVersion,
    cinematographyPlanAction,
    cinematographyGearSuggestion,
    travelBooking,
    lodgingBooking,
    mediaDrive,
    deliverable,
    deliverableVersion,
    reviewNote,
    versionVariant,
    qCPass,
    trafficPackage,
    deliveryReceipt,
    rightsWindow,
    // The 60, 30 and 7 day alerts the app writes with every window.
    expirationEvent: rightsWindowLookaheads(ctx, [
      "rl-rights-ecomm-catalog",
      "rl-rights-motion-paidsocial",
      "rl-rights-coop-preview",
      "rl-rights-lifestyle-paidsocial",
      "rl-rights-lookbook-retail",
    ]),
    projectFile,
    estimate,
    estimateLineItem,
    scopeSnapshot,
    scopeAssumption,
    scopeExclusion,
    scopeRisk,
    deliverableMatrix,
    bidScenario,
    budget,
    budgetLine,
    projectBudget,
    budgetLineItem,
    fundingStatus,
    fundingMilestone,
    changeOrder,
    scopeChange,
    costExposure,
    overageRequest,
    clientInvoice,
    clientInvoiceLineItem,
    clientInvoicePayment,
    reimbursableExpense,
    document,
    permit,
    permitRequirement,
    hold,
    insuranceRequest,
    cOIRecord,
    calendarEvent,
    vendorQuote,
    vendorQuoteLineItem,
    vendorCommitment,
    purchaseOrder,
    vendorInvoice,
    vendorPaymentStatus,
    crewInvoice,
    dailyProductionReport,
    dPRSetup,
    hotCostEntry,
    setIssue,
    weatherEvent,
    hotCostSnapshot,
    commitmentLedgerEntry,
    revenueLedgerEntry,
    actualizationEntry,
    projectAuditRun,
    projectRisk,
    projectBlocker,
    projectDecision,
    clientPortalConfig,
    portalTask,
    portalAsset,
    clientAccessCode,
    clientUser,
    clientProjectAccess,
    vendorCloseout,
    payrollCloseout,
    wrapPacket,
    openIssue,
    collectionNote,
    learningCapture,
    archiveRecord,
  };
};
