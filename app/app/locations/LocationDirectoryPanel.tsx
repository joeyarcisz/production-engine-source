"use client";

/**
 * Operational location directory.
 *
 * `Location` is the record every operational surface points at: Booking,
 * CallSheet, Hold, LocationAgreement, ProjectLocation, ScheduleDay. It is
 * written by POST /api/production/locations and by the project Locations tab.
 * `LocationListing` is the separate imported/scraped marketplace library
 * (canonicalKey, scrapedAt, raw, tier, shareableListingUrl) that the donor
 * populates with a scraper. This panel is the missing list + create surface
 * for the operational record; the listing library renders below it when a
 * tenant actually has listings.
 *
 * Money: the API accepts and returns DOLLARS on `dailyRate` and stores
 * `dayRateCents`. This component receives cents and formats once with
 * formatMoneyCents, and sends dollars once on create.
 */

import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { formatMoneyCents } from "@/lib/resource-intelligence";
import ExampleRecordTag from "@/components/admin/ExampleRecordTag";
import { EmptyState } from "@/components/app/EmptyState";
import AddWithImportSheet from "@/components/admin/AddWithImportSheet";
import {
  SourceRow,
  sheetActionClasses,
  sheetPrimaryClasses,
} from "@/components/admin/AddSheetParts";
import {
  ApiMessageError,
  readApiError,
  displayErrorMessage,
} from "@/lib/safe-error";
import { useJevSearch } from "@/lib/search/use-jev-search";

const SAVE_FAILED = "Could not save the location.";

export interface DirectoryLocation {
  id: string;
  name: string;
  address: string | null;
  city: string | null;
  state: string | null;
  region: string | null;
  status: string;
  dayRateCents: number | null;
  contactName: string | null;
}

const FIELDS = [
  { key: "name", label: "Name", required: true },
  { key: "address", label: "Address" },
  { key: "city", label: "City" },
  { key: "state", label: "State" },
  { key: "zip", label: "Postal code" },
  { key: "region", label: "Market / region" },
  { key: "dailyRate", label: "Day rate (dollars)" },
  { key: "contactName", label: "Contact name" },
  { key: "contactEmail", label: "Contact email" },
  { key: "contactPhone", label: "Contact phone" },
] as const;

type FieldKey = (typeof FIELDS)[number]["key"];

const EMPTY: Record<FieldKey | "description", string> = {
  name: "",
  address: "",
  city: "",
  state: "",
  zip: "",
  region: "",
  dailyRate: "",
  contactName: "",
  contactEmail: "",
  contactPhone: "",
  description: "",
};

function placeLabel(row: DirectoryLocation): string {
  return (
    [row.city, row.state].filter(Boolean).join(", ") ||
    row.region ||
    row.address ||
    "No address on file"
  );
}

