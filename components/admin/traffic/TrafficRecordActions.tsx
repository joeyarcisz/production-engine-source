"use client";

/**
 * Edit and delete for one Traffic record.
 *
 * The six Traffic detail pages all need the same two controls over different
 * columns, so the shape of the record is passed in as a field list rather than
 * duplicated six times.
 *
 * The delete confirmation is not generic boilerplate. `deleteConsequence` is
 * the sentence the SERVER computed from the same rule it is about to enforce
 * (lib/traffic-guards.ts), so the dialog states what will actually happen
 * rather than asking "are you sure". Where a delete is refused outright,
 * `deleteBlockedReason` is set instead and there is no button to press: the
 * blocker and its next step are on the page, which is a better answer than a
 * control that fails when clicked.
 */

import { useState } from "react";
import { useRouter } from "next/navigation";
import ConfirmDialog from "@/components/admin/ConfirmDialog";

export type TrafficFieldType = "text" | "textarea" | "url" | "date" | "toggle";

export interface TrafficField {
  name: string;
  label: string;
  type: TrafficFieldType;
  value: string;
  /** Toggle fields carry their state here; `value` stays empty. */
  checked?: boolean;
  required?: boolean;
  placeholder?: string;
  help?: string;
  /** Rendered read-only with the reason, e.g. a destination frozen by a receipt. */
  lockedReason?: string;
}

interface Props {
  /** Full API path for this record, e.g. /api/traffic/packages/abc123 */
  endpoint: string;
  /** Where to land after a successful delete. */
  backHref: string;
  resourceLabel: string;
  fields: TrafficField[];
  /** DeliveryReceipt has no updatedAt column and passes false. */
  editable: boolean;
  /** What the delete will actually do, from the server's own rule. */
  deleteConsequence: string;
  /** Set when the delete is refused; renders the reason instead of a button. */
  deleteBlockedReason?: string | null;
}

function initialState(fields: TrafficField[]) {
  const out: Record<string, string> = {};
  for (const field of fields) {
    out[field.name] = field.type === "toggle" ? "" : field.value;
  }
  return out;
}

function initialToggles(fields: TrafficField[]) {
  const out: Record<string, boolean> = {};
  for (const field of fields) {
    if (field.type === "toggle") out[field.name] = field.checked === true;
  }
  return out;
}

