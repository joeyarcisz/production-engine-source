import type { LocationStatus, ProjectLocationStatus } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { logError } from "@/lib/logger";
import { logCopilotActivity } from "./copilot-audit";

type RiskProfile = "standard" | "elevated" | "unknown";

interface EmergencyFacility {
  name: string;
  address: string;
  phone: string;
  city: string;
  state: string;
  lat: number;
  lng: number;
  trauma: boolean;
  source: string;
}

const CONFIRMED_PROJECT_LOCATION_STATUSES: ProjectLocationStatus[] = ["CONFIRMED", "HOLD"];
const CONFIRMED_LOCATION_STATUSES: LocationStatus[] = ["CONFIRMED", "CONTRACTED"];

const EMERGENCY_FACILITIES: EmergencyFacility[] = [
  {
    name: "JPS Hospital Emergency Department",
    address: "1500 S Main St, Fort Worth, TX 76104",
    phone: "(817) 702-3431",
    city: "Fort Worth",
    state: "TX",
    lat: 32.7282,
    lng: -97.3267,
    trauma: true,
    source: "internal_seeded_emergency_facility_directory",
  },
  {
    name: "Parkland Memorial Hospital Emergency Department",
    address: "5200 Harry Hines Blvd, Dallas, TX 75235",
    phone: "(214) 590-8000",
    city: "Dallas",
    state: "TX",
    lat: 32.8114,
    lng: -96.8387,
    trauma: true,
    source: "internal_seeded_emergency_facility_directory",
  },
  {
    name: "Dell Seton Medical Center Emergency Department",
    address: "1500 Red River St, Austin, TX 78701",
    phone: "(512) 324-7000",
    city: "Austin",
    state: "TX",
    lat: 30.2769,
    lng: -97.7338,
    trauma: true,
    source: "internal_seeded_emergency_facility_directory",
  },
  {
    name: "Ben Taub Hospital Emergency Center",
    address: "1504 Ben Taub Loop, Houston, TX 77030",
    phone: "(713) 873-2000",
    city: "Houston",
    state: "TX",
    lat: 29.7107,
    lng: -95.3957,
    trauma: true,
    source: "internal_seeded_emergency_facility_directory",
  },
  {
    name: "University Hospital Emergency Department",
    address: "4502 Medical Dr, San Antonio, TX 78229",
    phone: "(210) 358-4000",
    city: "San Antonio",
    state: "TX",
    lat: 29.5075,
    lng: -98.5761,
    trauma: true,
    source: "internal_seeded_emergency_facility_directory",
  },
  {
    name: "Texas Health Presbyterian Hospital Denton Emergency Room",
    address: "3000 N I-35, Denton, TX 76201",
    phone: "(940) 898-7000",
    city: "Denton",
    state: "TX",
    lat: 33.2324,
    lng: -97.1708,
    trauma: false,
    source: "internal_seeded_emergency_facility_directory",
  },
  {
    name: "Medical City Plano Emergency Room",
    address: "3901 W 15th St, Plano, TX 75075",
    phone: "(972) 596-6800",
    city: "Plano",
    state: "TX",
    lat: 33.0205,
    lng: -96.7663,
    trauma: true,
    source: "internal_seeded_emergency_facility_directory",
  },
  {
    name: "Baylor Scott & White Medical Center - Grapevine Emergency Department",
    address: "1650 W College St, Grapevine, TX 76051",
    phone: "(817) 481-1588",
    city: "Grapevine",
    state: "TX",
    lat: 32.9341,
    lng: -97.0947,
    trauma: false,
    source: "internal_seeded_emergency_facility_directory",
  },
];

function parseGps(value: string | null | undefined): { lat: number; lng: number } | null {
  if (!value) return null;
  const match = value.match(/(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)/);
  if (!match) return null;
  const lat = Number(match[1]);
  const lng = Number(match[2]);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  return { lat, lng };
}

function distanceMiles(a: { lat: number; lng: number }, b: { lat: number; lng: number }) {
  const radiusMiles = 3958.8;
  const toRad = (value: number) => (value * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const lat1 = toRad(a.lat);
  const lat2 = toRad(b.lat);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) ** 2;
  return 2 * radiusMiles * Math.asin(Math.sqrt(h));
}

