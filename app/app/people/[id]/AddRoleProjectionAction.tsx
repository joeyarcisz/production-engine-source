"use client";

/**
 * Phase 6: add a role projection to an existing Person.
 *
 * Default state per Rule 5: a small "+ Add role" button. Click
 * expands an inline picker showing the projection types this Person
 * does NOT yet carry. Each option is a button; clicking it reveals
 * the conditional inputs for that projection (Crew role, Vendor
 * select) before submit.
 *
 * Vendor Contact path lazy-loads /api/vendors when the producer
 * picks Vendor; the dropdown shows up to 200 vendors with
 * preferred-first ordering.
 *
 * On success: route refresh so the new badge appears immediately.
 */
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  ApiMessageError,
  displayErrorMessage,
  readApiError,
} from "@/lib/safe-error";

type Projection = "client" | "crew" | "talent" | "vendor";

interface ExistingProjections {
  contacts: number;
  crewMembers: number;
  castMembers: number;
  talent: number;
  vendorContacts: number;
}

interface VendorRow {
  id: string;
  name: string;
  preferred: boolean;
}

interface Props {
  personId: string;
  existingProjections: ExistingProjections;
}

const ALL_PROJECTIONS: { value: Projection; label: string }[] = [
  { value: "crew", label: "Crew" },
  { value: "talent", label: "Talent" },
  { value: "client", label: "Client" },
  { value: "vendor", label: "Vendor contact" },
];

export default function AddRoleProjectionAction({
  personId,
  existingProjections,
}: Props) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [selected, setSelected] = useState<Projection | null>(null);
  const [crewRole, setCrewRole] = useState("");
  const [vendorId, setVendorId] = useState("");
  const [vendors, setVendors] = useState<VendorRow[] | null>(null);
  const [status, setStatus] = useState<"idle" | "sending" | "error">("idle");
  const [error, setError] = useState<string | null>(null);
  const vendorsFetched = useRef(false);

  // Lazy-load vendors when the producer selects the vendor option.
  useEffect(() => {
    if (selected !== "vendor" || vendorsFetched.current) return;
    vendorsFetched.current = true;
    fetch("/api/vendors")
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(`${r.status}`))))
      .then((data: VendorRow[]) => {
        const minimal = data
          .map((v) => ({ id: v.id, name: v.name, preferred: v.preferred }))
          .sort((a, b) => {
            if (a.preferred !== b.preferred) return a.preferred ? -1 : 1;
            return a.name.localeCompare(b.name);
          });
        setVendors(minimal);
      })
      .catch(() => {
        setVendors([]);
        setError("Could not load vendors.");
      });
  }, [selected]);

  const available = ALL_PROJECTIONS.filter((p) => {
    if (p.value === "client") return existingProjections.contacts === 0;
    if (p.value === "crew") return existingProjections.crewMembers === 0;
    // Talent merges with the legacy CastMember projection per Phase 6
    // follow-up; only offer it when neither side is present.
    if (p.value === "talent")
      return (
        existingProjections.talent === 0 &&
        existingProjections.castMembers === 0
      );
    // vendor: a Person can be a contact at multiple vendors, so this is
    // always available. The server enforces per-vendor uniqueness.
    return true;
  });

  if (available.length === 0) return null;

  function reset() {
    setSelected(null);
    setCrewRole("");
    setVendorId("");
    setError(null);
    setStatus("idle");
  }

  function close() {
    reset();
    setOpen(false);
  }

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="text-[10px] uppercase tracking-widest px-2 py-0.5 border border-dashed border-card-border text-muted hover:text-white hover:border-chrome rounded-sm font-[family-name:var(--font-heading)] transition-colors"
      >
        + Add role
      </button>
    );
  }

  async function submit() {
    if (!selected) return;
    if (selected === "crew" && crewRole.trim().length === 0) {
      setError("Crew role is required (e.g. DP, Gaffer, Producer).");
      return;
    }
    if (selected === "vendor" && vendorId.trim().length === 0) {
      setError("Pick a vendor.");
      return;
    }
    setStatus("sending");
    setError(null);
    try {
      const res = await fetch(`/api/people/${personId}/projections`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          projection: selected,
          crewRole: selected === "crew" ? crewRole.trim() : null,
          vendorId: selected === "vendor" ? vendorId : null,
        }),
      });
      if (!res.ok) {
        throw new ApiMessageError(
          await readApiError(res, "The role could not be added. Try again."),
        );
      }
      const data = (await res.json()) as { ok: boolean; error?: string };
      if (!data.ok) {
        throw new ApiMessageError(
          data.error?.trim() || "The role could not be added. Try again.",
        );
      }
      close();
      router.refresh();
    } catch (err) {
      setStatus("error");
      setError(
        displayErrorMessage(err, "The role could not be added. Try again."),
      );
    }
  }

  return (
    <div className="border border-card-border bg-card/40 rounded-sm p-3 space-y-2.5 w-full sm:max-w-md inline-block">
      <div className="flex items-center justify-between gap-3">
        <span className="text-[10px] uppercase tracking-widest text-white font-[family-name:var(--font-heading)]">
          Add a role
        </span>
        <button
          type="button"
          onClick={close}
          className="text-[10px] uppercase tracking-widest text-muted hover:text-chrome font-[family-name:var(--font-heading)] transition-colors"
        >
          Cancel
        </button>
      </div>

      <div className="flex flex-wrap gap-1.5">
        {available.map((p) => (
          <button
            key={p.value}
            type="button"
            onClick={() => {
              setSelected(p.value);
              setError(null);
            }}
            className={`text-[10px] uppercase tracking-widest px-2 py-1 border rounded-sm font-[family-name:var(--font-heading)] transition-colors ${
              selected === p.value
                ? "border-steel bg-steel/10 text-white"
                : "border-card-border text-chrome hover:text-white hover:border-chrome"
            }`}
          >
            {p.label}
          </button>
        ))}
      </div>

      {selected === "crew" ? (
        <input aria-label="Crew role (e.g. DP, Gaffer)"
          type="text"
          autoFocus
          value={crewRole}
          onChange={(e) => setCrewRole(e.target.value)}
          placeholder="Crew role (e.g. DP, Gaffer)"
          className="w-full bg-black/40 border border-card-border px-2.5 py-1.5 text-[12px] text-white rounded-sm focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60 focus:border-chrome"
        />
      ) : null}

      {selected === "vendor" ? (
        <select
          value={vendorId}
          onChange={(e) => setVendorId(e.target.value)}
          disabled={vendors == null}
          className="w-full bg-black/40 border border-card-border px-2.5 py-1.5 text-[12px] text-white rounded-sm focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60 focus:border-chrome disabled:opacity-50"
        >
          <option value="">
            {vendors == null ? "Loading vendors..." : "Pick a vendor"}
          </option>
          {vendors?.map((v) => (
            <option key={v.id} value={v.id}>
              {v.preferred ? "* " : ""}
              {v.name}
            </option>
          ))}
        </select>
      ) : null}

      {error ? (
        <div className="text-[10px] text-red-300">{error}</div>
      ) : null}

      <div className="flex items-center justify-end gap-2">
        <button
          type="button"
          onClick={submit}
          disabled={status === "sending" || !selected}
          className="text-[10px] uppercase tracking-widest bg-steel text-[#0A0A0A] px-3 py-1 rounded-sm hover:bg-white transition-colors font-[family-name:var(--font-heading)] disabled:opacity-40"
        >
          {status === "sending" ? "Adding..." : "Add"}
        </button>
      </div>
    </div>
  );
}
