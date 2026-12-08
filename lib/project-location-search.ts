import type { Location } from "@prisma/client";

export interface ProjectLocationSearchResult {
  id: string;
  source: "listing" | "location";
  listingId: string | null;
  locationId: string;
  name: string;
  thumbnailUrl: string | null;
  city: string | null;
  state: string | null;
  region: string | null;
  category: string | null;
  descriptor: string | null;
  tags: string[];
  readiness: string;
  alreadyLinked: boolean;
  projectCount: number | null;
}

export interface ProjectLocationSearchResponse {
  results: ProjectLocationSearchResult[];
}

type SearchableLocation = Pick<Location,
  "id" | "name" | "city" | "state" | "region" | "description" | "amenities" | "status"
>;

function text(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

export function projectLocationSearchResult(
  location: SearchableLocation,
  alreadyLinked: boolean,
): ProjectLocationSearchResult {
  const amenities = location.amenities && typeof location.amenities === "object"
    && !Array.isArray(location.amenities)
    ? location.amenities as Record<string, unknown> : {};

  return {
    id: `location:${location.id}`,
    source: "location",
    listingId: null,
    locationId: location.id,
    name: location.name,
    thumbnailUrl: null,
    city: location.city,
    state: location.state,
    region: location.region,
    category: text(amenities.locationType) || text(amenities.category) || text(amenities.type),
    descriptor: text(location.description),
    tags: Array.isArray(amenities.tags)
      ? amenities.tags.flatMap((tag) => { const value = text(tag); return value ? [value] : []; })
      : [],
    readiness: `Status: ${location.status.toLowerCase().replaceAll("_", " ")}`,
    alreadyLinked,
    // This query does not read photos or count other projects.
    projectCount: null,
  };
}

export function isProjectLocationSearchResponse(value: unknown): value is ProjectLocationSearchResponse {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const results = (value as Record<string, unknown>).results;
  return Array.isArray(results) && results.every((result: unknown) => {
    if (!result || typeof result !== "object" || Array.isArray(result)) return false;
    const row = result as Record<string, unknown>;
    return Boolean(text(row.id) && text(row.locationId) && text(row.name))
      && (row.source === "location" ? row.listingId === null
        : row.source === "listing" && Boolean(text(row.listingId)))
      && ["thumbnailUrl", "city", "state", "region", "category", "descriptor"].every(
        (key) => row[key] === null || typeof row[key] === "string",
      )
      && Array.isArray(row.tags) && row.tags.every((tag: unknown) => typeof tag === "string")
      && typeof row.readiness === "string" && typeof row.alreadyLinked === "boolean"
      && (row.projectCount === null || (typeof row.projectCount === "number"
        && Number.isSafeInteger(row.projectCount) && row.projectCount >= 0));
  });
}