function textHasElevatedRisk(value: string) {
  return /\b(pyro|firearm|weapon|stunt|drone|water|boat|vehicle|minor|child talent|hazmat|smoke|flame|explosion|helicopter)\b/i.test(value);
}

function inferRiskProfile(project: {
  name: string;
  description: string | null;
  notes: string | null;
  projectType: string | null;
  deliverableNotes: string | null;
}, risks: Array<{ severity: string; description: string; mitigation: string; status: string }>): RiskProfile {
  if (risks.some((risk) => /high|critical/i.test(risk.severity))) return "elevated";
  if (risks.some((risk) => textHasElevatedRisk(`${risk.description} ${risk.mitigation}`))) return "elevated";
  const projectText = [project.name, project.description, project.notes, project.projectType, project.deliverableNotes]
    .filter(Boolean)
    .join(" ");
  if (textHasElevatedRisk(projectText)) return "elevated";
  if (projectText.trim() || risks.length > 0) return "standard";
  return "unknown";
}

function selectFacility(params: {
  location: {
    city: string | null;
    state: string | null;
    gps: string | null;
    address: string | null;
  };
  riskProfile: RiskProfile;
}) {
  const state = params.location.state?.trim().toUpperCase();
  const city = params.location.city?.trim().toLowerCase();
  const origin = parseGps(params.location.gps);
  const eligible = EMERGENCY_FACILITIES.filter((facility) => {
    if (state && facility.state !== state) return false;
    if (params.riskProfile === "elevated" && !facility.trauma) return false;
    return true;
  });

  if (origin) {
    return eligible
      .map((facility) => ({
        facility,
        distance: distanceMiles(origin, facility),
        confidence: "high" as const,
      }))
      .sort((a, b) => a.distance - b.distance)[0] ?? null;
  }

  const cityMatches = eligible.filter((facility) => facility.city.toLowerCase() === city);
  if (cityMatches.length > 0) {
    return {
      facility: cityMatches[0],
      distance: null,
      confidence: "medium" as const,
    };
  }

  return null;
}

