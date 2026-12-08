/**
 * GENERATED FILE. Do not edit by hand.
 *
 * Regenerate with:
 *   npx tsx scripts/build-blinkbid-calibration.ts
 *
 * Source:
 *   data/blinkbid/blinkbid-estimate-extracts-2016-2026.jsonl
 *
 * Deterministic: no timestamps, stable alphabetical archetype keys,
 * frequency-then-alphabetical mechanics/terms. Re-running the script
 * must produce a byte-identical file.
 */

export const BLINKBID_ARCHETYPE_BANDS = {
  "automotive_boat_vehicle": {
    archetype: "automotive_boat_vehicle",
    records: 19,
    minTotal: 600,
    p25Total: 1975,
    medianTotal: 3518,
    p75Total: 8694,
    maxTotal: 65750,
    commonMechanics: ["location_access", "product_context", "usage_rights", "cancellation_terms", "actual_expenses", "payment_terms", "travel", "weather_hold"],
    commonTerms: ["14 day estimate validity", "48 hour 50 percent cancellation", "72 hour 25 percent cancellation", "final billing actual expenses", "rights reserved unless granted", "24 hour 100 percent cancellation"],
  },
  "camera_ge_lighting_grip": {
    archetype: "camera_ge_lighting_grip",
    records: 29,
    minTotal: 445,
    p25Total: 1500,
    medianTotal: 2575,
    p75Total: 6550,
    maxTotal: 12790,
    commonMechanics: ["equipment_rate_evidence", "labor_equipment_decoupling", "owned_gear_value", "cancellation_terms", "usage_rights", "actual_expenses", "location_access", "payment_terms"],
    commonTerms: ["14 day estimate validity", "48 hour 50 percent cancellation", "72 hour 25 percent cancellation", "signed estimate due on booking", "24 hour 100 percent cancellation", "final billing actual expenses"],
  },
  "commercial_production": {
    archetype: "commercial_production",
    records: 46,
    minTotal: 450,
    p25Total: 1818,
    medianTotal: 3050,
    p75Total: 7797,
    maxTotal: 66215,
    commonMechanics: ["production_fee_markup", "scenario_pricing", "usage_rights", "actual_expenses", "cancellation_terms", "location_access", "payment_terms", "travel"],
    commonTerms: ["14 day estimate validity", "48 hour 50 percent cancellation", "72 hour 25 percent cancellation", "rights reserved unless granted", "final billing actual expenses", "24 hour 100 percent cancellation"],
  },
  "cpg_food_beverage": {
    archetype: "cpg_food_beverage",
    records: 5,
    minTotal: 1000,
    p25Total: 1220,
    medianTotal: 2200,
    p75Total: 4190,
    maxTotal: 6400,
    commonMechanics: ["art_department", "product_beauty", "usage_rights", "actual_expenses", "cancellation_terms", "location_access", "travel", "payment_terms"],
    commonTerms: ["14 day estimate validity", "48 hour 50 percent cancellation", "72 hour 25 percent cancellation", "24 hour 100 percent cancellation", "final billing actual expenses", "rights reserved unless granted"],
  },
  "drone_aerial": {
    archetype: "drone_aerial",
    records: 11,
    minTotal: 1050,
    p25Total: 2211,
    medianTotal: 4000,
    p75Total: 7255,
    maxTotal: 10812,
    commonMechanics: ["contingency", "faa_drone", "insurance", "weather_hold", "actual_expenses", "cancellation_terms", "location_access", "travel"],
    commonTerms: ["14 day estimate validity", "48 hour 50 percent cancellation", "72 hour 25 percent cancellation", "24 hour 100 percent cancellation", "final billing actual expenses", "rights reserved unless granted"],
  },
  "event_conference": {
    archetype: "event_conference",
    records: 10,
    minTotal: 1500,
    p25Total: 2105,
    medianTotal: 2890,
    p75Total: 4513,
    maxTotal: 11000,
    commonMechanics: ["audio_quality", "rush_turnaround", "venue_access", "payment_terms", "usage_rights", "cancellation_terms", "historical_actual", "lean_crew"],
    commonTerms: ["14 day estimate validity", "48 hour 50 percent cancellation", "72 hour 25 percent cancellation", "sales tax 0 percent", "signed estimate due on booking", "24 hour 100 percent cancellation"],
  },
  "fashion_stills": {
    archetype: "fashion_stills",
    records: 16,
    minTotal: 900,
    p25Total: 1463,
    medianTotal: 1810,
    p75Total: 2434,
    maxTotal: 7045,
    commonMechanics: ["stills_retouching", "talent_releases", "usage_rights", "actual_expenses", "cancellation_terms", "lean_crew", "lighting_grip", "sound"],
    commonTerms: ["14 day estimate validity", "48 hour 50 percent cancellation", "72 hour 25 percent cancellation", "24 hour 100 percent cancellation", "final billing actual expenses", "rights reserved unless granted"],
  },
  "general_commercial_service": {
    archetype: "general_commercial_service",
    records: 66,
    minTotal: 300,
    p25Total: 1086,
    medianTotal: 1975,
    p75Total: 3873,
    maxTotal: 15805,
    commonMechanics: ["cancellation_terms", "actual_expenses", "usage_rights", "payment_terms", "sales_tax"],
    commonTerms: ["14 day estimate validity", "48 hour 50 percent cancellation", "72 hour 25 percent cancellation", "final billing actual expenses", "rights reserved unless granted", "24 hour 100 percent cancellation"],
  },
  "healthcare_medical": {
    archetype: "healthcare_medical",
    records: 10,
    minTotal: 500,
    p25Total: 2300,
    medianTotal: 3488,
    p75Total: 5458,
    maxTotal: 5508,
    commonMechanics: ["approval_chain", "regulated_review", "release_chain", "usage_rights", "actual_expenses", "cancellation_terms", "location_access", "travel"],
    commonTerms: ["14 day estimate validity", "24 hour 100 percent cancellation", "48 hour 50 percent cancellation", "72 hour 25 percent cancellation", "final billing actual expenses", "rights reserved unless granted"],
  },
  "hospitality_travel_tourism": {
    archetype: "hospitality_travel_tourism",
    records: 29,
    minTotal: 600,
    p25Total: 3316,
    medianTotal: 5800,
    p75Total: 9504,
    maxTotal: 12229,
    commonMechanics: ["food_beverage", "location_access", "weather_hold", "actual_expenses", "travel", "usage_rights", "cancellation_terms", "coverage_density"],
    commonTerms: ["14 day estimate validity", "48 hour 50 percent cancellation", "72 hour 25 percent cancellation", "24 hour 100 percent cancellation", "final billing actual expenses", "rights reserved unless granted"],
  },
  "interview_broll": {
    archetype: "interview_broll",
    records: 26,
    minTotal: 450,
    p25Total: 1522,
    medianTotal: 2225,
    p75Total: 3519,
    maxTotal: 7578,
    commonMechanics: ["lean_crew", "lighting_grip", "sound", "usage_rights", "actual_expenses", "location_access", "cancellation_terms", "travel"],
    commonTerms: ["14 day estimate validity", "48 hour 50 percent cancellation", "72 hour 25 percent cancellation", "rights reserved unless granted", "24 hour 100 percent cancellation", "final billing actual expenses"],
  },
  "invoice_quick_estimate": {
    archetype: "invoice_quick_estimate",
    records: 35,
    minTotal: 445,
    p25Total: 1400,
    medianTotal: 2000,
    p75Total: 3950,
    maxTotal: 18514,
    commonMechanics: ["historical_actual", "package_pricing", "payment_terms", "cancellation_terms", "usage_rights", "location_access", "actual_expenses", "production_fee_markup"],
    commonTerms: ["14 day estimate validity", "48 hour 50 percent cancellation", "72 hour 25 percent cancellation", "signed estimate due on booking", "rights reserved unless granted", "24 hour 100 percent cancellation"],
  },
  "sports_action": {
    archetype: "sports_action",
    records: 24,
    minTotal: 500,
    p25Total: 1690,
    medianTotal: 3048,
    p75Total: 5890,
    maxTotal: 14456,
    commonMechanics: ["coverage_density", "multi_camera", "safety", "actual_expenses", "cancellation_terms", "usage_rights", "location_access", "travel"],
    commonTerms: ["14 day estimate validity", "48 hour 50 percent cancellation", "72 hour 25 percent cancellation", "24 hour 100 percent cancellation", "final billing actual expenses", "rights reserved unless granted"],
  },
  "travel_location": {
    archetype: "travel_location",
    records: 74,
    minTotal: 361,
    p25Total: 1244,
    medianTotal: 2529,
    p75Total: 5458,
    maxTotal: 12229,
    commonMechanics: ["actual_expenses", "location_access", "travel", "usage_rights", "cancellation_terms", "weather_hold", "food_beverage", "payment_terms"],
    commonTerms: ["14 day estimate validity", "48 hour 50 percent cancellation", "72 hour 25 percent cancellation", "rights reserved unless granted", "24 hour 100 percent cancellation", "final billing actual expenses"],
  },
} as {
  [archetype: string]: {
    archetype: string;
    records: number;
    minTotal: number;
    p25Total: number;
    medianTotal: number;
    p75Total: number;
    maxTotal: number;
    commonMechanics: string[];
    commonTerms: string[];
  };
};
