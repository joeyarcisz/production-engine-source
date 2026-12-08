"use client";

/**
 * Phase 6: Add Person workflow.
 *
 * Default-closed inline expansion on the /app/people list header
 * (Rule 5). When closed: a single small "Add contact" button. When
 * open: a compact form with display name (required), primary email,
 * primary phone, role (single select: Client / Crew / Cast / Talent),
 * and a conditional "Crew role" input when role=crew.
 *
 * Vendor Contact is intentionally not offered here: VendorContact
 * requires a Vendor id and is reached via the per-Person "Add role"
 * affordance on the detail page.
 *
 * On success: closes itself, then navigates the producer to the new
 * Person's detail page so they can immediately continue with rate
 * card, projections, or bookings.
 */
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import {
  ApiMessageError,
  displayErrorMessage,
  readApiError,
} from "@/lib/safe-error";

type RoleKey = "client" | "crew" | "talent";

/**
 * Audit 2026-05-18 P2-6: copy-pasted names from email signatures or vCard
 * exports often arrive with non-canonical Unicode (e.g. ligatures, decomposed
 * accents, embedded zero-width joiners) and stray whitespace. Normalize at
 * the boundary so the same human doesn't double-store as both "Jose" and
 * "Jose " under separate Person rows. Mirrors the server-side normalize in
 * lib/validations.ts -> createPersonSchema.
 */
