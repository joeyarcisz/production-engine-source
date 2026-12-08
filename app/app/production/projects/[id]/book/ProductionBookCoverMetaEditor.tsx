"use client";

/* eslint-disable react-hooks/set-state-in-effect --
   GLM Admin clone (module 3): the donor's init-from-props effects are kept
   VERBATIM; PE's stricter compiler rule flags the pattern. */

import { useEffect, useMemo, useRef, useState, type RefObject } from "react";
import { ApiMessageError, displayErrorMessage } from "@/lib/safe-error";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useProjectClosed } from "@/components/admin/production/project-shell/ProjectClosedContext";
import type { ProjectPhase } from "@prisma/client";
import ProjectPersonSearchField, {
  type ProjectPersonSearchResult,
} from "@/components/admin/production/ProjectPersonSearchField";
import { formatAdminDate } from "@/lib/dates";
import { ALL_PHASES, phaseLabel } from "@/lib/project-phase";
import {
  PROJECT_TYPES,
  PROJECT_TYPE_LABELS,
  type PersonProjectionCounts,
  type ProjectDetail,
  type ProjectLinkedPerson,
} from "@/lib/production-types";

type EditableProjectMeta = Pick<
  ProjectDetail,
  | "id"
  | "clientName"
  | "agency"
  | "projectType"
  | "phase"
  | "director"
  | "directorPersonId"
  | "directorPerson"
  | "producer"
  | "contact"
  | "startDate"
  | "endDate"
  | "poNumber"
>;

interface DraftMeta {
  clientName: string;
  agency: string;
  projectType: string;
  phase: ProjectPhase;
  director: string;
  directorPersonId: string | null;
  directorPerson: LinkedPerson | null;
  producer: string;
  startDate: string;
  endDate: string;
  poNumber: string;
}

interface SavePayload {
  clientName: string | null;
  agency: string | null;
  projectType: string | null;
  phase: ProjectPhase;
  director: string | null;
  directorPersonId: string | null;
  producer: string | null;
  startDate: string | null;
  endDate: string | null;
  poNumber: string | null;
}

type CoverMetaDisplayItem = {
  label: string;
  value: string;
  href?: string;
};

type LinkedPerson = ProjectPersonSearchResult;

