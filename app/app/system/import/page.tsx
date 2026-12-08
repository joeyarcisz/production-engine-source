import BulkImportCard from "@/components/admin/BulkImportCard";
import { AdminPaperHeader, AdminPaperPage } from "@/components/admin/AdminPaper";
import { prisma } from "@/lib/prisma";
import { runPageInTenantScope } from "@/lib/page-tenant";
import { requireSystemPageAdmin } from "@/lib/system-page";

export const metadata = { title: "Import · Production Engine" };

/**
 * Bring an existing business into a new workspace.
 *
 * No route-level loading.tsx and no Suspense boundary: both counts below are
 * existence-determining awaits that must run before the HTTP status is
 * decided. A route-level Suspense would flush a 200 before this body runs,
 * which is exactly what tests/platform/authenticated-status-honesty.test.ts
 * forbids. The two counts are single indexed queries, so there is nothing
 * slow to stream around.
 */

async function Body() {
  const [vendorCount, locationCount] = await Promise.all([
    prisma.vendor.count(),
    prisma.location.count(),
  ]);

  return (
    <AdminPaperPage width="wide">
      <AdminPaperHeader
        title="Import your business"
        summary="Upload the vendor list and location list you already keep in a spreadsheet. Nothing needs reformatting by hand: the importer reads the column names your file already has."
        meta={`${vendorCount.toLocaleString()} vendors, ${locationCount.toLocaleString()} locations`}
      />

      <BulkImportCard
        kind="vendors"
        title="Vendors"
        summary="Rental houses, labs, caterers, insurers, post facilities. Anyone you raise a purchase order against. Categories in the file become your vendor categories."
        recognizedColumns="Name or Company, Category, Contact, Email, Phone, Notes, and an optional ID"
      />

      <BulkImportCard
        kind="locations"
        title="Locations"
        summary="Stages, studios, standing sets, and the places you shoot often. Day rates are read as dollars and stored to the cent."
        recognizedColumns="Name, Address, City, State, Zip, Region, Day Rate, Contact, Phone, Email, Notes, and an optional ID"
      />

      <BulkImportCard
        kind="clients"
        title="Clients"
        summary="The companies and people you bill. A client that is already here is matched by name and keeps its name and any notes you typed, so the same file is safe to upload twice."
        recognizedColumns="Name (or Client, Company, Customer) and Notes"
      />

      <BulkImportCard
        kind="gear"
        title="Gear"
        summary="The gear you own. Rates and replacement values are read as dollars and stored to the cent. An item that is already here is matched by SKU, then by name, and blank cells never wipe what you typed."
        recognizedColumns="Name or Item, Category, SKU or Serial, Quantity, Daily Rate, Replacement Value, Description, and Notes"
      />
    </AdminPaperPage>
  );
}

export default async function Page() {
  await requireSystemPageAdmin();
  return runPageInTenantScope(Body);
}
