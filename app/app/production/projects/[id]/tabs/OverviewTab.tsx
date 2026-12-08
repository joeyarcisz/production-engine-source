"use client";

import { useState } from "react";
import { ApiMessageError, readApiError, displayErrorMessage } from "@/lib/safe-error";
import Link from "next/link";
import ProjectPersonSearchField from "@/components/admin/production/ProjectPersonSearchField";
import { ShareBookPanel } from "@/components/production-book/ShareBookPanel";
import FileUpload from "@/components/admin/FileUpload";
import { AdminDateInput } from "@/components/admin/AdminDateInput";
import { trimImageBorders } from "@/lib/trim-image";
import {
  PROJECT_TYPES,
  PROJECT_TYPE_LABELS,
} from "@/lib/production-types";
import type { ProjectDetail } from "@/lib/production-types";
import { MONEY_INPUT_PROPS } from "@/lib/money-input";
import { buildOverviewDetailRows } from "@/lib/deliverable-entry";
import { getOverviewSchedule } from "@/lib/project-overview-schedule";
import { useJevSearch } from "@/lib/search/use-jev-search";

interface ContactOption {
  id: string;
  name: string;
  company: string | null;
}

interface OverviewEditFields {
  title: string;
  setTitle: (v: string) => void;
  clientName: string;
  setClientName: (v: string) => void;
  contactId: string;
  setContactId: (v: string) => void;
  projectType: string;
  setProjectType: (v: string) => void;
  description: string;
  setDescription: (v: string) => void;
  notes: string;
  setNotes: (v: string) => void;
  startDate: string;
  setStartDate: (v: string) => void;
  endDate: string;
  setEndDate: (v: string) => void;
  budgetLow: string;
  setBudgetLow: (v: string) => void;
  budgetHigh: string;
  setBudgetHigh: (v: string) => void;
  director: string;
  setDirector: (v: string) => void;
  producer: string;
  setProducer: (v: string) => void;
  poNumber: string;
  setPoNumber: (v: string) => void;
  deliverableNotes: string;
  setDeliverableNotes: (v: string) => void;
  shootLocation: string;
  setShootLocation: (v: string) => void;
  agency: string;
  setAgency: (v: string) => void;
  color: string | null;
  setColor: (v: string | null) => void;
}

export interface OverviewTabProps {
  project: ProjectDetail;
  workspaceTimeZone: string;
  /**
   * The workspace's own name and logo (TenantConfig), shown beside the
   * client's so a producer sees both marks that print on the paperwork.
   */
  workspaceBrand?: { companyName: string; logoUrl: string | null };
  onViewBudget: () => void;
  /**
   * Opens the Media tab with the deliverable form already showing, carrying the
   * free-text notes across as reference.
   */
  onTrackDeliverables: () => void;
  editing: boolean;
  saving: boolean;
  onEdit: () => void;
  onCancel: () => void;
  onSave: () => void;
  onLogoUpdated: (url: string | null) => void;
  onContactUpdated: (contact: ContactOption | null) => void;
  editFields: OverviewEditFields;
  contacts: ContactOption[];
  inputClasses: string;
  labelClasses: string;
  selectClasses: string;
}

// ── Project color picker ──
// Curated palette matched to the calendar's fallback colors so that switching
// between "no color set" and a picked color produces visually similar chips.
const PROJECT_COLOR_PALETTE = [
  "#2f6b7a",
  "#3b654d",
  "#8a6228",
  "#7e2f2f",
  "#5b4a6b",
  "#3d7d8c",
  "#96522a",
  "#256070",
];

function ProjectColorPicker({
  value,
  onChange,
}: {
  value: string | null;
  onChange: (next: string | null) => void;
}) {
  return (
    <div className="flex items-center gap-2 flex-wrap">
      {PROJECT_COLOR_PALETTE.map((c) => {
        const active = value?.toLowerCase() === c.toLowerCase();
        return (
          <button
            key={c}
            type="button"
            aria-label={`Pick color ${c}`}
            aria-pressed={active}
            onClick={() => onChange(c)}
            className={`w-7 h-7 rounded-sm border transition-all ${
              active ? "ring-2 ring-white/80 border-white/80" : "border-card-border hover:border-steel"
            }`}
            style={{ backgroundColor: c }}
          />
        );
      })}
      <button
        type="button"
        onClick={() => onChange(null)}
        className="text-[10px] uppercase tracking-widest text-muted hover:text-white border border-card-border hover:border-steel px-2 py-1 rounded font-[family-name:var(--font-heading)] transition-colors"
      >
        Reset
      </button>
    </div>
  );
}