export default function ProductionBookCoverMetaEditor({ project }: { project: EditableProjectMeta }) {
  const router = useRouter();
  const closed = useProjectClosed();
  const firstInputRef = useRef<HTMLInputElement | null>(null);
  const [saved, setSaved] = useState<EditableProjectMeta>(project);
  const [draft, setDraft] = useState<DraftMeta>(() => draftFromProject(project));
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setSaved(project);
    setDraft(draftFromProject(project));
  }, [project]);

  useEffect(() => {
    if (!editing) return;
    firstInputRef.current?.focus();
    firstInputRef.current?.select();
  }, [editing]);

  const displayItems = useMemo(() => displayMeta(saved), [saved]);

  function updateDraft<K extends keyof DraftMeta>(key: K, value: DraftMeta[K]) {
    setDraft((current) => ({ ...current, [key]: value }));
  }

  function startEditing() {
    setDraft(draftFromProject(saved));
    setError(null);
    setEditing(true);
  }

  function cancelEditing() {
    setDraft(draftFromProject(saved));
    setError(null);
    setEditing(false);
  }

  async function saveDetails() {
    if (draft.startDate && draft.endDate && draft.startDate > draft.endDate) {
      setError("Start date must be on or before end date.");
      return;
    }

    const payload = payloadFromDraft(draft);
    if (matchesSaved(saved, payload)) {
      setEditing(false);
      return;
    }

    setSaving(true);
    setError(null);
    try {
      const res = await fetch(`/api/production/projects/${saved.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify(payload),
      });
      const body = (await res.json().catch(() => null)) as
        | (Partial<EditableProjectMeta> & { error?: string })
        | null;
      if (!res.ok) {
        throw new ApiMessageError(body?.error || "The project details could not be saved. Try again.");
      }

      const nextSaved: EditableProjectMeta = {
        id: saved.id,
        clientName: body?.clientName !== undefined ? body.clientName : payload.clientName,
        agency: body?.agency !== undefined ? body.agency : payload.agency,
        projectType: body?.projectType !== undefined ? body.projectType : payload.projectType,
        phase: body?.phase ?? payload.phase,
        director: body?.director !== undefined ? body.director : payload.director,
        directorPersonId:
          body?.directorPersonId !== undefined ? body.directorPersonId : payload.directorPersonId,
        directorPerson:
          body?.directorPerson !== undefined
            ? normalizeLinkedPerson(body.directorPerson)
            : draft.directorPerson,
        producer: body?.producer !== undefined ? body.producer : payload.producer,
        contact: saved.contact,
        startDate: body?.startDate !== undefined ? body.startDate : payload.startDate,
        endDate: body?.endDate !== undefined ? body.endDate : payload.endDate,
        poNumber: body?.poNumber !== undefined ? body.poNumber : payload.poNumber,
      };

      setSaved(nextSaved);
      setDraft(draftFromProject(nextSaved));
      setEditing(false);
      router.refresh();
    } catch (err) {
      setError(displayErrorMessage(err, "The project details could not be saved. Try again."));
    } finally {
      setSaving(false);
    }
  }

  if (editing) {
    return (
      <form
        className="mt-7 border-t border-card-border pt-6"
        onSubmit={(event) => {
          event.preventDefault();
          saveDetails();
        }}
      >
        <div className="grid grid-cols-1 gap-x-7 gap-y-4 sm:grid-cols-2 lg:grid-cols-4">
          <TextField
            inputRef={firstInputRef}
            id="production-book-client"
            label="Client"
            value={draft.clientName}
            disabled={saving}
            onChange={(value) => updateDraft("clientName", value)}
          />
          <TextField
            id="production-book-agency"
            label="Agency"
            value={draft.agency}
            disabled={saving}
            onChange={(value) => updateDraft("agency", value)}
          />
          <SelectField
            id="production-book-type"
            label="Type"
            value={draft.projectType}
            disabled={saving}
            onChange={(value) => updateDraft("projectType", value)}
            options={[
              { value: "", label: "Not set" },
              ...PROJECT_TYPES.map((type) => ({
                value: type,
                label: PROJECT_TYPE_LABELS[type] ?? type,
              })),
            ]}
          />
          <SelectField
            id="production-book-phase"
            label="Phase"
            value={draft.phase}
            disabled={saving}
            onChange={(value) => updateDraft("phase", value as ProjectPhase)}
            options={ALL_PHASES.map((phase) => ({
              value: phase,
              label: phaseLabel(phase),
            }))}
          />
          <ProjectPersonSearchField
            id="production-book-director"
            label="Director"
            value={draft.director}
            selected={draft.directorPerson}
            disabled={saving}
            inputClassName={fieldInputClass}
            labelClassName={fieldLabelClass}
            onChange={(value) =>
              setDraft((current) => ({
                ...current,
                director: value,
                directorPersonId: null,
                directorPerson: null,
              }))
            }
            onSelect={(person) =>
              setDraft((current) => ({
                ...current,
                director: person.displayName,
                directorPersonId: person.id,
                directorPerson: person,
              }))
            }
            onUnlink={() =>
              setDraft((current) => ({
                ...current,
                directorPersonId: null,
                directorPerson: null,
              }))
            }
          />
          <ProjectPersonSearchField
            id="production-book-producer"
            label="Producer"
            value={draft.producer}
            disabled={saving}
            inputClassName={fieldInputClass}
            labelClassName={fieldLabelClass}
            onChange={(value) => updateDraft("producer", value)}
            onSelect={(person) => updateDraft("producer", person.displayName)}
          />
          <DateField
            id="production-book-start-date"
            label="Start"
            value={draft.startDate}
            disabled={saving}
            onChange={(value) => updateDraft("startDate", value)}
          />
          <DateField
            id="production-book-end-date"
            label="End"
            value={draft.endDate}
            disabled={saving}
            onChange={(value) => updateDraft("endDate", value)}
          />
          <TextField
            id="production-book-po-number"
            label="PO #"
            value={draft.poNumber}
            disabled={saving}
            onChange={(value) => updateDraft("poNumber", value)}
          />
        </div>

        <div className="mt-4 flex flex-wrap items-center gap-2">
          <button
            type="submit"
            disabled={saving}
            className="border border-steel px-3 py-1.5 font-[family-name:var(--font-heading)] text-[10px] uppercase tracking-widest text-steel transition-colors hover:border-white hover:text-white disabled:opacity-50"
          >
            {saving ? "Saving..." : "Save details"}
          </button>
          <button
            type="button"
            onClick={cancelEditing}
            disabled={saving}
            className="border border-card-border px-3 py-1.5 font-[family-name:var(--font-heading)] text-[10px] uppercase tracking-widest text-muted transition-colors hover:border-chrome hover:text-white disabled:opacity-50"
          >
            Cancel
          </button>
          {error ? <span className="text-[11px] text-red-300">{error}</span> : null}
        </div>
      </form>
    );
  }

  return (
    <div className="mt-7 border-t border-card-border pt-6">
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_auto] lg:items-start">
        <div className="grid grid-cols-2 gap-x-7 gap-y-5 md:grid-cols-4">
          {displayItems.map((item) => (
            <CoverMetaItem key={item.label} item={item} />
          ))}
        </div>
        {closed ? null : (
          <button
            type="button"
            onClick={startEditing}
            className="justify-self-start border border-card-border px-2.5 py-1 font-[family-name:var(--font-heading)] text-[9px] uppercase tracking-widest text-muted transition-colors hover:border-[#6DC3D6] hover:text-[#6DC3D6] lg:justify-self-end"
          >
            Edit details
          </button>
        )}
      </div>
    </div>
  );
}

function TextField({
  id,
  label,
  value,
  disabled,
  onChange,
  inputRef,
}: {
  id: string;
  label: string;
  value: string;
  disabled: boolean;
  onChange: (value: string) => void;
  inputRef?: RefObject<HTMLInputElement | null>;
}) {
  return (
    <div>
      <label htmlFor={id} className={fieldLabelClass}>
        {label}
      </label>
      <input
        ref={inputRef}
        id={id}
        type="text"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        disabled={disabled}
        className={fieldInputClass}
      />
    </div>
  );
}

function DateField({
  id,
  label,
  value,
  disabled,
  onChange,
}: {
  id: string;
  label: string;
  value: string;
  disabled: boolean;
  onChange: (value: string) => void;
}) {
  return (
    <div>
      <label htmlFor={id} className={fieldLabelClass}>
        {label}
      </label>
      <input
        id={id}
        type="date"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        disabled={disabled}
        className={fieldInputClass}
      />
    </div>
  );
}

function SelectField({
  id,
  label,
  value,
  disabled,
  onChange,
  options,
}: {
  id: string;
  label: string;
  value: string;
  disabled: boolean;
  onChange: (value: string) => void;
  options: Array<{ value: string; label: string }>;
}) {
  return (
    <div>
      <label htmlFor={id} className={fieldLabelClass}>
        {label}
      </label>
      <select
        id={id}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        disabled={disabled}
        className={`${fieldInputClass} appearance-none`}
      >
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    </div>
  );
}

function CoverMetaItem({ item }: { item: CoverMetaDisplayItem }) {
  const valueClass =
    "mt-1 truncate font-[family-name:var(--font-heading)] text-[13px] font-semibold uppercase tracking-[0.04em] text-steel";

  return (
    <div>
      <div className="font-[family-name:var(--font-heading)] text-[9px] uppercase tracking-[0.22em] text-muted">
        {item.label}
      </div>
      {item.href ? (
        <Link
          href={item.href}
          className={`${valueClass} block transition-colors hover:text-[#6DC3D6] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#6DC3D6]`}
          title={item.value}
        >
          {item.value}
        </Link>
      ) : (
        <div className={valueClass}>{item.value}</div>
      )}
    </div>
  );
}