export default function TrafficRecordActions({
  endpoint,
  backHref,
  resourceLabel,
  fields,
  editable,
  deleteConsequence,
  deleteBlockedReason,
}: Props) {
  const router = useRouter();
  const [values, setValues] = useState(() => initialState(fields));
  const [toggles, setToggles] = useState(() => initialToggles(fields));
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<string | null>(null);

  const editableFields = fields.filter((field) => !field.lockedReason);

  async function save(event: React.FormEvent) {
    event.preventDefault();
    setSaving(true);
    setError(null);
    setSaved(null);

    const payload: Record<string, string | boolean | null> = {};
    for (const field of editableFields) {
      if (field.type === "toggle") {
        payload[field.name] = toggles[field.name];
        continue;
      }
      const next = values[field.name].trim();
      if (next === field.value) continue;
      // An emptied optional field means null, not the empty string: the column
      // is nullable and "" would read as a value somebody typed.
      payload[field.name] = next === "" ? (field.required ? "" : null) : next;
    }

    if (Object.keys(payload).length === 0) {
      setSaving(false);
      setSaved("Nothing changed.");
      return;
    }

    const res = await fetch(endpoint, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    const body: { error?: string; note?: string } = await res
      .json()
      .catch(() => ({}));

    if (!res.ok) {
      setError(body.error ?? `Could not save this ${resourceLabel}`);
      setSaving(false);
      return;
    }

    setSaving(false);
    // The server says when an edit had a consequence the producer did not ask
    // for, such as an approval withdrawn by rewriting approved text.
    setSaved(body.note ?? "Saved.");
    router.refresh();
  }

  async function remove() {
    setConfirming(false);
    setDeleting(true);
    setError(null);

    const res = await fetch(endpoint, { method: "DELETE" });
    if (!res.ok) {
      const body: { error?: string } = await res.json().catch(() => ({}));
      setError(body.error ?? `Could not delete this ${resourceLabel}`);
      setDeleting(false);
      return;
    }

    router.push(backHref);
    router.refresh();
  }

  return (
    <div className="flex flex-col gap-6">
      {editable && (
        <form onSubmit={save} className="flex flex-col gap-4 max-w-2xl">
          {fields.map((field) => {
            const id = `traffic-field-${field.name}`;
            if (field.lockedReason) {
              return (
                <div key={field.name}>
                  <span className="text-[10px] uppercase tracking-widest text-muted">
                    {field.label}
                  </span>
                  <p className="mt-1 text-steel">{field.value || "Not set"}</p>
                  <p className="mt-1 text-xs text-amber-300">
                    {field.lockedReason}
                  </p>
                </div>
              );
            }
            if (field.type === "toggle") {
              return (
                <div key={field.name} className="flex items-start gap-2">
                  <input
                    id={id}
                    type="checkbox"
                    checked={toggles[field.name]}
                    onChange={(event) =>
                      setToggles((current) => ({
                        ...current,
                        [field.name]: event.target.checked,
                      }))
                    }
                    className="mt-1 accent-steel"
                  />
                  <label htmlFor={id} className="text-sm text-steel">
                    {field.label}
                    {field.help && (
                      <span className="block text-xs text-muted">
                        {field.help}
                      </span>
                    )}
                  </label>
                </div>
              );
            }
            return (
              <label key={field.name} htmlFor={id} className="block">
                <span className="text-[10px] uppercase tracking-widest text-muted">
                  {field.label}
                </span>
                {field.type === "textarea" ? (
                  <textarea
                    id={id}
                    value={values[field.name]}
                    onChange={(event) =>
                      setValues((current) => ({
                        ...current,
                        [field.name]: event.target.value,
                      }))
                    }
                    required={field.required}
                    rows={6}
                    placeholder={field.placeholder}
                    className="mt-1 w-full bg-transparent border border-card-border rounded px-3 py-2 text-steel text-sm"
                  />
                ) : (
                  <input
                    id={id}
                    type={
                      field.type === "date"
                        ? "date"
                        : field.type === "url"
                          ? "url"
                          : "text"
                    }
                    value={values[field.name]}
                    onChange={(event) =>
                      setValues((current) => ({
                        ...current,
                        [field.name]: event.target.value,
                      }))
                    }
                    required={field.required}
                    placeholder={field.placeholder}
                    className="mt-1 w-full bg-transparent border border-card-border rounded px-3 py-2 text-steel"
                  />
                )}
                {field.help && (
                  <span className="mt-1 block text-xs text-muted">
                    {field.help}
                  </span>
                )}
              </label>
            );
          })}

          <button
            type="submit"
            disabled={saving}
            className="self-start px-4 py-2 bg-steel text-black rounded font-[family-name:var(--font-heading)] text-sm uppercase tracking-widest disabled:opacity-50"
          >
            {saving ? "Saving..." : "Save changes"}
          </button>
          {saved && <p className="text-xs text-steel">{saved}</p>}
        </form>
      )}

      {!editable && (
        <p className="text-xs text-muted max-w-2xl">
          This record cannot be edited. It logs a confirmation somebody else
          gave us, so correcting it means retracting it and logging the delivery
          again.
        </p>
      )}

      <div className="border-t border-card-border pt-4">
        <h2 className="font-[family-name:var(--font-heading)] text-xs uppercase tracking-widest text-steel mb-2">
          Delete
        </h2>
        {deleteBlockedReason ? (
          <p
            className="text-xs text-amber-300 max-w-2xl"
            data-testid="traffic-delete-blocked"
          >
            {deleteBlockedReason}
          </p>
        ) : (
          <>
            <p className="text-xs text-muted max-w-2xl mb-3">
              {deleteConsequence}
            </p>
            <button
              type="button"
              onClick={() => setConfirming(true)}
              disabled={deleting}
              className="px-3 py-1.5 border border-red-800/50 bg-red-900/40 text-red-300 rounded text-[10px] uppercase tracking-widest font-[family-name:var(--font-heading)] disabled:opacity-50"
            >
              {deleting ? "Deleting..." : `Delete this ${resourceLabel}`}
            </button>
          </>
        )}
      </div>

      {error && <p className="text-xs text-red-400 max-w-2xl">{error}</p>}

      <ConfirmDialog
        open={confirming}
        title={`Delete this ${resourceLabel}`}
        message={deleteConsequence}
        confirmLabel="Delete"
        destructive
        onConfirm={remove}
        onCancel={() => setConfirming(false)}
      />
    </div>
  );
}
