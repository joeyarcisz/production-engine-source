"use client";

/**
 * One door for adding anything to a project.
 *
 * The project workspace had no single Add. Every record type (crew, a shoot
 * day, a call sheet, a budget line, a change order, a deliverable, a task) was
 * reached by first hunting down the right one of about thirty pages, and the
 * Budget tab alone stacked roughly fifteen separate add controls. This is the
 * same "one Add button, one sheet, a row per real way in" cleanup the list
 * pages got (Contacts, Vendors, Clients), scaled to the whole project.
 *
 * On a tab that has its own add sheet, this button opens that sheet instead:
 * the tab renders a hidden `[data-project-add-door]` button, and clicking the
 * header Add clicks it. So a project page has exactly one visible Add.
 *
 * Each row NAVIGATES to the create door that already exists, exactly like the
 * command bar's "All Pages" dropdown does. So this adds no new write or access
 * surface: a row lands you on the same page the dropdown already routes to.
 */

import { useState } from "react";
import { useRouter } from "next/navigation";
import { requestProjectNavigation } from "@/lib/treatment-navigation";
import DialogShell from "@/components/admin/DialogShell";
import { SourceRow, sheetActionClasses } from "@/components/admin/AddSheetParts";

/** A tab route rides the project root as `?tab=`; a sub route is a real page. */
type AddRoute =
  | { kind: "tab"; tab: string }
  | { kind: "sub"; path: string };

interface AddSource {
  name: string;
  detail: string;
  route: AddRoute;
}

/**
 * The things a producer adds to a project, in production order. Every route
 * here is a page that exists today; a "tab" route drops you on the tab where
 * that record's own add control lives, a "sub" route on its dedicated form.
 */
const ADD_SOURCES: AddSource[] = [
  { name: "Crew member", detail: "Add someone to the crew and set their day rate.", route: { kind: "tab", tab: "crew" } },
  { name: "Cast or talent", detail: "Add on-camera talent and their booking.", route: { kind: "tab", tab: "cast" } },
  { name: "Shoot day", detail: "Block a shoot day on the schedule.", route: { kind: "sub", path: "schedule/new" } },
  { name: "Call sheet", detail: "Start a call sheet for a shoot day.", route: { kind: "sub", path: "callsheets/new" } },
  { name: "Location", detail: "Link a location, or add a new one to this project.", route: { kind: "sub", path: "locations" } },
  { name: "Shot list", detail: "Start a shot list for the creative.", route: { kind: "sub", path: "shotlists/new" } },
  { name: "Budget line", detail: "Add a line to the budget.", route: { kind: "tab", tab: "budget" } },
  { name: "Change order", detail: "Log a change to the approved budget.", route: { kind: "sub", path: "change-orders/new" } },
  { name: "Deliverable", detail: "Add a deliverable to track through post.", route: { kind: "tab", tab: "media" } },
  { name: "Daily report", detail: "File a daily production report from set.", route: { kind: "sub", path: "shoot/dprs/new" } },
  { name: "Task", detail: "Add a task to the project's task board.", route: { kind: "sub", path: "tasks" } },
];

function hrefFor(projectId: string, route: AddRoute): string {
  const root = `/app/production/projects/${projectId}`;
  return route.kind === "tab" ? `${root}?tab=${route.tab}` : `${root}/${route.path}`;
}

/**
 * Click the tab's hidden add door once the new tab has rendered one. The old
 * tab's door can linger for a frame after navigation, so wait for a different
 * element; give up after a few seconds rather than open a sheet late.
 */
function openTabDoorWhenReady(previousDoor: Element | null) {
  const started = performance.now();
  const check = () => {
    const door = document.querySelector<HTMLButtonElement>("[data-project-add-door]");
    if (door && door !== previousDoor) {
      door.click();
      return;
    }
    if (performance.now() - started < 5000) requestAnimationFrame(check);
  };
  requestAnimationFrame(check);
}

export default function ProjectAddButton({ projectId }: { projectId: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);

  function go(route: AddRoute) {
    requestProjectNavigation(hrefFor(projectId, route), (destination) => {
      // A tab route lands on a tab whose only Add is this header button, so
      // open that tab's own sheet once it mounts instead of making the
      // producer press Add a second time.
      const previousDoor = document.querySelector("[data-project-add-door]");
      router.push(destination);
      setOpen(false);
      if (route.kind === "tab") openTabDoorWhenReady(previousDoor);
    });
  }

  return (
    <>
      <button
        type="button"
        onClick={() => {
          const tabDoor = document.querySelector<HTMLButtonElement>("[data-project-add-door]");
          if (tabDoor) tabDoor.click();
          else setOpen(true);
        }}
        className="inline-flex items-center gap-1.5 border border-card-border px-2.5 py-2 font-[family-name:var(--font-heading)] text-[10px] uppercase tracking-[0.2em] text-chrome transition-colors hover:border-chrome hover:text-steel sm:px-3 sm:py-2.5"
      >
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.5} className="h-3 w-3" strokeLinecap="round" strokeLinejoin="round">
          <path d="M12 5v14M5 12h14" />
        </svg>
        Add
      </button>

      <DialogShell
        open={open}
        onClose={() => setOpen(false)}
        title="Add to this project"
        description="Pick what you are adding. Each one drops you on the right form."
      >
        <ul className="divide-y divide-card-border">
          {ADD_SOURCES.map((source) => (
            <SourceRow
              key={source.name}
              name={source.name}
              detail={source.detail}
              action={
                <button
                  type="button"
                  onClick={() => go(source.route)}
                  className={sheetActionClasses}
                >
                  Open
                </button>
              }
            />
          ))}
        </ul>
      </DialogShell>
    </>
  );
}