function normalizeName(raw: string): string {
  return raw
    .normalize("NFKC")
    .replace(/[​‌‍⁠﻿]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

const ROLE_OPTIONS: { value: RoleKey; label: string; hint: string }[] = [
  { value: "crew", label: "Crew", hint: "bookable on a project; appears in the crew directory" },
  { value: "talent", label: "Talent", hint: "on-camera role; bookable on a project" },
  { value: "client", label: "Client", hint: "contact in the CRM (lead to client lifecycle)" },
];

export default function AddPersonForm({
  startOpen = false,
  onClose,
}: {
  /** Mount with the form already showing (the Add contacts sheet does). */
  startOpen?: boolean;
  /** Called when the producer cancels, so a host can take the form away. */
  onClose?: () => void;
} = {}) {
  const router = useRouter();
  const [open, setOpen] = useState(startOpen);
  const [displayName, setDisplayName] = useState("");
  const [primaryEmail, setPrimaryEmail] = useState("");
  const [phoneMobile, setPhoneMobile] = useState("");
  const [role, setRole] = useState<RoleKey>("crew");
  const [crewRole, setCrewRole] = useState("");
  const [status, setStatus] = useState<"idle" | "sending" | "error">("idle");
  const [error, setError] = useState<string | null>(null);
  // Audit 2026-05-18 P1-8: a fast double-click on "Create contact" fired two
  // concurrent POSTs, racing against the server side P2002 collision check
  // and sometimes ending up with the producer landing on a half-created
  // Person. A ref-based lock is set synchronously inside submit before
  // setStatus is dispatched (state updates are async, so checking status
  // alone leaves a window open). Cleared in the finally to handle the error
  // branch too.
  const inFlightRef = useRef(false);

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="text-[10px] uppercase tracking-widest bg-steel text-[#0A0A0A] px-3 py-1.5 rounded-sm hover:bg-white transition-colors font-[family-name:var(--font-heading)] shrink-0"
      >
        Add contact
      </button>
    );
  }

  // When open, the form mounts inline (the parent slot can host the
  // full form). The form sets its own max width and stacks fields in
  // a 1- or 2-column grid based on viewport.

  function reset() {
    setDisplayName("");
    setPrimaryEmail("");
    setPhoneMobile("");
    setRole("crew");
    setCrewRole("");
    setError(null);
    setStatus("idle");
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const trimmedName = normalizeName(displayName);
    if (trimmedName.length === 0) {
      setError("Display name is required.");
      return;
    }
    if (role === "crew" && crewRole.trim().length === 0) {
      setError("Crew role is required (e.g. DP, Gaffer, Producer).");
      return;
    }
    if (inFlightRef.current) return;
    inFlightRef.current = true;
    setStatus("sending");
    setError(null);
    try {
      const res = await fetch("/api/people", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          displayName: trimmedName,
          primaryEmail: primaryEmail.trim() || null,
          phoneMobile: phoneMobile.trim() || null,
          role,
          crewRole: role === "crew" ? crewRole.trim() : null,
        }),
      });
      if (!res.ok) {
        throw new ApiMessageError(
          await readApiError(res, "The contact could not be added. Try again."),
        );
      }
      const data = (await res.json()) as {
        ok: boolean;
        person?: { id: string; displayName: string };
        error?: string;
      };
      if (!data.ok || !data.person) {
        throw new ApiMessageError(
          data.error?.trim() || "The contact could not be added. Try again.",
        );
      }
      reset();
      setOpen(false);
      router.push(`/app/people/${data.person.id}`);
      router.refresh();
    } catch (err) {
      setStatus("error");
      setError(
        displayErrorMessage(err, "The contact could not be added. Try again."),
      );
    } finally {
      inFlightRef.current = false;
    }
  }

  const inputClass =
    "w-full bg-black/40 border border-card-border px-3 py-2 text-[13px] text-white rounded-sm focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60 focus:border-chrome";

  return (
    <form
      onSubmit={submit}
      className="border border-card-border bg-card/40 rounded-sm p-4 space-y-3 w-full sm:max-w-2xl"
    >
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-[11px] uppercase tracking-widest text-white font-[family-name:var(--font-heading)]">
          Add contact
        </h2>
        <button
          type="button"
          onClick={() => {
            reset();
            setOpen(false);
            onClose?.();
          }}
          className="text-[10px] uppercase tracking-widest text-muted hover:text-chrome font-[family-name:var(--font-heading)] transition-colors"
        >
          Cancel
        </button>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <Field label="Display name" required>
          <input aria-label="e.g. Pia Aceves"
            type="text"
            autoFocus
            value={displayName}
            onChange={(e) => setDisplayName(e.target.value)}
            placeholder="e.g. Pia Aceves"
            className={inputClass}
          />
        </Field>
        <Field label="Primary email">
          <input aria-label="optional"
            type="email"
            value={primaryEmail}
            onChange={(e) => setPrimaryEmail(e.target.value)}
            placeholder="optional"
            className={inputClass}
          />
        </Field>
        <Field label="Mobile phone">
          <input aria-label="optional"
            type="tel"
            value={phoneMobile}
            onChange={(e) => setPhoneMobile(e.target.value)}
            placeholder="optional"
            className={inputClass}
          />
        </Field>
        <Field label="Initial role" required>
          <select
            value={role}
            onChange={(e) => setRole(e.target.value as RoleKey)}
            className={inputClass}
          >
            {ROLE_OPTIONS.map((r) => (
              <option key={r.value} value={r.value}>
                {r.label}
              </option>
            ))}
          </select>
          <span className="block text-[10px] text-muted mt-1">
            {ROLE_OPTIONS.find((r) => r.value === role)?.hint}
          </span>
        </Field>
        {role === "crew" ? (
          <Field label="Crew role" required>
            <input aria-label="e.g. DP, Gaffer, Producer"
              type="text"
              value={crewRole}
              onChange={(e) => setCrewRole(e.target.value)}
              placeholder="e.g. DP, Gaffer, Producer"
              className={inputClass}
            />
          </Field>
        ) : null}
      </div>

      {error ? (
        <div className="text-[11px] text-red-300 border border-red-500/40 bg-red-500/10 px-3 py-2 rounded-sm">
          {error}
        </div>
      ) : null}

      <div className="flex items-center justify-end gap-2">
        <button
          type="submit"
          disabled={status === "sending"}
          className="text-[10px] uppercase tracking-widest bg-steel text-[#0A0A0A] px-4 py-1.5 rounded-sm hover:bg-white transition-colors font-[family-name:var(--font-heading)] disabled:opacity-50"
        >
          {status === "sending" ? "Creating..." : "Create contact"}
        </button>
      </div>
      <p className="text-[10px] text-muted leading-relaxed">
        Vendor contacts require a vendor and are added from the Person detail
        page after create.
      </p>
    </form>
  );
}

function Field({
  label,
  required,
  children,
}: {
  label: string;
  required?: boolean;
  children: React.ReactNode;
}) {
  return (
    <label className="block space-y-1.5">
      <span className="text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)]">
        {label}
        {required ? <span className="text-amber-400 ml-1">*</span> : null}
      </span>
      {children}
    </label>
  );
}
