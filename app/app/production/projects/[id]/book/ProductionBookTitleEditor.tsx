"use client";

/* eslint-disable react-hooks/set-state-in-effect --
   GLM Admin clone (module 3): the donor's init-from-props effects are kept
   VERBATIM; PE's stricter compiler rule flags the pattern. */

import { useEffect, useRef, useState } from "react";
import { ApiMessageError, displayErrorMessage } from "@/lib/safe-error";
import { useRouter } from "next/navigation";
import { useProjectClosed } from "@/components/admin/production/project-shell/ProjectClosedContext";

export default function ProductionBookTitleEditor({
  projectId,
  initialTitle,
}: {
  projectId: string;
  initialTitle: string;
}) {
  const router = useRouter();
  const closed = useProjectClosed();
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [title, setTitle] = useState(initialTitle);
  const [draft, setDraft] = useState(initialTitle);
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setTitle(initialTitle);
    setDraft(initialTitle);
  }, [initialTitle]);

  useEffect(() => {
    if (!editing) return;
    inputRef.current?.focus();
    inputRef.current?.select();
  }, [editing]);

  function startEditing() {
    setDraft(title);
    setError(null);
    setEditing(true);
  }

  function cancelEditing() {
    setDraft(title);
    setError(null);
    setEditing(false);
  }

  async function saveTitle() {
    const next = draft.trim();
    if (!next) {
      setError("Title is required.");
      return;
    }
    if (next === title) {
      setEditing(false);
      return;
    }

    setSaving(true);
    setError(null);
    try {
      const res = await fetch(`/api/production/projects/${projectId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ title: next }),
      });
      const body = (await res.json().catch(() => null)) as { title?: string; error?: string } | null;
      if (!res.ok) {
        throw new ApiMessageError(body?.error || "The title could not be saved. Try again.");
      }

      setTitle(body?.title ?? next);
      setDraft(body?.title ?? next);
      setEditing(false);
      router.refresh();
    } catch (err) {
      setError(displayErrorMessage(err, "The title could not be saved. Try again."));
    } finally {
      setSaving(false);
    }
  }

  if (editing) {
    return (
      <form
        className="mt-4 space-y-2"
        onSubmit={(event) => {
          event.preventDefault();
          saveTitle();
        }}
      >
        <label htmlFor="production-book-title" className="sr-only">
          Project title
        </label>
        <input
          ref={inputRef}
          id="production-book-title"
          type="text"
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Escape") cancelEditing();
          }}
          disabled={saving}
          className="w-full bg-black/60 border border-card-border px-3 py-2 font-[family-name:var(--font-heading)] text-3xl font-bold leading-tight tracking-[0.04em] text-steel outline-none transition-colors focus:border-[#6DC3D6] focus:ring-1 focus:ring-[#6DC3D6]/50 disabled:opacity-60 sm:text-5xl md:text-[54px]"
        />
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="submit"
            disabled={saving}
            className="border border-steel px-3 py-1.5 font-[family-name:var(--font-heading)] text-[10px] uppercase tracking-widest text-steel transition-colors hover:border-white hover:text-white disabled:opacity-50"
          >
            {saving ? "Saving..." : "Save title"}
          </button>
          <button
            type="button"
            onClick={cancelEditing}
            disabled={saving}
            className="border border-card-border px-3 py-1.5 font-[family-name:var(--font-heading)] text-[10px] uppercase tracking-widest text-muted transition-colors hover:border-chrome hover:text-white disabled:opacity-50"
          >
            Cancel
          </button>
          {error ? (
            <span className="text-[11px] text-red-300">{error}</span>
          ) : null}
        </div>
      </form>
    );
  }

  return (
    <div className="mt-4 flex flex-col items-start gap-3 sm:flex-row">
      <h1 className="min-w-0 sm:flex-1 font-[family-name:var(--font-heading)] text-3xl font-bold uppercase leading-tight tracking-[0.04em] text-steel [overflow-wrap:anywhere] sm:text-4xl md:text-5xl">
        {title || "Untitled Project"}
      </h1>
      {closed ? null : (
        <button
          type="button"
          onClick={startEditing}
          className="shrink-0 border border-card-border px-3 py-2 font-[family-name:var(--font-heading)] text-[10px] uppercase tracking-widest text-muted transition-colors hover:border-[#6DC3D6] hover:text-[#6DC3D6]"
        >
          Edit title
        </button>
      )}
    </div>
  );
}
