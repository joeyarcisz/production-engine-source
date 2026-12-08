"use client";

import { useState } from "react";
import Link from "next/link";
import DialogShell from "@/components/admin/DialogShell";
import DuplicateProjectDialog from "@/components/admin/production/DuplicateProjectDialog";
import {
  SourceRow,
  sheetActionClasses,
  sheetPrimaryClasses,
} from "@/components/admin/AddSheetParts";

/**
 * The one door for starting a project.
 *
 * The list offered a blank form and nothing else, while two other routes that
 * really create a project were invisible from here: an estimate becomes a
 * project when the client approves it (or when it is converted by hand), and
 * a past project can be duplicated. DuplicateProjectDialog was mounted on the
 * project page with nothing that opened it, so this row is its first trigger.
 */
export default function AddProjectButton({
  projects,
}: {
  /** Live (not deleted) projects a copy can start from. */
  projects: { id: string; title: string }[];
}) {
  const [open, setOpen] = useState(false);
  const [sourceId, setSourceId] = useState("");
  const [copying, setCopying] = useState<{ id: string; title: string } | null>(null);

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className={sheetPrimaryClasses}
      >
        Add project
      </button>

      <DialogShell
        open={open}
        onClose={() => setOpen(false)}
        title="Add project"
        description="A project is the job everything else hangs off: budget, schedule, call sheets, crew and invoices. Pick how this one starts."
        maxWidthClass="max-w-2xl"
      >
        <ul className="-my-1 divide-y divide-card-border">
          <SourceRow
            name="Start a new project"
            detail="A working title, the client and the dates. The rest fills in around it."
            action={
              <Link href="/app/production/projects/new" className={sheetPrimaryClasses}>
                New project
              </Link>
            }
          />
          <SourceRow
            name="From an estimate"
            detail="When a client approves an estimate, its project is created for you with the budget attached. You can also convert one yourself from the estimate."
            action={
              <Link href="/app/estimates" className={sheetActionClasses}>
                Open Estimates
              </Link>
            }
          />
          {projects.length > 0 ? (
            <SourceRow
              name="Copy a past project"
              detail="Start from a job like this one. You choose what comes across: budget, crew, equipment, deliverables."
              action={
                <span className="flex flex-wrap items-center gap-2">
                  <select
                    aria-label="Project to copy"
                    value={sourceId}
                    onChange={(event) => setSourceId(event.target.value)}
                    className="w-44 min-w-0 border border-card-border bg-black/60 px-2 py-2 text-xs text-white"
                  >
                    <option value="">Choose a project</option>
                    {projects.map((project) => (
                      <option key={project.id} value={project.id}>
                        {project.title}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    disabled={!sourceId}
                    onClick={() => {
                      const source = projects.find((p) => p.id === sourceId);
                      if (!source) return;
                      setOpen(false);
                      setCopying(source);
                    }}
                    className={sheetActionClasses}
                  >
                    Copy
                  </button>
                </span>
              }
            />
          ) : null}
        </ul>
      </DialogShell>

      {copying ? (
        <DuplicateProjectDialog
          // Keyed so the dialog's "Copy of ..." title re-seeds per source.
          key={copying.id}
          projectId={copying.id}
          projectTitle={copying.title}
          open
          onClose={() => setCopying(null)}
        />
      ) : null}
    </>
  );
}
