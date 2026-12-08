"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { ApiMessageError, displayErrorMessage } from "@/lib/safe-error";

interface Props {
  projectId: string;
  projectTitle: string;
  open: boolean;
  onClose: () => void;
}

export default function DuplicateProjectDialog({
  projectId,
  projectTitle,
  open,
  onClose,
}: Props) {
  const router = useRouter();
  const [title, setTitle] = useState(`Copy of ${projectTitle}`);
  const [copyBudget, setCopyBudget] = useState(true);
  const [copyCrew, setCopyCrew] = useState(true);
  const [copyEquipment, setCopyEquipment] = useState(true);
  const [copyDeliverables, setCopyDeliverables] = useState(true);
  const [copyReferences, setCopyReferences] = useState(false);
  const [copyTreatments, setCopyTreatments] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!open) return null;

  async function submit() {
    setSubmitting(true);
    setError(null);
    try {
      const res = await fetch(
        `/api/production/projects/${projectId}/duplicate`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          credentials: "include",
          body: JSON.stringify({
            title: title.trim() || undefined,
            copyBudget,
            copyCrew,
            copyEquipment,
            copyDeliverables,
            copyReferences,
            copyTreatments,
          }),
        },
      );
      const data = await res.json();
      if (!res.ok) {
        // data.error is authored by our duplicate route and safe to display.
        throw new ApiMessageError(
          typeof data.error === "string" && data.error.trim()
            ? data.error
            : "The project could not be duplicated. Try again.",
        );
      }
      router.push(`/app/production/projects/${data.projectId}`);
    } catch (e) {
      setError(
        displayErrorMessage(e, "The project could not be duplicated. Try again."),
      );
      setSubmitting(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"
      onClick={onClose}
    >
      <div
        className="bg-card border border-card-border rounded-lg max-w-lg w-full p-6 space-y-4"
        onClick={(e) => e.stopPropagation()}
      >
        <div>
          <h2 className="text-xs uppercase tracking-widest text-white font-[family-name:var(--font-heading)]">
            Duplicate project
          </h2>
          <p className="text-xs text-muted mt-1">
            Starts a new project seeded from this one. Shoot-specific data
            (call sheets, schedule, shot lists, actualized costs) is NOT
            copied: dates and status reset so the new project is ready to
            plan fresh.
          </p>
        </div>

        <label className="block">
          <span className="text-[10px] uppercase tracking-widest text-muted">
            New project title
          </span>
          <input
            type="text"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            className="mt-1 w-full bg-black/40 border border-card-border rounded px-3 py-2 text-sm text-white focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60 focus:border-steel"
            disabled={submitting}
          />
        </label>

        <fieldset className="space-y-2">
          <legend className="text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)]">
            What to copy
          </legend>
          <Check
            label="Budget (line items, markup, contingency)"
            checked={copyBudget}
            onChange={setCopyBudget}
            disabled={submitting}
          />
          <Check
            label="Crew roster"
            checked={copyCrew}
            onChange={setCopyCrew}
            disabled={submitting}
          />
          <Check
            label="Equipment list"
            checked={copyEquipment}
            onChange={setCopyEquipment}
            disabled={submitting}
          />
          <Check
            label="Deliverables structure"
            checked={copyDeliverables}
            onChange={setCopyDeliverables}
            disabled={submitting}
          />
          <Check
            label="References (moodboard links, reels)"
            checked={copyReferences}
            onChange={setCopyReferences}
            disabled={submitting}
          />
          <Check
            label="Latest treatment (as new draft)"
            checked={copyTreatments}
            onChange={setCopyTreatments}
            disabled={submitting}
          />
        </fieldset>

        {error && (
          <p className="text-xs text-red-400 border-l-2 border-red-400 pl-3">
            {error}
          </p>
        )}

        <div className="flex items-center justify-end gap-3 pt-2">
          <button
            type="button"
            onClick={onClose}
            disabled={submitting}
            className="text-xs uppercase tracking-widest text-muted hover:text-white font-[family-name:var(--font-heading)] px-3 py-2 disabled:opacity-50"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={submit}
            disabled={submitting || !title.trim()}
            className="bg-steel text-black px-4 py-2 text-xs uppercase tracking-widest font-[family-name:var(--font-heading)] font-semibold hover:bg-steel/80 transition-colors disabled:opacity-50"
          >
            {submitting ? "Duplicating..." : "Duplicate"}
          </button>
        </div>
      </div>
    </div>
  );
}

function Check({
  label,
  checked,
  onChange,
  disabled,
}: {
  label: string;
  checked: boolean;
  onChange: (v: boolean) => void;
  disabled?: boolean;
}) {
  return (
    <label className="flex items-center gap-2 text-sm text-chrome cursor-pointer">
      <input
        type="checkbox"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        disabled={disabled}
        className="accent-steel"
      />
      {label}
    </label>
  );
}
