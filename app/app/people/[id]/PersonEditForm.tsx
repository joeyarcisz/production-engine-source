"use client";

/**
 * Phase 6 follow-up: inline edit form for Person identity facts and
 * role-projection cleanup.
 *
 * Scope:
 *   - Identity/contact fields displayed in the Person header.
 *   - Role removal: an inline chip list of the Person's CURRENT roles.
 *     Producers click a chip to mark it for removal (visually marked
 *     with a strikethrough + red ring); Save soft-deletes those
 *     projection rows in the same PATCH.
 *
 * Role ADDITION lives on AddRoleProjectionAction (separate component);
 * adding has more inputs and a different flow. Standing rate edits
 * live on StandingRateForm.
 *
 * Default state per Rule 5: button only. Expands to a compact form
 * in-place on the Person detail header.
 */
import { useRouter } from "next/navigation";
import { useState } from "react";
import { dollarsToCents } from "@/lib/money-fields";
import {
  ApiMessageError,
  displayErrorMessage,
  readApiError,
} from "@/lib/safe-error";

type RemovableRole = "client" | "crew" | "talent" | "vendor";

interface CurrentRole {
  key: RemovableRole;
  label: string;
}

interface Props {
  personId: string;
  initial: {
    displayName: string;
    primaryEmail: string | null;
    phoneMobile: string | null;
    phoneOffice: string | null;
    instagramHandle: string | null;
    website: string | null;
    city: string | null;
    state: string | null;
    country: string | null;
    /** Lightweight identity tag for GLM employees. */
    isGlmEmployee: boolean;
    /** RM Phase 2.D: lightweight vendor-contact flag. */
    isVendor: boolean;
    /** Most-recent Contact.company. Only editable when client role is active. */
    company: string | null;
    /**
     * Self-reported crew profile (from the public /crew-profile form).
     * Money is integer cents; the form shows/accepts dollars and converts
     * back to cents on submit. Only editable when the crew profile section
     * is relevant (crew role present, or a value already exists).
     */
    dayRateCents: number | null;
    kitFeeCents: number | null;
    gearNotes: string | null;
  };
  /**
   * Which projection types this Person currently has. Drives which
   * role chips are shown in the Edit form's Roles section. Cast and
   * Talent are merged into a single "Talent" chip; checking it off
   * removes BOTH on the server.
   */
  currentRoles: {
    client: boolean;
    crew: boolean;
    talent: boolean;
    vendor: boolean;
  };
}

const ROLE_LABELS: Record<RemovableRole, string> = {
  client: "Client",
  crew: "Crew",
  talent: "Talent",
  vendor: "Vendor contact",
};

/** Integer cents to a dollars string for a money input. "" when null. */
function centsToDollarsInput(cents: number | null): string {
  return cents != null ? String(cents / 100) : "";
}

