"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import type { PermitKind } from "@prisma/client";
import { MONEY_INPUT_PROPS, parseMoneyToCents } from "@/lib/money-input";
import { useProjectClosed } from "@/components/admin/production/project-shell/ProjectClosedContext";

interface LocationOption {
  id: string;
  name: string;
}
const LABELS: Record<PermitKind, string> = {
  FILM: "Film permit",
  PARKING: "Parking",
  DRONE: "Drone",
  STREET_CLOSURE: "Street closure",
  FIRE: "Fire marshal",
  OTHER: "Other",
  location_permit: "Location permit",
  film_permit: "Film permit",
  road_use: "Road use",
  airspace: "Airspace",
  water_use: "Water use",
  sound_variance: "Sound variance",
  fire_marshal: "Fire marshal",
  other: "Other",
};
const CREATE_KINDS: PermitKind[] = [
  "location_permit",
  "film_permit",
  "road_use",
  "airspace",
  "water_use",
  "sound_variance",
  "fire_marshal",
  "other",
];
export default function PermitForm({
  projectId,
  locations,
}: {
  projectId: string;
  locations: LocationOption[];
}) {
  const router = useRouter();
  const closed = useProjectClosed();
  const [kind, setKind] = useState<PermitKind>("film_permit");
  const [jurisdiction, setJurisdiction] = useState("");
  const [name, setName] = useState("");
  const [permitNumber, setPermitNumber] = useState("");
  const [locationId, setLocationId] = useState("");
  // The producer types DOLLARS; Permit.feeCents is an integer cents column,
  // so the conversion happens once, at this boundary.
  const [fee, setFee] = useState("");
  const [submittedAt, setSubmittedAt] = useState("");
  const [approvedAt, setApprovedAt] = useState("");
  const [expiresAt, setExpiresAt] = useState("");
  const [notes, setNotes] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (closed) return null;
  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setSending(true);
    setError(null);
    const response = await fetch("/api/pre-pro/permits", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        projectId,
        kind,
        jurisdiction,
        name,
        permitNumber: permitNumber || undefined,
        locationId: locationId || undefined,
        feeCents: parseMoneyToCents(fee),
        submittedAt: submittedAt || null,
        approvedAt: approvedAt || null,
        expiresAt: expiresAt || null,
        notes: notes || null,
      }),
    });
    if (!response.ok) {
      const body = (await response.json().catch(() => ({}))) as {
        error?: string;
      };
      setError(body.error ?? "Could not create permit");
      setSending(false);
      return;
    }
    setKind("film_permit");
    setJurisdiction("");
    setName("");
    setPermitNumber("");
    setLocationId("");
    setFee("");
    setSubmittedAt("");
    setApprovedAt("");
    setExpiresAt("");
    setNotes("");
    setSending(false);
    router.refresh();
  }
  return (
    <form onSubmit={submit} className="flex max-w-2xl flex-col gap-3">
      <label>
        <span className="text-[10px] uppercase tracking-widest text-muted">
          Kind
        </span>
        <select
          value={kind}
          onChange={(e) => setKind(e.target.value as PermitKind)}
          className="mt-1 w-full rounded border border-card-border bg-transparent px-3 py-2 text-steel"
        >
          {CREATE_KINDS.map((value) => (
            <option key={value} value={value}>
              {LABELS[value]}
            </option>
          ))}
        </select>
      </label>
      <label>
        <span className="text-[10px] uppercase tracking-widest text-muted">
          Jurisdiction
        </span>
        <input
          value={jurisdiction}
          onChange={(e) => setJurisdiction(e.target.value)}
          required
          className="mt-1 w-full rounded border border-card-border bg-transparent px-3 py-2 text-steel"
          placeholder="City permitting office, parks department, etc."
        />
      </label>
      <label>
        <span className="text-[10px] uppercase tracking-widest text-muted">
          Permit name
        </span>
        <input
          value={name}
          onChange={(e) => setName(e.target.value)}
          required
          className="mt-1 w-full rounded border border-card-border bg-transparent px-3 py-2 text-steel"
        />
      </label>
      <div className="flex gap-3">
        <label className="flex-1">
          <span className="text-[10px] uppercase tracking-widest text-muted">
            Permit number
          </span>
          <input
            value={permitNumber}
            onChange={(e) => setPermitNumber(e.target.value)}
            className="mt-1 w-full rounded border border-card-border bg-transparent px-3 py-2 text-steel"
          />
        </label>
        <label className="flex-1">
          <span className="text-[10px] uppercase tracking-widest text-muted">
            Location (optional)
          </span>
          <select
            value={locationId}
            onChange={(e) => setLocationId(e.target.value)}
            className="mt-1 w-full rounded border border-card-border bg-transparent px-3 py-2 text-steel"
          >
            <option value="">None</option>
            {locations.map((location) => (
              <option key={location.id} value={location.id}>
                {location.name}
              </option>
            ))}
          </select>
        </label>
        <label className="flex-1">
          <span className="text-[10px] uppercase tracking-widest text-muted">
            Fee ($)
          </span>
          <input
            {...MONEY_INPUT_PROPS}
            min={0}
            placeholder="0.00"
            value={fee}
            onChange={(e) => setFee(e.target.value)}
            className="mt-1 w-full rounded border border-card-border bg-transparent px-3 py-2 text-steel"
          />
        </label>
      </div>
      <div className="flex flex-wrap gap-3">
        {[
          ["Submitted", submittedAt, setSubmittedAt],
          ["Approved", approvedAt, setApprovedAt],
          ["Expires", expiresAt, setExpiresAt],
        ].map(([label, value, setter]) => (
          <label key={label as string} className="min-w-[9rem] flex-1">
            <span className="text-[10px] uppercase tracking-widest text-muted">
              {label as string}
            </span>
            <input
              type="date"
              value={value as string}
              onChange={(e) =>
                (setter as (value: string) => void)(e.target.value)
              }
              className="mt-1 w-full rounded border border-card-border bg-transparent px-3 py-2 text-steel"
            />
          </label>
        ))}
      </div>
      <label>
        <span className="text-[10px] uppercase tracking-widest text-muted">
          Notes
        </span>
        <textarea
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          rows={2}
          className="mt-1 w-full rounded border border-card-border bg-transparent px-3 py-2 text-sm text-steel"
        />
      </label>
      <button
        type="submit"
        disabled={sending}
        className="self-start rounded bg-steel px-4 py-2 font-[family-name:var(--font-heading)] text-sm uppercase tracking-widest text-black disabled:opacity-50"
      >
        {sending ? "Adding..." : "Add permit"}
      </button>
      {error && <p className="text-xs text-red-400">{error}</p>}
    </form>
  );
}
