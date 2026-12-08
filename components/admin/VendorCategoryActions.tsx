"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useConfirmDialog } from "@/components/admin/ConfirmDialog";
import { vendorCategorySlug } from "@/lib/vendor-category-slug";

/**
 * Renaming and removing a vendor category.
 *
 * NewCategoryForm created one and nothing could change or remove it, while
 * PATCH and DELETE /api/vendor-categories/[id] sat there fully written with no
 * caller. A category typed wrong was permanent, and it is not a quiet row in a
 * settings table: it is an option in the category select on every new vendor,
 * a filter on the vendor directory, and the grouping preferred-rate history is
 * read through. The workaround was to add the correct one beside it and leave
 * the typo in the list forever.
 *
 * The slug follows the name, the same rule the create form uses, so a renamed
 * category does not keep filtering under the old spelling. Delete is offered
 * only for an empty category; the route refuses the rest with a 409 and its
 * message is what shows.
 */
export default function VendorCategoryActions({
  categoryId,
  name,
  description,
  vendorCount,
}: {
  categoryId: string;
  name: string;
  description: string | null;
  /** Vendors filed under this category. Nonzero blocks removal. */
  vendorCount: number;
}) {
  const router = useRouter();
  const { confirm, ConfirmDialogEl } = useConfirmDialog();
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState<"save" | "remove" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [nextName, setNextName] = useState(name);
  const [nextDescription, setNextDescription] = useState(description ?? "");

  const nextSlug = vendorCategorySlug(nextName);

  function cancel() {
    setNextName(name);
    setNextDescription(description ?? "");
    setError(null);
    setEditing(false);
  }

  async function save(event: React.FormEvent) {
    event.preventDefault();
    if (!nextSlug) {
      setError("A category name needs at least one letter or number.");
      return;
    }
    setBusy("save");
    setError(null);
    try {
      const response = await fetch(`/api/vendor-categories/${categoryId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          name: nextName,
          slug: nextSlug,
          description: nextDescription.trim() ? nextDescription : null,
        }),
      });
      if (!response.ok) {
        const failure = (await response.json().catch(() => ({}))) as {
          error?: string;
        };
        throw new Error(failure.error ?? "Could not update this category");
      }
      setEditing(false);
      router.refresh();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Could not update this category",
      );
    } finally {
      setBusy(null);
    }
  }

  async function remove() {
    const ok = await confirm({
      message: `Delete the ${name} category? It stops appearing as a filter and as a choice when a vendor is added.`,
    });
    if (!ok) return;

    setBusy("remove");
    setError(null);
    try {
      const response = await fetch(`/api/vendor-categories/${categoryId}`, {
        method: "DELETE",
        credentials: "include",
      });
      if (!response.ok) {
        const failure = (await response.json().catch(() => ({}))) as {
          error?: string;
        };
        throw new Error(failure.error ?? "Could not delete this category");
      }
      router.refresh();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Could not delete this category",
      );
    } finally {
      setBusy(null);
    }
  }

  const linkClass =
    "font-[family-name:var(--font-heading)] text-[10px] uppercase tracking-widest text-muted transition-colors hover:text-steel disabled:opacity-50";

  if (!editing) {
    return (
      <div className="flex flex-col items-end gap-1">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => setEditing(true)}
            className={linkClass}
          >
            Rename
          </button>
          {vendorCount === 0 && (
            <button
              type="button"
              disabled={busy !== null}
              onClick={remove}
              className={`${linkClass} hover:text-red-300`}
            >
              {busy === "remove" ? "Deleting" : "Delete"}
            </button>
          )}
        </div>
        {error && (
          <p role="alert" className="text-xs text-red-300">
            {error}
          </p>
        )}
        {ConfirmDialogEl}
      </div>
    );
  }

  const fieldClass =
    "w-full rounded border border-card-border bg-transparent px-2 py-1 text-sm text-steel";

  return (
    <form onSubmit={save} className="flex flex-col gap-2">
      <input
        type="text"
        value={nextName}
        onChange={(event) => setNextName(event.target.value)}
        required
        aria-label="Category name"
        className={fieldClass}
      />
      <input
        type="text"
        value={nextDescription}
        onChange={(event) => setNextDescription(event.target.value)}
        aria-label="Category description"
        placeholder="Description (optional)"
        className={fieldClass}
      />
      <p className="text-[10px] text-muted">
        Filters as {nextSlug || "(name needs a letter or number)"}
      </p>
      <div className="flex items-center gap-3">
        <button type="submit" disabled={busy !== null} className={linkClass}>
          {busy === "save" ? "Saving" : "Save"}
        </button>
        <button
          type="button"
          onClick={cancel}
          disabled={busy !== null}
          className={linkClass}
        >
          Cancel
        </button>
      </div>
      {error && (
        <p role="alert" className="text-xs text-red-300">
          {error}
        </p>
      )}
    </form>
  );
}
