"use client";

import { useMemo, useState } from "react";
import { toast } from "sonner";
import { EmptyState } from "@/components/app/EmptyState";
import { formatCentsOrPlaceholder } from "@/lib/money";
import {
  ApiMessageError,
  displayErrorMessage,
  readApiError,
} from "@/lib/safe-error";
import { AdminPaperPage } from "@/components/admin/AdminPaper";
import DirectoryCrossLinks from "@/components/admin/DirectoryCrossLinks";
import { useJevSearch } from "@/lib/search/use-jev-search";

export interface SerializedNetworkResource {
  id: string;
  name: string;
  category: string;
  specialties: string | null;
  description: string | null;
  metroArea: string | null;
  city: string | null;
  state: string | null;
  tier: string | null;
  dayRateCents: number | null;
  contactName: string | null;
  contactEmail: string | null;
  contactPhone: string | null;
  website: string | null;
  notes: string | null;
}

const CATEGORIES = [
  "crew",
  "gear",
  "location",
  "talent",
  "service",
  "post",
  "other",
];
const TIERS = ["A", "B", "C"];

interface FormState {
  name: string;
  category: string;
  specialties: string;
  metroArea: string;
  city: string;
  state: string;
  tier: string;
  /** Dollars as typed. Converted to cents once, in save(). */
  dayRate: string;
  contactName: string;
  contactEmail: string;
  contactPhone: string;
  website: string;
  description: string;
  notes: string;
}

const EMPTY_FORM: FormState = {
  name: "",
  category: "service",
  specialties: "",
  metroArea: "",
  city: "",
  state: "",
  tier: "",
  dayRate: "",
  contactName: "",
  contactEmail: "",
  contactPhone: "",
  website: "",
  description: "",
  notes: "",
};

function toForm(r: SerializedNetworkResource): FormState {
  return {
    name: r.name,
    category: r.category,
    specialties: r.specialties ?? "",
    metroArea: r.metroArea ?? "",
    city: r.city ?? "",
    state: r.state ?? "",
    tier: r.tier ?? "",
    dayRate: r.dayRateCents == null ? "" : (r.dayRateCents / 100).toFixed(2),
    contactName: r.contactName ?? "",
    contactEmail: r.contactEmail ?? "",
    contactPhone: r.contactPhone ?? "",
    website: r.website ?? "",
    description: r.description ?? "",
    notes: r.notes ?? "",
  };
}

const INPUT =
  "rounded border border-card-border bg-black/30 px-3 py-2 text-sm text-white placeholder:text-muted/50 focus:border-steel/50 focus:outline-none";