export default function LocationDirectoryPanel({
  locations,
  canImport,
}: {
  locations: DirectoryLocation[];
  /** Workspace admins only: the list importer refuses everyone else. */
  canImport: boolean;
}) {
  const router = useRouter();
  const [search, setSearch] = useState("");
  const [open, setOpen] = useState(false);
  const [addOpen, setAddOpen] = useState(false);
  const [form, setForm] = useState(EMPTY);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const searchResults = useJevSearch(
    search,
    locations.map((row) => ({
      id: row.id,
      title: row.name,
      description: [row.city, row.state, row.region].filter(Boolean).join(", "),
    })),
  );
  const filtered = useMemo(() => {
    const query = search.trim().toLowerCase();
    return searchResults.filter(
      locations,
      (row) => row.id,
      (row) =>
        !query ||
        [row.name, row.city, row.state, row.region, row.address].some((value) =>
          value?.toLowerCase().includes(query),
        ),
    );
  }, [locations, search, searchResults]);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (!form.name.trim()) {
      setError("Name is required.");
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const payload: Record<string, unknown> = { name: form.name.trim() };
      for (const key of [
        "address",
        "city",
        "state",
        "zip",
        "region",
        "contactName",
        "contactEmail",
        "contactPhone",
        "description",
      ] as const) {
        if (form[key].trim()) payload[key] = form[key].trim();
      }
      if (form.dailyRate.trim()) {
        const dollars = Number(form.dailyRate.trim());
        if (!Number.isFinite(dollars) || dollars < 0) {
          setError("Day rate must be a non-negative number.");
          setSaving(false);
          return;
        }
        payload.dailyRate = dollars;
      }
      const response = await fetch("/api/production/locations", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      if (!response.ok) {
        throw new ApiMessageError(await readApiError(response, SAVE_FAILED));
      }
      setForm(EMPTY);
      setOpen(false);
      router.refresh();
    } catch (caught) {
      setError(displayErrorMessage(caught, SAVE_FAILED));
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="space-y-6">
      <header className="grid gap-6 border-b border-card-border/35 pb-6 lg:grid-cols-[minmax(0,1fr)_260px] lg:items-end">
        <div>
          <h1 className="font-[family-name:var(--font-heading)] text-3xl uppercase tracking-[0.14em] text-white">
            Locations
          </h1>
          <p className="mt-3 max-w-3xl text-sm leading-relaxed text-chrome">
            Every location your productions book, hold, and call sheet against.
            Create one here and it is immediately available to projects,
            schedules, and agreements.
          </p>
        </div>
        <div className="flex items-center justify-end gap-4">
          <div className="text-right">
            <p className="text-[10px] uppercase tracking-widest text-muted">
              Directory
            </p>
            <p className="mt-1 font-[family-name:var(--font-heading)] text-xl text-steel tabular-nums">
              {locations.length.toLocaleString()}
            </p>
          </div>
          {/* The page's one add control. The sheet holds every way in: the
              list importer that used to live only under System > Import, this
              panel's own form, and the project Locations tab. */}
          <button
            type="button"
            onClick={() => setAddOpen(true)}
            className={sheetPrimaryClasses}
          >
            Add locations
          </button>
        </div>
      </header>

      <AddWithImportSheet
        open={addOpen}
        onClose={() => setAddOpen(false)}
        title="Add locations"
        description="Stages, studios, standing sets, and the places you shoot often. Anything a production books, holds, or call sheets against."
        canImport={canImport}
        importKind="locations"
        importRowName="A spreadsheet of locations"
        importTitle="Import a location list"
        importSummary="Upload the location list you already keep in a spreadsheet, saved as a CSV. Day rates are read as dollars and stored to the cent."
        importColumns="Name, Address, City, State, Zip, Region, Day Rate, Contact, Phone, Email, Notes, and an optional ID"
      >
        <SourceRow
          name="Just one location"
          detail="Name is the only field it needs. Address, contact, and day rate can be filled in later."
          action={
            <button
              type="button"
              onClick={() => {
                setAddOpen(false);
                setOpen(true);
              }}
              className={canImport ? sheetActionClasses : sheetPrimaryClasses}
            >
              Type one in
            </button>
          }
        />
        <SourceRow
          name="Scouting for a project"
          detail="Add it on the project's Locations tab and it lands in this directory too."
          action={
            <Link href="/app/production/projects" className={sheetActionClasses}>
              Open projects
            </Link>
          }
        />
      </AddWithImportSheet>

      {open && (
        <form
          onSubmit={submit}
          className="space-y-4 border-b border-card-border/30 pb-6"
        >
          <div className="flex items-center justify-between gap-3">
            <h2 className="font-[family-name:var(--font-heading)] text-sm font-semibold uppercase tracking-widest text-white">
              New location
            </h2>
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="text-[10px] uppercase tracking-widest text-muted hover:text-steel font-[family-name:var(--font-heading)]"
            >
              Cancel
            </button>
          </div>
          <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
            {FIELDS.map((field) => (
              <label key={field.key} className="block text-xs text-muted">
                <span className="uppercase tracking-widest">
                  {field.label}
                  {"required" in field && field.required ? " *" : ""}
                </span>
                <input
                  type="text"
                  required={"required" in field && field.required}
                  value={form[field.key]}
                  onChange={(event) =>
                    setForm((previous) => ({
                      ...previous,
                      [field.key]: event.target.value,
                    }))
                  }
                  className="mt-1 w-full rounded-sm border border-card-border/70 bg-white/[0.025] px-3 py-2.5 text-sm text-steel outline-none focus:border-steel/70"
                />
              </label>
            ))}
          </div>
          <label className="block text-xs text-muted">
            <span className="uppercase tracking-widest">Description</span>
            <textarea
              rows={3}
              value={form.description}
              onChange={(event) =>
                setForm((previous) => ({
                  ...previous,
                  description: event.target.value,
                }))
              }
              className="mt-1 w-full rounded-sm border border-card-border/70 bg-white/[0.025] px-3 py-2.5 text-sm text-steel outline-none focus:border-steel/70"
            />
          </label>
          {error && (
            <p role="alert" className="text-xs text-amber-300">
              {error}
            </p>
          )}
          <button
            type="submit"
            disabled={saving}
            className="rounded-sm border border-steel/60 px-4 py-2.5 text-[11px] uppercase tracking-widest text-steel hover:border-steel hover:text-white disabled:opacity-50"
          >
            {saving ? "Saving..." : "Save location"}
          </button>
        </form>
      )}

      <input
        aria-label="Search locations"
        type="search"
        placeholder="Search locations..."
        value={search}
        onChange={(event) => setSearch(event.target.value)}
        className="w-full rounded-sm border border-card-border/70 bg-white/[0.025] px-3 py-2.5 text-sm text-steel outline-none placeholder:text-muted focus:border-steel/70 md:max-w-sm"
      />

      {filtered.length === 0 ? (
        locations.length === 0 ? (
          <div className="border-y border-card-border/35 py-8">
            <EmptyState
              title="The location directory is empty."
              detail="A location is any address a production books, holds, or call sheets against. Add the first one with Add locations above, or add it on a project's Locations tab and it lands here."
            />
          </div>
        ) : (
          <p className="border-y border-card-border/35 py-8 text-sm text-muted">
            No location matches that search.
          </p>
        )
      ) : (
        <ul className="divide-y divide-card-border/30 border-y border-card-border/35">
          {filtered.map((row) => (
            <li key={row.id}>
              <Link
                href={`/app/locations/${encodeURIComponent(row.id)}`}
                className="grid gap-2 py-4 md:grid-cols-[minmax(0,1fr)_200px_140px_120px] md:items-center"
              >
                <span className="font-[family-name:var(--font-heading)] text-sm uppercase tracking-[0.08em] text-white">
                  {row.name}
                  <ExampleRecordTag recordId={row.id} />
                </span>
                <span className="text-xs text-chrome">{placeLabel(row)}</span>
                <span className="text-xs text-muted">
                  {row.contactName ?? "No contact"}
                </span>
                <span className="text-right text-xs tabular-nums text-steel">
                  {formatMoneyCents(row.dayRateCents) ?? "Quote path"}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
