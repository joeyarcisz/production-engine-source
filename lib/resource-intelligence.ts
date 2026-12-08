type NullableString = string | null | undefined;

export type ResourceTone = "good" | "watch" | "danger" | "neutral";

export interface LocationIntelInput {
  title: string;
  description?: NullableString;
  shortDescription?: NullableString;
  locationType?: NullableString;
  city?: NullableString;
  state?: NullableString;
  source?: NullableString;
  amenities?: string[];
  commercialFilmAllowed?: boolean | null;
  commercialPhotoAllowed?: boolean | null;
  hourlyCents?: number | null;
  dailyCents?: number | null;
  halfDayCents?: number | null;
  squareFeet?: number | null;
  maxAttendees?: number | null;
  ceilingHeightFt?: number | null;
  tier?: number | null;
  hostName?: NullableString;
  email?: NullableString;
  phone?: NullableString;
  website?: NullableString;
  addressIsExact?: boolean | null;
}

export interface VendorIntelInput {
  name: string;
  category?: NullableString;
  city?: NullableString;
  state?: NullableString;
  email?: NullableString;
  phone?: NullableString;
  website?: NullableString;
  notes?: NullableString;
  preferred?: boolean | null;
  serviceLanePrimary?: NullableString;
  serviceLaneSecondary?: NullableString;
  coverageType?: NullableString;
  pricingVisibility?: NullableString;
  bookingChannelType?: NullableString;
  preferredBidEntryPath?: NullableString;
  proofOfCommercialFocus?: NullableString;
  rankingScore?: number | null;
  nationalScopeScore?: number | null;
  serviceBreadthScore?: number | null;
  commercialRelevanceScore?: number | null;
  pricingVisibilityScore?: number | null;
  contactDirectnessScore?: number | null;
  categoryRef?: { name?: NullableString } | null;
}

export interface VendorMemoryInput {
  quotes?: number;
  commitments?: number;
  invoices?: number;
}

// Neutral "no photo on file" placeholder. NEVER use GLM's own gallery photos
// (camera gear, concert stages, etc.) as a stand-in for a location: a scout
// must only ever see the actual location's photos or an honest empty state.
// Inline dark SVG (data URI) so there's no asset dependency and it matches the
// card background; admin CSP allows img-src data:.
const NO_PHOTO_SVG =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1200 800" preserveAspectRatio="xMidYMid slice">' +
  '<rect width="1200" height="800" fill="#0F0F0F"/>' +
  '<g fill="none" stroke="#3d3d3d" stroke-width="10" stroke-linejoin="round" stroke-linecap="round">' +
  '<path d="M600 296c-48 0-86 38-86 86 0 62 86 158 86 158s86-96 86-158c0-48-38-86-86-86z"/>' +
  '<circle cx="600" cy="382" r="30"/></g>' +
  '<text x="600" y="616" text-anchor="middle" fill="#5a5a5a" font-family="Inter, Arial, sans-serif" font-size="30" letter-spacing="6">NO PHOTO ON FILE</text>' +
  "</svg>";
const NO_PHOTO_PLACEHOLDER = `data:image/svg+xml,${encodeURIComponent(NO_PHOTO_SVG)}`;

function compactText(...parts: NullableString[]): string {
  return parts.filter(Boolean).join(" ").toLowerCase();
}

