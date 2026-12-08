"use client";

import { useState, type FormEvent } from "react";
import { ApiMessageError, readApiError, displayErrorMessage } from "@/lib/safe-error";
import { useRouter } from "next/navigation";
import Link from "next/link";
import ProjectPersonSearchField from "@/components/admin/production/ProjectPersonSearchField";
import ProjectContactSearchField, {
  type ManualProjectContact,
  type ProjectContactOption,
} from "@/components/admin/production/ProjectContactSearchField";
import { AdminDateInput } from "@/components/admin/AdminDateInput";
import {
  PROJECT_FIELD_HELP,
  PROJECT_STATUSES,
  PROJECT_TYPES,
  PROJECT_TYPE_LABELS,
} from "@/lib/production-types";
import { MONEY_INPUT_PROPS, parseMoney } from "@/lib/money-input";

const EMPTY_MANUAL_CONTACT: ManualProjectContact = {
  name: "",
  company: "",
  email: "",
  phone: "",
};

export default function NewProjectForm() {
  const router = useRouter();

  const [title, setTitle] = useState("");
  const [clientName, setClientName] = useState("");
  const [selectedContact, setSelectedContact] =
    useState<ProjectContactOption | null>(null);
  const [manualContact, setManualContact] = useState<ManualProjectContact>(
    EMPTY_MANUAL_CONTACT,
  );
  const [projectType, setProjectType] = useState("");
  const [status, setStatus] = useState("pre_production");
  const [description, setDescription] = useState("");
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [budgetLow, setBudgetLow] = useState("");
  const [budgetHigh, setBudgetHigh] = useState("");
  const [notes, setNotes] = useState("");
  const [director, setDirector] = useState("");
  const [producer, setProducer] = useState("");
  const [poNumber, setPoNumber] = useState("");
  const [deliverables, setDeliverables] = useState("");
  const [shootLocation, setShootLocation] = useState("");
  const [agency, setAgency] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [titleError, setTitleError] = useState("");
  const [error, setError] = useState("");

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError("");

    // The form is noValidate, so the required title is checked here and shown
    // inline. The native tooltip it replaces was invisible to screen readers,
    // vanished on the next click, and never said which of the twenty fields
    // was the problem.
    const normalizedTitle = title.trim();
    if (!normalizedTitle) {
      setTitleError("Enter a project title.");
      document.getElementById("title")?.focus();
      return;
    }

    setTitleError("");
    setSubmitting(true);

    const manualContactName = manualContact.name.trim();
    const data = {
      title: normalizedTitle,
      clientName: clientName.trim() || null,
      contactId: selectedContact?.contactId ?? null,
      // A directory person with no Contact row yet: the server mints the
      // projection. Only sent when there is no contactId to send.
      contactPersonId:
        selectedContact && !selectedContact.contactId
          ? selectedContact.personId
          : null,
      newContact:
        !selectedContact && manualContactName
          ? {
              name: manualContactName,
              company: manualContact.company.trim() || null,
              email: manualContact.email.trim() || null,
              phone: manualContact.phone.trim() || null,
            }
          : null,
      projectType: projectType || null,
      status,
      description: description.trim() || null,
      startDate: startDate || null,
      endDate: endDate || null,
      budgetLow: parseMoney(budgetLow),
      budgetHigh: parseMoney(budgetHigh),
      notes: notes.trim() || null,
      director: director.trim() || null,
      producer: producer.trim() || null,
      poNumber: poNumber.trim() || null,
      deliverableNotes: deliverables.trim() || null,
      shootLocation: shootLocation.trim() || null,
      agency: agency.trim() || null,
    };

    try {
      const res = await fetch("/api/production/projects", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify(data),
      });

      if (!res.ok) {
        throw new ApiMessageError(await readApiError(res, "The project could not be created. Try again."));
      }

      const project = await res.json();
      router.push(`/app/production/projects/${project.id}`);
      router.refresh();
    } catch (err) {
      setError(displayErrorMessage(err, "The project could not be created. Try again."));
    } finally {
      setSubmitting(false);
    }
  }

  const inputClasses =
    "w-full bg-black/60 border border-card-border text-white text-sm px-4 py-3 focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60 focus:border-steel transition-colors placeholder:text-muted";
  const labelClasses =
    "block text-xs uppercase tracking-widest text-muted mb-2 font-[family-name:var(--font-heading)]";
  const selectClasses =
    "w-full bg-black/60 border border-card-border text-white text-sm px-4 py-3 focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60 focus:border-steel transition-colors appearance-none cursor-pointer";
  const helpClasses = "mt-2 text-[11px] leading-snug text-muted";

  return (
    <div className="space-y-6">
      <div className="dashboard-card">
        <div className="dashboard-card-header">
          <h2 className="text-xs uppercase tracking-widest text-white font-[family-name:var(--font-heading)]">
            New Project
          </h2>
        </div>

        <div className="dashboard-card-body">
          <form onSubmit={handleSubmit} noValidate className="space-y-5 max-w-2xl">
            {/* Title + Client */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label htmlFor="title" className={labelClasses}>
                  Title <span className="text-steel">*</span>
                </label>
                <input
                  id="title"
                  type="text"
                  value={title}
                  onChange={(e) => {
                    setTitle(e.target.value);
                    if (titleError) setTitleError("");
                  }}
                  className={inputClasses}
                  required
                  aria-invalid={Boolean(titleError)}
                  aria-describedby={
                    titleError ? "new-project-title-error" : "new-project-title-help"
                  }
                  placeholder="e.g. Northstar Product Launch"
                />
                {titleError ? (
                  <p
                    id="new-project-title-error"
                    role="alert"
                    className="mt-2 text-sm text-red-400"
                  >
                    {titleError}
                  </p>
                ) : null}
              </div>
              <div>
                <label htmlFor="clientName" className={labelClasses}>
                  Client Name
                </label>
                <input
                  id="clientName"
                  type="text"
                  value={clientName}
                  onChange={(e) => setClientName(e.target.value)}
                  className={inputClasses}
                  placeholder="e.g. Northstar Labs"
                />
              </div>
            </div>

            <p id="new-project-title-help" className="text-sm text-muted">
              Only the title is required. Contact, crew, dates, budget, and
              deliverables can be added now or after the project exists.
            </p>

            {error && (
              <p role="alert" className="text-sm text-red-400">
                {error}
              </p>
            )}

            {/* Actions sit above the optional block: creating a project is one
                field, and burying the button under twenty more read as a wall. */}
            <div className="flex flex-wrap items-center gap-3 pt-1">
              <button
                type="submit"
                disabled={submitting}
                className="bg-steel text-black px-6 py-3 text-xs uppercase tracking-widest font-semibold hover:bg-steel/80 transition-colors disabled:opacity-50 font-[family-name:var(--font-heading)]"
              >
                {submitting ? "Creating..." : "Create Project"}
              </button>

              <Link
                href="/app/production/projects"
                className="text-muted hover:text-white text-xs uppercase tracking-widest font-[family-name:var(--font-heading)] transition-colors px-4 py-3"
              >
                Cancel
              </Link>
            </div>

            <details className="border-t border-card-border pt-5">
              <summary className="cursor-pointer text-xs uppercase tracking-widest text-white font-[family-name:var(--font-heading)] focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60">
                Add production details (optional)
              </summary>
              <p className="mt-2 text-sm text-muted">
                Scope, people, dates, and budget. Fill them in now, or from the
                project once it exists.
              </p>
              <div className="mt-5 space-y-5">

            {/* Agency + Type */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label htmlFor="agency" className={labelClasses}>
                  Agency
                </label>
                <input
                  id="agency"
                  type="text"
                  value={agency}
                  onChange={(e) => setAgency(e.target.value)}
                  className={inputClasses}
                  placeholder="e.g. Orbit Agency"
                />
              </div>
              <div>
                <label htmlFor="projectType" className={labelClasses}>
                  Project Type
                </label>
                <select
                  id="projectType"
                  value={projectType}
                  onChange={(e) => setProjectType(e.target.value)}
                  className={selectClasses}
                >
                  <option value="">Select...</option>
                  {PROJECT_TYPES.map((t) => (
                    <option key={t} value={t}>
                      {PROJECT_TYPE_LABELS[t]}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {/* Director + Producer */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <ProjectPersonSearchField
                  id="director"
                  label="Director"
                  value={director}
                  disabled={submitting}
                  inputClassName={inputClasses}
                  labelClassName={labelClasses}
                  placeholder="e.g. Avery Morgan"
                  onChange={setDirector}
                  onSelect={(person) => setDirector(person.displayName)}
                />
              </div>
              <div>
                <ProjectPersonSearchField
                  id="producer"
                  label="Producer"
                  value={producer}
                  disabled={submitting}
                  inputClassName={inputClasses}
                  labelClassName={labelClasses}
                  onChange={setProducer}
                  onSelect={(person) => setProducer(person.displayName)}
                />
              </div>
            </div>

            {/* PO Number + Shoot Location */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label htmlFor="poNumber" className={labelClasses}>
                  PO / Project Number
                </label>
                <input
                  id="poNumber"
                  type="text"
                  value={poNumber}
                  onChange={(e) => setPoNumber(e.target.value)}
                  className={inputClasses}
                  placeholder="e.g. PO-2026-042"
                />
              </div>
              <div>
                <label htmlFor="shootLocation" className={labelClasses}>
                  Shoot Location
                </label>
                <input
                  id="shootLocation"
                  type="text"
                  value={shootLocation}
                  onChange={(e) => setShootLocation(e.target.value)}
                  className={inputClasses}
                  placeholder="e.g. Rockwall, TX"
                />
              </div>
            </div>

            {/* Contact: server-side search over People + contacts, with
                inline create when the person is not in the system yet. */}
            <ProjectContactSearchField
              selected={selectedContact}
              manualContact={manualContact}
              onSelectedChange={setSelectedContact}
              onManualContactChange={setManualContact}
              inputClassName={inputClasses}
              labelClassName={labelClasses}
              disabled={submitting}
            />

            {/* Status */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label htmlFor="status" className={labelClasses}>
                  Status
                </label>
                <select
                  id="status"
                  value={status}
                  onChange={(e) => setStatus(e.target.value)}
                  className={selectClasses}
                >
                  {PROJECT_STATUSES.map((s) => (
                    <option key={s.value} value={s.value}>
                      {s.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {/* Dates */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label htmlFor="startDate" className={labelClasses}>
                  Start Date
                </label>
                <AdminDateInput
                  id="startDate"
                  value={startDate}
                  onChange={(e) => setStartDate(e.target.value)}
                  className={inputClasses}
                />
              </div>
              <div>
                <label htmlFor="endDate" className={labelClasses}>
                  End Date
                </label>
                <AdminDateInput
                  id="endDate"
                  value={endDate}
                  onChange={(e) => setEndDate(e.target.value)}
                  className={inputClasses}
                />
              </div>
            </div>

            {/* Budget */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label htmlFor="budgetLow" className={labelClasses}>
                  Budget Low ($)
                </label>
                <input
                  id="budgetLow"
                  aria-describedby="budgetLow-help"
                  {...MONEY_INPUT_PROPS}
                  value={budgetLow}
                  onChange={(e) => setBudgetLow(e.target.value)}
                  className={inputClasses}
                  placeholder="e.g. 10000"
                />
                <p id="budgetLow-help" className={helpClasses}>
                  {PROJECT_FIELD_HELP.budgetLow}
                </p>
              </div>
              <div>
                <label htmlFor="budgetHigh" className={labelClasses}>
                  Budget High ($)
                </label>
                <input
                  id="budgetHigh"
                  aria-describedby="budgetHigh-help"
                  {...MONEY_INPUT_PROPS}
                  value={budgetHigh}
                  onChange={(e) => setBudgetHigh(e.target.value)}
                  className={inputClasses}
                  placeholder="e.g. 25000"
                />
                <p id="budgetHigh-help" className={helpClasses}>
                  {PROJECT_FIELD_HELP.budgetHigh}
                </p>
              </div>
            </div>

            {/* Deliverables */}
            <div>
              <label htmlFor="deliverables" className={labelClasses}>
                Deliverables
              </label>
              <textarea
                id="deliverables"
                value={deliverables}
                onChange={(e) => setDeliverables(e.target.value)}
                rows={3}
                className={inputClasses}
                placeholder="e.g. 1x :60 hero spot, 3x :15 cutdowns, BTS package..."
              />
            </div>

            {/* Description */}
            <div>
              <label htmlFor="description" className={labelClasses}>
                Description
              </label>
              <textarea
                id="description"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                rows={3}
                className={inputClasses}
                placeholder="Brief project description..."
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
                rows={3}
                className={inputClasses}
                placeholder="Internal notes..."
              />
            </div>

              </div>
            </details>
          </form>
        </div>
      </div>
    </div>
  );
}