function draftFromProject(project: EditableProjectMeta): DraftMeta {
  return {
    clientName: project.clientName ?? "",
    agency: project.agency ?? "",
    projectType: project.projectType ?? "",
    phase: project.phase,
    director: project.director ?? "",
    directorPersonId: project.directorPersonId ?? null,
    directorPerson: normalizeLinkedPerson(project.directorPerson),
    producer: project.producer ?? "",
    startDate: toDateInput(project.startDate),
    endDate: toDateInput(project.endDate),
    poNumber: project.poNumber ?? "",
  };
}

function payloadFromDraft(draft: DraftMeta): SavePayload {
  return {
    clientName: cleanText(draft.clientName),
    agency: cleanText(draft.agency),
    projectType: cleanText(draft.projectType),
    phase: draft.phase,
    director: cleanText(draft.director),
    directorPersonId: draft.directorPersonId,
    producer: cleanText(draft.producer),
    startDate: toIsoDate(draft.startDate),
    endDate: toIsoDate(draft.endDate),
    poNumber: cleanText(draft.poNumber),
  };
}

function matchesSaved(saved: EditableProjectMeta, payload: SavePayload) {
  return (
    (saved.clientName ?? null) === payload.clientName &&
    (saved.agency ?? null) === payload.agency &&
    (saved.projectType ?? null) === payload.projectType &&
    saved.phase === payload.phase &&
    (saved.director ?? null) === payload.director &&
    (saved.directorPersonId ?? null) === payload.directorPersonId &&
    (saved.producer ?? null) === payload.producer &&
    toDateInput(saved.startDate) === toDateInput(payload.startDate) &&
    toDateInput(saved.endDate) === toDateInput(payload.endDate) &&
    (saved.poNumber ?? null) === payload.poNumber
  );
}

