import { NextResponse } from "next/server";
import { withTenantRoute } from "@/lib/route-tenant";
import { LocationStatus, Prisma, type LocationListing } from "@prisma/client";
import { requireAdminUser } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { isExampleRecordId } from "@/lib/example-project";
import { logError } from "@/lib/logger";
import { syncProjectLocationToBudgetLine } from "@/lib/project-sourcing-budget-sync";
import {
  DEFAULT_PROJECT_LOCATION_STATUS,
  parseProjectLocationStatus,
  projectLocationStatusError,
} from "@/lib/project-location-status";

const DEFAULT_PROJECT_LOCATION_ROLE = "Scout option";
const DEFAULT_LOCATION_STATUS = LocationStatus.SCOUTING;

function stringField(value: unknown) {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

function listingImages(images: Prisma.JsonValue | null | undefined) {
  if (!Array.isArray(images)) return [];
  return images
    .flatMap((image) => {
      if (image === null || typeof image !== "object" || Array.isArray(image)) return [];
      const record = image as Record<string, unknown>;
      const url = stringField(record.url);
      if (!url) return [];
      return [
        {
          url,
          caption: stringField(record.caption),
          isHero: record.isHero === true,
        },
      ];
    })
    .sort((a, b) => Number(b.isHero === true) - Number(a.isHero === true))
    .slice(0, 8)
    .map((image, index) => ({
      url: image.url,
      caption: image.caption,
      sortOrder: index,
    }));
}

function compactJson(input: Record<string, unknown>): Prisma.InputJsonObject {
  return Object.fromEntries(
    Object.entries(input).filter(([, value]) => value !== undefined)
  ) as Prisma.InputJsonObject;
}

function agreementTenantFilter(tenantId: string): Prisma.LocationAgreementWhereInput {
  return { tenantId };
}

function locationIncludeForTenant(tenantId: string) {
  return {
    photos: { orderBy: { sortOrder: "asc" as const } },
    agreements: {
      where: agreementTenantFilter(tenantId),
      orderBy: { createdAt: "desc" as const },
    },
  };
}

function buildLocationFromListing(
  listing: LocationListing,
  status: LocationStatus,
  tenantId: string,
  // Unchecked: the tenancy extension stamps the SCALAR tenantId
  // (lib/tenant-scope.ts stamp()), which the checked variant does not accept.
): Prisma.LocationUncheckedCreateInput {
  const photos = listingImages(listing.images);
  const sourceUrl = listing.shareableListingUrl ?? listing.sourceUrl ?? null;

  return {
    id: listing.id,
    tenantId,
    name: listing.title ?? listing.name,
    address: listing.street,
    city: listing.city,
    state: listing.state,
    zip: listing.zip,
    gps:
      listing.lat !== null && listing.lng !== null
        ? `${listing.lat}, ${listing.lng}`
        : null,
    description: listing.description ?? listing.shortDescription,
    contactName: listing.hostName ?? listing.hostCompany,
    contactPhone: listing.phone,
    contactEmail: listing.email,
    dayRateCents: listing.dailyCents,
    status,
    amenities: compactJson({
      source: "LocationListing",
      sourceListingId: listing.id,
      sourceName: listing.source,
      sourceUrl,
      locationType: listing.locationType,
      tags: listing.amenities,
      commercialFilmAllowed: listing.commercialFilmAllowed,
      commercialPhotoAllowed: listing.commercialPhotoAllowed,
      minimumHours: listing.minimumHours,
      pricingModel: listing.pricingModel,
      squareFeet: listing.squareFeet,
      maxAttendees: listing.maxAttendees,
      ceilingHeightFt: listing.ceilingHeightFt,
      tier: listing.tier,
    }),
    notes: listing.pricingNotes,
    photos:
      photos.length > 0
        ? { create: photos.map((photo) => ({ ...photo, tenantId })) }
        : undefined,
  };
}

async function GET_inner(
  _request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = await requireAdminUser();
  if (auth instanceof NextResponse) return auth;

  try {
    const { id } = await params;

    const projectLocations = await prisma.projectLocation.findMany({
      where: { projectId: id },
      include: {
        location: {
          include: locationIncludeForTenant(auth.tenantId),
        },
      },
      orderBy: { createdAt: "asc" },
    });

    return NextResponse.json(
      projectLocations.map((projectLocation) => ({
        ...projectLocation,
        location: {
          ...projectLocation.location,
          dailyRate:
            projectLocation.location.dayRateCents == null
              ? null
              : projectLocation.location.dayRateCents / 100,
        },
      })),
    );
  } catch (error) {
    logError({ route: "GET /api/production/projects/[id]/locations" }, error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

async function POST_inner(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = await requireAdminUser();
  if (auth instanceof NextResponse) return auth;

  try {
    const { id } = await params;
    const body = await request.json();

    const requestedLocationId = stringField(body.locationId);
    const requestedListingId = stringField(body.locationListingId);

    if (!requestedLocationId && !requestedListingId) {
      return NextResponse.json(
        { error: "locationId or locationListingId is required" },
        { status: 400 }
      );
    }

    if (requestedLocationId && requestedListingId) {
      return NextResponse.json(
        { error: "Provide either locationId or locationListingId, not both" },
        { status: 400 }
      );
    }

    const project = await prisma.project.findFirst({
      where: { id, deletedAt: null },
    });
    if (!project) {
      return NextResponse.json({ error: "Project not found" }, { status: 404 });
    }

    let locationId: string;

    if (requestedListingId) {
      const listing = await prisma.locationListing.findFirst({
        where: { id: requestedListingId },
      });
      if (!listing) {
        return NextResponse.json({ error: "Location listing not found" }, { status: 404 });
      }

      // Promotion reuses the listing id as Location.id, so promoting an
      // example listing into a real job would mint an example Location under
      // a real ProjectLocation. Removing the examples would then delete that
      // Location (or be refused by the link). Example listings stay in
      // example jobs.
      if (isExampleRecordId(listing.id) && !isExampleRecordId(id)) {
        return NextResponse.json(
          { error: "Example listings can't be added to a real job. Add your own location instead." },
          { status: 400 },
        );
      }

      // LocationListing is the imported scouting directory. Location is the
      // canonical production record that ProjectLocation, schedules, call
      // sheets, permits, and holds already reference. A listing is promoted
      // exactly once by reusing the listing id as Location.id.
      locationId = listing.id;

      const existing = await prisma.projectLocation.findFirst({
        where: {
          projectId: id,
          locationId,
        },
      });

      if (existing) {
        return NextResponse.json(
          { error: "Location is already linked to this project" },
          { status: 409 }
        );
      }

      await prisma.location.upsert({
        where: { id: locationId },
        create: buildLocationFromListing(
          listing,
          DEFAULT_LOCATION_STATUS,
          auth.tenantId,
        ),
        update: {},
      });
    } else {
      locationId = requestedLocationId as string;
      const location = await prisma.location.findFirst({ where: { id: locationId } });
      if (!location) {
        return NextResponse.json({ error: "Location not found" }, { status: 404 });
      }
    }

    // Check for existing link
    const existing = await prisma.projectLocation.findFirst({
      where: {
        projectId: id,
        locationId,
      },
    });

    if (existing) {
      return NextResponse.json(
        { error: "Location is already linked to this project" },
        { status: 409 }
      );
    }

    const status = parseProjectLocationStatus(body.status);
    if (!status.ok) {
      return NextResponse.json(projectLocationStatusError(status.allowed), {
        status: 400,
      });
    }

    const projectLocation = await prisma.projectLocation.create({
      data: {
        tenantId: auth.tenantId,
        projectId: id,
        locationId,
        role: stringField(body.role) || DEFAULT_PROJECT_LOCATION_ROLE,
        status: status.status ?? DEFAULT_PROJECT_LOCATION_STATUS,
        notes: stringField(body.notes),
      },
      include: {
        location: {
          include: locationIncludeForTenant(auth.tenantId),
        },
      },
    });

    try {
      await syncProjectLocationToBudgetLine(projectLocation.id);
    } catch (syncErr) {
      logError({ route: "POST /api/production/projects/[id]/locations (budget sync)" }, syncErr);
    }

    return NextResponse.json(
      {
        ...projectLocation,
        location: {
          ...projectLocation.location,
          dailyRate:
            projectLocation.location.dayRateCents == null
              ? null
              : projectLocation.location.dayRateCents / 100,
        },
      },
      { status: 201 },
    );
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      return NextResponse.json(
        { error: "Location is already linked to this project" },
        { status: 409 }
      );
    }
    logError({ route: "POST /api/production/projects/[id]/locations" }, error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

export const GET = withTenantRoute(GET_inner);
export const POST = withTenantRoute(POST_inner);