export default function PersonEditForm({ personId, initial, currentRoles }: Props) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [displayName, setDisplayName] = useState(initial.displayName);
  const [primaryEmail, setPrimaryEmail] = useState(initial.primaryEmail ?? "");
  const [phoneMobile, setPhoneMobile] = useState(initial.phoneMobile ?? "");
  const [phoneOffice, setPhoneOffice] = useState(initial.phoneOffice ?? "");
  const [instagramHandle, setInstagramHandle] = useState(
    initial.instagramHandle ?? "",
  );
  const [website, setWebsite] = useState(initial.website ?? "");
  const [city, setCity] = useState(initial.city ?? "");
  const [stateValue, setStateValue] = useState(initial.state ?? "");
  const [country, setCountry] = useState(initial.country ?? "");
  const [isGlmEmployee, setIsGlmEmployee] = useState(initial.isGlmEmployee);
  const [isVendor, setIsVendor] = useState(initial.isVendor);
  const [company, setCompany] = useState(initial.company ?? "");
  const [dayRate, setDayRate] = useState(
    centsToDollarsInput(initial.dayRateCents),
  );
  const [kitFee, setKitFee] = useState(centsToDollarsInput(initial.kitFeeCents));
  const [gearNotes, setGearNotes] = useState(initial.gearNotes ?? "");
  const [toRemove, setToRemove] = useState<Set<RemovableRole>>(new Set());
  const [status, setStatus] = useState<"idle" | "sending" | "error">("idle");
  const [error, setError] = useState<string | null>(null);

  // Crew profile (self-reported day rate / kit fee / gear) is crew-flavored.
  // Per No-Dashboard-Theater (render only when relevant) show the inputs when
  // the person has a crew role OR already carries a value, so existing data
  // is never stranded uneditable, but a pure client gets no empty crew block.
  const showCrewProfile =
    currentRoles.crew ||
    initial.dayRateCents != null ||
    initial.kitFeeCents != null ||
    !!initial.gearNotes;

  const roleChips: CurrentRole[] = [
    currentRoles.client ? { key: "client", label: ROLE_LABELS.client } : null,
    currentRoles.crew ? { key: "crew", label: ROLE_LABELS.crew } : null,
    currentRoles.talent ? { key: "talent", label: ROLE_LABELS.talent } : null,
    currentRoles.vendor ? { key: "vendor", label: ROLE_LABELS.vendor } : null,
  ].filter((c): c is CurrentRole => c !== null);

  function toggleRemove(role: RemovableRole) {
    setToRemove((prev) => {
      const next = new Set(prev);
      if (next.has(role)) next.delete(role);
      else next.add(role);
      return next;
    });
  }

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="text-[10px] uppercase tracking-widest px-3 py-1.5 border border-card-border text-chrome hover:text-white hover:border-chrome rounded-sm font-[family-name:var(--font-heading)] transition-colors"
      >
        Edit
      </button>
    );
  }

  function cancel() {
    setDisplayName(initial.displayName);
    setPrimaryEmail(initial.primaryEmail ?? "");
    setPhoneMobile(initial.phoneMobile ?? "");
    setPhoneOffice(initial.phoneOffice ?? "");
    setInstagramHandle(initial.instagramHandle ?? "");
    setWebsite(initial.website ?? "");
    setCity(initial.city ?? "");
    setStateValue(initial.state ?? "");
    setCountry(initial.country ?? "");
    setIsGlmEmployee(initial.isGlmEmployee);
    setIsVendor(initial.isVendor);
    setCompany(initial.company ?? "");
    setDayRate(centsToDollarsInput(initial.dayRateCents));
    setKitFee(centsToDollarsInput(initial.kitFeeCents));
    setGearNotes(initial.gearNotes ?? "");
    setToRemove(new Set());
    setError(null);
    setStatus("idle");
    setOpen(false);
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const trimmedName = displayName.trim();
    if (trimmedName.length === 0) {
      setError("Display name is required.");
      return;
    }
    // Money inputs are in DOLLARS; convert to integer cents on submit.
    const dayRateNum = dayRate.trim() === "" ? null : Number(dayRate.trim());
    const kitFeeNum = kitFee.trim() === "" ? null : Number(kitFee.trim());
    if (showCrewProfile) {
      if (
        dayRateNum !== null &&
        (!Number.isFinite(dayRateNum) || dayRateNum < 0)
      ) {
        setError("Day rate must be a positive dollar amount.");
        return;
      }
      if (
        kitFeeNum !== null &&
        (!Number.isFinite(kitFeeNum) || kitFeeNum < 0)
      ) {
        setError("Kit fee must be a positive dollar amount.");
        return;
      }
    }
    setStatus("sending");
    setError(null);
    try {
      const res = await fetch(`/api/people/${personId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          displayName: trimmedName,
          primaryEmail: primaryEmail.trim() || null,
          phoneMobile: phoneMobile.trim() || null,
          phoneOffice: phoneOffice.trim() || null,
          instagramHandle: instagramHandle.trim() || null,
          website: website.trim() || null,
          city: city.trim() || null,
          state: stateValue.trim() || null,
          country: country.trim() || null,
          isGlmEmployee,
          isVendor,
          ...(currentRoles.client ? { company: company.trim() || null } : {}),
          ...(showCrewProfile
            ? {
                dayRateCents: dollarsToCents(dayRateNum),
                kitFeeCents: dollarsToCents(kitFeeNum),
                gearNotes: gearNotes.trim() || null,
              }
            : {}),
          removeProjections: Array.from(toRemove),
        }),
      });
      if (!res.ok) {
        throw new ApiMessageError(
          await readApiError(
            res,
            "The changes could not be saved. Try again.",
          ),
        );
      }
      const data = (await res.json()) as { ok: boolean; error?: string };
      if (!data.ok) {
        throw new ApiMessageError(
          data.error?.trim() || "The changes could not be saved. Try again.",
        );
      }
      setStatus("idle");
      setOpen(false);
      setToRemove(new Set());
      router.refresh();
    } catch (err) {
      setStatus("error");
      setError(
        displayErrorMessage(err, "The changes could not be saved. Try again."),
      );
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
          Edit person
        </h2>
        <button
          type="button"
          onClick={cancel}
          className="text-[10px] uppercase tracking-widest text-muted hover:text-chrome font-[family-name:var(--font-heading)] transition-colors"
        >
          Cancel
        </button>
      </div>

      <Field label="Display name" required>
        <input
          type="text"
          autoFocus
          value={displayName}
          onChange={(e) => setDisplayName(e.target.value)}
          className={inputClass}
        />
      </Field>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <Field label="Primary email">
          <input
            type="email"
            value={primaryEmail}
            onChange={(e) => setPrimaryEmail(e.target.value)}
            placeholder="optional"
            className={inputClass}
          />
        </Field>
        <Field label="Mobile phone">
          <input
            type="tel"
            value={phoneMobile}
            onChange={(e) => setPhoneMobile(e.target.value)}
            placeholder="optional"
            className={inputClass}
          />
        </Field>
        <Field label="Office phone">
          <input
            type="tel"
            value={phoneOffice}
            onChange={(e) => setPhoneOffice(e.target.value)}
            placeholder="optional"
            className={inputClass}
          />
        </Field>
        <Field label="Instagram">
          <input
            type="text"
            value={instagramHandle}
            onChange={(e) => setInstagramHandle(e.target.value)}
            placeholder="@handle"
            className={inputClass}
          />
        </Field>
      </div>

      <Field label="Website">
        <input
          type="text"
          value={website}
          onChange={(e) => setWebsite(e.target.value)}
          placeholder="yourcompany.com"
          className={inputClass}
        />
      </Field>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <Field label="City">
          <input
            type="text"
            value={city}
            onChange={(e) => setCity(e.target.value)}
            placeholder="optional"
            className={inputClass}
          />
        </Field>
        <Field label="State">
          <input
            type="text"
            value={stateValue}
            onChange={(e) => setStateValue(e.target.value)}
            placeholder="optional"
            className={inputClass}
          />
        </Field>
        <Field label="Country">
          <input
            type="text"
            value={country}
            onChange={(e) => setCountry(e.target.value)}
            placeholder="optional"
            className={inputClass}
          />
        </Field>
      </div>

      {currentRoles.client ? (
        <Field label="Company">
          <input
            type="text"
            value={company}
            onChange={(e) => setCompany(e.target.value)}
            placeholder="Agency, brand, or business name"
            className={inputClass}
          />
        </Field>
      ) : null}

      {/* Crew profile: self-reported via the public /crew-profile form,
          editable here so producers can correct it. Day rate and kit fee
          are MONEY: shown/entered in dollars, converted to integer cents on
          submit. These are distinct from the producer-authored standing
          rate card, which stays the booking source of truth. */}
      {showCrewProfile ? (
        <div className="space-y-3 border-t border-dashed border-card-border pt-3">
          <span className="text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)] flex items-baseline justify-between gap-2">
            <span>Crew profile</span>
            <span className="text-[9px] text-chrome normal-case tracking-normal">
              self-reported; usual rate card stays the booking rate
            </span>
          </span>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Field label="Day rate (USD)">
              <input
                type="text"
                inputMode="decimal"
                value={dayRate}
                onChange={(e) => setDayRate(e.target.value)}
                placeholder="e.g. 750"
                className={inputClass}
              />
            </Field>
            <Field label="Kit fee (USD)">
              <input
                type="text"
                inputMode="decimal"
                value={kitFee}
                onChange={(e) => setKitFee(e.target.value)}
                placeholder="e.g. 150"
                className={inputClass}
              />
            </Field>
          </div>
          <Field label="Gear notes">
            <textarea
              value={gearNotes}
              onChange={(e) => setGearNotes(e.target.value)}
              rows={3}
              placeholder="Owns RED Komodo, 2x Aputure 600d, etc."
              className={inputClass}
            />
          </Field>
        </div>
      ) : null}

      {/* RM Phase 2.D: vendor flag. Sits between identity fields and the
          role chip section because it's a label on the contact itself,
          not a projection. Flipping it on adds a Vendor pill to the
          header without creating a VendorContact row. */}
      <label className="flex items-center gap-2 cursor-pointer select-none">
        <input
          type="checkbox"
          checked={isGlmEmployee}
          onChange={(e) => setIsGlmEmployee(e.target.checked)}
          className="w-3.5 h-3.5 accent-emerald-500"
        />
        <span className="text-[10px] uppercase tracking-widest text-chrome font-[family-name:var(--font-heading)]">
          On your staff
        </span>
        <span className="text-[10px] text-muted normal-case tracking-normal">
          (internal staff member)
        </span>
      </label>
      <label className="flex items-center gap-2 cursor-pointer select-none">
        <input
          type="checkbox"
          checked={isVendor}
          onChange={(e) => setIsVendor(e.target.checked)}
          className="w-3.5 h-3.5 accent-cyan-500"
        />
        <span className="text-[10px] uppercase tracking-widest text-chrome font-[family-name:var(--font-heading)]">
          Vendor contact
        </span>
        <span className="text-[10px] text-muted normal-case tracking-normal">
          (e.g. rep at a rental house, not linked to a specific vendor)
        </span>
      </label>

      {/* Roles section: producers click a chip to mark it for removal.
          Marked chips show a red ring + strikethrough; clicking again
          un-marks. Save soft-deletes the marked projections. Roles
          are ADDED via the separate AddRoleProjectionAction button
          on the Person header. */}
      {roleChips.length > 0 ? (
        <div className="space-y-1.5">
          <span className="text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)] flex items-baseline justify-between gap-2">
            <span>Current roles</span>
            {toRemove.size > 0 ? (
              <span className="text-[9px] text-red-300 normal-case tracking-normal">
                {toRemove.size} marked for removal
              </span>
            ) : (
              <span className="text-[9px] text-chrome normal-case tracking-normal">
                click a chip to mark for removal
              </span>
            )}
          </span>
          <div className="flex flex-wrap gap-1.5">
            {roleChips.map((c) => {
              const marked = toRemove.has(c.key);
              return (
                <button
                  key={c.key}
                  type="button"
                  onClick={() => toggleRemove(c.key)}
                  className={`text-[10px] uppercase tracking-widest px-2.5 py-1 border rounded-sm font-[family-name:var(--font-heading)] transition-colors ${
                    marked
                      ? "border-red-500/60 bg-red-500/10 text-red-300 line-through"
                      : "border-card-border text-chrome hover:text-white hover:border-chrome"
                  }`}
                >
                  {marked ? "× " : ""}
                  {c.label}
                </button>
              );
            })}
          </div>
        </div>
      ) : null}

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
          {status === "sending" ? "Saving..." : "Save"}
        </button>
      </div>
      <p className="text-[10px] text-muted leading-relaxed">
        Changes also update matching Crew, Cast, and Contacts rows where
        those older records mirror the same field.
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
