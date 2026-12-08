"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { AdminFetchError, adminErrorMessage } from "@/lib/admin-fetch";
import { saveProjectScope, type ProjectScopeFields } from "@/lib/project-scope-fields";
import { useProjectClosed } from "@/components/admin/production/project-shell/ProjectClosedContext";

const fields = [
  { key: "description", label: "Project description", help: "What are you making, who is it for, and what should it achieve?", rows: 4 },
  { key: "deliverableNotes", label: "Deliverables", help: "List the films, cutdowns, lengths and formats you have agreed to deliver.", rows: 3 },
  { key: "notes", label: "Scope notes", help: "Record what is included, what the client supplies, and any open questions.", rows: 3 },
] as const;

function hasContent(value: ProjectScopeFields) {
  return fields.some(({ key }) => Boolean(value[key]?.trim()));
}

export default function ProjectScopeEditor({ projectId, initialFields, writable, hasScheduleDays }: {
  projectId: string;
  initialFields: ProjectScopeFields;
  writable: boolean;
  hasScheduleDays: boolean;
}) {
  const router = useRouter();
  const [saved, setSaved] = useState(initialFields);
  const [draft, setDraft] = useState(initialFields);
  const closed = useProjectClosed();
  const [editing, setEditing] = useState(writable && !hasContent(initialFields));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [needsSignIn, setNeedsSignIn] = useState(false);
  const [notice, setNotice] = useState("");
  const heading = useRef<HTMLHeadingElement>(null);
  const returnFocus = useRef(false);

  useEffect(() => {
    if (!editing && returnFocus.current) {
      heading.current?.focus({ preventScroll: true });
      heading.current?.scrollIntoView({ block: "start" });
      returnFocus.current = false;
    }
  }, [editing]);

  async function save(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    setNeedsSignIn(false);
    try {
      const updated = await saveProjectScope(projectId, draft);
      setSaved(updated);
      setDraft(updated);
      setNotice("Brief saved. You can return here to edit it anytime.");
      returnFocus.current = true;
      setEditing(false);
      router.refresh();
    } catch (cause) {
      const expired = cause instanceof AdminFetchError && cause.status === 401;
      setNeedsSignIn(expired);
      setError(expired ? "Your session has expired. Sign in in a new tab, then return here and save. Your writing is still here." : adminErrorMessage(cause, "The brief could not be saved. Your writing is still here; check your connection and try again."));
    } finally {
      setBusy(false);
    }
  }

  function cancel() {
    setDraft(saved);
    setError("");
    setNeedsSignIn(false);
    returnFocus.current = true;
    setEditing(false);
  }

  return (
    <section aria-labelledby="project-brief-heading" className="mt-6 max-w-3xl border border-card-border bg-card p-5 sm:p-7">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 ref={heading} tabIndex={-1} id="project-brief-heading" className="scroll-mt-60 text-lg font-medium text-steel focus:outline-none">Project brief</h2>
          <p className="mt-1 text-sm leading-relaxed text-muted">Keep the agreed work in one place. Add what you know now and fill in the rest later.</p>
        </div>
        {!editing && writable && <button type="button" onClick={() => { setNotice(""); setEditing(true); }} className="border border-card-border px-3 py-2 text-sm text-steel hover:border-steel">{hasContent(saved) ? "Edit brief" : "Add brief"}</button>}
      </div>
      <p role="status" className="mt-3 text-sm text-chrome">{notice}</p>
      {editing ? (
        <form onSubmit={save} className="mt-4">
          <fieldset disabled={busy} className="space-y-5">
            {fields.map(({ key, label, help, rows }, index) => (
              <div key={key}>
                <label htmlFor={`scope-${key}`} className="block text-sm font-medium text-steel">{label}</label>
                <p id={`scope-${key}-help`} className="mt-1 text-sm leading-relaxed text-muted">{help}</p>
                <textarea id={`scope-${key}`} aria-describedby={`scope-${key}-help`} autoFocus={index === 0} rows={rows} maxLength={5000} value={draft[key] ?? ""} onChange={(event) => setDraft((previous) => ({ ...previous, [key]: event.target.value }))} className="mt-2 block w-full resize-y border border-card-border bg-input p-3 text-sm leading-relaxed text-steel focus:border-steel focus:outline-none" />
              </div>
            ))}
            {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
            {needsSignIn && <a href="/sign-in" target="_blank" rel="noopener noreferrer" className="inline-block text-sm text-steel underline underline-offset-4">Sign in in a new tab</a>}
            <div className="flex flex-wrap items-center gap-3">
              <button type="submit" className="bg-steel px-4 py-2.5 text-sm font-medium text-black disabled:opacity-50">{busy ? "Saving brief…" : "Save brief"}</button>
              <button type="button" onClick={cancel} className="px-3 py-2 text-sm text-muted hover:text-steel">Cancel</button>
            </div>
          </fieldset>
        </form>
      ) : (
        <>
          {hasContent(saved) ? <dl className="mt-4 space-y-5">{fields.filter(({ key }) => saved[key]?.trim()).map(({ key, label }) => (
            <div key={key}><dt className="text-xs font-medium uppercase tracking-wide text-muted">{label}</dt><dd className="mt-1 whitespace-pre-wrap break-words text-sm leading-relaxed text-chrome">{saved[key]}</dd></div>
          ))}</dl> : <p className="mt-4 text-sm text-muted">No brief recorded yet.</p>}
          {!writable && <p className="mt-4 text-sm text-muted">{closed ? "This project is closed. Its saved brief stays readable; reopen it from Wrap to change it." : "This workspace is read-only. Your saved brief remains available."}</p>}
          <div className="mt-6 flex flex-wrap items-center gap-x-5 gap-y-3 border-t border-card-border pt-5">
            {/* Document navigation resets the shell's nested scroll container.
                The schedule lives in the ?tab= workspace, which a closed job cannot open. */}
            {closed ? null : <a href={hasScheduleDays || !writable ? `/app/production/projects/${projectId}?tab=schedule` : `/app/production/projects/${projectId}/schedule/new`} className="text-sm font-medium text-steel underline underline-offset-4">{hasScheduleDays || !writable ? "Open schedule" : "Plan the first shoot day"}</a>}
            <a href={`/app/production/projects/${projectId}/book`} className="text-sm text-muted underline underline-offset-4">Back to project home</a>
          </div>
        </>
      )}
    </section>
  );
}
