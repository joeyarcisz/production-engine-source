"use client";

import { useState, type FormEvent } from "react";
import { ApiMessageError, readApiError, displayErrorMessage } from "@/lib/safe-error";
import { useRouter } from "next/navigation";
import Link from "next/link";

export default function NewShotListForm({ projectId }: { projectId: string }) {
  const router = useRouter();

  const [title, setTitle] = useState("");
  const [sceneNumber, setSceneNumber] = useState("");
  const [description, setDescription] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");

  const inputClasses =
    "w-full bg-black/60 border border-card-border text-white text-sm px-4 py-3 focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60 focus:border-steel transition-colors placeholder:text-muted";
  const labelClasses =
    "block text-xs uppercase tracking-widest text-muted mb-2 font-[family-name:var(--font-heading)]";

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (submitting) return;
    if (!title.trim()) {
      setError("Give this shot list a title so you can find it in the project.");
      return;
    }
    setError("");
    setSubmitting(true);

    const data = {
      projectId,
      title: title.trim(),
      sceneNumber: sceneNumber.trim() || null,
      description: description.trim() || null,
    };

    try {
      const res = await fetch("/api/production/shotlists", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data),
      });

      if (!res.ok) {
        throw new ApiMessageError(await readApiError(res, "The shot list could not be created. Try again."));
      }

      const created = await res.json();
      router.push(`/app/production/projects/${projectId}/shotlists/${created.id}`);
      router.refresh();
    } catch (err) {
      setError(displayErrorMessage(err, "The shot list could not be created. Try again."));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="dashboard-card">
      <div className="dashboard-card-header">
        <h2 className="text-xs uppercase tracking-widest text-white font-[family-name:var(--font-heading)]">
          New Shot List
        </h2>
      </div>

      <div className="dashboard-card-body">
        <p id="shot-list-guide" className="max-w-2xl text-sm text-muted leading-relaxed mb-5">
          Group the coverage for a scene, interview, or shoot day. Only the title is required.
          After creating this list, add shots one at a time or import an existing list.
        </p>
        <form onSubmit={handleSubmit} className="space-y-5 max-w-2xl">
          {/* Title (project is fixed by the route) */}
          <div>
            <label htmlFor="title" className={labelClasses}>
              Title <span className="text-steel">*</span>
            </label>
            <input
              id="title"
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className={inputClasses}
              placeholder="e.g. Scene 1 - Opening"
              aria-describedby="shot-list-guide"
              required
            />
          </div>

          {/* Scene Number */}
          <div className="max-w-xs">
            <label htmlFor="sceneNumber" className={labelClasses}>
              Scene Number (optional)
            </label>
            <input
              id="sceneNumber"
              type="text"
              value={sceneNumber}
              onChange={(e) => setSceneNumber(e.target.value)}
              className={inputClasses}
              placeholder="e.g. 1, 2A"
            />
          </div>

          {/* Description */}
          <div>
            <label htmlFor="description" className={labelClasses}>
              Description (optional)
            </label>
            <textarea
              id="description"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              rows={3}
              className={inputClasses}
              placeholder="Brief description of this shot list..."
            />
          </div>

          {error && (
            <p role="alert" className="text-red-400 text-sm leading-relaxed">
              {error}
              {" Your entries are still here. Correct them or try creating the list again."}
            </p>
          )}

          {/* Actions */}
          <div className="flex flex-wrap items-center gap-3 pt-2">
            <button
              type="submit"
              disabled={submitting}
              className="bg-steel text-black px-6 py-3 text-xs uppercase tracking-widest font-semibold hover:bg-steel/80 transition-colors disabled:opacity-50 font-[family-name:var(--font-heading)]"
            >
              {submitting ? "Creating..." : "Create Shot List"}
            </button>

            <Link
              href={`/app/production/projects/${projectId}?tab=shotlists`}
              className="text-muted hover:text-white text-xs uppercase tracking-widest font-[family-name:var(--font-heading)] transition-colors px-4 py-3"
            >
              Cancel
            </Link>
          </div>
        </form>
      </div>
    </div>
  );
}