// ── Status pill colors for tasks ──
function taskStatusPill(status: string) {
  switch (status) {
    case "In Progress":
      return { bg: "#2f6b7a20", color: "#2f6b7a" };
    case "Review":
      return { bg: "#8a622820", color: "#8a6228" };
    case "Done":
      return { bg: "#3b654d20", color: "#3b654d" };
    default:
      return { bg: "#4a556020", color: "#4a5560" };
  }
}

// ── Format date for "Next Shoot" ──
function formatNextShoot(dateStr: string) {
  const d = new Date(dateStr);
  return d.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  });
}

const USD_FORMATTER = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
  maximumFractionDigits: 0,
});

function formatCurrency(value: number) {
  return USD_FORMATTER.format(value);
}

function formatMonthDay(dateStr: string) {
  const d = new Date(dateStr);
  return d.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  });
}

export default function OverviewTab({
  project,
  workspaceTimeZone,
  workspaceBrand,
  onViewBudget,
  onTrackDeliverables,
  editing,
  saving,
  onEdit,
  onCancel,
  onSave,
  onLogoUpdated,
  onContactUpdated,
  editFields,
  contacts,
  inputClasses,
  labelClasses,
  selectClasses,
}: OverviewTabProps) {
  const [showSharePanel, setShowSharePanel] = useState(false);
  const [contactSearch, setContactSearch] = useState("");
  const [contactPickerOpen, setContactPickerOpen] = useState(false);
  const [contactSaving, setContactSaving] = useState(false);
  const [contactError, setContactError] = useState<string | null>(null);
  const [logoError, setLogoError] = useState<string | null>(null);
  const [logoSaving, setLogoSaving] = useState(false);
  const [tasksExpanded, setTasksExpanded] = useState(false);

  // Persist logo URL change to the server, then bubble back to parent.
  async function persistLogoUrl(newUrl: string | null) {
    setLogoError(null);
    setLogoSaving(true);
    try {
      const res = await fetch(`/api/production/projects/${project.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ clientLogoUrl: newUrl }),
      });
      if (!res.ok) throw new ApiMessageError(await readApiError(res, "The logo could not be saved. Try again."));
      onLogoUpdated(newUrl);
    } catch (err) {
      setLogoError(displayErrorMessage(err, "The logo could not be saved. Try again."));
    } finally {
      setLogoSaving(false);
    }
  }
  const contactResults = useJevSearch(
    contactSearch,
    contacts.map((contact) => ({
      id: contact.id,
      title: contact.name,
      description: contact.company ?? undefined,
    })),
  );
  const contactQuery = contactSearch.toLowerCase();
  const filteredContacts = contactResults.filter(
    contacts,
    (contact) => contact.id,
    (contact) =>
      contact.name.toLowerCase().includes(contactQuery) ||
      Boolean(contact.company?.toLowerCase().includes(contactQuery)),
  );
  const selectedContact =
    editFields.contactId
      ? contacts.find((c) => c.id === editFields.contactId) ??
        (project.contact?.id === editFields.contactId ? project.contact : null)
      : null;
  const selectedContactLabel = selectedContact
    ? `${selectedContact.name}${selectedContact.company ? ` (${selectedContact.company})` : ""}`
    : "None";

  async function applyLinkedContact(contact: ContactOption | null) {
    setContactSaving(true);
    setContactError(null);
    try {
      const res = await fetch(`/api/production/projects/${project.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ contactId: contact?.id ?? null }),
      });
      const body = (await res.json().catch(() => null)) as { error?: string } | null;
      if (!res.ok) {
        throw new ApiMessageError(body?.error || "The contact could not be linked. Try again.");
      }

      editFields.setContactId(contact?.id ?? "");
      onContactUpdated(contact);
      setContactSearch("");
      setContactPickerOpen(contact ? false : true);
    } catch (err) {
      setContactError(displayErrorMessage(err, "The contact could not be linked. Try again."));
    } finally {
      setContactSaving(false);
    }
  }

  const crewCount = project.projectCrew.length;
  const equipmentCount = project.projectEquipment.length;
  const callSheetCount = project.callSheets.length;
  const scheduleDayCount = project.scheduleDays.length;
  const totalShots = project.shotLists.reduce((sum, sl) => sum + (sl._count?.shots ?? 0), 0);
  const shotListSummary =
    totalShots > 0
      ? `${project.shotLists.length} lists / ${totalShots} shots`
      : `${project.shotLists.length} lists`;

  const { upcoming: futureDays, countdown } = getOverviewSchedule(
    project.scheduleDays,
    workspaceTimeZone,
  );
  const nextShoot = futureDays.length > 0 ? futureDays[0] : null;
  const nextShootDate = nextShoot?.date ?? null;

  const tasks = project.taskBoard?.tasks ?? [];
  const budgetLabel =
    project.budgetLow != null && project.budgetHigh != null
      ? `${formatCurrency(project.budgetLow)} - ${formatCurrency(project.budgetHigh)}`
      : project.budgetLow != null
        ? `From ${formatCurrency(project.budgetLow)}`
        : project.budgetHigh != null
          ? `Up to ${formatCurrency(project.budgetHigh)}`
          : "Not set";
  const dateLabel =
    project.startDate && project.endDate
      ? `${formatMonthDay(project.startDate)} - ${formatMonthDay(project.endDate)}`
      : project.startDate
        ? formatMonthDay(project.startDate)
        : project.endDate
          ? formatMonthDay(project.endDate)
          : "Not set";
  const typeLabel = project.projectType
    ? PROJECT_TYPE_LABELS[project.projectType] || project.projectType
    : "Not set";
  const clientLabel = project.clientName ?? project.contact?.company ?? "Not set";
  const recentCallSheets = project.callSheets.slice(0, 2);
  const recentShotLists = project.shotLists.slice(0, 2);
  const upcomingScheduleDays = futureDays.slice(0, 2);
  const contextItems = [
    { label: "Client", value: clientLabel },
    { label: "Contact", value: project.contact?.name ?? "Not linked" },
    { label: "Agency", value: project.agency ?? "Not set" },
    { label: "Type", value: typeLabel },
    { label: "Dates", value: dateLabel },
    { label: "Location", value: project.shootLocation ?? "Not set" },
    { label: "Budget Range", value: budgetLabel },
    {
      label: "Next Shoot",
      value: nextShootDate
        ? `${formatNextShoot(nextShootDate)} / ${countdown}`
        : "None scheduled",
    },
    { label: "Crew", value: `${crewCount} assigned` },
    { label: "Equipment", value: `${equipmentCount} items` },
    { label: "Shot Lists", value: shotListSummary },
    { label: "Call Sheets", value: `${callSheetCount} records` },
  ];
  // The deliverables row carries the one control out of free-text notes into
  // structured Deliverable rows on the Media tab. Nothing parses the notes:
  // they travel across as reference text and the producer still enters the rows
  // (lib/deliverable-entry.ts).
  const detailRows = buildOverviewDetailRows({
    deliverableNotes: project.deliverableNotes,
    description: project.description,
    notes: project.notes,
    onTrackDeliverables: onTrackDeliverables,
  });
  // Each row links to its full list. Creating a call sheet, shot list or
  // shoot day goes through the project header's one Add sheet, so the
  // Overview no longer carries a second set of New buttons.
  const productionRows = [
    {
      label: "Call Sheets",
      count: callSheetCount,
      actionLabel: "View all",
      actionHref: `/app/production/projects/${project.id}?tab=callsheets`,
      records: recentCallSheets.map((callSheet) => ({
        id: callSheet.id,
        href: `/app/production/projects/${project.id}/callsheets/${callSheet.id}`,
        title: formatMonthDay(callSheet.shootDate),
        detail: [callSheet.locationName, callSheet.status].filter(Boolean).join(" / "),
      })),
      empty: "None yet. One per shoot day, carrying call times, location, and who is called.",
    },
    {
      label: "Shot Lists",
      count: project.shotLists.length,
      actionLabel: "View all",
      actionHref: `/app/production/projects/${project.id}?tab=shotlists`,
      records: recentShotLists.map((shotList) => ({
        id: shotList.id,
        href: `/app/production/projects/${project.id}/shotlists/${shotList.id}`,
        title: shotList.title,
        detail: shotList._count?.shots ? `${shotList._count.shots} shots` : "Shot list",
      })),
      empty: "None yet. The shots for a scene or a day, attached to the day they shoot.",
    },
    {
      label: "Schedule",
      count: scheduleDayCount,
      actionLabel: "View all",
      actionHref: `/app/production/projects/${project.id}?tab=schedule`,
      records: upcomingScheduleDays.map((day) => ({
        id: day.id,
        href: `/app/production/projects/${project.id}/schedule/${day.id}`,
        title: formatMonthDay(day.date),
        detail: [day.locationName, day.startTime].filter(Boolean).join(" / "),
      })),
      empty: "Nothing upcoming. Shoot days that have already passed still count above.",
    },
  ];
  if (editing) {
    return (
      <div className="dashboard-card">
        <div className="dashboard-card-header">
          <h2 className="text-xs uppercase tracking-widest text-white font-[family-name:var(--font-heading)]">
            Edit Project
          </h2>
        </div>
        <div className="dashboard-card-body">
          <div className="space-y-5 max-w-2xl">

            {/* Title + Client */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label htmlFor="overview-tab-title" className={labelClasses}>Title</label>
                <input id="overview-tab-title"
                  type="text"
                  value={editFields.title}
                  onChange={(e) => editFields.setTitle(e.target.value)}
                  className={inputClasses}
                />
              </div>
              <div>
                <label htmlFor="overview-tab-client" className={labelClasses}>Client</label>
                <input id="overview-tab-client"
                  type="text"
                  value={editFields.clientName}
                  onChange={(e) => editFields.setClientName(e.target.value)}
                  className={inputClasses}
                />
              </div>
            </div>

            {/* Calendar color: drives the chip color in the calendar grid +
                anywhere a project is rendered with a color band. Clearing
                falls back to a hash-derived palette color. */}
            <div>
              <span className={labelClasses}>Calendar Color</span>
              <ProjectColorPicker value={editFields.color} onChange={editFields.setColor} />
            </div>

            {/* Agency + Type */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label htmlFor="overview-tab-agency" className={labelClasses}>Agency</label>
                <input id="overview-tab-agency"
                  type="text"
                  value={editFields.agency}
                  onChange={(e) => editFields.setAgency(e.target.value)}
                  className={inputClasses}
                  placeholder="e.g. Northside Creative"
                />
              </div>
              <div>
                <label htmlFor="overview-tab-type" className={labelClasses}>Type</label>
                <select id="overview-tab-type"
                  value={editFields.projectType}
                  onChange={(e) => editFields.setProjectType(e.target.value)}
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
                  id="overview-tab-director"
                  label="Director"
                  value={editFields.director}
                  disabled={saving}
                  inputClassName={inputClasses}
                  labelClassName={labelClasses}
                  placeholder="e.g. Avery Morgan"
                  onChange={editFields.setDirector}
                  onSelect={(person) => editFields.setDirector(person.displayName)}
                />
              </div>
              <div>
                <ProjectPersonSearchField
                  id="overview-tab-producer"
                  label="Producer"
                  value={editFields.producer}
                  disabled={saving}
                  inputClassName={inputClasses}
                  labelClassName={labelClasses}
                  onChange={editFields.setProducer}
                  onSelect={(person) => editFields.setProducer(person.displayName)}
                />
              </div>
            </div>

            {/* PO Number + Shoot Location */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label htmlFor="overview-tab-po-project-number" className={labelClasses}>PO / Project Number</label>
                <input id="overview-tab-po-project-number"
                  type="text"
                  value={editFields.poNumber}
                  onChange={(e) => editFields.setPoNumber(e.target.value)}
                  className={inputClasses}
                  placeholder="e.g. PO-2026-042"
                />
              </div>
              <div>
                <label htmlFor="overview-tab-shoot-location" className={labelClasses}>Shoot Location</label>
                <input id="overview-tab-shoot-location"
                  type="text"
                  value={editFields.shootLocation}
                  onChange={(e) => editFields.setShootLocation(e.target.value)}
                  className={inputClasses}
                  placeholder="e.g. Rockwall, TX"
                />
              </div>
            </div>

            <div>
              <div className="mb-2 flex items-center justify-between gap-3">
                <span className={labelClasses}>Linked Contact</span>
                {selectedContact && !contactPickerOpen ? (
                  <div className="flex items-center gap-3">
                    <button
                      type="button"
                      onClick={() => {
                        setContactSearch("");
                        setContactPickerOpen(true);
                      }}
                      disabled={contactSaving}
                      className="text-[10px] uppercase tracking-widest text-steel transition-colors hover:text-white disabled:opacity-50 font-[family-name:var(--font-heading)]"
                    >
                      Change
                    </button>
                    <button
                      type="button"
                      onClick={() => applyLinkedContact(null)}
                      disabled={contactSaving}
                      className="text-[10px] uppercase tracking-widest text-amber-400 transition-colors hover:text-amber-300 disabled:opacity-50 font-[family-name:var(--font-heading)]"
                    >
                      Unlink
                    </button>
                  </div>
                ) : null}
              </div>

              {selectedContact && !contactPickerOpen ? (
                <div className="border border-card-border/70 px-4 py-3">
                  <div className="text-sm text-steel">{selectedContactLabel}</div>
                </div>
              ) : (
                <div>
                  <input
                    id="overview-tab-linked-contact"
                    type="text"
                    placeholder="Search contacts..."
                    value={contactSearch}
                    onChange={(e) => setContactSearch(e.target.value)}
                    className={`${inputClasses} mb-1`}
                  />
                  <div
                    id="overview-tab-contact-picker"
                    className="max-h-40 overflow-y-auto border border-card-border bg-black/60"
                  >
                    {selectedContact ? (
                      <button
                        type="button"
                        onClick={() => applyLinkedContact(null)}
                        disabled={contactSaving}
                        className="block w-full px-4 py-2 text-left text-sm text-muted transition-colors hover:bg-white/5 hover:text-white disabled:opacity-50"
                      >
                        None
                      </button>
                    ) : null}
                    {filteredContacts.map((contact) => (
                      <button
                        key={contact.id}
                        type="button"
                        onClick={() => applyLinkedContact(contact)}
                        disabled={contactSaving}
                        className="block w-full px-4 py-2 text-left text-sm text-chrome transition-colors hover:bg-white/5 hover:text-white disabled:opacity-50"
                      >
                        {contact.name}{contact.company ? ` (${contact.company})` : ""}
                      </button>
                    ))}
                  </div>
                </div>
              )}
              {contactSaving ? (
                <p className="mt-2 text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)]">
                  Applying...
                </p>
              ) : null}
              {contactError ? <p className="mt-2 text-xs text-red-400">{contactError}</p> : null}
            </div>

            {/* Dates */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label htmlFor="overview-tab-start-date" className={labelClasses}>Start Date</label>
                <AdminDateInput id="overview-tab-start-date"
                  value={editFields.startDate}
                  onChange={(e) => editFields.setStartDate(e.target.value)}
                  className={inputClasses}
                />
              </div>
              <div>
                <label htmlFor="overview-tab-end-date" className={labelClasses}>End Date</label>
                <AdminDateInput id="overview-tab-end-date"
                  value={editFields.endDate}
                  onChange={(e) => editFields.setEndDate(e.target.value)}
                  className={inputClasses}
                />
              </div>
            </div>

            {/* Budget */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label htmlFor="overview-tab-budget-low" className={labelClasses}>Budget Low ($)</label>
                <input id="overview-tab-budget-low"
                  {...MONEY_INPUT_PROPS}
                  value={editFields.budgetLow}
                  onChange={(e) => editFields.setBudgetLow(e.target.value)}
                  className={inputClasses}
                />
              </div>
              <div>
                <label htmlFor="overview-tab-budget-high" className={labelClasses}>Budget High ($)</label>
                <input id="overview-tab-budget-high"
                  {...MONEY_INPUT_PROPS}
                  value={editFields.budgetHigh}
                  onChange={(e) => editFields.setBudgetHigh(e.target.value)}
                  className={inputClasses}
                />
              </div>
            </div>

            <div id="project-scope-fields" className="space-y-5 scroll-mt-40">
              {/* Deliverables */}
              <div>
                <label htmlFor="overview-tab-deliverables" className={labelClasses}>Deliverables</label>
                <textarea id="overview-tab-deliverables"
                  value={editFields.deliverableNotes}
                  onChange={(e) => editFields.setDeliverableNotes(e.target.value)}
                  rows={3}
                  className={inputClasses}
                  placeholder="e.g. 1x :60 hero spot, 3x :15 cutdowns, BTS package..."
                />
              </div>

              {/* Description */}
              <div>
                <label htmlFor="overview-tab-description" className={labelClasses}>Description</label>
                <textarea id="overview-tab-description"
                  value={editFields.description}
                  onChange={(e) => editFields.setDescription(e.target.value)}
                  rows={3}
                  className={inputClasses}
                />
              </div>
            </div>

            {/* Notes */}
            <div>
              <label htmlFor="overview-tab-notes" className={labelClasses}>Notes</label>
              <textarea id="overview-tab-notes"
                value={editFields.notes}
                onChange={(e) => editFields.setNotes(e.target.value)}
                rows={3}
                className={inputClasses}
              />
            </div>

            <div className="flex items-center gap-3 pt-2">
              <button
                onClick={onSave}
                disabled={saving}
                className="bg-steel text-black px-6 py-3 text-xs uppercase tracking-widest font-semibold hover:bg-steel/80 transition-colors disabled:opacity-50 font-[family-name:var(--font-heading)]"
              >
                {saving ? "Saving..." : "Save Changes"}
              </button>
              <button
                onClick={onCancel}
                className="text-muted hover:text-white text-xs uppercase tracking-widest font-[family-name:var(--font-heading)] transition-colors px-4 py-3"
              >
                Cancel
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <section className="border border-card-border bg-black/20">
        <div className="flex flex-col gap-4 border-b border-card-border px-4 py-4 lg:flex-row lg:items-start lg:justify-between">
          <div className="min-w-0">
            <p className="text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)]">
              Project Context
            </p>
            <h2 className="mt-1 text-xl font-semibold text-white font-[family-name:var(--font-heading)]">
              {project.title}
            </h2>
            <p className="mt-1 text-sm text-muted">
              {clientLabel}
              {project.contact?.name ? ` / ${project.contact.name}` : ""}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Link
              href={`/book-preview/${project.id}`}
              target="_blank"
              rel="noreferrer"
              className="border border-card-border px-3 py-2 text-[10px] uppercase tracking-widest text-chrome transition-colors hover:border-steel hover:text-white font-[family-name:var(--font-heading)]"
            >
              Preview Book
            </Link>
            <button
              type="button"
              onClick={() => setShowSharePanel(true)}
              className="border border-card-border px-3 py-2 text-[10px] uppercase tracking-widest text-chrome transition-colors hover:border-steel hover:text-white font-[family-name:var(--font-heading)]"
            >
              Share / Send
            </button>
            <button
              type="button"
              onClick={onViewBudget}
              className="border border-card-border px-3 py-2 text-[10px] uppercase tracking-widest text-chrome transition-colors hover:border-steel hover:text-white font-[family-name:var(--font-heading)]"
            >
              Budget
            </button>
            <button
              type="button"
              onClick={onEdit}
              className="px-3 py-2 text-[10px] uppercase tracking-widest text-steel transition-colors hover:text-white font-[family-name:var(--font-heading)]"
            >
              Edit
            </button>
          </div>
        </div>

        <div className="grid grid-cols-2 border-b border-card-border sm:grid-cols-3 lg:grid-cols-4">
          {contextItems.map((item) => (
            <div key={item.label} className="border-r border-t border-card-border/60 px-4 py-3 first:border-t-0 sm:[&:nth-child(-n+3)]:border-t-0 lg:[&:nth-child(-n+4)]:border-t-0">
              <p className="text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)]">
                {item.label}
              </p>
              <p className="mt-1 truncate text-sm text-chrome">{item.value}</p>
            </div>
          ))}
        </div>

        <div className="divide-y divide-card-border/60">
          {detailRows.length > 0 ? (
            detailRows.map((row) => (
              <div key={row.label} className="grid gap-2 px-4 py-3 md:grid-cols-[9rem_1fr]">
                <p className="text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)]">
                  {row.label}
                </p>
                <div>
                  <p className="text-sm text-chrome whitespace-pre-wrap">{row.value}</p>
                  {row.action ? (
                    <button
                      type="button"
                      onClick={row.action.onClick}
                      className="mt-2 text-[10px] uppercase tracking-widest text-muted transition-colors hover:text-white font-[family-name:var(--font-heading)]"
                    >
                      {row.action.label}
                    </button>
                  ) : null}
                </div>
              </div>
            ))
          ) : (
            <div className="grid gap-2 px-4 py-3 md:grid-cols-[9rem_1fr]">
              <p className="text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)]">
                Notes
              </p>
              <p className="text-sm text-muted">
                Project notes and deliverables are not set.{" "}
                <button
                  type="button"
                  onClick={onEdit}
                  className="text-steel transition-colors hover:text-white"
                >
                  Edit project details
                </button>
              </p>
            </div>
          )}

          <div className="grid gap-4 px-4 py-4 lg:grid-cols-[7rem_1fr_minmax(16rem,24rem)] lg:items-start">
            <div className="flex h-16 w-28 items-center justify-center overflow-hidden border border-card-border bg-black/60">
              {project.clientLogoUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={project.clientLogoUrl}
                  alt={`${project.clientName ?? "Client"} logo`}
                  className="max-h-full max-w-full object-contain p-2"
                />
              ) : (
                <span className="px-2 text-center text-[9px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)]">
                  No Logo
                </span>
              )}
            </div>
            <div>
              <p className="text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)]">
                Client Logo
              </p>
              <p className="mt-1 text-sm text-muted">
                Used on call sheets and production book exports.
              </p>
              {project.clientLogoUrl && (
                <button
                  type="button"
                  onClick={() => persistLogoUrl(null)}
                  disabled={logoSaving}
                  className="mt-3 text-[10px] uppercase tracking-widest text-amber-400 transition-colors hover:text-amber-300 disabled:opacity-50 font-[family-name:var(--font-heading)]"
                >
                  Remove logo
                </button>
              )}
              {logoSaving && (
                <p className="mt-2 text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)]">
                  Saving...
                </p>
              )}
              {logoError && <p className="mt-2 text-xs text-red-400">{logoError}</p>}
            </div>
            <FileUpload
              accept="image/png,image/jpeg,image/webp,image/gif,image/svg+xml"
              maxSizeMB={4}
              label={project.clientLogoUrl ? "Replace logo" : "Upload logo"}
              handleUploadUrl="/api/production/projects/upload/logo"
              preprocess={trimImageBorders}
              onUpload={(result) => persistLogoUrl(result.url)}
            />
          </div>
          {workspaceBrand ? (
            <div className="grid gap-4 border-t border-card-border px-4 py-4 lg:grid-cols-[7rem_1fr_minmax(16rem,24rem)] lg:items-start">
              <div className="flex h-16 w-28 items-center justify-center overflow-hidden border border-card-border bg-black/60">
                {workspaceBrand.logoUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={workspaceBrand.logoUrl}
                    alt={`${workspaceBrand.companyName} logo`}
                    className="max-h-full max-w-full object-contain p-2"
                  />
                ) : (
                  <span className="px-2 text-center text-[9px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)]">
                    Your Logo
                  </span>
                )}
              </div>
              <div>
                <p className="text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)]">
                  Production Company Logo
                </p>
                <p className="mt-1 text-sm text-muted">
                  {workspaceBrand.companyName}. One logo for the whole workspace; it prints beside the client&apos;s on call sheets and production book exports.
                </p>
              </div>
              <Link
                href="/app/system/workspace"
                className="inline-flex min-h-11 items-center justify-center border border-card-border px-4 py-3 text-[10px] uppercase tracking-widest text-steel transition-colors hover:border-steel font-[family-name:var(--font-heading)]"
              >
                {workspaceBrand.logoUrl ? "Change in Workspace settings" : "Add your logo in Workspace settings"}
              </Link>
            </div>
          ) : null}
        </div>
      </section>

      <section className="border border-card-border bg-black/20">
        <div className="border-b border-card-border px-4 py-3">
          <h2 className="text-xs uppercase tracking-widest text-white font-[family-name:var(--font-heading)]">
            Production Work
          </h2>
        </div>
        <div className="divide-y divide-card-border/60">
          {productionRows.map((row) => (
            <div key={row.label} className="grid gap-3 px-4 py-3 lg:grid-cols-[9rem_1fr_auto] lg:items-center">
              <div>
                <p className="text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)]">
                  {row.label}
                </p>
                <p className="mt-1 text-xs text-muted">{row.count} records</p>
              </div>
              <div className="flex min-w-0 flex-wrap gap-2">
                {row.records.length > 0 ? (
                  row.records.map((record) => (
                    <Link
                      key={record.id}
                      href={record.href}
                      className="min-w-0 border border-card-border px-3 py-2 text-xs text-chrome transition-colors hover:border-steel hover:text-white"
                    >
                      <span className="font-medium text-white">{record.title}</span>
                      {record.detail && <span className="ml-2 text-muted">{record.detail}</span>}
                    </Link>
                  ))
                ) : (
                  <span className="text-sm text-muted">{row.empty}</span>
                )}
              </div>
              <Link
                href={row.actionHref}
                className="text-[10px] uppercase tracking-widest text-steel transition-colors hover:text-white font-[family-name:var(--font-heading)]"
              >
                {row.actionLabel}
              </Link>
            </div>
          ))}
        </div>
      </section>

      <section className="border border-card-border bg-black/20">
        <div
          className={`flex items-center gap-3 px-4 py-3 ${tasksExpanded ? "border-b border-card-border" : ""}`}
        >
          <button
            type="button"
            onClick={() => setTasksExpanded((v) => !v)}
            className="flex items-center gap-2 text-xs uppercase tracking-widest text-white transition-colors hover:text-steel font-[family-name:var(--font-heading)]"
            aria-expanded={tasksExpanded}
            aria-controls="overview-tasks-body"
          >
            <span
              aria-hidden
              className={`inline-block text-[10px] text-muted transition-transform ${tasksExpanded ? "rotate-90" : ""}`}
            >
              ▸
            </span>
            <h2 className="text-xs uppercase tracking-widest text-white font-[family-name:var(--font-heading)]">
              Tasks
            </h2>
          </button>
          <Link
            href={`/app/production/projects/${project.id}/tasks`}
            className="ml-auto text-[10px] uppercase tracking-widest text-steel transition-colors hover:text-white font-[family-name:var(--font-heading)]"
          >
            Open Board
          </Link>
        </div>
        {tasksExpanded && (
          <div id="overview-tasks-body" className="overflow-x-auto">
            <table className="w-full min-w-[520px] text-left text-sm">
              <thead className="border-b border-card-border/60 text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)]">
                <tr>
                  <th scope="col" className="px-4 py-3 font-normal">Task</th>
                  <th scope="col" className="px-4 py-3 font-normal">Status</th>
                  <th scope="col" className="px-4 py-3 font-normal">Due</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-card-border/50">
                {tasks.length === 0 ? (
                  <tr>
                    <td className="px-4 py-4 text-muted" colSpan={3}>
                      No tasks yet.{" "}
                      <Link
                        href={`/app/production/projects/${project.id}/tasks`}
                        className="text-steel transition-colors hover:text-white"
                      >
                        Open task board
                      </Link>
                    </td>
                  </tr>
                ) : (
                  tasks.map((task) => {
                    const pill = taskStatusPill(task.status);
                    return (
                      <tr key={task.id} className="transition-colors hover:bg-white/5">
                        <td className="max-w-[24rem] truncate px-4 py-3 text-chrome">
                          {task.title}
                        </td>
                        <td className="px-4 py-3">
                          <span
                            className="inline-flex px-2 py-0.5 text-[10px] uppercase tracking-widest font-[family-name:var(--font-heading)]"
                            style={{ backgroundColor: pill.bg, color: pill.color }}
                          >
                            {task.status}
                          </span>
                        </td>
                        <td className="px-4 py-3 text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)]">
                          {task.dueDate ? formatMonthDay(task.dueDate) : "Not set"}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {showSharePanel && (
        <ShareBookPanel
          projectId={project.id}
          onClose={() => setShowSharePanel(false)}
        />
      )}
    </div>
  );
}
