import type { CommandTab } from "@/lib/project-phase-tabs";

/**
 * The path from free-text deliverable notes into structured Deliverable rows.
 *
 * Two things on a project are named "deliverables" and they are not the same
 * thing. `Project.deliverableNotes` is free text a producer types while scoping
 * a job by hand; every consumer of it is display copy or LLM prompt context.
 * `Deliverable` rows are the structured records the traffic and post surfaces
 * read, and the only hand-entry surface that creates them is the Media tab.
 *
 * Brief promotion writes real Deliverable rows, so a promoted project arrives
 * with structure. A hand-built project does not: its notes stay notes forever.
 * Nothing parses notes into rows on purpose. Producers write shorthand ("3x
 * :15 cutdowns, BTS package") that a parser would guess wrong on, and a wrong
 * guess is worse than no row.
 *
 * So the notes box stays a notes box, and Overview carries one control out of
 * it into the structured form, with the notes traveling along as reference
 * text so the producer is not retyping from memory. Rows are still created
 * only by the producer pressing Add Deliverable.
 */

/** The workspace tab that owns structured Deliverable rows. */
export const DELIVERABLE_ENTRY_TAB: CommandTab = "media";

/** Label on the Overview control that opens structured deliverable entry. */
export const DELIVERABLE_ENTRY_ACTION_LABEL = "Add as tracked deliverables";

/** DOM id of the deliverables section the Overview control scrolls to. */
export const DELIVERABLE_ENTRY_ANCHOR_ID = "project-deliverables";

export interface OverviewDetailRowAction {
  label: string;
  onClick: () => void;
}

export interface OverviewDetailRow {
  label: string;
  value: string;
  action: OverviewDetailRowAction | null;
}

/**
 * Free-text notes split into the lines worth showing as reference next to the
 * structured form. Blank lines and stray indentation are dropped so the
 * reference reads as a list rather than a reflowed paragraph.
 */
export function deliverableNoteLines(notes: string | null | undefined): string[] {
  if (!notes) return [];
  return notes
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0);
}

/** Whether the Overview notes row has content worth acting on. */
export function hasDeliverableNotes(notes: string | null | undefined): boolean {
  return deliverableNoteLines(notes).length > 0;
}

/**
 * The Overview read-view detail rows. Empty values are dropped, and the
 * deliverables row carries the one control that leads into structured entry.
 * The control is absent when there are no notes: there is nothing to carry
 * across yet, and the Media tab is already reachable on its own.
 */
export function buildOverviewDetailRows(input: {
  deliverableNotes: string | null;
  description: string | null;
  notes: string | null;
  onTrackDeliverables: () => void;
}): OverviewDetailRow[] {
  const rows: OverviewDetailRow[] = [
    {
      label: "Deliverables",
      value: input.deliverableNotes ?? "",
      action: hasDeliverableNotes(input.deliverableNotes)
        ? {
            label: DELIVERABLE_ENTRY_ACTION_LABEL,
            onClick: input.onTrackDeliverables,
          }
        : null,
    },
    { label: "Description", value: input.description ?? "", action: null },
    { label: "Notes", value: input.notes ?? "", action: null },
  ];
  return rows.filter((row) => row.value.length > 0);
}