export async function resolveEmergencyHospitalForProject(params: {
  projectId: string;
  userRequest?: string | null;
  confirmedRiskProfile?: Exclude<RiskProfile, "unknown">;
  tool?: string;
}) {
  const project = await prisma.project.findFirst({
    where: { id: params.projectId, deletedAt: null },
    select: {
      id: true,
      tenantId: true,
      name: true,
      description: true,
      notes: true,
      projectType: true,
      deliverableNotes: true,
      safetyPlan: {
        include: {
          risks: {
            select: {
              severity: true,
              description: true,
              mitigation: true,
              status: true,
            },
          },
        },
      },
      projectLocations: {
        include: {
          location: true,
        },
        orderBy: { createdAt: "asc" },
      },
    },
  });

  if (!project) {
    return {
      status: "failed" as const,
      reason: "Project not found",
    };
  }

  const confirmedLocation = project.projectLocations.find((projectLocation) =>
    CONFIRMED_PROJECT_LOCATION_STATUSES.includes(projectLocation.status) ||
    CONFIRMED_LOCATION_STATUSES.includes(projectLocation.location.status),
  );

  if (!confirmedLocation) {
    await logCopilotActivity({
      projectId: params.projectId,
      userRequest: params.userRequest,
      action: "resolve_emergency_hospital",
      tool: params.tool ?? "resolve_emergency_hospital",
      authorityLevel: "L3",
      status: "needs_source_data",
      confirmationRequired: false,
      reason: "No confirmed project location is available for hospital selection.",
    }).catch((e) =>
      logError(
        {
          route: "emergency-facilities:logCopilotActivity:needs_source_data:no_location",
          projectId: params.projectId,
        },
        e,
      ),
    );
    return {
      status: "needs_source_data" as const,
      reason: "Set a confirmed project location so the Copilot can compute an emergency hospital.",
      nextAction: "set_location" as const,
    };
  }

  const inferredRiskProfile = inferRiskProfile(project, project.safetyPlan?.risks ?? []);
  const riskProfile = params.confirmedRiskProfile ?? inferredRiskProfile;

  if (riskProfile === "unknown") {
    return {
      status: "needs_confirmation" as const,
      reason: "Risk profile is unknown. Confirm standard or elevated risk before writing safety-critical hospital fields.",
      recommendation: {
        location: confirmedLocation.location.name,
        choices: ["standard", "elevated"] as const,
      },
    };
  }

  const selection = selectFacility({
    location: confirmedLocation.location,
    riskProfile,
  });

  if (!selection) {
    await logCopilotActivity({
      projectId: params.projectId,
      userRequest: params.userRequest,
      action: "resolve_emergency_hospital",
      tool: params.tool ?? "resolve_emergency_hospital",
      authorityLevel: "L3",
      status: "needs_source_data",
      confirmationRequired: false,
      reason: "No internal emergency facility directory match exists for the confirmed location.",
    }).catch((e) =>
      logError(
        {
          route: "emergency-facilities:logCopilotActivity:needs_source_data:no_facility_match",
          projectId: params.projectId,
        },
        e,
      ),
    );
    return {
      status: "needs_source_data" as const,
      reason: "No matching emergency facility exists in the internal facility directory for the confirmed location.",
      nextAction: "choose_hospital_manually" as const,
    };
  }

  const distance =
    selection.distance == null
      ? `${selection.facility.city}, ${selection.facility.state} emergency facility`
      : `${selection.distance.toFixed(selection.distance < 10 ? 1 : 0)} mi`;
  const oldPlan = project.safetyPlan;
  const notes = [
    oldPlan?.notes?.trim(),
    `Copilot selected ${selection.facility.trauma ? "trauma-capable " : ""}emergency facility from ${selection.facility.source}. Verify against final call sheet routing before external distribution.`,
  ]
    .filter(Boolean)
    .join("\n\n");

  const safetyPlan = oldPlan
    ? await prisma.safetyPlan.update({
        where: { projectId: params.projectId },
        data: {
          hospitalName: selection.facility.name,
          hospitalAddress: selection.facility.address,
          hospitalPhone: selection.facility.phone,
          hospitalDistance: distance,
          notes,
        },
      })
    : await prisma.safetyPlan.create({
        data: {
          tenantId: project.tenantId,
          projectId: params.projectId,
          hospitalName: selection.facility.name,
          hospitalAddress: selection.facility.address,
          hospitalPhone: selection.facility.phone,
          hospitalDistance: distance,
          notes,
        },
      });

  await logCopilotActivity({
    projectId: params.projectId,
    userRequest: params.userRequest,
    action: "resolve_emergency_hospital",
    tool: params.tool ?? "resolve_emergency_hospital",
    authorityLevel: riskProfile === "elevated" ? "L4" : "L3",
    status: selection.confidence === "high" ? "completed" : "completed_with_caveat",
    confirmationRequired: params.confirmedRiskProfile !== undefined,
    fieldsChanged: [
      { field: "safetyPlan.hospitalName", oldValue: oldPlan?.hospitalName ?? null, newValue: safetyPlan.hospitalName },
      { field: "safetyPlan.hospitalAddress", oldValue: oldPlan?.hospitalAddress ?? null, newValue: safetyPlan.hospitalAddress },
      { field: "safetyPlan.hospitalPhone", oldValue: oldPlan?.hospitalPhone ?? null, newValue: safetyPlan.hospitalPhone },
      { field: "safetyPlan.hospitalDistance", oldValue: oldPlan?.hospitalDistance ?? null, newValue: safetyPlan.hospitalDistance },
    ],
    reason: `Selected ${selection.facility.name} for ${confirmedLocation.location.name}; risk profile ${riskProfile}; confidence ${selection.confidence}.`,
  });

  await prisma.projectBlocker.updateMany({
    where: {
      projectId: params.projectId,
      findingKey: "blocker_blocker_missing_hospital",
      status: "open",
    },
    data: { status: "resolved" },
  });

  return {
    status: selection.confidence === "high" ? "completed" as const : "completed_with_caveat" as const,
    safetyPlanId: safetyPlan.id,
    hospital: {
      name: safetyPlan.hospitalName,
      address: safetyPlan.hospitalAddress,
      phone: safetyPlan.hospitalPhone,
      distance: safetyPlan.hospitalDistance,
    },
    source: selection.facility.source,
    riskProfile,
    confidence: selection.confidence,
    caveat: "Verify routing and current facility details before sending external call sheets.",
  };
}

export function hospitalActionCaveat() {
  return "Uses the internal seeded emergency facility directory; verify before external distribution.";
}
