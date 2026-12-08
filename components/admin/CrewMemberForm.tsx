"use client";

import { useState, type FormEvent } from "react";
import type { TaxClassification } from "@prisma/client";
import { TAX_CLASSIFICATION_OPTIONS } from "@/lib/tax-classification";
import { useRouter } from "next/navigation";
import Link from "next/link";
import {
  CREW_ROLES,
  CREW_METROS,
  CREW_CANONICAL_DEPARTMENTS,
  CREW_PRIORITY_TIERS,
} from "@/lib/crm-types";
import type { CRMCrewMember } from "@/lib/crm-types";
import { useConfirmDialog } from "@/components/admin/ConfirmDialog";
import ProjectPersonSearchField from "@/components/admin/production/ProjectPersonSearchField";
import { MONEY_INPUT_PROPS, parseMoney } from "@/lib/money-input";
import {
  ApiMessageError,
  readApiError,
  displayErrorMessage,
} from "@/lib/safe-error";
import { toast } from "sonner";

interface CrewMemberFormProps {
  crew?: CRMCrewMember;
  prefill?: {
    name: string;
    email: string | null;
    phone: string | null;
    notes: string | null;
  };
  fromContactId?: string;
  duplicateCrewMember?: { id: string; name: string } | null;
}

export default function CrewMemberForm({ crew, prefill, fromContactId, duplicateCrewMember }: CrewMemberFormProps) {
  const router = useRouter();
  const isEdit = !!crew;
  const { confirm, ConfirmDialogEl } = useConfirmDialog();

  const [name, setName] = useState(crew?.name ?? prefill?.name ?? "");
  const [role, setRole] = useState(crew?.role ?? "");
  const [email, setEmail] = useState(crew?.email ?? prefill?.email ?? "");
  const [phone, setPhone] = useState(crew?.phone ?? prefill?.phone ?? "");
  const [dayRate, setDayRate] = useState(crew?.dayRate?.toString() ?? "");
  const [kitFee, setKitFee] = useState(crew?.kitFee?.toString() ?? "");
  const [city, setCity] = useState(crew?.city ?? "");
  const [metroArea, setMetroArea] = useState(crew?.metroArea ?? "");
  const [canonicalDepartment, setCanonicalDepartment] = useState(
    crew?.canonicalDepartment ?? "",
  );
  const [priorityTier, setPriorityTier] = useState(crew?.priorityTier ?? "");
  const [state, setState] = useState(crew?.state ?? "");
  const [website, setWebsite] = useState(crew?.website ?? "");
  const [instagram, setInstagram] = useState(crew?.instagram ?? "");
  const [imdb, setImdb] = useState(crew?.imdb ?? "");
  const [w9OnFile, setW9OnFile] = useState(crew?.w9OnFile ?? false);
  const [taxClassification, setTaxClassification] = useState<TaxClassification | "">(
    crew?.taxClassification ?? "",
  );
  const [ndaOnFile, setNdaOnFile] = useState(crew?.ndaOnFile ?? false);
  const [rating, setRating] = useState(crew?.rating?.toString() ?? "");
  const [tags, setTags] = useState(crew?.tags ?? "");
  const [notes, setNotes] = useState(crew?.notes ?? prefill?.notes ?? "");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError("");
    setSaved(false);
    setSubmitting(true);

    const data = {
      name: name.trim(),
      role: role.trim(),
      email: email.trim() || null,
      phone: phone.trim() || null,
      // Quantize to cents on the client FIRST, then let the route multiply by
      // 100. Same order on both sides, so 1234.56 stores as 123456 cents.
      dayRate: parseMoney(dayRate),
      kitFee: parseMoney(kitFee),
      city: city.trim() || null,
      metroArea: metroArea.trim() || null,
      canonicalDepartment: canonicalDepartment.trim() || null,
      priorityTier: priorityTier || null,
      state: state.trim() || null,
      website: website.trim() || null,
      instagram: instagram.trim() || null,
      imdb: imdb.trim() || null,
      w9OnFile,
      taxClassification: taxClassification || null,
      ndaOnFile,
      rating: rating ? Number(rating) : null,
      tags: tags.trim() || null,
      notes: notes.trim() || null,
    };

    try {
      const url = isEdit
        ? `/api/people/crew/${crew.id}`
        : "/api/people/crew";
      const res = await fetch(url, {
        method: isEdit ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data),
      });

      if (!res.ok) {
        throw new ApiMessageError(
          await readApiError(res, "The crew member could not be saved. Try again."),
        );
      }

      if (isEdit) {
        setSaved(true);
        setTimeout(() => setSaved(false), 2000);
        router.refresh();
      } else {
        const created = await res.json();

        // Log activity on the source contact if converting
        if (fromContactId) {
          await fetch("/api/people/activities", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              type: "note",
              description: `Converted to crew member: ${created.name} (${data.role})`,
              contactId: fromContactId,
            }),
          });
        }

        router.push(`/app/crew/${created.id}`);
        router.refresh();
      }
    } catch (err) {
      setError(
        displayErrorMessage(err, "The crew member could not be saved. Try again."),
      );
    } finally {
      setSubmitting(false);
    }
  }

  const inputClasses =
    "w-full bg-black/60 border border-card-border text-white text-sm px-3 py-2 focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60 focus:border-steel transition-colors placeholder:text-muted";
  // The card title, the section headings and the field labels were all within
  // two pixels of each other, and the sections were the SMALLEST of the three,
  // so the heading that groups six fields was quieter than the fields it
  // groups. Size and ink now run title, then section, then label.
  const labelClasses =
    "block text-[10px] uppercase tracking-[0.14em] text-muted mb-1 font-[family-name:var(--font-heading)]";
  const selectClasses =
    "w-full bg-black/60 border border-card-border text-white text-sm px-3 py-2 focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60 focus:border-steel transition-colors appearance-none cursor-pointer";
  // Eighteen fields stacked two-up ran to 1,432px in a 900px window, so adding
  // one crew member meant scrolling most of a second screen for a form whose
  // own summary says role is the only thing the roster needs.
  //
  // Every section is a disclosure now, and only the one you cannot skip opens
  // by default. The dark band is the control, so the closed page reads as the
  // four things this record holds rather than as a wall of empty boxes, and
  // opening one is a decision the producer makes.
  //
  // Inside a section the fields are a 12-column grid, one row per section,
  // spans following how long the answer is: a name is wider than a phone, a
  // metro is wider than a state. Stacks to one column under `sm`.
  const sectionClasses = "form-band";
  const sectionBodyClasses = "pt-3";
  const rowClasses = "grid grid-cols-1 gap-x-4 gap-y-3 sm:grid-cols-12";

  return (
    <div className="dashboard-card">
      <div className="dashboard-card-body">
        {duplicateCrewMember && (
          <div className="mb-5 p-4 border border-amber-500/40 bg-amber-500/10">
            <p className="text-amber-400 text-xs uppercase tracking-widest font-[family-name:var(--font-heading)]">
              A crew member with this email already exists:{" "}
              <Link
                href={`/app/crew/${duplicateCrewMember.id}`}
                className="text-white underline hover:text-steel transition-colors"
              >
                {duplicateCrewMember.name}
              </Link>
            </p>
          </div>
        )}

        <form
          onSubmit={handleSubmit}
          onInvalid={(e) => {
            // A form that cannot submit has to say why. Without this the
            // browser blocks submit on a constraint violation and the producer
            // sees a button that does nothing.
            const field = e.target as HTMLInputElement;
            setError(
              field.validationMessage
                ? `${field.labels?.[0]?.textContent?.trim() || field.id || "A field"}: ${field.validationMessage}`
                : "Some fields need attention before this can be saved.",
            );
          }}
          className="space-y-3"
        >
          {/* Open by default, and the only section that is: role is required,
              and a required control inside a closed disclosure cannot be
              focused, so the browser would block submit with nothing on
              screen to point at. */}
          <details open>
            <summary className={sectionClasses}>Identity</summary>
            <div className={sectionBodyClasses}>
              <div className={rowClasses}>
                <div className="sm:col-span-4">
                  <ProjectPersonSearchField
                    id="crew-name"
                    label="Name"
                    value={name}
                    onChange={(v) => setName(v)}
                    onSelect={(person) => setName(person.displayName)}
                    inputClassName={inputClasses}
                    labelClassName={labelClasses}
                    required={true}
                  />
                </div>
                <div className="sm:col-span-3">
                  <label htmlFor="crew-role" className={labelClasses}>
                    Role <span className="text-steel">*</span>
                  </label>
                  <select
                    id="crew-role"
                    value={role}
                    onChange={(e) => setRole(e.target.value)}
                    className={selectClasses}
                    required
                  >
                    <option value="">Select role...</option>
                    {CREW_ROLES.map((r) => (
                      <option key={r} value={r}>{r}</option>
                    ))}
                  </select>
                </div>
                <div className="sm:col-span-3">
                  <label htmlFor="crew-email" className={labelClasses}>Email</label>
                  <input
                    id="crew-email"
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    className={inputClasses}
                  />
                </div>
                <div className="sm:col-span-2">
                  <label htmlFor="crew-phone" className={labelClasses}>Phone</label>
                  <input
                    id="crew-phone"
                    type="text"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    className={inputClasses}
                  />
                </div>
              </div>
            </div>
          </details>

          {/* What you weigh when you decide to call someone: what they cost,
              how they rated, where they sit in the running order, and whether
              the paperwork is already done. */}
          <details>
            <summary className={sectionClasses}>Booking</summary>
            <div className={sectionBodyClasses}>
              <div className={rowClasses}>
                <div className="sm:col-span-2">
                  <label htmlFor="crew-dayrate" className={labelClasses}>Day Rate ($)</label>
                  <input
                    id="crew-dayrate"
                    {...MONEY_INPUT_PROPS}
                    value={dayRate}
                    onChange={(e) => setDayRate(e.target.value)}
                    className={inputClasses}
                    min="0"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label htmlFor="crew-kitfee" className={labelClasses}>Kit Fee ($)</label>
                  <input
                    id="crew-kitfee"
                    {...MONEY_INPUT_PROPS}
                    value={kitFee}
                    onChange={(e) => setKitFee(e.target.value)}
                    className={inputClasses}
                    min="0"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label htmlFor="crew-rating" className={labelClasses}>Rating (1-5)</label>
                  <select
                    id="crew-rating"
                    value={rating}
                    onChange={(e) => setRating(e.target.value)}
                    className={selectClasses}
                  >
                    <option value="">No rating</option>
                    {[1, 2, 3, 4, 5].map((r) => (
                      <option key={r} value={r}>{r}</option>
                    ))}
                  </select>
                </div>
                <div className="sm:col-span-2">
                  <label htmlFor="crew-tier" className={labelClasses}>Priority Tier</label>
                  <select
                    id="crew-tier"
                    value={priorityTier}
                    onChange={(e) => setPriorityTier(e.target.value)}
                    className={selectClasses}
                  >
                    <option value="">Not set</option>
                    {CREW_PRIORITY_TIERS.map((t) => (
                      <option key={t} value={t}>{t}</option>
                    ))}
                  </select>
                </div>
                {/* The pill alone left the state to colour. The word beside it
                    says which way the switch is thrown. */}
                <div className="sm:col-span-2">
                  <span id="crew-w9-label" className={labelClasses}>W-9 On File</span>
                  <div className="flex h-[38px] items-center gap-2.5">
                    <button
                      type="button"
                      aria-pressed={w9OnFile}
                      aria-labelledby="crew-w9-label"
                      onClick={() => setW9OnFile(!w9OnFile)}
                      className="paper-toggle"
                    >
                      <span />
                    </button>
                    <span className="text-xs text-chrome">{w9OnFile ? "Yes" : "No"}</span>
                  </div>
                </div>
                {/* From the W-9. 1099 prep sets a corporation aside. */}
                <div className="sm:col-span-2">
                  <label htmlFor="crew-tax-classification" className={labelClasses}>Tax Classification</label>
                  <select
                    id="crew-tax-classification"
                    value={taxClassification}
                    onChange={(e) => setTaxClassification(e.target.value as TaxClassification | "")}
                    className={selectClasses}
                  >
                    <option value="">Not recorded</option>
                    {TAX_CLASSIFICATION_OPTIONS.map((option) => (
                      <option key={option.value} value={option.value}>{option.label}</option>
                    ))}
                  </select>
                </div>
                <div className="sm:col-span-2">
                  <span id="crew-nda-label" className={labelClasses}>NDA On File</span>
                  <div className="flex h-[38px] items-center gap-2.5">
                    <button
                      type="button"
                      aria-pressed={ndaOnFile}
                      aria-labelledby="crew-nda-label"
                      onClick={() => setNdaOnFile(!ndaOnFile)}
                      className="paper-toggle"
                    >
                      <span />
                    </button>
                    <span className="text-xs text-chrome">{ndaOnFile ? "Yes" : "No"}</span>
                  </div>
                </div>
              </div>
            </div>
          </details>

          <details>
            <summary className={sectionClasses}>Location</summary>
            <div className={sectionBodyClasses}>
              <div className={rowClasses}>
                <div className="sm:col-span-3">
                  <label htmlFor="crew-city" className={labelClasses}>City</label>
                  <input
                    id="crew-city"
                    type="text"
                    value={city}
                    onChange={(e) => setCity(e.target.value)}
                    className={inputClasses}
                  />
                </div>
                <div className="sm:col-span-2">
                  <label htmlFor="crew-state" className={labelClasses}>State</label>
                  <input
                    id="crew-state"
                    type="text"
                    value={state}
                    onChange={(e) => setState(e.target.value)}
                    className={inputClasses}
                    placeholder="e.g. TX"
                  />
                </div>
                <div className="sm:col-span-4">
                  <label htmlFor="crew-metro" className={labelClasses}>Metro Area</label>
                  <select
                    id="crew-metro"
                    value={metroArea}
                    onChange={(e) => setMetroArea(e.target.value)}
                    className={selectClasses}
                  >
                    <option value="">Not set</option>
                    {CREW_METROS.map((m) => (
                      <option key={m} value={m}>{m}</option>
                    ))}
                  </select>
                </div>
                <div className="sm:col-span-3">
                  <label htmlFor="crew-department" className={labelClasses}>Department</label>
                  <select
                    id="crew-department"
                    value={canonicalDepartment}
                    onChange={(e) => setCanonicalDepartment(e.target.value)}
                    className={selectClasses}
                  >
                    <option value="">Not set</option>
                    {CREW_CANONICAL_DEPARTMENTS.map((d) => (
                      <option key={d} value={d}>{d}</option>
                    ))}
                  </select>
                </div>
              </div>
            </div>
          </details>

          {/* Everything you would look up about someone rather than book them
              on: where their work lives, how you search for them later, and
              anything you want to remember next time. */}
          <details>
            <summary className={sectionClasses}>Profile</summary>
            <div className={`${sectionBodyClasses} space-y-3`}>
              <div className={rowClasses}>
                <div className="sm:col-span-3">
                  <label htmlFor="crew-website" className={labelClasses}>Website</label>
                  <input
                    id="crew-website"
                    type="url"
                    value={website}
                    onChange={(e) => setWebsite(e.target.value)}
                    className={inputClasses}
                    placeholder="https://..."
                  />
                </div>
                <div className="sm:col-span-3">
                  <label htmlFor="crew-instagram" className={labelClasses}>Instagram</label>
                  <input
                    id="crew-instagram"
                    type="text"
                    value={instagram}
                    onChange={(e) => setInstagram(e.target.value)}
                    className={inputClasses}
                    placeholder="handle (no @)"
                  />
                </div>
                <div className="sm:col-span-3">
                  <label htmlFor="crew-imdb" className={labelClasses}>IMDb</label>
                  <input
                    id="crew-imdb"
                    type="url"
                    value={imdb}
                    onChange={(e) => setImdb(e.target.value)}
                    className={inputClasses}
                    placeholder="https://imdb.com/..."
                  />
                </div>
                <div className="sm:col-span-3">
                  <label htmlFor="crew-tags" className={labelClasses}>Tags</label>
                  <input
                    id="crew-tags"
                    type="text"
                    value={tags}
                    onChange={(e) => setTags(e.target.value)}
                    className={inputClasses}
                    placeholder="reliable, owns-vehicle"
                  />
                </div>
              </div>
              <div>
                <label htmlFor="crew-notes" className={labelClasses}>Notes</label>
                <textarea
                  id="crew-notes"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  rows={3}
                  className={inputClasses}
                />
              </div>
            </div>
          </details>

          {error && (
            <p className="text-red-400 text-xs uppercase tracking-widest font-[family-name:var(--font-heading)]">
              {error}
            </p>
          )}

          <div className="flex items-center gap-3 pt-2">
            <button
              type="submit"
              disabled={submitting}
              className="bg-steel text-black px-6 py-3 text-xs uppercase tracking-widest font-semibold hover:bg-steel/80 transition-colors disabled:opacity-50 font-[family-name:var(--font-heading)]"
            >
              {submitting ? "Saving..." : isEdit ? "Update Crew Member" : "Create Crew Member"}
            </button>

            {saved && (
              <span className="text-green-400 text-xs uppercase tracking-widest font-[family-name:var(--font-heading)]">
                Saved
              </span>
            )}

            <Link
              href="/app/crew"
              className="text-muted hover:text-white text-xs uppercase tracking-widest font-[family-name:var(--font-heading)] transition-colors px-4 py-3"
            >
              Cancel
            </Link>

            {isEdit && (
              <div className="ml-auto flex items-center gap-3">
                <button
                  type="button"
                  disabled={submitting}
                  onClick={async () => {
                    const archived = !crew?.deletedAt;
                    const res = await fetch(`/api/people/crew/${crew!.id}`, {
                      method: "PATCH",
                      headers: { "Content-Type": "application/json" },
                      body: JSON.stringify({ archived }),
                    });
                    if (res.ok) {
                      router.push("/app/crew");
                      router.refresh();
                    } else {
                      toast.error("That change could not be saved. Try again.");
                    }
                  }}
                  className="text-amber-400 hover:text-amber-300 text-xs uppercase tracking-widest font-[family-name:var(--font-heading)] transition-colors disabled:opacity-50"
                >
                  {crew?.deletedAt ? "Unarchive" : "Archive"}
                </button>
                <button
                  type="button"
                  disabled={submitting}
                  onClick={async () => {
                    if (!(await confirm({ message: "Permanently delete this crew member? This cannot be undone.", destructive: true }))) return;
                    const res = await fetch(`/api/people/crew/${crew!.id}`, { method: "DELETE" });
                    if (res.ok) {
                      router.push("/app/crew");
                      router.refresh();
                    } else {
                      toast.error("This crew member could not be deleted. Try again.");
                    }
                  }}
                  className="text-red-400 hover:text-red-300 text-xs uppercase tracking-widest font-[family-name:var(--font-heading)] transition-colors disabled:opacity-50"
                >
                  Delete
                </button>
              </div>
            )}
          </div>
        </form>
      </div>
      {ConfirmDialogEl}
    </div>
  );
}
