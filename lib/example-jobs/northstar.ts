/**
 * Northstar extras: everything the guided-example walkthrough
 * (lib/example-project-seed.ts) leaves empty, keyed "ns-".
 *
 * The core seeder writes the Northstar Launch Film project itself, its first
 * shoot day, and one instance of most models. This file adds a second shoot
 * day, the models core never touches at all (vendors, estimate, versioning,
 * ledgers, portal, wrap financials), and fills every reference board and
 * treatment layout core leaves incomplete. See lib/example-jobs/types.ts for
 * the rules a spec keeps, and the packet at scratchpad/packet-jobs.md for the
 * full brief this file answers.
 */
import { Prisma } from "@prisma/client";

import { rightsWindowLookaheads } from "./rights-lookaheads";
import type { ExampleJobSpec } from "./types";

const d = (value: string) => new Date(value);

export const northstarJobExtras: ExampleJobSpec = (ctx) => {
  const projectId = ctx.id("project-walkthrough");
  const clientId = ctx.clientIds.northstar;
  const contactId = ctx.id("contact-client");

  // Core crew, referenced but never written here.
  const coreCrew = [
    { key: "dp", crewMemberId: ctx.id("crew-dp"), personId: ctx.id("person-dp"), projectCrewId: ctx.id(`project-crew-${ctx.id("crew-dp")}`), name: "Avery Brooks", role: "Director of Photography", email: "avery.brooks@example.invalid", day: 2200, kit: 850 },
    { key: "gaffer", crewMemberId: ctx.id("crew-gaffer"), personId: ctx.id("person-gaffer"), projectCrewId: ctx.id(`project-crew-${ctx.id("crew-gaffer")}`), name: "Jordan Lee", role: "Gaffer", email: "jordan.lee@example.invalid", day: 950, kit: 350 },
    { key: "sound", crewMemberId: ctx.id("crew-sound"), personId: ctx.id("person-sound"), projectCrewId: ctx.id(`project-crew-${ctx.id("crew-sound")}`), name: "Riley Morgan", role: "Production Sound Mixer", email: "riley.morgan@example.invalid", day: 1100, kit: 650 },
  ] as const;

  // New day-2 crew, written by this file.
  const newCrewSeeds = [
    { key: "1st-ac", name: "Devon Cruz", email: "devon.cruz@example.invalid", role: "1st Assistant Camera", day: 65_000, kit: 15_000 },
    { key: "key-grip", name: "Marcus Webb", email: "marcus.webb@example.invalid", role: "Key Grip", day: 75_000, kit: 40_000 },
    { key: "hmu", name: "Priya Nair", email: "priya.nair@example.invalid", role: "Hair & Makeup Artist", day: 60_000, kit: 20_000 },
  ] as const;

  const day2 = d("2026-08-19T12:00:00.000Z");
  const scheduleDay1Id = ctx.id("schedule-day-1");
  const scheduleDay2Id = ctx.id("ns-schedule-day-2");
  const callSheetDay1Id = ctx.id("call-sheet-day-1");
  const callSheetDay2Id = ctx.id("ns-call-sheet-day2");
  const locationId = ctx.id("location-workshop");
  const castHostId = ctx.id("cast-host");
  const changeOrderId = ctx.id("change-order");
  const safetyPlanId = ctx.id("safety-plan");
  const treatmentId = ctx.id("treatment");
  const scopeSnapshotId = ctx.id("ns-scope-snapshot");
  const scopeSnapshotCreatedAt = d("2026-07-08T16:00:00.000Z");

  return {
    personFollowUp: [
      {
        create: {
          id: ctx.id("ns-followup-delivery"),
          personId: ctx.id("person-client"),
          title: "Send Maya the final delivery links and the wrap report (Example)",
          type: "send",
          dueAt: ctx.day(2),
          createdBy: ctx.userId,
        },
      },
      {
        create: {
          id: ctx.id("ns-followup-holiday"),
          personId: ctx.id("person-client"),
          title: "Call Maya about the holiday spot she mentioned at wrap (Example)",
          type: "call",
          dueAt: ctx.day(-3),
          completedAt: ctx.day(-3),
          createdBy: ctx.userId,
        },
      },
    ],
    person: [
      ...newCrewSeeds.map((seed) => ({
        create: {
          id: ctx.id(`ns-person-${seed.key}`),
          displayName: seed.name,
          primaryEmail: seed.email,
          city: "Dallas",
          state: "TX",
          dayRateCents: seed.day,
          kitFeeCents: seed.kit,
          gearNotes: "Fictional training profile. Rates and equipment are examples only.",
        },
      })),
      {
        create: {
          id: ctx.id("ns-person-vendor-camera"),
          displayName: "Dana Shaw",
          primaryEmail: "dana.shaw@example.invalid",
          phoneMobile: "+1 214 555 0161",
          city: "Dallas",
          state: "TX",
          isVendor: true,
          pocketHook: "Fictional vendor contact for training only.",
        },
      },
      {
        create: {
          id: ctx.id("ns-person-vendor-catering"),
          displayName: "Priya Anand",
          primaryEmail: "priya.anand@example.invalid",
          phoneMobile: "+1 214 555 0173",
          city: "Dallas",
          state: "TX",
          isVendor: true,
          pocketHook: "Fictional vendor contact for training only.",
        },
      },
    ],

    crewMember: newCrewSeeds.map((seed) => ({
      create: {
        id: ctx.id(`ns-crew-${seed.key}`),
        personId: ctx.id(`ns-person-${seed.key}`),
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
        notes: "Fictional crew record for the guided example, day 2.",
      },
    })),

    vendor: [
      {
        create: {
          id: ctx.id("ns-vendor-camera"),
          name: "North Texas Camera & Grip (Example)",
          category: "Equipment Rental",
          contactName: "Dana Shaw",
          email: "dana.shaw@example.invalid",
          phone: "+1 214 555 0161",
          address: "4400 Rental Row",
          city: "Dallas",
          state: "TX",
          preferred: true,
          categoryId: ctx.id("ws-category-camera"),
          w9OnFile: true,
          taxClassification: "LLC_S_CORPORATION",
          notes: "Fictional camera, lighting, and grip rental house.",
        },
      },
      {
        create: {
          id: ctx.id("ns-vendor-catering"),
          name: "Fictional Kitchen Catering (Example)",
          category: "Catering",
          contactName: "Priya Anand",
          email: "priya.anand@example.invalid",
          phone: "+1 214 555 0173",
          address: "900 Example Market St",
          city: "Dallas",
          state: "TX",
          preferred: false,
          categoryId: ctx.id("ws-category-catering"),
          w9OnFile: true,
          taxClassification: "PARTNERSHIP",
          notes: "Fictional crew catering vendor.",
        },
      },
    ],

    vendorContact: [
      {
        create: {
          id: ctx.id("ns-vendor-camera-contact"),
          personId: ctx.id("ns-person-vendor-camera"),
          vendorId: ctx.id("ns-vendor-camera"),
          roleLabel: "Account Manager",
          isPrimary: true,
          notes: "Fictional primary contact for the camera and lighting rental.",
        },
      },
      {
        create: {
          id: ctx.id("ns-vendor-catering-contact"),
          personId: ctx.id("ns-person-vendor-catering"),
          vendorId: ctx.id("ns-vendor-catering"),
          roleLabel: "Catering Coordinator",
          isPrimary: true,
          notes: "Fictional primary contact for crew catering.",
        },
      },
    ],

    projectCrew: newCrewSeeds.map((seed) => ({
      create: {
        id: ctx.id(`ns-project-crew-${seed.key}`),
        projectId,
        crewMemberId: ctx.id(`ns-crew-${seed.key}`),
        name: seed.name,
        role: seed.role,
        dayRateCents: seed.day,
        kitFeeCents: seed.kit,
        bookingStatus: "booked",
        notes: "Rate locked for two shoot days. Fictional example only.",
      },
    })),

    booking: [
      ...coreCrew.map((crew) => ({
        create: {
          id: ctx.id(`ns-booking-${crew.key}`),
          projectId,
          resourceType: "PERSON" as const,
          resourceId: crew.personId,
          crewMemberId: crew.crewMemberId,
          status: "CONFIRMED" as const,
          startsAt: d("2026-08-18T12:00:00.000Z"),
          endsAt: d("2026-08-19T23:00:00.000Z"),
          rateCents: crew.day * 100 * 2,
          currency: "USD",
          notes: `${crew.name} confirmed for both Northstar shoot days.`,
        },
      })),
      ...newCrewSeeds.map((seed) => ({
        create: {
          id: ctx.id(`ns-booking-${seed.key}`),
          projectId,
          resourceType: "PERSON" as const,
          resourceId: ctx.id(`ns-person-${seed.key}`),
          crewMemberId: ctx.id(`ns-crew-${seed.key}`),
          status: "CONFIRMED" as const,
          startsAt: d("2026-08-18T12:00:00.000Z"),
          endsAt: d("2026-08-19T23:00:00.000Z"),
          rateCents: seed.day * 2,
          currency: "USD",
          notes: `${seed.name} confirmed for both Northstar shoot days.`,
        },
      })),
      {
        create: {
          id: ctx.id("ns-booking-host"),
          projectId,
          resourceType: "PERSON" as const,
          resourceId: ctx.id("person-host"),
          castMemberId: castHostId,
          status: "CONFIRMED" as const,
          startsAt: d("2026-08-18T12:00:00.000Z"),
          endsAt: d("2026-08-19T23:00:00.000Z"),
          rateCents: 350_000,
          currency: "USD",
          notes: "Sofia Reyes, flat fee confirmed for both Northstar shoot days.",
        },
      },
    ],

    influencerDeliverable: [
      {
        create: {
          id: ctx.id("ns-influencer-deliverable"),
          projectCastId: ctx.id("project-cast-host"),
          platform: "INSTAGRAM",
          format: "IG_REEL",
          description: "Host posts one Instagram Reel from her own channel sharing a behind-the-scenes moment and the product beat.",
          durationSpec: "30 to 45 seconds",
          aspectRatio: "9:16",
          talkingPoints: "Energy confidence, made human. Real workshop moment. Direct to brand site.",
          prohibitedClaims: "No specific performance percentages beyond the approved claims sheet.",
          requiredHashtags: "#NorthstarHome (Example) #ad",
          requiredTags: "@northstarhome (Example)",
          requiredDisclosure: "#ad required in the first line of the caption.",
          ctaText: "Learn more at the link in bio.",
          utmLink: "https://creator.example.invalid/northstar-host-reel",
          draftDueDate: d("2026-08-29T17:00:00.000Z"),
          goLiveDate: d("2026-09-05T15:00:00.000Z"),
          embargoDate: d("2026-09-04T00:00:00.000Z"),
          status: "POSTED",
          currentVersion: 2,
          revisionCount: 1,
          revisionNotes: "Brand rep asked for the disclosure to move to the first line.",
          draftUrl: "/example-project/northstar/host-reel-draft-notes.md",
          captionDraft: "A morning that starts with confidence, not questions. #ad Northstar Home Energy (Example)",
          captionApproved: true,
          captionApprovedBy: "Maya Chen",
          captionApprovedAt: d("2026-09-03T18:00:00.000Z"),
          contentApprovedBy: "Maya Chen",
          contentApprovedAt: d("2026-09-03T18:00:00.000Z"),
          postUrl: "https://creator.example.invalid/p/northstar-host-reel-01",
          postedAt: d("2026-09-05T15:10:00.000Z"),
          complianceScreenshotUrl: "/example-project/northstar/compliance-screenshot.jpg",
          metricsDueDate: d("2026-09-12T17:00:00.000Z"),
          metricsScreenshotUrl: "/example-project/northstar/metrics-screenshot.jpg",
          reach: 42_000,
          impressions: 68_000,
          likes: 3_100,
          comments: 145,
          shares: 210,
          saves: 380,
          videoViews: 51_000,
          videoCompletionRate: 0.62,
          linkClicks: 890,
          notes: "Fictional creator performance for training only.",
        },
      },
    ],

    locationPhoto: [
      {
        create: {
          id: ctx.id("ns-location-photo-1"),
          locationId,
          url: "/example-project/northstar/location-workshop-1.jpg",
          caption: "Bench room, morning light through the shop windows",
          sortOrder: 0,
        },
      },
      {
        create: {
          id: ctx.id("ns-location-photo-2"),
          locationId,
          url: "/example-project/northstar/location-workshop-2.jpg",
          caption: "Main floor, east-window bay, green room and HMU beyond the benches",
          sortOrder: 1,
        },
      },
    ],

    locationAgreement: [
      {
        create: {
          id: ctx.id("ns-location-agreement"),
          locationId,
          fileName: "location-agreement.md",
          fileUrl: "/example-project/northstar/location-agreement.md",
          fileType: "text/markdown",
          status: "SIGNED",
        },
      },
    ],

    scheduleDay: [
      {
        create: {
          id: scheduleDay2Id,
          projectId,
          date: day2,
          startTime: "07:00",
          wrapTime: "20:00",
          locationId,
          locationName: "North Loop Workshop (Example)",
          locationAddress: "1200 Example Avenue, Dallas, TX 75207",
          label: "Day 2: Interview + Exterior",
          holdStatus: "confirmed",
          notes: "Golden-hour exterior plate scheduled near wrap.",
        },
      },
    ],

    scheduleCrewAssignment: [
      ...coreCrew.map((crew) => ({
        create: {
          id: ctx.id(`ns-assignment-day2-${crew.key}`),
          scheduleDayId: scheduleDay2Id,
          crewMemberId: crew.crewMemberId,
          name: crew.name,
          role: crew.role,
          callTime: "07:00",
          rateCents: crew.day * 100,
        },
      })),
      ...newCrewSeeds.map((seed) => ({
        create: {
          id: ctx.id(`ns-assignment-day1-${seed.key}`),
          scheduleDayId: scheduleDay1Id,
          crewMemberId: ctx.id(`ns-crew-${seed.key}`),
          name: seed.name,
          role: seed.role,
          callTime: "07:00",
          rateCents: seed.day,
        },
      })),
      ...newCrewSeeds.map((seed) => ({
        create: {
          id: ctx.id(`ns-assignment-day2-${seed.key}`),
          scheduleDayId: scheduleDay2Id,
          crewMemberId: ctx.id(`ns-crew-${seed.key}`),
          name: seed.name,
          role: seed.role,
          callTime: "07:00",
          rateCents: seed.day,
        },
      })),
    ],

    scheduleEquipmentAssignment: [
      {
        create: {
          id: ctx.id("ns-schedule-equipment-day2"),
          scheduleDayId: scheduleDay2Id,
          itemName: "Camera + lighting package",
          category: "Production",
          quantity: 1,
          dailyRateCents: 440_000,
          notes: "Load-in at 06:30. Wrap gear check at 20:00.",
        },
      },
    ],

    callSheet: [
      {
        create: {
          id: callSheetDay2Id,
          projectId,
          scheduleDayId: scheduleDay2Id,
          shootDate: day2,
          callTime: "7:00 AM",
          wrapTime: "8:00 PM",
          locationId,
          locationName: "North Loop Workshop (Example)",
          locationAddress: "1200 Example Avenue, Dallas, TX 75207",
          parkingNotes: "Crew parking in west lot. Keep the marked fire lane clear.",
          weatherSummary: "Clear",
          weatherTemp: "89°F",
          sunrise: "6:53 AM",
          sunset: "8:07 PM",
          lunchTime: "1:00 PM",
          hospitalName: "Example Regional Medical Center",
          hospitalAddress: "500 Training Way, Dallas, TX",
          hospitalPhone: "+1 214 555 0199",
          hospitalDistance: "8 minutes",
          status: "confirmed",
          generalNotes: "All records and contact details on this call sheet are fictional training data.",
          specialInstructions: "Exterior plate is weather-dependent; hold for golden hour near wrap.",
          equipmentCamera: "Two cinema bodies, 32/50/85mm primes, 100mm macro",
          equipmentLighting: "LED package, 12x negative, practical dimmer kit",
          equipmentGrip: "Dana dolly, doorway dolly, overhead frame",
          equipmentNotes: "Confirm the exterior plate framing avoids public street signage.",
        },
      },
    ],

    crewCall: [
      ...coreCrew.map((crew) => ({
        create: {
          id: ctx.id(`ns-crew-call-day2-${crew.key}`),
          callSheetId: callSheetDay2Id,
          crewMemberId: crew.crewMemberId,
          name: crew.name,
          role: crew.role,
          callTime: "7:00 AM",
        },
      })),
      ...newCrewSeeds.map((seed) => ({
        create: {
          id: ctx.id(`ns-crew-call-day1-${seed.key}`),
          callSheetId: callSheetDay1Id,
          crewMemberId: ctx.id(`ns-crew-${seed.key}`),
          name: seed.name,
          role: seed.role,
          callTime: "7:00 AM",
        },
      })),
      ...newCrewSeeds.map((seed) => ({
        create: {
          id: ctx.id(`ns-crew-call-day2-${seed.key}`),
          callSheetId: callSheetDay2Id,
          crewMemberId: ctx.id(`ns-crew-${seed.key}`),
          name: seed.name,
          role: seed.role,
          callTime: "7:00 AM",
        },
      })),
    ],

    callSheetKeyContact: [
      {
        create: {
          id: ctx.id("ns-call-sheet-day2-contact"),
          callSheetId: callSheetDay2Id,
          role: "Producer",
          name: "Morgan Ellis",
          phone: "+1 214 555 0100",
          email: "morgan.ellis@example.invalid",
        },
      },
    ],

    callSheetCastCall: [
      {
        create: {
          id: ctx.id("ns-cast-call-day2"),
          callSheetId: callSheetDay2Id,
          castMemberId: castHostId,
          characterName: "Host",
          actorName: "Sofia Reyes",
          pickupTime: "7:15 AM",
          hmuCall: "7:45 AM",
          onSetCall: "8:00 AM",
          scenes: "6, 7",
          notes: "Vegetarian lunch. Final shoot day.",
        },
      },
    ],

    callSheetMeal: [
      {
        create: {
          id: ctx.id("ns-call-sheet-lunch-day2"),
          callSheetId: callSheetDay2Id,
          meal: "Lunch",
          time: "1:00 PM",
          vendor: "Fictional Kitchen Catering (Example)",
          notes: "Vegetarian option labeled separately.",
        },
      },
    ],

    callSheetVehicle: [
      {
        create: {
          id: ctx.id("ns-call-sheet-vehicle-day2"),
          callSheetId: callSheetDay2Id,
          vehicle: "Passenger SUV, Talent",
          assignment: "Hotel pickup and airport departure",
          driver: "Alex Kim (Example)",
        },
      },
    ],

    callSheetNote: [
      {
        create: {
          id: ctx.id("ns-call-sheet-note-day2"),
          callSheetId: callSheetDay2Id,
          body: "Confirm the exterior plate does not capture public signage or passersby.",
          checked: false,
        },
      },
    ],

    callSheetEmergencyContact: [
      {
        create: {
          id: ctx.id("ns-emergency-contact-day1-hospital"),
          callSheetId: callSheetDay1Id,
          sortOrder: 0,
          label: "Nearest hospital",
          info: "Example Regional Medical Center, 500 Training Way, Dallas, TX (about 8 minutes away)",
        },
      },
      {
        create: {
          id: ctx.id("ns-emergency-contact-day1-producer"),
          callSheetId: callSheetDay1Id,
          sortOrder: 1,
          label: "Producer on call",
          info: "Morgan Ellis, +1 214 555 0100",
        },
      },
      {
        create: {
          id: ctx.id("ns-emergency-contact-day2-hospital"),
          callSheetId: callSheetDay2Id,
          sortOrder: 0,
          label: "Nearest hospital",
          info: "Example Regional Medical Center, 500 Training Way, Dallas, TX (about 8 minutes away)",
        },
      },
      {
        create: {
          id: ctx.id("ns-emergency-contact-day2-producer"),
          callSheetId: callSheetDay2Id,
          sortOrder: 1,
          label: "Producer on call",
          info: "Morgan Ellis, +1 214 555 0100",
        },
      },
    ],

    talentCallSheet: [
      {
        create: {
          id: ctx.id("ns-talent-callsheet-day1"),
          projectId,
          scheduleDayId: scheduleDay1Id,
          shootDate: d("2026-08-18T12:00:00.000Z"),
          generalCallTime: "7:00 AM",
          wrapTime: "6:30 PM",
          locationName: "North Loop Workshop (Example)",
          locationAddress: "1200 Example Avenue, Dallas, TX 75207",
          locationId,
          talentEntrance: "Rear talent entrance, ask for the HMU room.",
          parkingNotes: "Reserved talent spot in the west lot.",
          holdingLocation: "Green room adjacent to HMU",
          mealInfo: "Vegetarian lunch reserved at 1:00 PM.",
          wardrobeNotes: "Approved wardrobe palette: warm neutrals, no visible logos.",
          generalNotes: "Fictional talent call sheet for training only.",
          specialInstructions: "Claims representative must approve any spoken product line before delivery.",
          weatherSummary: "Partly cloudy",
          weatherTemp: "91°F",
          sunrise: "6:52 AM",
          sunset: "8:08 PM",
          hospitalName: "Example Regional Medical Center",
          hospitalAddress: "500 Training Way, Dallas, TX",
          hospitalPhone: "+1 214 555 0199",
          hospitalDistance: "8 minutes",
          wifiNetwork: "NORTHSTAR-SET (Example)",
          wifiPassword: "example-only",
          fileTransferMethod: "Secure link",
          fileTransferLink: "https://transfer.example.invalid/northstar-day1",
          brandRepName: "Maya Chen",
          brandRepPhone: "+1 214 555 0142",
          socialCoordinatorName: "Jamie Cole (Example)",
          socialCoordinatorPhone: "+1 214 555 0170",
          complianceContactName: "Morgan Ellis",
          complianceContactPhone: "+1 214 555 0100",
          embargoNotes: "No social posting until brand go-live.",
          approvedHashtags: "#NorthstarHome (Example)",
          postingProtocol: "Wait for the brand's green-light email before any post.",
          productStagingLead: "Casey Park",
          status: "confirmed",
        },
      },
    ],

    talentCall: [
      {
        create: {
          id: ctx.id("ns-talent-call-day1"),
          talentCallSheetId: ctx.id("ns-talent-callsheet-day1"),
          castMemberId: castHostId,
          name: "Sofia Reyes",
          characterName: "Homeowner / Host",
          roleType: "HOST_PRESENTER",
          callTime: "7:15 AM",
          hmuTime: "7:45 AM",
          wardrobeTime: "8:15 AM",
          onSetTime: "8:45 AM",
          scenes: "1, 3, 5",
          notes: "Vegetarian lunch. Fictional example only.",
          onSetLiaison: "Morgan Ellis",
          onSetLiaisonPhone: "+1 214 555 0100",
          talentCrewNotes: "HMU touch-up before macro coverage.",
          contentCaptureStart: "8:45 AM",
          contentCaptureEnd: "6:00 PM",
          contentCaptureLocation: "North Loop Workshop (Example)",
          contentCaptureCrewSupport: "Social coordinator on set for behind-the-scenes capture.",
          contentCaptureNotes: "Fictional behind-the-scenes capture for the brand's own channel.",
          realTimePostingAllowed: false,
          draftSubmissionDeadline: "August 25, 2026, 5:00 PM",
        },
      },
    ],

    shotList: [
      {
        create: {
          id: ctx.id("ns-shot-list-day2"),
          projectId,
          scheduleDayId: scheduleDay2Id,
          locationId,
          title: "Day 2: Interview + Exterior",
          sceneNumber: "6-7",
          description: "Host interview and exterior establishing plate.",
          workflowStatus: "WRAPPED",
          workflowUpdatedAt: d("2026-08-19T20:00:00.000Z"),
        },
      },
    ],

    shot: [
      {
        create: {
          id: ctx.id("ns-shot-04"),
          shotListId: ctx.id("ns-shot-list-day2"),
          locationId,
          shotNumber: "6A",
          size: "MCU",
          movement: "Static",
          angle: "Eye Level",
          lens: "50mm",
          frameRate: "23.976fps",
          equipment: "Cinema camera package",
          lighting: "Soft key camera-right, negative fill camera-left",
          description: "Host interview: confidence and everyday reliability of the system.",
          notes: "Client claims representative present for approved wording.",
          completed: true,
          sortOrder: 0,
          estimatedDuration: 25,
          cameraPlacement: "Interview nook, camera-left of window",
          lightingPlotNotes: "Soft key camera-right, negative fill camera-left.",
        },
      },
      {
        create: {
          id: ctx.id("ns-shot-05"),
          shotListId: ctx.id("ns-shot-list-day2"),
          locationId,
          shotNumber: "7A",
          size: "WS",
          movement: "Static",
          angle: "Low",
          lens: "32mm",
          frameRate: "23.976fps",
          equipment: "Cinema camera package",
          lighting: "Available golden-hour light",
          description: "Exterior establishing plate of the workshop at golden hour.",
          notes: "Weather-dependent; scheduled near wrap for warm light.",
          completed: true,
          sortOrder: 1,
          estimatedDuration: 15,
          cameraPlacement: "Across the loading lane, low angle",
        },
      },
    ],

    shotCastAssignment: [
      {
        create: {
          id: ctx.id("ns-shot-cast-day2"),
          shotId: ctx.id("ns-shot-04"),
          projectCastId: ctx.id("project-cast-host"),
          notes: "Host on camera for the full interview.",
        },
      },
    ],

    shootDaySchedule: [
      {
        create: {
          id: ctx.id("ns-shoot-schedule-day2"),
          projectId,
          scheduleDayId: scheduleDay2Id,
          callSheetId: callSheetDay2Id,
          title: "Day 2 live schedule",
          status: "PUBLISHED",
          notes: "Training schedule with representative production blocks.",
        },
      },
    ],

    scheduleBlock: ([
      { key: "call", blockType: "CREW_CALL", start: "07:00", end: "07:30", title: "Crew call + breakfast", shotId: null },
      { key: "safety", blockType: "SAFETY_MEETING", start: "07:30", end: "07:45", title: "Safety briefing", shotId: null },
      { key: "interview", blockType: "SHOT", start: "08:00", end: "10:00", title: "Host interview", shotId: ctx.id("ns-shot-04") },
      { key: "lunch", blockType: "MEAL_BREAK", start: "13:00", end: "14:00", title: "Lunch", shotId: null },
      { key: "exterior", blockType: "SHOT", start: "18:30", end: "19:15", title: "Exterior establishing plate", shotId: ctx.id("ns-shot-05") },
      { key: "wrap", blockType: "WRAP_LOAD_OUT", start: "19:15", end: "20:00", title: "Media verify + final wrap", shotId: null },
    ] as const).map((block, index) => ({
      create: {
        id: ctx.id(`ns-block-day2-${block.key}`),
        shootDayScheduleId: ctx.id("ns-shoot-schedule-day2"),
        blockType: block.blockType,
        startTime: block.start,
        endTime: block.end,
        title: block.title,
        sortOrder: index,
        shotId: block.shotId,
        locationId,
      },
    })),

    safetyEquipment: [
      {
        create: {
          id: ctx.id("ns-safety-equipment-extinguisher"),
          safetyPlanId,
          item: "Fire extinguisher (ABC, 10lb)",
          quantity: 2,
          sourced: true,
          assignedTo: "Key Grip",
          notes: "Staged at the camera cart and near the HMU station.",
        },
      },
      {
        create: {
          id: ctx.id("ns-safety-equipment-firstaid"),
          safetyPlanId,
          item: "First aid kit",
          quantity: 2,
          sourced: true,
          assignedTo: "Production",
          notes: "One in the production office, one on the set cart.",
        },
      },
      {
        create: {
          id: ctx.id("ns-safety-equipment-glasses"),
          safetyPlanId,
          item: "Safety glasses",
          quantity: 4,
          sourced: true,
          assignedTo: "Camera + Grip",
          notes: "Required during macro product handling.",
        },
      },
      {
        create: {
          id: ctx.id("ns-safety-equipment-water"),
          safetyPlanId,
          item: "Water station / cooler",
          quantity: 2,
          sourced: true,
          assignedTo: "Production",
          notes: "Dallas August heat. Refreshed every two hours.",
        },
      },
    ],

    safetyCertification: [
      {
        create: {
          id: ctx.id("ns-safety-cert-gaffer"),
          safetyPlanId,
          crewMemberId: ctx.id("crew-gaffer"),
          personName: "Jordan Lee",
          certType: "OSHA 10, Electrical Safety Module",
          certNumber: "EX-OSHA10-JL-2024",
          expirationDate: d("2027-03-01T00:00:00.000Z"),
          fileUrl: "/example-project/northstar/safety-cert-electrical.md",
        },
      },
      {
        create: {
          id: ctx.id("ns-safety-cert-sound"),
          safetyPlanId,
          crewMemberId: ctx.id("crew-sound"),
          personName: "Riley Morgan",
          certType: "Set Safety / CPR & First Aid",
          certNumber: "EX-CPR-RM-2025",
          expirationDate: d("2027-06-01T00:00:00.000Z"),
        },
      },
    ],

    safetyFile: [
      {
        create: {
          id: ctx.id("ns-safety-file-insurance"),
          safetyPlanId,
          category: "INSURANCE",
          fileName: "safety-insurance-summary.md",
          fileUrl: "/example-project/northstar/safety-insurance-summary.md",
          fileType: "text/markdown",
          notes: "Certificate of insurance summary for the location owner's requirement.",
        },
      },
      {
        create: {
          id: ctx.id("ns-safety-file-notification"),
          safetyPlanId,
          category: "NOTIFICATION",
          fileName: "safety-notification.md",
          fileUrl: "/example-project/northstar/safety-notification.md",
          fileType: "text/markdown",
          notes: "Site safety notification distributed to crew.",
        },
      },
    ],

    brief: [
      {
        create: {
          id: ctx.id("ns-brief"),
          createdAt: ctx.projectCreatedAt.northstar,
          updatedAt: ctx.projectCreatedAt.northstar,
          shareToken: ctx.shareToken(),
          clientId,
          status: "promoted",
          title: "Northstar Launch Film: Guided Example",
          summary: "Two-day commercial launch film for a home energy system, human-scale and workshop-set.",
          rawText: "Client wants a 60-second hero film plus vertical cutdowns introducing their home energy system. Tone: confident, human, workshop-tactile rather than sterile tech. Host on camera. Two shoot days in Dallas, TX. Claims must be approved in writing before script lock.",
          market: "Dallas-Fort Worth",
          projectTypeHint: "commercial",
          agency: "Field Notes Creative (Example)",
          targetStartDate: d("2026-08-18T12:00:00.000Z"),
          targetEndDate: d("2026-08-19T23:00:00.000Z"),
          contactId,
          projectId,
          createdById: ctx.userId,
          source: "CHAT",
          intakeStage: "awarded",
          projectType: "commercial",
          clientName: "Northstar Home Energy (Example)",
          primaryContactName: "Maya Chen",
          primaryContactEmail: "maya.chen@example.invalid",
          primaryContactPhone: "+1 214 555 0142",
          deliveryDeadline: d("2026-09-04T17:00:00.000Z"),
          scheduleFlexibility: "fixed",
          budgetKnown: true,
          budgetHintCents: 16_200_000,
          budgetRangeMinCents: 14_200_000,
          budgetRangeMaxCents: 16_800_000,
          intakeCompletenessScore: 95,
        },
      },
    ],

    scopeSnapshot: [
      {
        create: {
          id: scopeSnapshotId,
          briefId: ctx.id("ns-brief"),
          version: 1,
          status: "READY",
          confidence: "high",
          summary: "Two-day commercial launch film for a home energy system: workshop opener, macro product connection, host interview, and three vertical cutdowns.",
          market: "Dallas-Fort Worth",
          projectType: "commercial",
          shootDays: 2,
          estimateId: ctx.id("ns-estimate"),
          supersededById: null,
          createdAt: scopeSnapshotCreatedAt,
          payload: {
            title: "Northstar Launch Film: Guided Example",
            summary: "Two-day commercial launch film for a home energy system, human-scale and workshop-set.",
            market: "Dallas-Fort Worth",
            projectType: "commercial",
            shootDays: 2,
            confidence: "high",
            assumptions: [
              { text: "Two consecutive shoot days in Dallas, TX at North Loop Workshop." },
              { text: "Sofia Reyes is the only on-camera talent required." },
              { text: "The client's product engineer confirms a de-energized demo unit before any macro coverage." },
            ],
            exclusions: [
              { text: "Paid media placement and buying are handled by the client's agency of record." },
              { text: "Any cutdown beyond the three approved verticals is a change order." },
            ],
            risks: [
              {
                text: "The final product performance claim could still be under legal review at script lock.",
                severity: "high",
                mitigation: "Lock the approved claims sheet with legal and brand before the shoot dates are confirmed.",
              },
              { text: "The Day 2 exterior plate is weather-dependent near wrap.", severity: "medium" },
            ],
            deliverableMatrix: {
              rows: [
                { platform: "owned_social", aspect: "16:9", runtime: "60s", language: "en-US", versions: 1, legalCopy: "Approved product claims only, per the claims one-pager." },
                { platform: "meta", aspect: "9:16", runtime: "15s", language: "en-US", versions: 3, legalCopy: null },
              ],
            },
            bidScenarios: [
              { label: "A", title: "Lean: single consolidated shoot day", description: "One combined day for the host interview and product demo, with one vertical cutdown.", estimateStub: { shootDays: 1, projectType: "commercial" } },
              { label: "B", title: "Recommended: two-day launch film package", description: "Two full shoot days, the 60-second hero film, and three vertical cutdowns.", estimateStub: { shootDays: 2, projectType: "commercial" } },
              { label: "C", title: "Expanded: added b-roll day and fourth cutdown", description: "Adds a half-day b-roll pass and a fourth vertical cutdown for owned channels.", estimateStub: { shootDays: 3, projectType: "commercial" } },
            ],
          },
        },
      },
    ],

    scopeAssumption: [
      { create: { id: ctx.id("ns-scope-assumption-1"), scopeSnapshotId, text: "Two consecutive shoot days in Dallas, TX at North Loop Workshop.", sortOrder: 0 } },
      { create: { id: ctx.id("ns-scope-assumption-2"), scopeSnapshotId, text: "Sofia Reyes is the only on-camera talent required.", sortOrder: 1 } },
      { create: { id: ctx.id("ns-scope-assumption-3"), scopeSnapshotId, text: "The client's product engineer confirms a de-energized demo unit before any macro coverage.", sortOrder: 2 } },
    ],

    scopeExclusion: [
      { create: { id: ctx.id("ns-scope-exclusion-1"), scopeSnapshotId, text: "Paid media placement and buying are handled by the client's agency of record.", sortOrder: 0 } },
      { create: { id: ctx.id("ns-scope-exclusion-2"), scopeSnapshotId, text: "Any cutdown beyond the three approved verticals is a change order.", sortOrder: 1 } },
    ],

    scopeRisk: [
      {
        create: {
          id: ctx.id("ns-scope-risk-1"),
          scopeSnapshotId,
          text: "The final product performance claim could still be under legal review at script lock.",
          severity: "high",
          mitigation: "Lock the approved claims sheet with legal and brand before the shoot dates are confirmed.",
        },
      },
      { create: { id: ctx.id("ns-scope-risk-2"), scopeSnapshotId, text: "The Day 2 exterior plate is weather-dependent near wrap.", severity: "medium" } },
    ],

    deliverableMatrix: [
      {
        create: {
          id: ctx.id("ns-deliverable-matrix"),
          scopeSnapshotId,
          rows: [
            { platform: "owned_social", aspect: "16:9", runtime: "60s", language: "en-US", versions: 1, legalCopy: "Approved product claims only, per the claims one-pager." },
            { platform: "meta", aspect: "9:16", runtime: "15s", language: "en-US", versions: 3, legalCopy: null },
          ],
        },
      },
    ],

    bidScenario: [
      {
        create: {
          id: ctx.id("ns-bid-scenario-a"),
          briefId: ctx.id("ns-brief"),
          label: "A",
          title: "Lean: single consolidated shoot day",
          description: "One combined day for the host interview and product demo, with one vertical cutdown.",
          totalCents: 12_600_000,
        },
      },
      {
        create: {
          id: ctx.id("ns-bid-scenario-b"),
          briefId: ctx.id("ns-brief"),
          label: "B",
          title: "Recommended: two-day launch film package",
          description: "Two full shoot days, the 60-second hero film, and three vertical cutdowns.",
          estimateId: ctx.id("ns-estimate"),
          totalCents: 16_200_000,
        },
      },
      {
        create: {
          id: ctx.id("ns-bid-scenario-c"),
          briefId: ctx.id("ns-brief"),
          label: "C",
          title: "Expanded: added b-roll day and fourth cutdown",
          description: "Adds a half-day b-roll pass and a fourth vertical cutdown for owned channels.",
          totalCents: 19_800_000,
        },
      },
    ],

    treatmentSlide: [
      {
        create: {
          id: ctx.id("ns-treatment-stats"),
          treatmentId,
          slotKey: "stats",
          layoutType: "STATS_COLUMN",
          sortOrder: 2,
          kicker: "Northstar launch film",
          heading: "By the numbers",
          content: {
            stats: [
              { num: "2", label: "Shoot days in Dallas, TX" },
              { num: "60s", label: "Hero film runtime" },
              { num: "3", label: "Vertical cutdowns" },
              { num: "12mo", label: "Usage window from first post" },
            ],
          },
        },
      },
      {
        create: {
          id: ctx.id("ns-treatment-list"),
          treatmentId,
          slotKey: "list",
          layoutType: "NUMBERED_LIST",
          sortOrder: 3,
          kicker: "Northstar launch film",
          heading: "How we get there",
          content: {
            items: [
              "Open on dawn light moving across a working shop.",
              "Hands complete a careful, credible product connection.",
              "Host speaks to everyday confidence, not spec sheets.",
              "Close on a clear, human final tableau.",
            ],
            tagline: "Every beat earns the next one. Nothing is explained that can be shown.",
          },
        },
      },
      {
        create: {
          id: ctx.id("ns-treatment-tests"),
          treatmentId,
          slotKey: "tests",
          layoutType: "TEST_ITEMS",
          sortOrder: 4,
          kicker: "Northstar launch film",
          heading: "What we tested before the shoot",
          content: {
            items: [
              { header: "Macro product handling", tagline: "De-energized state confirmed", desc: "The client's product engineer verified a safe, de-energized training state before any camera or talent approach the demo unit." },
              { header: "East-window exposure", tagline: "Protects skin tone", desc: "A test pass confirmed the window-detail exposure target holds through the whole opener without clipping." },
              { header: "Approved claims", tagline: "Written sign-off required", desc: "Every spoken product line was checked against the claims one-pager before it was allowed into the shooting script." },
            ],
            safetyNote: "No demonstration proceeds without the product engineer's written go-ahead for that setup.",
          },
        },
      },
      {
        create: {
          id: ctx.id("ns-treatment-schedule"),
          treatmentId,
          slotKey: "schedule",
          layoutType: "SCHEDULE_GRID",
          sortOrder: 5,
          kicker: "Northstar launch film",
          heading: "Prep to wrap",
          content: {
            prep: [
              { title: "Treatment lock", date: "Jul 11, 2026", desc: "Visual language and tone approved with the client." },
              { title: "Location + COI confirmed", date: "Jul 9, 2026", desc: "North Loop Workshop booked; certificate of insurance received." },
              { title: "Claims sheet approved", date: "Aug 5, 2026", desc: "Legal and brand sign off in one consolidated document." },
            ],
            shoot: [
              { title: "Day 1: Workshop + product", date: "Aug 18, 2026", desc: "Dawn opener, macro product demonstration, hero tableau." },
              { title: "Day 2: Interview + exterior", date: "Aug 19, 2026", desc: "Host interview and golden-hour exterior establishing plate." },
            ],
            safetyNote: "Safety briefing opens every call, both days.",
          },
        },
      },
      {
        create: {
          id: ctx.id("ns-treatment-locations"),
          treatmentId,
          slotKey: "locations",
          layoutType: "LOCATION_THREE_COL",
          sortOrder: 6,
          kicker: "Northstar launch film",
          heading: "One location, three looks",
          content: {
            columns: [
              { title: "Exterior dock", text: "Dawn practicals and a golden-hour establishing plate bookend the film." },
              { title: "Interior workshop", text: "Tactile product handling under motivated east-window light." },
              { title: "Interview nook", text: "A quiet corner with soft key light for the host's on-camera lines." },
            ],
          },
        },
      },
    ],

    referenceItem: [
      {
        create: {
          id: ctx.id("ns-reference-product-detail"),
          projectId,
          title: "Product terminal reference stills",
          category: "REFERENCE",
          description: "Reference photography for confident, credible macro product handling.",
          sourceAttribution: "Fictional internal reference library",
          fileUrl: "/example-project/northstar/reference-product-detail.jpg",
          fileType: "image/jpeg",
          sortOrder: 0,
        },
      },
      {
        create: {
          id: ctx.id("ns-reference-brief"),
          projectId,
          title: "Client claims one-pager",
          category: "BRIEF",
          description: "Approved claims language and prohibited phrasing for the host's on-camera lines.",
          sourceAttribution: "Field Notes Creative (Example)",
          fileUrl: "/example-project/northstar/claims-brief.md",
          fileType: "text/markdown",
          sortOrder: 0,
        },
      },
      {
        create: {
          id: ctx.id("ns-reference-wardrobe"),
          projectId,
          title: "Wardrobe palette swatches",
          category: "OTHER",
          description: "Approved host wardrobe palette: warm neutrals, no visible logos.",
          fileUrl: "/example-project/northstar/wardrobe-palette.jpg",
          fileType: "image/jpeg",
          sortOrder: 0,
        },
      },
      {
        create: {
          id: ctx.id("ns-storyboard-1"),
          projectId,
          title: "Frame 1: Dawn workshop opener",
          category: "STORYBOARD",
          description: "1A, push in, 32mm. Dawn workshop opener as practicals come alive.",
          fileUrl: "/example-project/northstar/storyboard-01.jpg",
          fileType: "image/jpeg",
          sortOrder: 0,
        },
      },
      {
        create: {
          id: ctx.id("ns-storyboard-2"),
          projectId,
          title: "Frame 2: Macro product connection",
          category: "STORYBOARD",
          description: "3B, static, 100mm macro. Hands seat the terminal; indicator confirms connection.",
          fileUrl: "/example-project/northstar/storyboard-02.jpg",
          fileType: "image/jpeg",
          sortOrder: 1,
        },
      },
      {
        create: {
          id: ctx.id("ns-storyboard-3"),
          projectId,
          title: "Frame 3: Host crosses to hero tableau",
          category: "STORYBOARD",
          description: "5A, tracking, 50mm. Host crosses from workshop action into the final product hero tableau.",
          fileUrl: "/example-project/northstar/storyboard-03.jpg",
          fileType: "image/jpeg",
          sortOrder: 2,
        },
      },
      {
        create: {
          id: ctx.id("ns-storyboard-4"),
          projectId,
          title: "Frame 4: Host interview setup",
          category: "STORYBOARD",
          description: "6A, static, 50mm. Host interview, soft key camera-right.",
          fileUrl: "/example-project/northstar/storyboard-04.jpg",
          fileType: "image/jpeg",
          sortOrder: 3,
        },
      },
    ],

    lodgingBooking: [
      {
        create: {
          id: ctx.id("ns-lodging-host"),
          projectId,
          castMemberId: castHostId,
          travelerType: "cast",
          travelerId: castHostId,
          travelerName: "Sofia Reyes",
          hotelName: "Fictional Downtown Dallas Hotel (Example)",
          address: "1400 Example Commerce St, Dallas, TX 75201",
          confirmationNumber: "EXHTL2208",
          checkInAt: d("2026-08-17T21:00:00.000Z"),
          checkOutAt: d("2026-08-20T11:00:00.000Z"),
          nightlyRateCents: 21_500,
          totalCostCents: 64_500,
          notes: "Fictional two-night stay covering both shoot days.",
        },
      },
    ],

    versionVariant: [
      {
        create: {
          id: ctx.id("ns-version-hero-v1"),
          deliverableId: ctx.id("deliverable-hero"),
          projectId,
          label: "Hero Film v1 (Client Review)",
          runtimeSeconds: 60,
          aspectRatio: "16:9",
          language: "en-US",
          legalState: "pending",
          rightsState: "internal",
          deliveryLane: "web",
          status: "review",
          versionTag: "v01",
          fileName: "northstar_hero_v01_16x9_4k.mov",
          notes: "First client-review cut. Captions burned off. Clean master ready.",
        },
      },
      {
        create: {
          id: ctx.id("ns-version-hero-v2"),
          deliverableId: ctx.id("deliverable-hero"),
          projectId,
          label: "Hero Film v2 (Delivered)",
          runtimeSeconds: 60,
          aspectRatio: "16:9",
          language: "en-US",
          legalState: "finish_safe",
          rightsState: "release_safe",
          deliveryLane: "web",
          status: "delivered",
          versionTag: "v02",
          fileName: "northstar_hero_v02_16x9_4k_delivered.mov",
          notes: "Locked picture, approved claims, delivered to the client web hub.",
        },
      },
      {
        create: {
          id: ctx.id("ns-version-verticals-v1"),
          deliverableId: ctx.id("deliverable-verticals"),
          projectId,
          label: "Vertical Cutdowns v1 (Editorial)",
          runtimeSeconds: 15,
          aspectRatio: "9:16",
          language: "en-US",
          legalState: "pending",
          rightsState: "internal",
          deliveryLane: "organic_social",
          status: "wip",
          versionTag: "v01",
          fileName: "northstar_verticals_v01_9x16.mov",
          notes: "First editorial pass on the three cutdowns.",
        },
      },
      {
        create: {
          id: ctx.id("ns-version-verticals-v2"),
          deliverableId: ctx.id("deliverable-verticals"),
          projectId,
          label: "Vertical Cutdowns v2 (Delivered)",
          runtimeSeconds: 15,
          aspectRatio: "9:16",
          language: "en-US",
          legalState: "finish_safe",
          rightsState: "release_safe",
          deliveryLane: "paid_social",
          status: "delivered",
          versionTag: "v02",
          fileName: "northstar_verticals_v02_9x16_delivered.mov",
          notes: "Platform-safe captions burned in. Delivered to paid social.",
        },
      },
    ],

    qCPass: [
      {
        create: {
          id: ctx.id("ns-qc-hero-v1-creative"),
          versionVariantId: ctx.id("ns-version-hero-v1"),
          round: "client_creative",
          result: "pending",
          reviewerName: "Maya Chen",
          checklist: [
            { item: "Captions match delivered claims wording", ok: true },
            { item: "Logo safe area respected", ok: true },
            { item: "Consolidated client notes received", ok: false },
          ],
          notes: "Waiting on the client's consolidated round-one notes.",
        },
      },
      {
        create: {
          id: ctx.id("ns-qc-hero-v2-finish"),
          versionVariantId: ctx.id("ns-version-hero-v2"),
          round: "finish",
          result: "passed",
          reviewerName: "Post Supervisor (Example)",
          checklist: [
            { item: "Color and audio mix locked", ok: true },
            { item: "Clean text master rendered", ok: true },
          ],
          completedAt: d("2026-09-03T18:00:00.000Z"),
        },
      },
      {
        create: {
          id: ctx.id("ns-qc-hero-v2-release"),
          versionVariantId: ctx.id("ns-version-hero-v2"),
          round: "release",
          result: "passed",
          reviewerName: "Post Supervisor (Example)",
          checklist: [
            { item: "Approved claims match final cut", ok: true },
            { item: "Delivery spec matches Client Web Hub", ok: true },
          ],
          completedAt: d("2026-09-04T16:00:00.000Z"),
        },
      },
      {
        create: {
          id: ctx.id("ns-qc-verticals-v1-assembly"),
          versionVariantId: ctx.id("ns-version-verticals-v1"),
          round: "assembly",
          result: "failed",
          reviewerName: "Post Supervisor (Example)",
          checklist: [{ item: "Caption safe area within platform template", ok: false }],
          notes: "Caption safe area runs past the platform template on two of three cuts. Sent back to editorial.",
          completedAt: d("2026-08-27T17:00:00.000Z"),
        },
      },
      {
        create: {
          id: ctx.id("ns-qc-verticals-v2-release"),
          versionVariantId: ctx.id("ns-version-verticals-v2"),
          round: "release",
          result: "passed",
          reviewerName: "Post Supervisor (Example)",
          checklist: [
            { item: "Caption safe area within platform template", ok: true },
            { item: "Platform-safe captions burned in", ok: true },
          ],
          completedAt: d("2026-09-04T16:20:00.000Z"),
        },
      },
    ],

    trafficPackage: [
      {
        create: {
          id: ctx.id("ns-traffic-hero-v1"),
          versionVariantId: ctx.id("ns-version-hero-v1"),
          destination: "Internal client review",
          notes: "Still in round-one review; not yet packaged for traffic.",
        },
      },
      {
        create: {
          id: ctx.id("ns-traffic-hero-v2"),
          versionVariantId: ctx.id("ns-version-hero-v2"),
          destination: "Client Web Hub",
          specUrl: "https://traffic.example.invalid/specs/web-hero",
          fileName: "northstar_hero_v02_delivered.mp4",
          fileUrl: "/example-project/northstar/hero-traffic-package.md",
          packagedAt: d("2026-09-04T16:00:00.000Z"),
          notes: "Fictional traffic package for the delivered hero film.",
        },
      },
      {
        create: {
          id: ctx.id("ns-traffic-verticals-v1"),
          versionVariantId: ctx.id("ns-version-verticals-v1"),
          destination: "Editorial review",
          notes: "Editorial pass, not yet packaged.",
        },
      },
      {
        create: {
          id: ctx.id("ns-traffic-verticals-v2"),
          versionVariantId: ctx.id("ns-version-verticals-v2"),
          destination: "Paid Social, Meta and Instagram",
          specUrl: "https://traffic.example.invalid/specs/paid-social-verticals",
          fileName: "northstar_verticals_v02_delivered.mp4",
          fileUrl: "/example-project/northstar/verticals-traffic-package.md",
          packagedAt: d("2026-09-04T16:30:00.000Z"),
          notes: "Fictional traffic package for the delivered vertical cutdowns.",
        },
      },
    ],

    deliveryReceipt: [
      {
        create: {
          id: ctx.id("ns-delivery-receipt-hero"),
          trafficPackageId: ctx.id("ns-traffic-hero-v2"),
          deliveredAt: d("2026-09-04T18:00:00.000Z"),
          destination: "Client Web Hub",
          confirmationToken: "ns-confirm-hero-001",
          confirmationSource: "manual",
          deliveredByUserId: ctx.userId,
          notes: "Fictional delivery confirmation.",
        },
      },
      {
        create: {
          id: ctx.id("ns-delivery-receipt-verticals"),
          trafficPackageId: ctx.id("ns-traffic-verticals-v2"),
          // Rolling: keeps the traffic cockpit's "recent delivery" view non-empty
          // no matter which day the seed actually runs.
          deliveredAt: new Date(ctx.now.getTime() - 2 * 86_400_000),
          destination: "Paid Social, Meta and Instagram",
          confirmationToken: "ns-confirm-verticals-001",
          confirmationSource: "manual",
          deliveredByUserId: ctx.userId,
          notes: "Fictional delivery confirmation.",
        },
      },
    ],

    rightsWindow: [
      {
        create: {
          id: ctx.id("ns-rights-window-hero"),
          deliverableId: ctx.id("deliverable-hero"),
          projectId,
          mediaScope: "Web + paid social",
          territory: "North America",
          // Noon UTC, like ctx.day(): it reads as Sep 4 in any workspace zone
          // from UTC-11 to UTC+11. Midnight UTC read as Sep 3 across the US.
          startsAt: d("2026-09-04T12:00:00.000Z"),
          endsAt: d("2027-09-04T12:00:00.000Z"),
          renewalTerms: "Renews by written agreement only.",
          notes: "12 months from first use, matching the talent usage terms.",
        },
      },
      {
        create: {
          id: ctx.id("ns-rights-window-verticals"),
          deliverableId: ctx.id("deliverable-verticals"),
          projectId,
          mediaScope: "Launch preview, organic social",
          territory: "North America",
          startsAt: d("2026-09-04T12:00:00.000Z"),
          // Rolling: always ends within the next 30 days of ctx.now, so the
          // traffic cockpit's expiring-soon view is never empty.
          endsAt: new Date(ctx.now.getTime() + 21 * 86_400_000),
          notes: "Preview window opened for launch monitoring.",
        },
      },
    ],

    // The 60, 30 and 7 day alerts the app writes with every window.
    expirationEvent: rightsWindowLookaheads(ctx, ["ns-rights-window-hero", "ns-rights-window-verticals"]),

    estimate: [
      {
        create: {
          id: ctx.id("ns-estimate"),
          briefId: ctx.id("ns-brief"),
          clientId,
          contactId,
          estimateNumber: "EX-NS-EST-001",
          projectId,
          title: "Northstar Launch Film: Guided Example Estimate",
          status: "ACCEPTED",
          shootDays: 2,
          shootStartDate: d("2026-08-18T12:00:00.000Z"),
          shootEndDate: d("2026-08-19T23:00:00.000Z"),
          validUntil: d("2026-07-15T17:00:00.000Z"),
          notes: "Accepted estimate; the working budget's contracted base carries this total forward.",
          totalCents: 16_200_000,
          // Both live links show on Live links: the client's estimate link
          // and a team review link.
          viewToken: ctx.viewToken(),
          shareToken: ctx.shareToken(),
          shareExpiresAt: ctx.day(30),
          createdAt: d("2026-07-11T15:00:00.000Z"),
        },
      },
    ],

    estimateLineItem: ([
      { key: "crew", name: "Production crew", category: "CREW", department: "Production", cents: 4_850_000 },
      { key: "gear", name: "Camera, lighting, grip and media", category: "GEAR", department: "Camera", cents: 2_150_000 },
      { key: "location", name: "Workshop, site services and parking", category: "LOCATION", department: "Location", cents: 875_000 },
      { key: "talent", name: "Host fee, travel, and wardrobe", category: "TALENT", department: "Talent", cents: 680_000 },
      { key: "post", name: "Edit, color, mix, captions, and masters", category: "POST", department: "Post", cents: 3_200_000 },
      { key: "fee", name: "Production fee and contingency", category: "PRODUCTION_FEE", department: "Finance", cents: 4_445_000 },
    ] as const).map((line, index) => ({
      create: {
        id: ctx.id(`ns-estimate-line-${line.key}`),
        estimateId: ctx.id("ns-estimate"),
        name: line.name,
        category: line.category,
        department: line.department,
        rateType: "FLAT",
        unitRateCents: line.cents,
        lineTotalCents: line.cents,
        sortOrder: index,
      },
    })),

    scopeChange: [
      {
        create: {
          id: ctx.id("ns-scope-change"),
          changeOrderId,
          description: "Add one 15-second 9:16 cutdown and one consolidated client review round.",
          delta: { deliverables: { add: ["Vertical cutdown #4"] }, reviewRounds: { add: 1 } },
        },
      },
    ],

    costExposure: [
      {
        create: {
          id: ctx.id("ns-cost-exposure-macro"),
          changeOrderId,
          label: "Additional macro lens rental",
          lowCents: 30_000,
          highCents: 40_000,
        },
      },
      {
        create: {
          id: ctx.id("ns-cost-exposure-editorial"),
          changeOrderId,
          label: "Extra review round, editorial time",
          lowCents: 100_000,
          highCents: 150_000,
        },
      },
    ],

    clientInvoice: [
      {
        create: {
          id: ctx.id("ns-client-invoice-balance"),
          number: "EX-NS-002",
          projectId,
          contactId,
          status: "sent",
          subtotalCents: 8_100_000,
          taxCents: 0,
          totalCents: 8_100_000,
          issuedAt: d("2026-09-04T17:00:00.000Z"),
          dueAt: d("2026-09-19T15:00:00.000Z"),
          notes: "Fictional final 50% balance, due after master approval.",
          memo: "Training example, no payment due.",
        },
      },
    ],

    clientInvoiceLineItem: [
      {
        create: {
          id: ctx.id("ns-invoice-line-balance"),
          invoiceId: ctx.id("ns-client-invoice-balance"),
          description: "Final 50% balance, Northstar Launch Film",
          quantity: new Prisma.Decimal(1),
          unitAmountCents: 8_100_000,
          amountCents: 8_100_000,
        },
      },
    ],

    reimbursableExpense: [
      {
        create: {
          id: ctx.id("ns-reimbursable-expendables"),
          projectId,
          description: "Expendables: gaff tape, sandbags, batteries",
          amountCents: 8_640,
          category: "Expendables",
          vendorName: "Dallas Grip Supply (Example)",
          incurredAt: d("2026-08-19T20:30:00.000Z"),
          receiptUrl: "/example-project/northstar/receipt-expendables.md",
          notes: "Fictional receipt still pending attachment to final actualization.",
          budgetLineItemId: ctx.id("budget-line-equipment"),
          createdByUserId: ctx.userId,
        },
      },
    ],

    document: [
      {
        create: {
          id: ctx.id("ns-document-deal-memo-dp"),
          templateId: ctx.templateIds["crew-deal-memo"],
          projectId,
          personId: ctx.id("person-dp"),
          projectCrewId: ctx.id(`project-crew-${ctx.id("crew-dp")}`),
          formData: { crewName: "Avery Brooks", role: "Director of Photography", rate: 2200, workDates: "Aug 18 to 19, 2026", terms: "Two consecutive shoot days in Dallas, TX. Kit fee paid separately." },
          recipientName: "Avery Brooks",
          recipientEmail: "avery.brooks@example.invalid",
          status: "COMPLETED",
          completedAt: d("2026-08-01T16:00:00.000Z"),
        },
      },
      {
        create: {
          id: ctx.id("ns-document-deal-memo-gaffer"),
          templateId: ctx.templateIds["crew-deal-memo"],
          projectId,
          personId: ctx.id("person-gaffer"),
          projectCrewId: ctx.id(`project-crew-${ctx.id("crew-gaffer")}`),
          formData: { crewName: "Jordan Lee", role: "Gaffer", rate: 950, workDates: "Aug 18 to 19, 2026", terms: "Two consecutive shoot days in Dallas, TX. Kit fee paid separately." },
          recipientName: "Jordan Lee",
          recipientEmail: "jordan.lee@example.invalid",
          status: "COMPLETED",
          completedAt: d("2026-08-01T16:00:00.000Z"),
        },
      },
      {
        create: {
          id: ctx.id("ns-document-deal-memo-sound"),
          templateId: ctx.templateIds["crew-deal-memo"],
          projectId,
          personId: ctx.id("person-sound"),
          projectCrewId: ctx.id(`project-crew-${ctx.id("crew-sound")}`),
          formData: { crewName: "Riley Morgan", role: "Production Sound Mixer", rate: 1100, workDates: "Aug 18 to 19, 2026", terms: "Two consecutive shoot days in Dallas, TX. Kit fee paid separately." },
          recipientName: "Riley Morgan",
          recipientEmail: "riley.morgan@example.invalid",
          status: "SENT",
        },
      },
      {
        create: {
          id: ctx.id("ns-document-talent-release"),
          templateId: ctx.templateIds["talent-release"],
          projectId,
          personId: ctx.id("person-host"),
          formData: { talentName: "Sofia Reyes", productionName: "Northstar Launch Film: Guided Example", shootDate: "2026-08-18", usageRights: "North America, 12 months from first use, organic and paid social plus brand website." },
          recipientName: "Sofia Reyes",
          recipientEmail: "sofia.reyes@example.invalid",
          status: "COMPLETED",
          completedAt: d("2026-07-20T16:00:00.000Z"),
        },
      },
      {
        create: {
          id: ctx.id("ns-document-nda-agency"),
          templateId: ctx.templateIds.nda,
          projectId,
          formData: { effectiveDate: "2026-06-15", receivingPartyName: "Field Notes Creative (Example)", scope: "Creative treatment, script, and cost details for the Northstar Launch Film, prior to public release." },
          recipientName: "Field Notes Creative (Example)",
          recipientEmail: "agency@example.invalid",
          status: "COMPLETED",
          completedAt: d("2026-06-16T16:00:00.000Z"),
        },
      },
      {
        create: {
          id: ctx.id("ns-document-crew-invoice-dp"),
          templateId: ctx.templateIds["crew-invoice"],
          projectId,
          personId: ctx.id("person-dp"),
          projectCrewId: ctx.id(`project-crew-${ctx.id("crew-dp")}`),
          formData: {
            role: "Director of Photography",
            workDates: "Aug 18 to 19, 2026",
            daysWorked: 2,
            dayRate: 2200,
            kitFee: 850,
            overtimeHours: 0,
            overtimeAmount: 0,
            perDiemTotal: 0,
            mileageReimbursement: 0,
            reimbursements: 0,
            totalPayment: 5_250,
            crewName: "Avery Brooks",
            invoiceNumber: "CINV-NS-DP-01",
            paymentMethod: "ACH",
            paymentDetails: "Direct deposit to account on file (fictional).",
          },
          recipientName: "Avery Brooks",
          recipientEmail: "avery.brooks@example.invalid",
          status: "SENT",
        },
      },
      {
        create: {
          id: ctx.id("ns-document-crew-invoice-gaffer"),
          templateId: ctx.templateIds["crew-invoice"],
          projectId,
          personId: ctx.id("person-gaffer"),
          projectCrewId: ctx.id(`project-crew-${ctx.id("crew-gaffer")}`),
          formData: {
            role: "Gaffer",
            workDates: "Aug 18 to 19, 2026",
            daysWorked: 2,
            dayRate: 950,
            kitFee: 350,
            overtimeHours: 0,
            overtimeAmount: 0,
            perDiemTotal: 0,
            mileageReimbursement: 0,
            reimbursements: 0,
            totalPayment: 2_250,
            crewName: "Jordan Lee",
            invoiceNumber: "CINV-NS-GAF-01",
            paymentMethod: "ACH",
            paymentDetails: "Direct deposit to account on file (fictional).",
          },
          recipientName: "Jordan Lee",
          recipientEmail: "jordan.lee@example.invalid",
          status: "COMPLETED",
          completedAt: d("2026-08-25T16:00:00.000Z"),
        },
      },
      {
        create: {
          id: ctx.id("ns-document-crew-invoice-sound"),
          templateId: ctx.templateIds["crew-invoice"],
          projectId,
          personId: ctx.id("person-sound"),
          projectCrewId: ctx.id(`project-crew-${ctx.id("crew-sound")}`),
          formData: {
            role: "Production Sound Mixer",
            workDates: "Aug 18 to 19, 2026",
            daysWorked: 2,
            dayRate: 1100,
            kitFee: 650,
            overtimeHours: 0,
            overtimeAmount: 0,
            perDiemTotal: 0,
            mileageReimbursement: 0,
            reimbursements: 0,
            totalPayment: 2_850,
            crewName: "Riley Morgan",
            invoiceNumber: "CINV-NS-SND-01",
            paymentMethod: "ACH",
            paymentDetails: "Direct deposit to account on file (fictional).",
          },
          recipientName: "Riley Morgan",
          recipientEmail: "riley.morgan@example.invalid",
          status: "SENT",
        },
      },
    ],

    permitRequirement: [
      {
        create: {
          id: ctx.id("ns-permit-requirement-coi"),
          permitId: ctx.id("permit"),
          label: "Certificate of insurance on file",
          sortOrder: 0,
          dueAt: d("2026-07-08T17:00:00.000Z"),
          completed: true,
          completedAt: d("2026-07-08T15:00:00.000Z"),
          notes: "Received from North Loop Workshop LLC before load-in.",
        },
      },
      {
        create: {
          id: ctx.id("ns-permit-requirement-agreement"),
          permitId: ctx.id("permit"),
          label: "Signed location agreement on file",
          sortOrder: 1,
          dueAt: d("2026-07-09T17:00:00.000Z"),
          completed: true,
          completedAt: d("2026-07-09T16:00:00.000Z"),
          notes: "Countersigned copy filed with production.",
        },
      },
      {
        create: {
          id: ctx.id("ns-permit-requirement-parking"),
          permitId: ctx.id("permit"),
          label: "Fire lane and parking sign-off",
          sortOrder: 2,
          dueAt: d("2026-08-15T17:00:00.000Z"),
          completed: false,
          notes: "Confirm with the location contact before crew call on Day 1.",
        },
      },
    ],

    insuranceRequest: [
      {
        create: {
          id: ctx.id("ns-insurance-request"),
          projectId,
          triggerKind: "location_requirement",
          description: "Certificate of insurance required by North Loop Workshop before load-in.",
          requestedAt: d("2026-07-06T15:00:00.000Z"),
          requestedByUserId: ctx.userId,
          notes: "Fictional insurance request that produced the certificate already on file.",
        },
      },
    ],

    vendorQuote: [
      {
        create: {
          id: ctx.id("ns-vendor-quote-camera"),
          vendorId: ctx.id("ns-vendor-camera"),
          projectId,
          quoteNumber: "Q-NS-CAM-01",
          status: "accepted",
          subtotalCents: 880_000,
          taxCents: 0,
          totalCents: 880_000,
          expiresAt: d("2026-08-01T00:00:00.000Z"),
          notes: "Fictional camera, lighting, and grip package quote for two shoot days.",
        },
      },
      {
        create: {
          id: ctx.id("ns-vendor-quote-catering"),
          vendorId: ctx.id("ns-vendor-catering"),
          projectId,
          quoteNumber: "Q-NS-CAT-01",
          status: "accepted",
          subtotalCents: 120_000,
          taxCents: 0,
          totalCents: 120_000,
          expiresAt: d("2026-08-01T00:00:00.000Z"),
          notes: "Fictional crew catering quote for two shoot days.",
        },
      },
    ],

    vendorQuoteLineItem: [
      {
        create: {
          id: ctx.id("ns-vendor-quote-line-camera"),
          quoteId: ctx.id("ns-vendor-quote-camera"),
          description: "Camera, lighting, and grip package, two shoot days",
          quantity: new Prisma.Decimal(2),
          unitRateCents: 440_000,
          lineTotalCents: 880_000,
        },
      },
      {
        create: {
          id: ctx.id("ns-vendor-quote-line-catering"),
          quoteId: ctx.id("ns-vendor-quote-catering"),
          description: "Crew lunch catering, two shoot days",
          quantity: new Prisma.Decimal(2),
          unitRateCents: 60_000,
          lineTotalCents: 120_000,
        },
      },
    ],

    vendorCommitment: [
      {
        create: {
          id: ctx.id("ns-vendor-commitment-camera"),
          vendorId: ctx.id("ns-vendor-camera"),
          projectId,
          status: "fulfilled",
          description: "Camera, lighting, and grip package for two shoot days",
          startDate: d("2026-08-18T12:00:00.000Z"),
          endDate: d("2026-08-19T23:00:00.000Z"),
          rateCents: 440_000,
          vendorQuoteId: ctx.id("ns-vendor-quote-camera"),
          notes: "Fictional commitment, fulfilled on schedule.",
        },
      },
      {
        create: {
          id: ctx.id("ns-vendor-commitment-catering"),
          vendorId: ctx.id("ns-vendor-catering"),
          projectId,
          status: "fulfilled",
          description: "Crew lunch catering for two shoot days",
          startDate: d("2026-08-18T12:00:00.000Z"),
          endDate: d("2026-08-19T23:00:00.000Z"),
          rateCents: 60_000,
          vendorQuoteId: ctx.id("ns-vendor-quote-catering"),
          notes: "Fictional commitment, fulfilled on schedule.",
        },
      },
    ],

    purchaseOrder: [
      {
        create: {
          id: ctx.id("ns-po-camera"),
          commitmentId: ctx.id("ns-vendor-commitment-camera"),
          projectId,
          number: "EX-NS-PO-001",
          status: "issued",
          amountCents: 880_000,
          issuedAt: d("2026-07-20T15:00:00.000Z"),
          issuedByUserId: ctx.userId,
          notes: "Fictional purchase order for the camera and lighting package.",
        },
      },
      {
        create: {
          id: ctx.id("ns-po-catering"),
          commitmentId: ctx.id("ns-vendor-commitment-catering"),
          projectId,
          number: "EX-NS-PO-002",
          status: "issued",
          amountCents: 120_000,
          issuedAt: d("2026-07-25T15:00:00.000Z"),
          issuedByUserId: ctx.userId,
          notes: "Fictional purchase order for crew catering.",
        },
      },
    ],

    vendorInvoice: [
      {
        create: {
          id: ctx.id("ns-vendor-invoice-camera"),
          purchaseOrderId: ctx.id("ns-po-camera"),
          vendorId: ctx.id("ns-vendor-camera"),
          invoiceNumber: "NTCG-1042",
          invoiceDate: d("2026-08-20T15:00:00.000Z"),
          dueDate: d("2026-09-05T15:00:00.000Z"),
          amountCents: 880_000,
          budgetLineItemId: ctx.id("budget-line-equipment"),
          notes: "Fictional final invoice for the camera and lighting package.",
        },
      },
      {
        create: {
          id: ctx.id("ns-vendor-invoice-catering"),
          purchaseOrderId: ctx.id("ns-po-catering"),
          vendorId: ctx.id("ns-vendor-catering"),
          invoiceNumber: "FKC-2208",
          invoiceDate: d("2026-08-20T15:00:00.000Z"),
          dueDate: d("2026-09-05T15:00:00.000Z"),
          amountCents: 120_000,
          notes: "Fictional final invoice for crew catering.",
        },
      },
    ],

    vendorPaymentStatus: [
      {
        create: {
          id: ctx.id("ns-vendor-payment-camera"),
          vendorInvoiceId: ctx.id("ns-vendor-invoice-camera"),
          state: "paid",
          paidAt: d("2026-09-02T15:00:00.000Z"),
          method: "ACH",
          reference: "NTCG-1042-PMT",
        },
      },
      {
        create: {
          id: ctx.id("ns-vendor-payment-catering"),
          vendorInvoiceId: ctx.id("ns-vendor-invoice-catering"),
          state: "paid",
          paidAt: d("2026-09-02T15:00:00.000Z"),
          method: "ACH",
          reference: "FKC-2208-PMT",
        },
      },
    ],

    crewInvoice: [
      {
        create: {
          id: ctx.id("ns-crew-invoice-dp"),
          documentId: ctx.id("ns-document-crew-invoice-dp"),
          crewMemberId: ctx.id("crew-dp"),
          paymentMethod: "ACH",
          paymentDetails: { notes: "Fictional ACH details on file." },
          status: "SENT",
        },
      },
      {
        create: {
          id: ctx.id("ns-crew-invoice-gaffer"),
          documentId: ctx.id("ns-document-crew-invoice-gaffer"),
          crewMemberId: ctx.id("crew-gaffer"),
          paymentMethod: "ACH",
          paymentDetails: { notes: "Fictional ACH details on file." },
          status: "PAID",
          paidAt: d("2026-08-26T15:00:00.000Z"),
          paidNote: "Fictional payroll run, first of two.",
        },
      },
      {
        create: {
          id: ctx.id("ns-crew-invoice-sound"),
          documentId: ctx.id("ns-document-crew-invoice-sound"),
          crewMemberId: ctx.id("crew-sound"),
          paymentMethod: "ACH",
          paymentDetails: { notes: "Fictional ACH details on file." },
          status: "SENT",
        },
      },
    ],

    hotCostSnapshot: [
      {
        create: {
          id: ctx.id("ns-hotcost-snapshot-day1"),
          projectId,
          capturedAt: d("2026-08-18T23:50:00.000Z"),
          capturedByUserId: ctx.userId,
          estimateTotalCents: 11_755_000,
          committedTotalCents: 8_555_000,
          actualTotalCents: 8_650_000,
          forecastTotalCents: 11_850_000,
          varianceTotalCents: 95_000,
          byDepartment: {
            B: { estimate: 48_500, committed: 48_500, actual: 49_100, forecast: 49_100, variance: 600 },
            G: { estimate: 21_500, committed: 21_500, actual: 21_850, forecast: 21_850, variance: 350 },
            F: { estimate: 8_750, committed: 8_750, actual: 8_750, forecast: 8_750, variance: 0 },
            C: { estimate: 6_800, committed: 6_800, actual: 6_800, forecast: 6_800, variance: 0 },
            H: { estimate: 32_000, committed: 0, actual: 0, forecast: 32_000, variance: 0 },
          },
          notes: "Fictional end-of-day-one snapshot. Post has not started actualizing yet.",
        },
      },
    ],

    commitmentLedgerEntry: [
      {
        create: {
          id: ctx.id("ns-ledger-commit-camera"),
          projectId,
          sourceType: "vendor_commitment",
          sourceId: ctx.id("ns-vendor-commitment-camera"),
          vendorCommitmentId: ctx.id("ns-vendor-commitment-camera"),
          lifecycleStage: "committed",
          department: "Camera/Lighting",
          label: "Camera and lighting package, two shoot days",
          amountCents: 880_000,
          occurredAt: d("2026-07-20T15:00:00.000Z"),
        },
      },
      {
        create: {
          id: ctx.id("ns-ledger-paid-camera"),
          projectId,
          sourceType: "vendor_invoice",
          sourceId: ctx.id("ns-vendor-invoice-camera"),
          vendorInvoiceId: ctx.id("ns-vendor-invoice-camera"),
          lifecycleStage: "paid",
          department: "Camera/Lighting",
          label: "North Texas Camera & Grip invoice NTCG-1042",
          amountCents: 880_000,
          occurredAt: d("2026-08-20T15:00:00.000Z"),
          paidAt: d("2026-09-02T15:00:00.000Z"),
        },
      },
      {
        create: {
          id: ctx.id("ns-ledger-commit-catering"),
          projectId,
          sourceType: "vendor_commitment",
          sourceId: ctx.id("ns-vendor-commitment-catering"),
          vendorCommitmentId: ctx.id("ns-vendor-commitment-catering"),
          lifecycleStage: "committed",
          department: "Production",
          label: "Crew catering, two shoot days",
          amountCents: 120_000,
          occurredAt: d("2026-07-25T15:00:00.000Z"),
        },
      },
      {
        create: {
          id: ctx.id("ns-ledger-paid-catering"),
          projectId,
          sourceType: "vendor_invoice",
          sourceId: ctx.id("ns-vendor-invoice-catering"),
          vendorInvoiceId: ctx.id("ns-vendor-invoice-catering"),
          lifecycleStage: "paid",
          department: "Production",
          label: "Fictional Kitchen Catering invoice FKC-2208",
          amountCents: 120_000,
          occurredAt: d("2026-08-20T15:00:00.000Z"),
          paidAt: d("2026-09-02T15:00:00.000Z"),
        },
      },
      {
        create: {
          id: ctx.id("ns-ledger-hotcost-macro"),
          projectId,
          sourceType: "hot_cost",
          sourceId: ctx.id("hot-cost"),
          hotCostEntryId: ctx.id("hot-cost"),
          lifecycleStage: "paid",
          department: "Camera",
          label: "Additional macro lens (approved hot cost)",
          amountCents: 35_000,
          occurredAt: d("2026-08-18T14:45:00.000Z"),
          paidAt: d("2026-08-18T15:00:00.000Z"),
        },
      },
      {
        create: {
          id: ctx.id("ns-ledger-crew-invoice-dp"),
          projectId,
          sourceType: "crew_invoice",
          sourceId: ctx.id("ns-crew-invoice-dp"),
          crewInvoiceId: ctx.id("ns-crew-invoice-dp"),
          lifecycleStage: "invoiced",
          department: "Camera",
          label: "Avery Brooks day rate and kit fee, two days",
          amountCents: 525_000,
          occurredAt: d("2026-08-20T15:00:00.000Z"),
        },
      },
      {
        create: {
          id: ctx.id("ns-ledger-crew-invoice-gaffer"),
          projectId,
          sourceType: "crew_invoice",
          sourceId: ctx.id("ns-crew-invoice-gaffer"),
          crewInvoiceId: ctx.id("ns-crew-invoice-gaffer"),
          lifecycleStage: "paid",
          department: "Lighting",
          label: "Jordan Lee day rate and kit fee, two days",
          amountCents: 225_000,
          occurredAt: d("2026-08-20T15:00:00.000Z"),
          paidAt: d("2026-08-26T15:00:00.000Z"),
        },
      },
      {
        create: {
          id: ctx.id("ns-ledger-crew-invoice-sound"),
          projectId,
          sourceType: "crew_invoice",
          sourceId: ctx.id("ns-crew-invoice-sound"),
          crewInvoiceId: ctx.id("ns-crew-invoice-sound"),
          lifecycleStage: "invoiced",
          department: "Sound",
          label: "Riley Morgan day rate and kit fee, two days",
          amountCents: 285_000,
          occurredAt: d("2026-08-20T15:00:00.000Z"),
        },
      },
    ],

    revenueLedgerEntry: [
      {
        create: {
          id: ctx.id("ns-revenue-deposit"),
          projectId,
          sourceType: "client_invoice",
          sourceId: ctx.id("client-invoice"),
          clientInvoiceId: ctx.id("client-invoice"),
          lifecycleStage: "paid",
          label: "50% production deposit (DEMO-INV-001)",
          amountCents: 8_100_000,
          occurredAt: d("2026-07-24T15:00:00.000Z"),
          paidAt: d("2026-07-24T15:00:00.000Z"),
        },
      },
      {
        create: {
          id: ctx.id("ns-revenue-balance"),
          projectId,
          sourceType: "client_invoice",
          sourceId: ctx.id("ns-client-invoice-balance"),
          clientInvoiceId: ctx.id("ns-client-invoice-balance"),
          lifecycleStage: "invoiced",
          label: "Final 50% balance (EX-NS-002)",
          amountCents: 8_100_000,
          occurredAt: d("2026-09-04T17:00:00.000Z"),
          expectedAt: d("2026-09-19T15:00:00.000Z"),
        },
      },
      {
        create: {
          id: ctx.id("ns-revenue-milestone"),
          projectId,
          sourceType: "funding_milestone",
          sourceId: ctx.id("funding-delivery"),
          fundingMilestoneId: ctx.id("funding-delivery"),
          // Expected, the stage the milestones API writes when a milestone is
          // created. The balance it funds is billed by EX-NS-002 above, and
          // Project Financials counts that invoice from ClientInvoice. As
          // `invoiced` this row billed the same $81,000 a second time, and the
          // Wrap page read "Still Needs Billing: -$81,000.00".
          lifecycleStage: "expected",
          label: "Final master approved milestone",
          amountCents: 8_100_000,
          occurredAt: d("2026-09-04T17:00:00.000Z"),
          expectedAt: d("2026-09-04T17:00:00.000Z"),
        },
      },
    ],

    actualizationEntry: [
      {
        create: {
          id: ctx.id("ns-actualization-camera"),
          projectId,
          budgetLineItemId: ctx.id("budget-line-equipment"),
          vendorInvoiceId: ctx.id("ns-vendor-invoice-camera"),
          department: "Camera/Lighting",
          label: "Camera and lighting rental, actualized",
          estimateCents: 2_150_000,
          actualCents: 2_185_000,
          varianceCents: 35_000,
          status: "reconciled",
          reconciledAt: d("2026-09-02T15:00:00.000Z"),
          reconciledByUserId: ctx.userId,
        },
      },
      {
        create: {
          id: ctx.id("ns-actualization-catering"),
          projectId,
          vendorInvoiceId: ctx.id("ns-vendor-invoice-catering"),
          department: "Production",
          label: "Crew catering, actualized",
          estimateCents: 120_000,
          actualCents: 120_000,
          varianceCents: 0,
          status: "reconciled",
          reconciledAt: d("2026-09-02T15:00:00.000Z"),
          reconciledByUserId: ctx.userId,
        },
      },
      {
        create: {
          id: ctx.id("ns-actualization-expendables"),
          projectId,
          budgetLineItemId: ctx.id("budget-line-equipment"),
          reimbursableExpenseId: ctx.id("ns-reimbursable-expendables"),
          department: "Camera",
          label: "Expendables receipt, pending actualization",
          estimateCents: 10_000,
          actualCents: 8_640,
          varianceCents: -1_360,
          status: "open",
        },
      },
    ],

    portalTask: [
      {
        create: {
          id: ctx.id("ns-portal-task-bts-clips"),
          projectId,
          title: "Send the raw Day 2 behind-the-scenes clips",
          description: "Please share the unedited behind-the-scenes clips from Day 2 so our social team can post them alongside the host's Reel.",
          status: "todo",
          createdBy: "client",
          createdByName: "Maya Chen",
          assignedTo: "producer",
          priority: "normal",
          dueDate: d("2026-09-10T17:00:00.000Z"),
        },
      },
    ],

    portalAsset: [
      {
        create: {
          id: ctx.id("ns-portal-asset-frame"),
          projectId,
          stage: "client_review",
          fileName: "northstar_hero_frame_grab.jpg",
          fileSize: 275_581,
          fileType: "image/jpeg",
          blobUrl: "/example-project/northstar/hero-frame-grab.jpg",
          uploadedBy: "producer",
          uploadedByName: "Production Engine",
        },
      },
      {
        create: {
          id: ctx.id("ns-portal-asset-review-link"),
          projectId,
          stage: "client_review",
          fileName: "northstar_hero_review_link.html",
          fileSize: 1_100,
          fileType: "text/html",
          blobUrl: "/example-project/northstar/hero-review-link.html",
          uploadedBy: "producer",
          uploadedByName: "Production Engine",
        },
      },
    ],

    clientAccessCode: [
      {
        create: {
          id: ctx.id("ns-client-access-code"),
          code: ctx.accessCode(),
          projectId,
          label: "Maya Chen, client portal access",
          expiresAt: ctx.day(90),
          maxUses: 25,
          useCount: 4,
        },
      },
    ],

    clientUser: [
      {
        create: {
          id: ctx.id("ns-client-user-maya"),
          email: "maya.chen@northstar-home-energy.example",
          name: "Maya Chen",
          company: "Northstar Home Energy (Example)",
          role: "primary",
          passwordHash: null,
          lastLoginAt: new Date(ctx.now.getTime() - 3 * 86_400_000),
        },
      },
      {
        create: {
          id: ctx.id("ns-client-user-jamie"),
          email: "jamie.cole@northstar-home-energy.example",
          name: "Jamie Cole (Example)",
          company: "Northstar Home Energy (Example)",
          role: "primary",
          passwordHash: null,
          lastLoginAt: new Date(ctx.now.getTime() - 10 * 86_400_000),
        },
      },
    ],

    clientProjectAccess: [
      {
        create: {
          id: ctx.id("ns-client-project-access-maya"),
          clientUserId: ctx.id("ns-client-user-maya"),
          projectId,
          role: "viewer",
        },
      },
      {
        create: {
          id: ctx.id("ns-client-project-access-jamie"),
          clientUserId: ctx.id("ns-client-user-jamie"),
          projectId,
          role: "viewer",
        },
      },
    ],

    vendorCloseout: [
      {
        create: {
          id: ctx.id("ns-vendor-closeout-camera"),
          vendorCommitmentId: ctx.id("ns-vendor-commitment-camera"),
          state: "closed",
          finalInvoiceCents: 880_000,
          expectedVsActualCents: 0,
          closedByUserId: ctx.userId,
          closedAt: d("2026-09-02T15:00:00.000Z"),
          notes: "Fictional closeout, invoice matched the purchase order.",
        },
      },
      {
        create: {
          id: ctx.id("ns-vendor-closeout-catering"),
          vendorCommitmentId: ctx.id("ns-vendor-commitment-catering"),
          state: "closed",
          finalInvoiceCents: 120_000,
          expectedVsActualCents: 0,
          closedByUserId: ctx.userId,
          closedAt: d("2026-09-02T15:00:00.000Z"),
          notes: "Fictional closeout, invoice matched the purchase order.",
        },
      },
    ],

    payrollCloseout: [
      {
        create: {
          id: ctx.id("ns-payroll-closeout"),
          projectId,
          state: "payroll_issued",
          payrollVendorName: "Fictional Payroll Co (Example)",
          totalPaidCents: 225_000,
          timecardsFinalizedAt: d("2026-08-20T12:00:00.000Z"),
          payrollIssuedAt: d("2026-08-25T12:00:00.000Z"),
          notes: "Two of three crew invoices still outstanding pending the next payroll run.",
        },
      },
    ],
  };
};