function displayMeta(project: EditableProjectMeta): CoverMetaDisplayItem[] {
  const contactHref = project.contact?.personId ? `/app/people/${project.contact.personId}` : undefined;
  const directorHref = project.directorPersonId ? `/app/people/${project.directorPersonId}` : undefined;
  const items: Array<{
    label: string;
    value: string | null | undefined;
    href?: string;
  }> = [
    { label: "Client", value: project.clientName },
    { label: "Contact", value: project.contact?.name, href: contactHref },
    { label: "Agency", value: project.agency },
    {
      label: "Type",
      value: project.projectType
        ? PROJECT_TYPE_LABELS[project.projectType] ?? project.projectType
        : null,
    },
    { label: "Phase", value: phaseLabel(project.phase) },
    {
      label: "Director",
      value: project.directorPerson?.displayName ?? project.director,
      href: directorHref,
    },
    { label: "Producer", value: project.producer, href: contactHref },
    { label: "Shoot Window", value: formatShootWindow(project) },
    { label: "PO #", value: project.poNumber },
  ];
  return items.filter((item): item is CoverMetaDisplayItem => Boolean(item.value));
}

function normalizeLinkedPerson(person: ProjectLinkedPerson | null | undefined): LinkedPerson | null {
  if (!person) return null;
  return {
    id: person.id,
    displayName: person.displayName,
    primaryEmail: person.primaryEmail,
    phoneMobile: person.phoneMobile,
    projectionCounts: normalizeProjectionCounts(person.projectionCounts ?? person._count),
  };
}

function normalizeProjectionCounts(counts: Partial<PersonProjectionCounts> | undefined): PersonProjectionCounts {
  return {
    contacts: counts?.contacts ?? 0,
    crewMembers: counts?.crewMembers ?? 0,
    castMembers: counts?.castMembers ?? 0,
    talent: counts?.talent ?? 0,
    vendorContacts: counts?.vendorContacts ?? 0,
  };
}

function formatShootWindow(project: Pick<EditableProjectMeta, "startDate" | "endDate">): string | null {
  const start = project.startDate ? new Date(project.startDate) : null;
  const end = project.endDate ? new Date(project.endDate) : null;
  if (!start && !end) return null;
  if (start && end) {
    const sameMonth =
      start.getUTCMonth() === end.getUTCMonth() && start.getUTCFullYear() === end.getUTCFullYear();
    if (sameMonth) {
      return `${formatAdminDate(start, { month: "short", day: "numeric" })}-${formatAdminDate(end, { day: "numeric" })}`;
    }
    return `${formatAdminDate(start, { month: "short", day: "numeric" })} to ${formatAdminDate(end, { month: "short", day: "numeric" })}`;
  }
  const single = start ?? end!;
  return formatAdminDate(single, { month: "short", day: "numeric" });
}

function cleanText(value: string): string | null {
  const trimmed = value.trim();
  return trimmed ? trimmed : null;
}

function toDateInput(value: string | null): string {
  if (!value) return "";
  return value.split("T")[0] ?? "";
}

function toIsoDate(value: string): string | null {
  return value ? `${value}T00:00:00.000Z` : null;
}

const fieldLabelClass =
  "block font-[family-name:var(--font-heading)] text-[9px] uppercase tracking-[0.22em] text-muted";

const fieldInputClass =
  "mt-1 w-full min-w-0 border border-card-border bg-black/60 px-2 py-1.5 text-[13px] text-steel outline-none transition-colors focus:border-[#6DC3D6] focus:ring-1 focus:ring-[#6DC3D6]/50 disabled:opacity-60";
