import { jevSearchEnabled, semanticSearchIds } from "@/lib/search/jev-search";
/**
 * Locations workspace.
 *
 * Two models live behind this route and they are not interchangeable:
 *
 * - `Location` is the operational record. Booking, CallSheet, Hold,
 *   LocationAgreement, ProjectLocation, ScheduleDay and the project Locations
 *   tab all carry foreign keys to it, and POST /api/production/locations
 *   creates it. It renders in LocationDirectoryPanel.
 * - `LocationListing` is the imported marketplace library (canonicalKey,
 *   scrapedAt, tier, raw scrape payload, shareableListingUrl). Only an ingest
 *   job writes it. It renders in LocationListingsPageClient, below, and only
 *   when the tenant actually has listings.
 *
 * This page previously rendered the listing library alone, so every location a
 * producer created was invisible.
 *
 * Scale seam: the library read used to be `findMany({ take: 2000 })` with NO
 * select, and the whole array was handed to the client component to render 51
 * cards. Every column of every row crossed the wire, including the `raw`
 * scrape payload and the `images` JSON. The URL now carries the scout shape
 * (q, market, env, fit, budget, city, type, tier, film, photo, view, page),
 * the server applies it across the whole library, and one page of
 * already-classified cards comes back. The heavy text columns never leave the
 * server, and `raw` is not read for the library at all.
 *
 * The scout facets (environment, production fit, budget band) are derived in
 * TypeScript from free-text columns and cannot be a Prisma where clause, and
 * resolveHybrid merges two tenant scopes in application code, so the
 * classification pass still reads the library once per request on the server.
 * That is the read the page already did. What changed is that only one page
 * crosses the wire.
 */

import { redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import type { Prisma } from "@prisma/client";
import { AdminPaperPage } from "@/components/admin/AdminPaper";
import { runPageInTenantScope } from "@/lib/page-tenant";
import { getTenant } from "@/lib/tenant-context";
import { holdsWorkspaceAdmin } from "@/lib/section-permissions";
import {
  baselineEnabledFor,
  listLocations,
  resolveHybrid,
} from "@/lib/reference-data";
import {
  formatMoneyCents,
  locationBudgetLabel,
  locationMarket,
  locationProductionFits,
  locationScoutRecommendation,
  locationStrengths,
  locationWatchItems,
  simplifyLocationType,
} from "@/lib/resource-intelligence";
import {
  PRIMARY_LOCATION_MARKET_FILTER_VALUE,
  compareLocationListingPriority,
  isPreferredLocationMarket,
} from "@/lib/location-market-priority";
import LocationDirectoryPanel, {
  type DirectoryLocation,
} from "./LocationDirectoryPanel";
import LocationListingsPageClient, {
  type LocationFacets,
  type LocationScoutCard,
} from "./LocationListingsPageClient";
import type { LocationMapPoint } from "./LocationMap";

export const metadata = { title: "Locations · Production Engine" };

const PAGE_SIZE = 50;

// The first three matches on page one lead as full "best match" cards; the
// rest of the page is the scouting stream. Ranking three rows out of the
// middle of page four would be a lie, so featured cards are page-one only.
const FEATURED_COUNT = 3;

// Only the columns the scout classification and the card actually read.
// `raw` and `images` are deliberately absent: `raw` is the whole scrape
// payload and is never needed here, and hero images are read for the current
// page alone, below.
const SCOUT_SELECT = {
  id: true,
  // resolveHybrid's shadow merge keys on these two.
  baselineKey: true,
  name: true,
  title: true,
  description: true,
  shortDescription: true,
  locationType: true,
  address: true,
  region: true,
  city: true,
  state: true,
  county: true,
  amenities: true,
  commercialFilmAllowed: true,
  commercialPhotoAllowed: true,
  hourlyCents: true,
  dailyCents: true,
  halfDayCents: true,
  squareFeet: true,
  maxAttendees: true,
  ceilingHeightFt: true,
  tier: true,
  hostName: true,
  email: true,
  phone: true,
  website: true,
  addressIsExact: true,
  lat: true,
  lng: true,
} satisfies Prisma.LocationListingSelect;

type ScoutSelectRow = Prisma.LocationListingGetPayload<{
  select: typeof SCOUT_SELECT;
}>;

// The listing card and every lib/resource-intelligence read take a non-null
// title; the column is nullable and `name` is the fallback the page has always
// used. Coerce once, at the boundary, so nothing downstream repeats it.
type ScoutRow = Omit<ScoutSelectRow, "title"> & { title: string };

type ListingImage = { url?: unknown; isHero?: unknown };

interface ClassifiedListing {
  row: ScoutRow;
  environment: string;
  market: string;
  fits: string[];
  budget: string;
  price: string;
}

function compactPrice(row: ScoutRow): string {
  const daily = formatMoneyCents(row.dailyCents);
  const halfDay = formatMoneyCents(row.halfDayCents);
  const hourly = formatMoneyCents(row.hourlyCents);
  if (daily) return `${daily}/day`;
  if (halfDay) return `${halfDay}/half day`;
  if (hourly) return `${hourly}/hr`;
  return "Quote path";
}

function heroUrlFromImages(
  images: Prisma.JsonValue | null | undefined,
): string | null {
  if (!Array.isArray(images)) return null;
  const parsed = (images as unknown[]).map((image) => image as ListingImage);
  const hero = parsed.find(
    (image) => image.isHero && typeof image.url === "string",
  );
  if (hero) return hero.url as string;
  const first = parsed.find((image) => typeof image.url === "string");
  return first ? (first.url as string) : null;
}

function clampPage(raw: string | undefined, totalPages: number): number {
  const parsed = Number.parseInt(raw ?? "1", 10);
  if (Number.isNaN(parsed) || parsed < 1) return 1;
  if (totalPages > 0 && parsed > totalPages) return totalPages;
  return parsed;
}

type LocationSearchParams = {
  page?: string;
  q?: string;
  market?: string;
  env?: string;
  fit?: string;
  budget?: string;
  city?: string;
  type?: string;
  tier?: string;
  film?: string;
  photo?: string;
  view?: string;
};

async function LocationListingsPage(sp: LocationSearchParams) {
  const q = (sp.q ?? "").trim();
  const marketFilter = (sp.market ?? "").trim();
  const environmentFilter = (sp.env ?? "").trim();
  const fitFilter = (sp.fit ?? "").trim();
  const budgetFilter = (sp.budget ?? "").trim();
  const cityFilter = (sp.city ?? "").trim();
  const rawTypeFilter = (sp.type ?? "").trim();
  const tierFilter = (sp.tier ?? "").trim();
  const filmOnly = sp.film === "1";
  const photoOnly = sp.photo === "1";
  const view: "list" | "map" = sp.view === "map" ? "map" : "list";

  const [locations, listings, config] = await Promise.all([
    listLocations(),
    resolveHybrid(
      () =>
        prisma.locationListing.findMany({
          where: { isEnabled: true },
          orderBy: [
            { tier: "asc" },
            { state: "asc" },
            { city: "asc" },
            { title: "asc" },
          ],
          select: SCOUT_SELECT,
        }),
      { baselineEnabled: await baselineEnabledFor("locations") },
    ),
    prisma.tenantConfig.findFirst({ select: { homeMarket: true } }),
  ]);

  const preferredRegion = config?.homeMarket ?? null;

  const classified: ClassifiedListing[] = listings.map((listing) => {
    const row: ScoutRow = { ...listing, title: listing.title ?? listing.name };
    return {
      row,
      environment: simplifyLocationType(row),
      market: locationMarket(row),
      fits: locationProductionFits(row),
      budget: locationBudgetLabel(row),
      price: compactPrice(row),
    };
  });

  const markets = new Set<string>();
  const environments = new Set<string>();
  const fits = new Set<string>();
  const budgets = new Set<string>();
  const cities = new Set<string>();
  const rawTypes = new Set<string>();
  let hasPreferredMarket = false;

  for (const item of classified) {
    hasPreferredMarket ||= isPreferredLocationMarket(item.row, preferredRegion);
    if (item.row.state) markets.add(item.row.state);
    if (item.row.city) cities.add(item.row.city);
    if (item.row.locationType) rawTypes.add(item.row.locationType);
    environments.add(item.environment);
    budgets.add(item.budget);
    item.fits.forEach((fit) => fits.add(fit));
  }

  const facets: LocationFacets = {
    markets: [
      ...(hasPreferredMarket ? [PRIMARY_LOCATION_MARKET_FILTER_VALUE] : []),
      ...[...markets].sort(),
    ],
    environments: [...environments].sort(),
    fits: [...fits].sort(),
    budgets: [...budgets].sort(),
    cities: [...cities].sort(),
    rawTypes: [...rawTypes].sort(),
  };

  const needle = q.toLowerCase();
  const eligible = classified.filter((item) => {
    const listing = item.row;
    if (marketFilter === PRIMARY_LOCATION_MARKET_FILTER_VALUE) {
      if (!isPreferredLocationMarket(listing, preferredRegion)) return false;
    } else if (marketFilter && listing.state !== marketFilter) return false;
    if (environmentFilter && item.environment !== environmentFilter) return false;
    if (fitFilter && !item.fits.includes(fitFilter)) return false;
    if (budgetFilter && item.budget !== budgetFilter) return false;
    if (cityFilter && listing.city !== cityFilter) return false;
    if (rawTypeFilter && listing.locationType !== rawTypeFilter) return false;
    if (tierFilter && listing.tier !== Number.parseInt(tierFilter, 10)) return false;
    if (filmOnly && !listing.commercialFilmAllowed) return false;
    if (photoOnly && !listing.commercialPhotoAllowed) return false;
    return true;
  });
  const semanticIds = new Set(q && jevSearchEnabled() ? await semanticSearchIds(q, eligible.map(item => ({
    id: item.row.id, title: item.row.title || item.row.name, description: [item.row.shortDescription, item.row.description, item.row.city, item.row.locationType].filter(Boolean).join(" "),
  }))) : []);
  const matches = eligible.filter((item) => {
    const listing = item.row;
    if (needle) {
      const hay = [
        item.row.title,
        listing.city,
        listing.state,
        listing.locationType,
        listing.description,
        listing.shortDescription,
        item.environment,
        item.fits.join(" "),
        locationStrengths(listing).join(" "),
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
      if (!hay.includes(needle) && !semanticIds.has(listing.id)) return false;
    }
    return true;
  });

  matches.sort((a, b) =>
    compareLocationListingPriority(a.row, b.row, preferredRegion),
  );

  const total = matches.length;
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const page = clampPage(sp.page, totalPages);
  const pageItems = matches.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);

  // Hero images are the only heavy column the cards need, so they are read for
  // the current page alone.
  const imageRows = pageItems.length
    ? await prisma.locationListing.findMany({
        where: { id: { in: pageItems.map((item) => item.row.id) } },
        select: { id: true, images: true },
      })
    : [];
  const heroById = new Map(
    imageRows.map((row) => [row.id, heroUrlFromImages(row.images)]),
  );

  const cards: LocationScoutCard[] = pageItems.map((item) => ({
    id: item.row.id,
    title: item.row.title,
    environment: item.environment,
    market: item.market,
    budget: item.budget,
    price: item.price,
    fits: item.fits,
    strengths: locationStrengths(item.row),
    watch: locationWatchItems(item.row),
    recommendation: locationScoutRecommendation(item.row),
    heroUrl: heroById.get(item.row.id) ?? null,
  }));

  // Map points cover every match, not just the current page, so the map still
  // answers "where is everything that fits". They only ship in map view.
  const mapPoints: LocationMapPoint[] =
    view === "map"
      ? matches.flatMap((item) => {
          const { row } = item;
          if (typeof row.lat !== "number" || typeof row.lng !== "number") {
            return [];
          }
          return [
            {
              id: row.id,
              title: item.row.title,
              lat: row.lat,
              lng: row.lng,
              type: item.environment,
              price: item.price,
              cityState: [row.city, row.state].filter(Boolean).join(", "),
            },
          ];
        })
      : [];

  const directory: DirectoryLocation[] = locations
    .filter((row) => row.isEnabled)
    .map((row) => ({
      id: row.id,
      name: row.name,
      address: row.address,
      city: row.city,
      state: row.state,
      region: row.region,
      status: row.status,
      dayRateCents: row.dayRateCents,
      contactName: row.contactName,
    }));

  return (
    <>
      <AdminPaperPage width="wide">
        <LocationDirectoryPanel
          locations={directory}
          canImport={holdsWorkspaceAdmin(getTenant()?.role)}
        />
      </AdminPaperPage>
      {listings.length > 0 && (
        <LocationListingsPageClient
          // Remount when the applied scout shape changes so the search box
          // tracks the URL (same idiom as app/app/people/page.tsx).
          key={[
            q,
            marketFilter,
            environmentFilter,
            fitFilter,
            budgetFilter,
            cityFilter,
            rawTypeFilter,
            tierFilter,
            filmOnly,
            photoOnly,
          ].join("|")}
          cards={cards}
          facets={facets}
          mapPoints={mapPoints}
          libraryTotal={listings.length}
          total={total}
          page={page}
          pageSize={PAGE_SIZE}
          totalPages={totalPages}
          featuredCount={page === 1 ? FEATURED_COUNT : 0}
          view={view}
          preferredRegion={preferredRegion}
          initialQuery={q}
          initialMarket={marketFilter}
          initialEnvironment={environmentFilter}
          initialFit={fitFilter}
          initialBudget={budgetFilter}
          initialCity={cityFilter}
          initialRawType={rawTypeFilter}
          initialTier={tierFilter}
          initialFilmOnly={filmOnly}
          initialPhotoOnly={photoOnly}
        />
      )}
    </>
  );
}

export default async function LocationListingsPageScoped({
  searchParams,
}: {
  searchParams: Promise<LocationSearchParams>;
}) {
  const sp = await searchParams;
  const rendered = await runPageInTenantScope(() => LocationListingsPage(sp));
  if (rendered === null) redirect("/sign-in");
  return rendered;
}
