"use client";

import { useCallback, useState } from "react";
import { useRouter } from "next/navigation";

import ConfirmDialog from "@/components/admin/ConfirmDialog";
import type {
  ExampleRemovalBlocker,
  ExampleRemovalPreview,
} from "@/lib/example-project-removal";

/**
 * Delete the guided example, and tell the truth about it first.
 *
 * Signup seeds a fictional project into every workspace. It teaches the
 * product, and then it is in the way: five invented people in Contacts, a
 * fictional client on the projects list, a paid invoice that is not money
 * anyone owes. A producer who has learned what they need should be able to
 * clear it and have a workspace that only holds their own work.
 *
 * The screen is built around two facts that have to be visible BEFORE the
 * button, not after it:
 *
 *   1. WHAT GOES. Real counts, read from the database on every page load, not
 *      a number written into the copy that drifts the next time the seeder
 *      changes.
 *   2. WHAT STAYS. If a producer booked an example crew member on a real job,
 *      that booking is theirs. Removal refuses while any such tie exists and
 *      names it, rather than cascading through their work.
 *
 * Typing the project name is required, matching the permanent-project-delete
 * flow. This cannot be undone from inside the product.
 */
export default function GuidedExampleRemoval({
  preview: initialPreview,
  writable,
}: {
  preview: ExampleRemovalPreview;
  writable: boolean;
}) {
  const router = useRouter();
  const [preview, setPreview] = useState(initialPreview);
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [blockers, setBlockers] = useState<ExampleRemovalBlocker[] | null>(null);
  const [removedCount, setRemovedCount] = useState<number | null>(null);

  const remove = useCallback(async () => {
    setConfirming(false);
    setBusy(true);
    setError(null);
    setBlockers(null);
    try {
      const response = await fetch("/api/system/example-project", {
        method: "DELETE",
      });
      const body = await response.json().catch(() => null);
      if (!response.ok) {
        setError(
          body?.error ??
            "The guided example could not be removed. Nothing was deleted.",
        );
        if (Array.isArray(body?.blockers)) setBlockers(body.blockers);
        return;
      }
      setRemovedCount(body?.deletedRecords ?? 0);
      if (body?.preview) setPreview(body.preview);
      router.refresh();
    } catch {
      setError(
        "The removal request did not reach the server. Nothing was deleted.",
      );
    } finally {
      setBusy(false);
    }
  }, [router]);

  const heading = (
    <div>
      <h2 className="font-[family-name:var(--font-heading)] text-sm uppercase tracking-widest text-white">
        Guided example
      </h2>
      <p className="mt-2 max-w-2xl text-sm leading-relaxed text-chrome">
        Production Engine seeded a fictional project into this workspace so you
        had something worked through to read. Every record it created is marked
        Example wherever it is listed. Remove it once you are done with it.
      </p>
    </div>
  );

  if (!preview.present) {
    return (
      <section
        id="guided-example"
        className="mt-10 border-t border-card-border pt-6"
      >
        {heading}
        <p className="mt-4 text-sm text-steel">
          {removedCount === null
            ? "This workspace holds no guided example. Every record here is your own."
            : `Removed. ${removedCount} seeded record${removedCount === 1 ? "" : "s"} deleted. Every record in this workspace is now your own.`}
        </p>
      </section>
    );
  }

  const label = preview.projectName ?? "the guided example";

  return (
    <section
      id="guided-example"
      className="mt-10 border-t border-card-border pt-6"
    >
      {/* The heading rides the summary, so closed the section still says what
          the guided example is and that it can go. What folds is the record
          count and a button that deletes data, which is not something that
          should sit open at the foot of a settings page. */}
      <details className="paper-disclosure">
      <summary>{heading}</summary>
      <div className="pb-5">

      <dl className="mt-5 grid gap-x-8 gap-y-2 sm:grid-cols-2">
        {preview.groups.map((group) => (
          <div
            key={group.label}
            className="flex items-baseline justify-between gap-4 border-b border-card-border/40 py-1.5"
          >
            <dt className="text-sm text-chrome">{group.label}</dt>
            <dd className="font-[family-name:var(--font-heading)] text-sm tabular-nums text-steel">
              {group.count}
            </dd>
          </div>
        ))}
      </dl>

      <p className="mt-4 text-sm text-steel">
        Removing it deletes {preview.totalRecords} record
        {preview.totalRecords === 1 ? "" : "s"} across {preview.tableCount}{" "}
        table{preview.tableCount === 1 ? "" : "s"}, including the example
        project, its client, its people, its budget, and its invoice. It cannot
        be undone from inside the product. Nothing you created is touched.
      </p>

      {preview.blockers.length > 0 || blockers ? (
        <div className="mt-5 border border-amber-500/40 bg-amber-500/[0.06] p-4">
          <p className="font-[family-name:var(--font-heading)] text-xs uppercase tracking-widest text-amber-300">
            Your own work is attached to it
          </p>
          <p className="mt-2 text-sm leading-relaxed text-chrome">
            Removal is held until these are detached. Deleting through them
            would take records you created with it.
          </p>
          <ul className="mt-3 space-y-2">
            {(blockers ?? preview.blockers).map((blocker) => (
              <li key={blocker.label} className="text-sm text-steel">
                <span className="font-[family-name:var(--font-heading)] text-xs uppercase tracking-widest text-amber-300">
                  {blocker.count}
                </span>{" "}
                {blocker.label}.{" "}
                <span className="text-muted">{blocker.detail}</span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {error ? (
        <p className="mt-4 text-sm text-red-300" role="alert">
          {error}
        </p>
      ) : null}

      {!writable ? (
        <p className="mt-4 text-sm text-muted">
          This workspace is read-only because of its billing status, so nothing
          can be deleted right now.
        </p>
      ) : null}

      <button
        type="button"
        disabled={busy || !preview.removable || !writable}
        onClick={() => setConfirming(true)}
        className="mt-5 border border-card-border px-4 py-2 font-[family-name:var(--font-heading)] text-xs uppercase tracking-widest text-steel transition-colors hover:border-red-400/60 hover:text-red-300 disabled:cursor-not-allowed disabled:opacity-40"
      >
        {busy ? "Removing" : "Remove the guided example"}
      </button>

      <ConfirmDialog
        open={confirming}
        destructive
        title="Remove the guided example"
        message={`This deletes ${preview.totalRecords} seeded records: the example project, its client and contact, its crew and cast, its call sheet, budget, invoice, and wrap paperwork. Records you created are not touched. This cannot be undone. Type the project name to confirm.`}
        requireTextMatch={label}
        confirmLabel="Delete it"
        onConfirm={remove}
        onCancel={() => setConfirming(false)}
      />
      </div>
      </details>
    </section>
  );
}
