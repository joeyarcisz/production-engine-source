"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import {
  OPPORTUNITY_STAGES,
  OPPORTUNITY_STAGE_LABELS,
  OPPORTUNITY_PRIORITY_LABELS,
} from "@/lib/crm-types";
import type { CRMOpportunity, CRMContact } from "@/lib/crm-types";
import Link from "next/link";
import { useConfirmDialog } from "@/components/admin/ConfirmDialog";
import ProjectPersonSearchField from "@/components/admin/production/ProjectPersonSearchField";
import ContactSearchField from "@/components/admin/ContactSearchField";
import {
  ApiMessageError,
  readApiError,
  displayErrorMessage,
} from "@/lib/safe-error";
import { MONEY_INPUT_PROPS, parseMoney } from "@/lib/money-input";

interface OpportunityFormProps {
  opportunity?: CRMOpportunity;
  contacts: Pick<CRMContact, "id" | "name" | "company">[];
  defaultContactId?: string;
}

export default function OpportunityForm({
  opportunity,
  contacts,
  defaultContactId,
}: OpportunityFormProps) {
  const router = useRouter();
  const isEdit = !!opportunity;
  const { confirm, ConfirmDialogEl } = useConfirmDialog();

  const [title, setTitle] = useState(opportunity?.title ?? "");
  const [company, setCompany] = useState(opportunity?.company ?? "");
  const [stage, setStage] = useState(opportunity?.stage ?? "lead");
  const [estimatedValueLow, setEstimatedValueLow] = useState(
    opportunity?.estimatedValueLow?.toString() ?? "",
  );
  const [estimatedValueHigh, setEstimatedValueHigh] = useState(
    opportunity?.estimatedValueHigh?.toString() ?? "",
  );
  const [lastTouch, setLastTouch] = useState(
    opportunity?.lastTouch ? opportunity.lastTouch.split("T")[0] : "",
  );
  const [nextAction, setNextAction] = useState(opportunity?.nextAction ?? "");
  const [owner, setOwner] = useState(opportunity?.owner ?? "");
  const [priority, setPriority] = useState(opportunity?.priority ?? "");
  const [notes, setNotes] = useState(opportunity?.notes ?? "");
  const [contactId, setContactId] = useState(
    opportunity?.contactId ?? defaultContactId ?? "",
  );
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError("");
    setSubmitting(true);

    const data = {
      title: title.trim(),
      company: company.trim() || null,
      stage,
      // parseInt truncated the cents: 1234.56 stored valueLowCents=123400.
      // The client-detail "Add Opportunity" path already parsed the same
      // concept to whole cents, so one screen quietly disagreed with the other.
      // parseMoney quantizes to cents here; the API converts dollars to cents
      // once at the write boundary (app/api/people/opportunities/route.ts).
      estimatedValueLow: parseMoney(estimatedValueLow),
      estimatedValueHigh: parseMoney(estimatedValueHigh),
      lastTouch: lastTouch || null,
      nextAction: nextAction.trim() || null,
      owner: owner.trim() || null,
      priority: priority || null,
      notes: notes.trim() || null,
      contactId: contactId || null,
    };

    try {
      const url = isEdit
        ? `/api/people/opportunities/${opportunity.id}`
        : "/api/people/opportunities";
      const res = await fetch(url, {
        method: isEdit ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data),
      });

      if (!res.ok) {
        throw new ApiMessageError(
          await readApiError(
            res,
            "The opportunity could not be saved. Try again.",
          ),
        );
      }

      router.push("/app/pipeline");
      router.refresh();
    } catch (err) {
      setError(
        displayErrorMessage(
          err,
          "The opportunity could not be saved. Try again.",
        ),
      );
    } finally {
      setSubmitting(false);
    }
  }

  async function handleDelete() {
    if (
      !(await confirm({
        message: "Delete this opportunity? This cannot be undone.",
        destructive: true,
      }))
    )
      return;
    setSubmitting(true);

    try {
      const res = await fetch(`/api/people/opportunities/${opportunity!.id}`, {
        method: "DELETE",
      });
      if (!res.ok) {
        throw new ApiMessageError(
          await readApiError(
            res,
            "The opportunity could not be deleted. Try again.",
          ),
        );
      }
      router.push("/app/pipeline");
      router.refresh();
    } catch (err) {
      setError(
        displayErrorMessage(
          err,
          "The opportunity could not be deleted. Try again.",
        ),
      );
      setSubmitting(false);
    }
  }

  const inputClasses =
    "w-full bg-black/60 border border-card-border text-white text-sm px-4 py-3 focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60 focus:border-steel transition-colors placeholder:text-muted";
  const labelClasses =
    "block text-xs uppercase tracking-widest text-muted mb-2 font-[family-name:var(--font-heading)]";
  const selectClasses =
    "w-full bg-black/60 border border-card-border text-white text-sm px-4 py-3 focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60 focus:border-steel transition-colors appearance-none cursor-pointer";

  return (
    <div className="dashboard-card">
      <div className="dashboard-card-header">
        <h2 className="text-xs uppercase tracking-widest text-white font-[family-name:var(--font-heading)]">
          {isEdit ? "Edit Deal" : "Add a Deal"}
        </h2>
      </div>

      <div className="dashboard-card-body">
        <form onSubmit={handleSubmit} className="space-y-5 max-w-2xl">
          <p className="text-sm leading-relaxed text-muted">
            Who the client is, how they found you, what the job looks like,
            where the bid stands, and the next step.
          </p>

          {/* Title + Company */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="title" className={labelClasses}>
                Job{" "}
                <span className="text-steel">*</span>
              </label>
              <input
                id="title"
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                className={inputClasses}
                placeholder="Premium multicity branded documentary"
                required
              />
            </div>
            <div>
              <label htmlFor="company" className={labelClasses}>
                Client / Agency / Referral Source
              </label>
              <input
                id="company"
                type="text"
                value={company}
                onChange={(e) => setCompany(e.target.value)}
                className={inputClasses}
                placeholder="Agency, brand, producer, or who referred you"
              />
            </div>
          </div>

          {/* State + attention */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="stage" className={labelClasses}>
                Stage
              </label>
              <select
                id="stage"
                value={stage}
                onChange={(e) => setStage(e.target.value)}
                className={selectClasses}
              >
                {OPPORTUNITY_STAGES.map((s) => (
                  <option key={s} value={s}>
                    {OPPORTUNITY_STAGE_LABELS[s]}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="priority" className={labelClasses}>
                Priority
              </label>
              <select
                id="priority"
                value={priority}
                onChange={(e) => setPriority(e.target.value)}
                className={selectClasses}
              >
                <option value="">None</option>
                {Object.entries(OPPORTUNITY_PRIORITY_LABELS).map(
                  ([value, label]) => (
                    <option key={value} value={value}>
                      {label}
                    </option>
                  ),
                )}
              </select>
            </div>
          </div>

          <details className="space-y-5">
          <summary className="form-band">Value and owner</summary>
          {/* Revenue range */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="valueLow" className={labelClasses}>
                Budget Low
              </label>
              <input
                id="valueLow"
                {...MONEY_INPUT_PROPS}
                value={estimatedValueLow}
                onChange={(e) => setEstimatedValueLow(e.target.value)}
                className={inputClasses}
                placeholder="0"
              />
            </div>
            <div>
              <label htmlFor="valueHigh" className={labelClasses}>
                Budget High
              </label>
              <input
                id="valueHigh"
                {...MONEY_INPUT_PROPS}
                value={estimatedValueHigh}
                onChange={(e) => setEstimatedValueHigh(e.target.value)}
                className={inputClasses}
                placeholder="0"
              />
            </div>
          </div>

          {/* Relationship + owner */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <ContactSearchField
                id="contactId"
                label="Contact"
                contacts={contacts}
                value={contactId}
                onChange={setContactId}
                inputClassName={inputClasses}
                labelClassName={labelClasses}
              />
            </div>
            <div>
              <ProjectPersonSearchField
                id="owner"
                label="Owner"
                value={owner}
                onChange={(v) => setOwner(v)}
                onSelect={(person) => setOwner(person.displayName)}
                inputClassName={inputClasses}
                labelClassName={labelClasses}
              />
            </div>
          </div>

          </details>
          <details className="space-y-5">
          <summary className="form-band">Follow-up</summary>
          {/* Last Touch */}
          <div className="max-w-xs">
            <label htmlFor="lastTouch" className={labelClasses}>
              Last Contact
            </label>
            <input
              id="lastTouch"
              type="date"
              value={lastTouch}
              onChange={(e) => setLastTouch(e.target.value)}
              className={inputClasses}
            />
          </div>

          {/* Next Action */}
          <div>
            <label htmlFor="nextAction" className={labelClasses}>
              Next step
            </label>
            <textarea
              id="nextAction"
              value={nextAction}
              onChange={(e) => setNextAction(e.target.value)}
              rows={2}
              className={inputClasses}
              placeholder="Lock the deliverables, confirm who signs off, or park it for later."
            />
          </div>

          {/* Notes */}
          <div>
            <label htmlFor="notes" className={labelClasses}>
              Notes
            </label>
            <textarea
              id="notes"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              rows={4}
              className={inputClasses}
              placeholder="How you met, past jobs together, budget, risks, and anything that shapes the bid."
            />
          </div>
          </details>

          {error && (
            <p className="text-red-400 text-xs uppercase tracking-widest font-[family-name:var(--font-heading)]">
              {error}
            </p>
          )}

          {/* Actions */}
          <div className="flex items-center gap-3 pt-2">
            <button
              type="submit"
              disabled={submitting}
              className="bg-steel text-black px-6 py-3 text-xs uppercase tracking-widest font-semibold hover:bg-steel/80 transition-colors disabled:opacity-50 font-[family-name:var(--font-heading)]"
            >
              {submitting
                ? "Saving..."
                : isEdit
                  ? "Save Changes"
                  : "Add Deal"}
            </button>

            <Link
              href="/app/pipeline"
              className="text-muted hover:text-white text-xs uppercase tracking-widest font-[family-name:var(--font-heading)] transition-colors px-4 py-3"
            >
              Cancel
            </Link>

            {isEdit && (
              <button
                type="button"
                onClick={handleDelete}
                disabled={submitting}
                className="ml-auto text-red-400 hover:text-red-300 text-xs uppercase tracking-widest font-[family-name:var(--font-heading)] transition-colors disabled:opacity-50"
              >
                Delete
              </button>
            )}
          </div>
        </form>
        {ConfirmDialogEl}
      </div>
    </div>
  );
}
