"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import type { BookingResourceType } from "@prisma/client";
import { BOOKING_RESOURCE_TYPE_LABELS } from "@/lib/booking-resource";
import { useProjectClosed } from "@/components/admin/production/project-shell/ProjectClosedContext";

interface Option {
  /** Stable React key and select value. An unlinked crew row has no id yet. */
  key: string;
  /** The directory id a Hold points at. Empty for a hand-added crew row. */
  id: string;
  /** Set on crew rows: the API resolves the directory record from this. */
  projectCrewId?: string;
  name: string;
}
interface Props {
  projectId: string;
  people: Option[];
  vendors: Option[];
  locations: Option[];
  gearItems: Option[];
}

export default function PrePoPlaceHoldForm({
  projectId,
  people,
  vendors,
  locations,
  gearItems,
}: Props) {
  const router = useRouter();
  const closed = useProjectClosed();
  const [resourceType, setResourceType] =
    useState<BookingResourceType>("PERSON");
  const [selectedKey, setSelectedKey] = useState("");
  const [startsAt, setStartsAt] = useState("");
  const [endsAt, setEndsAt] = useState("");
  // A hold is an option with a clock on it. The route has always accepted
  // expiresAt and this form never sent one, so every hold was open-ended and
  // the daily sweep in lib/pre-pro/expire-lapsed-holds had nothing to lapse.
  const [expiresAt, setExpiresAt] = useState("");
  const [notes, setNotes] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const options =
    resourceType === "PERSON"
      ? people
      : resourceType === "VENDOR"
        ? vendors
        : resourceType === "LOCATION"
          ? locations
          : resourceType === "EQUIPMENT"
            ? gearItems
            : [];
  const selected = options.find((option) => option.key === selectedKey) ?? null;

  if (closed) return null;

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (!selected) {
      // A dead button is the defect this form is being fixed for. Say why.
      setError("Pick a resource before placing the hold.");
      return;
    }
    setSending(true);
    setError(null);
    const response = await fetch("/api/pre-pro/holds", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        projectId,
        resourceType,
        resourceId: selected.id || null,
        // A crew member added by hand has no directory record yet. The API
        // creates and links one rather than rejecting an option this form
        // offered.
        projectCrewId: selected.id ? null : (selected.projectCrewId ?? null),
        startDate: startsAt,
        endDate: endsAt,
        expiresAt: expiresAt || null,
        reason: notes || null,
      }),
    });
    if (!response.ok) {
      const body = (await response.json().catch(() => ({}))) as {
        error?: string;
      };
      setError(body.error ?? "Could not place hold");
      setSending(false);
      return;
    }
    setSelectedKey("");
    setStartsAt("");
    setEndsAt("");
    setNotes("");
    setSending(false);
    router.refresh();
  }
  return (
    <form onSubmit={submit} className="flex max-w-2xl flex-col gap-3">
      <label>
        <span className="text-[10px] uppercase tracking-widest text-muted">
          Resource type
        </span>
        <select
          value={resourceType}
          onChange={(e) => {
            setResourceType(e.target.value as BookingResourceType);
            setSelectedKey("");
          }}
          className="mt-1 w-full rounded border border-card-border bg-transparent px-3 py-2 text-steel"
        >
          {(Object.keys(BOOKING_RESOURCE_TYPE_LABELS) as BookingResourceType[])
            .filter((type) => type !== "TRAVEL" && type !== "OTHER")
            .map((type) => (
              <option key={type} value={type}>
                {BOOKING_RESOURCE_TYPE_LABELS[type]}
              </option>
            ))}
        </select>
      </label>
      <label>
        <span className="text-[10px] uppercase tracking-widest text-muted">
          Resource
        </span>
        <select
          value={selectedKey}
          onChange={(e) => setSelectedKey(e.target.value)}
          required
          className="mt-1 w-full rounded border border-card-border bg-transparent px-3 py-2 text-steel"
        >
          <option value="">Select...</option>
          {options.map((option) => (
            <option key={option.key} value={option.key}>
              {option.name}
            </option>
          ))}
        </select>
      </label>
      <div className="flex gap-3">
        <label className="flex-1">
          <span className="text-[10px] uppercase tracking-widest text-muted">
            Start date
          </span>
          <input
            type="date"
            value={startsAt}
            onChange={(e) => setStartsAt(e.target.value)}
            className="mt-1 w-full rounded border border-card-border bg-transparent px-3 py-2 text-steel"
          />
        </label>
        <label className="flex-1">
          <span className="text-[10px] uppercase tracking-widest text-muted">
            End date
          </span>
          <input
            type="date"
            value={endsAt}
            onChange={(e) => setEndsAt(e.target.value)}
            className="mt-1 w-full rounded border border-card-border bg-transparent px-3 py-2 text-steel"
          />
        </label>
      </div>
      <label>
        <span className="text-[10px] uppercase tracking-widest text-muted">
          Option expires
        </span>
        <input
          type="datetime-local"
          value={expiresAt}
          onChange={(e) => setExpiresAt(e.target.value)}
          className="mt-1 w-full rounded border border-card-border bg-transparent px-3 py-2 text-steel"
        />
        <span className="mt-1 block text-[10px] text-muted">
          When the other side stops holding it for you. Past this the hold
          lapses on its own and stops counting against their availability.
          Leave it blank and the hold stays open until somebody releases it.
        </span>
      </label>
      <label>
        <span className="text-[10px] uppercase tracking-widest text-muted">
          Reason
        </span>
        <textarea
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          rows={3}
          className="mt-1 w-full rounded border border-card-border bg-transparent px-3 py-2 text-sm text-steel"
          placeholder="Talent locked for shoot week, location pending permit, etc."
        />
      </label>
      <button
        type="submit"
        disabled={sending}
        className="self-start rounded bg-steel px-4 py-2 font-[family-name:var(--font-heading)] text-sm uppercase tracking-widest text-black disabled:opacity-50"
      >
        {sending ? "Placing..." : "Place hold"}
      </button>
      {error && <p className="text-xs text-red-400">{error}</p>}
    </form>
  );
}