function titleCase(value: string): string {
  return value
    .replace(/[_-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase()
    .replace(/\b\w/g, (char) => char.toUpperCase());
}

export function formatMoneyCents(
  cents: number | null | undefined,
): string | null {
  if (cents === null || cents === undefined) return null;
  return `$${(cents / 100).toLocaleString(undefined, { maximumFractionDigits: 0 })}`;
}

export function formatDollars(value: number | null | undefined): string | null {
  if (value === null || value === undefined) return null;
  return `$${value.toLocaleString(undefined, { maximumFractionDigits: 0 })}`;
}

// Param kept (ignored) for call-site compatibility; the placeholder is constant.
export function locationFallbackImage(_id?: string | number): string {
  return NO_PHOTO_PLACEHOLDER;
}

export function simplifyLocationType(location: LocationIntelInput): string {
  const hay = compactText(
    location.locationType,
    location.title,
    location.description,
  );

  if (hay.match(/led|volume|virtual|green screen|greenscreen/))
    return "LED Volume";
  if (hay.match(/soundstage|sound stage|stage/)) return "Soundstage";
  if (hay.match(/cyc|cyclorama/)) return "Cyc Stage";
  if (hay.match(/podcast|interview/)) return "Podcast Studio";
  if (hay.match(/creator|content|social/)) return "Creator Studio";
  if (hay.match(/warehouse|industrial|factory|plant/))
    return "Industrial Location";
  if (hay.match(/ranch|farm|barn|arena|tactical|acre/)) return "Tactical Ranch";
  if (hay.match(/home|house|residential|kitchen|living/)) return "Residential";
  if (hay.match(/loft|natural light|daylight|photo studio|studio/))
    return "Natural Light Studio";
  if (hay.match(/office|conference|boardroom/)) return "Office";
  if (hay.match(/restaurant|bar|cafe|kitchen/)) return "Hospitality";
  if (hay.match(/outdoor|garden|park|lake|field/)) return "Outdoor";

  return location.locationType
    ? titleCase(location.locationType)
    : "Production Location";
}

export function locationMarket(location: LocationIntelInput): string {
  return (
    [location.city, location.state].filter(Boolean).join(", ") || "Market TBD"
  );
}

export function locationBudgetLabel(location: LocationIntelInput): string {
  const daily = location.dailyCents ?? null;
  const hourly = location.hourlyCents ?? null;
  const anchor = daily ?? (hourly ? hourly * 8 : null);

  if (!anchor) return "Quote required";
  if (anchor <= 75_000) return "Lean budget";
  if (anchor <= 250_000) return "Standard budget";
  if (anchor <= 650_000) return "Premium budget";
  return "High-control budget";
}

export function locationProductionFits(location: LocationIntelInput): string[] {
  const hay = compactText(
    location.locationType,
    location.title,
    location.description,
    location.shortDescription,
  );
  const fits = new Set<string>();

  if (location.commercialFilmAllowed || hay.includes("commercial"))
    fits.add("Commercial");
  if (location.commercialPhotoAllowed || hay.includes("photo"))
    fits.add("Photo");
  if (hay.match(/creator|content|social|podcast/)) fits.add("Creator");
  if (hay.match(/podcast|interview|office|conference|sound|studio/))
    fits.add("Interviews");
  if ((location.squareFeet ?? 0) >= 1_500 || hay.match(/stage|studio|led|cyc/))
    fits.add("Multicam");
  if (
    hay.match(/home|house|loft|garden|restaurant|cafe|natural light|lifestyle/)
  )
    fits.add("Lifestyle");
  if (hay.match(/ranch|warehouse|industrial|tactical|vehicle|garage/))
    fits.add("Tactical");
  if (hay.match(/led|virtual|green screen|greenscreen/))
    fits.add("Virtual production");

  if (fits.size === 0) fits.add("Scout review");
  return [...fits].slice(0, 4);
}

export function locationStrengths(location: LocationIntelInput): string[] {
  const hay = compactText(
    location.description,
    location.shortDescription,
    location.locationType,
    ...(location.amenities ?? []),
  );
  const strengths = new Set<string>();

  if (location.commercialFilmAllowed) strengths.add("Commercial filming path");
  if (location.commercialPhotoAllowed) strengths.add("Photo-friendly");
  if ((location.squareFeet ?? 0) >= 2_000) strengths.add("Crew staging room");
  if ((location.maxAttendees ?? 0) >= 25) strengths.add("Holding capacity");
  if ((location.ceilingHeightFt ?? 0) >= 12) strengths.add("Lighting height");
  if (hay.match(/parking|lot|garage/)) strengths.add("Parking");
  if (hay.match(/load|dock|freight|roll.?up/)) strengths.add("Load-in");
  if (hay.match(/sound|quiet|insulated/)) strengths.add("Sound control");
  if (hay.match(/power|amp|three phase|3 phase/)) strengths.add("Power");
  if (hay.match(/green room|makeup|hair|wardrobe|holding/))
    strengths.add("Support rooms");
  if (location.tier === 1) strengths.add("Vetted local");

  if (strengths.size === 0) strengths.add("Scouting candidate");
  return [...strengths].slice(0, 4);
}

export function locationWatchItems(location: LocationIntelInput): string[] {
  const watch = new Set<string>();
  const hasPricing = Boolean(
    location.dailyCents || location.hourlyCents || location.halfDayCents,
  );
  const hasContact = Boolean(
    location.hostName || location.email || location.phone || location.website,
  );

  if (!location.commercialFilmAllowed && !location.commercialPhotoAllowed) {
    watch.add("Commercial use needs confirmation");
  }
  if (!hasPricing) watch.add("Quote path required");
  if (!hasContact) watch.add("Direct contact path needed");
  if (location.addressIsExact === false) watch.add("Address confirmation");
  if ((location.squareFeet ?? 999_999) < 700) watch.add("Limited staging");
  if ((location.maxAttendees ?? 999_999) < 12) watch.add("Tight holding");
  if ((location.tier ?? 1) >= 3) watch.add("Verify regional fit");

  if (watch.size === 0) watch.add("Permit and load-in plan still needs review");
  return [...watch].slice(0, 3);
}

export function locationScoutRecommendation(
  location: LocationIntelInput,
): string {
  const fits = locationProductionFits(location);
  const strengths = locationStrengths(location);
  const watch = locationWatchItems(location);

  if (fits.includes("Virtual production")) {
    return `Use as a virtual-production candidate if ${watch[0].toLowerCase()} is resolved.`;
  }
  if (fits.includes("Creator")) {
    return `Shortlist for creator-heavy work where ${strengths[0].toLowerCase()} matters.`;
  }
  if (fits.includes("Multicam")) {
    return `Compare against stage options for crew footprint, sound, and load-in.`;
  }
  if (fits.includes("Lifestyle")) {
    return `Use when the creative needs lived-in texture with a light scout burden.`;
  }
  return `Keep in scout stream until creative fit and logistics are confirmed.`;
}

export function simplifyVendorLane(vendor: VendorIntelInput): string {
  const raw =
    vendor.serviceLanePrimary || vendor.categoryRef?.name || vendor.category;
  const hay = compactText(raw, vendor.serviceLaneSecondary, vendor.name);

  if (hay.match(/payroll|employer|startwork/)) return "Payroll";
  if (hay.match(/camera|lens|grip|electric|lighting|rental/))
    return "Camera + G&E";
  if (hay.match(/stage|studio|volume|led|virtual/))
    return "Stage Infrastructure";
  if (hay.match(/post|editor|color|audio|finishing|vfx/))
    return "Post Production";
  if (hay.match(/catering|craft|meal|food/)) return "Catering";
  if (hay.match(/permit|location|scout/)) return "Location Support";
  if (hay.match(/insurance|legal|clearance|rights/)) return "Risk + Legal";
  if (hay.match(/travel|transport|vehicle|van|hotel/))
    return "Travel + Logistics";
  if (hay.match(/casting|talent|creator|influencer/)) return "Talent + Creator";
  if (hay.match(/production service|service company|line produc|fixer/))
    return "Production Services";

  return raw ? titleCase(raw) : "Production Vendor";
}

export function vendorBestFor(vendor: VendorIntelInput): string[] {
  const lane = simplifyVendorLane(vendor);
  const hay = compactText(
    lane,
    vendor.category,
    vendor.serviceLanePrimary,
    vendor.serviceLaneSecondary,
    vendor.notes,
  );

  if (hay.match(/payroll/))
    return ["crew start paperwork", "shoots in more than one state", "fast crew payroll"];
  if (hay.match(/camera|g&e|lighting|rental/))
    return [
      "camera and lighting packages",
      "grip and electric",
      "last-minute swaps",
    ];
  if (hay.match(/stage|infrastructure|volume/))
    return ["set builds", "multicam days", "weather backup"];
  if (hay.match(/post/))
    return ["editing", "color and finishing", "final deliverables"];
  if (hay.match(/catering/))
    return ["crew meals", "long shoot days", "dietary needs"];
  if (hay.match(/location/))
    return ["permits", "scouting", "on-site help"];
  if (hay.match(/risk|legal/))
    return ["contracts and releases", "usage rights", "insurance and COIs"];
  if (hay.match(/travel|logistics/))
    return ["company moves", "travel holds", "ground transport"];
  if (hay.match(/talent|creator/))
    return ["creator shoots", "casting", "hosts"];

  return ["general production", "backup option", "local coverage"];
}

export function vendorTrustSignals(
  vendor: VendorIntelInput,
  memory: VendorMemoryInput = {},
): string[] {
  const signals = new Set<string>();

  if (vendor.preferred) signals.add("Preferred vendor");
  if ((memory.commitments ?? 0) > 0) signals.add("Booked before");
  if ((memory.invoices ?? 0) > 0) signals.add("Payout history exists");
  if ((memory.quotes ?? 0) > 0) signals.add("Has past quotes");
  if ((vendor.rankingScore ?? 0) >= 80) signals.add("Strong ranking score");
  if ((vendor.contactDirectnessScore ?? 0) >= 4 || vendor.email || vendor.phone)
    signals.add("Direct contact path");
  if (vendor.preferredBidEntryPath || vendor.bookingChannelType)
    signals.add("Known booking path");
  if (vendor.proofOfCommercialFocus) signals.add("Commercial focus verified");

  if (signals.size === 0) signals.add("No track record yet");
  return [...signals].slice(0, 4);
}

export function vendorWatchItems(
  vendor: VendorIntelInput,
  memory: VendorMemoryInput = {},
): string[] {
  const watch = new Set<string>();

  if (!vendor.email && !vendor.phone && !vendor.contactDirectnessScore)
    watch.add("No direct contact yet");
  if (!vendor.preferred && (memory.commitments ?? 0) === 0)
    watch.add("Get a second quote first");
  if (!vendor.pricingVisibility && !vendor.pricingVisibilityScore)
    watch.add("Rates unknown");
  if (!vendor.notes) watch.add("Add notes after the next job");
  if ((vendor.rankingScore ?? 0) > 0 && (vendor.rankingScore ?? 0) < 50)
    watch.add("Check how reliable they are");

  if (watch.size === 0) watch.add("Keep notes up to date");
  return [...watch].slice(0, 3);
}

export function vendorOperationalSummary(
  vendor: VendorIntelInput,
  memory: VendorMemoryInput = {},
): string {
  const lane = simplifyVendorLane(vendor);
  const bestFor = vendorBestFor(vendor)[0];
  const trust = vendorTrustSignals(vendor, memory)[0];

  if (vendor.notes) {
    return vendor.notes.length > 150
      ? `${vendor.notes.slice(0, 147)}...`
      : vendor.notes;
  }

  return `${lane}. Good for ${bestFor}. Track record: ${trust.toLowerCase()}.`;
}

export function vendorMarket(vendor: VendorIntelInput): string {
  return (
    [vendor.city, vendor.state].filter(Boolean).join(", ") ||
    vendor.coverageType ||
    "Market coverage TBD"
  );
}