export default function NetworkPageClient({
  initial,
}: {
  initial: SerializedNetworkResource[];
}) {
  const [resources, setResources] =
    useState<SerializedNetworkResource[]>(initial);
  const [query, setQuery] = useState("");
  const [editingId, setEditingId] = useState<string | null>(null); // null = closed, "new" = adding, else id
  const [form, setForm] = useState<FormState>(EMPTY_FORM);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const searchResults = useJevSearch(
    query,
    resources.map((resource) => ({
      id: resource.id,
      title: resource.name,
      description: resource.description ?? undefined,
    })),
  );
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return searchResults.filter(
      resources,
      (resource) => resource.id,
      (resource) =>
        !q ||
        [resource.name, resource.category, resource.specialties, resource.metroArea, resource.description]
          .filter(Boolean)
          .join(" ")
          .toLowerCase()
          .includes(q),
    );
  }, [resources, query, searchResults]);

  function set<K extends keyof FormState>(key: K, value: string) {
    setForm((prev) => ({ ...prev, [key]: value }));
  }

  function openAdd() {
    setForm(EMPTY_FORM);
    setEditingId("new");
    setError("");
  }

  function openEdit(r: SerializedNetworkResource) {
    setForm(toForm(r));
    setEditingId(r.id);
    setError("");
  }

  function closeForm() {
    setEditingId(null);
    setForm(EMPTY_FORM);
    setError("");
  }

  async function save() {
    if (!form.name.trim() || !form.category.trim()) {
      setError("Name and category are required.");
      return;
    }
    // The column is integer cents; the field is dollars. Convert once, here,
    // and refuse a value that is not a number rather than posting NaN.
    const { dayRate, ...rest } = form;
    let dayRateCents: number | null = null;
    if (dayRate.trim()) {
      const dollars = Number(dayRate);
      if (!Number.isFinite(dollars) || dollars < 0) {
        setError("Day rate must be a number, or blank for no rate on file.");
        return;
      }
      dayRateCents = Math.round(dollars * 100);
    }
    setSaving(true);
    setError("");
    const isNew = editingId === "new";
    try {
      const res = await fetch(
        isNew
          ? "/api/admin/network-resources"
          : `/api/admin/network-resources/${editingId}`,
        {
          method: isNew ? "POST" : "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ ...rest, dayRateCents }),
        },
      );
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        setError(data?.error || "Save failed.");
        setSaving(false);
        return;
      }
      const saved = data.resource as SerializedNetworkResource;
      setResources((prev) =>
        isNew
          ? [...prev, saved]
          : prev.map((r) => (r.id === saved.id ? saved : r)),
      );
      closeForm();
    } catch {
      setError("Save failed.");
    }
    setSaving(false);
  }

  async function remove(id: string) {
    try {
      const res = await fetch(`/api/admin/network-resources/${id}`, {
        method: "DELETE",
      });
      if (!res.ok) {
        throw new ApiMessageError(
          await readApiError(res, "Could not delete the resource. Try again."),
        );
      }
      setResources((prev) => prev.filter((r) => r.id !== id));
    } catch (error) {
      // The confirm closes either way, so a failed DELETE looked exactly like
      // a cancelled one, on a row the producer believes they just removed.
      // `error` cannot carry this: its only renderer is inside the edit form,
      // which is closed whenever a delete runs.
      toast.error(
        displayErrorMessage(error, "Could not delete the resource. Try again."),
      );
    }
    setConfirmDeleteId(null);
  }

  return (
    <AdminPaperPage width="standard">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-[family-name:var(--font-heading)] text-xl font-bold uppercase tracking-wide text-white">
            Network
          </h1>
          <p className="text-xs text-muted">
            External partners Production Engine can pull in beyond its own crew
            and cast roster. Grounds the estimator coverage step.{" "}
            {resources.length} active.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search"
            className={INPUT}
          />
          <button
            type="button"
            onClick={editingId === "new" ? closeForm : openAdd}
            className="cursor-pointer whitespace-nowrap bg-steel px-4 py-2 text-xs font-semibold uppercase tracking-widest text-black transition-colors hover:bg-steel/80"
          >
            {editingId === "new" ? "Close" : "Add resource"}
          </button>
        </div>
      </div>

      <div className="mb-4">
        <DirectoryCrossLinks current="network" />
      </div>

      {editingId !== null && (
        <div className="mb-5 rounded-lg border border-card-border bg-black/20 p-4">
          <div className="mb-3 text-[10px] uppercase tracking-widest text-steel">
            {editingId === "new" ? "New resource" : "Edit resource"}
          </div>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            <input
              className={INPUT}
              placeholder="Name *"
              value={form.name}
              onChange={(e) => set("name", e.target.value)}
            />
            <select
              className={INPUT}
              value={form.category}
              onChange={(e) => set("category", e.target.value)}
            >
              {CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
            <select
              className={INPUT}
              value={form.tier}
              onChange={(e) => set("tier", e.target.value)}
            >
              <option value="">No tier</option>
              {TIERS.map((t) => (
                <option key={t} value={t}>
                  Tier {t}
                </option>
              ))}
            </select>
            <input
              className={INPUT}
              type="number"
              min="0"
              step="0.01"
              placeholder="Day rate (USD)"
              value={form.dayRate}
              onChange={(e) => set("dayRate", e.target.value)}
            />
            <input
              className={INPUT}
              placeholder="Specialties (pipe-separated)"
              value={form.specialties}
              onChange={(e) => set("specialties", e.target.value)}
            />
            <input
              className={INPUT}
              placeholder="Markets (e.g. DFW|Austin)"
              value={form.metroArea}
              onChange={(e) => set("metroArea", e.target.value)}
            />
            <input
              className={INPUT}
              placeholder="City"
              value={form.city}
              onChange={(e) => set("city", e.target.value)}
            />
            <input
              className={INPUT}
              placeholder="State"
              value={form.state}
              onChange={(e) => set("state", e.target.value)}
            />
            <input
              className={INPUT}
              placeholder="Contact name"
              value={form.contactName}
              onChange={(e) => set("contactName", e.target.value)}
            />
            <input
              className={INPUT}
              placeholder="Contact email"
              value={form.contactEmail}
              onChange={(e) => set("contactEmail", e.target.value)}
            />
            <input
              className={INPUT}
              placeholder="Contact phone"
              value={form.contactPhone}
              onChange={(e) => set("contactPhone", e.target.value)}
            />
            <input
              className={INPUT}
              placeholder="Website"
              value={form.website}
              onChange={(e) => set("website", e.target.value)}
            />
            <input
              className={INPUT}
              placeholder="Description"
              value={form.description}
              onChange={(e) => set("description", e.target.value)}
            />
            <textarea
              className={`${INPUT} sm:col-span-2 lg:col-span-3`}
              rows={2}
              placeholder="Internal notes"
              value={form.notes}
              onChange={(e) => set("notes", e.target.value)}
            />
          </div>
          {error && <p className="mt-3 text-xs text-red-400">{error}</p>}
          <div className="mt-3 flex items-center gap-2">
            <button
              type="button"
              onClick={save}
              disabled={saving}
              className="cursor-pointer bg-steel px-5 py-2 text-xs font-semibold uppercase tracking-widest text-black transition-colors hover:bg-steel/80 disabled:opacity-40"
            >
              {saving ? "Saving" : "Save"}
            </button>
            <button
              type="button"
              onClick={closeForm}
              className="cursor-pointer px-3 py-2 text-xs uppercase tracking-widest text-muted transition-colors hover:text-white"
            >
              Cancel
            </button>
          </div>
        </div>
      )}

      <div className="overflow-hidden rounded-lg border border-card-border">
        <div className="hidden grid-cols-[1.6fr_0.7fr_0.9fr_0.5fr_0.6fr_auto] gap-3 border-b border-card-border bg-black/20 px-4 py-2 text-[9px] uppercase tracking-widest text-muted md:grid">
          <span>Resource</span>
          <span>Category</span>
          <span>Markets</span>
          <span>Tier</span>
          <span>Day rate</span>
          <span className="text-right">Actions</span>
        </div>
        {filtered.length === 0 ? (
          resources.length === 0 ? (
            <div className="px-4 py-6">
              <EmptyState
                title="The network is empty."
                detail="Network resources are the people and companies outside your own crew list: partner producers, fixers, studios, post houses, the ones you call when a job needs someone you do not have. Add the first one with Add resource above, and tag it by category, market, and tier so it is findable later."
              />
            </div>
          ) : (
            <div className="px-4 py-6 text-sm text-muted">
              No resources match that search.
            </div>
          )
        ) : (
          filtered.map((r) => (
            <div
              key={r.id}
              className="grid grid-cols-1 gap-1 border-b border-card-border/60 px-4 py-3 last:border-b-0 md:grid-cols-[1.6fr_0.7fr_0.9fr_0.5fr_0.6fr_auto] md:items-center md:gap-3"
            >
              <div>
                <div className="text-sm text-white">{r.name}</div>
                {r.specialties && (
                  <div className="text-[11px] text-muted">
                    {r.specialties.replace(/\|/g, ", ")}
                  </div>
                )}
              </div>
              <div className="text-xs text-chrome">{r.category}</div>
              <div className="text-xs text-chrome">
                {r.metroArea ?? r.city ?? "-"}
              </div>
              <div className="text-xs text-chrome">{r.tier ?? "-"}</div>
              <div className="text-xs tabular-nums text-chrome">
                {formatCentsOrPlaceholder(r.dayRateCents, "-")}
              </div>
              <div className="flex items-center justify-start gap-2 md:justify-end">
                {confirmDeleteId === r.id ? (
                  <>
                    <button
                      type="button"
                      onClick={() => remove(r.id)}
                      className="cursor-pointer text-[11px] uppercase tracking-widest text-red-400 hover:text-red-300"
                    >
                      Delete
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteId(null)}
                      className="cursor-pointer text-[11px] uppercase tracking-widest text-muted hover:text-white"
                    >
                      Cancel
                    </button>
                  </>
                ) : (
                  <>
                    <button
                      type="button"
                      onClick={() => openEdit(r)}
                      className="cursor-pointer text-[11px] uppercase tracking-widest text-steel hover:text-white"
                    >
                      Edit
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteId(r.id)}
                      className="cursor-pointer text-[11px] uppercase tracking-widest text-muted hover:text-red-400"
                    >
                      Remove
                    </button>
                  </>
                )}
              </div>
            </div>
          ))
        )}
      </div>
    </AdminPaperPage>
  );
}
