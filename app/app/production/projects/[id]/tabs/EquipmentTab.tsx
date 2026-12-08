"use client";
/* eslint-disable react-hooks/set-state-in-effect */

import {
  useState,
  useEffect,
  useCallback,
  useRef,
  type SetStateAction,
} from "react";
import { toast } from "sonner";
import { useConfirmDialog } from "@/components/admin/ConfirmDialog";
import { LoadFailureNotice } from "@/components/app/LoadFailureNotice";
import { EmptyState } from "@/components/app/EmptyState";
import {
  ApiMessageError,
  displayErrorMessage,
  readApiError,
} from "@/lib/safe-error";
import { loadFailureMessage } from "@/lib/failure-honesty";
import EquipmentSelector, { type EquipmentItem } from "@/components/admin/production/EquipmentSelector";
import EquipmentDistributionModal from "@/components/admin/production/EquipmentDistributionModal";
import type { ProjectEquipmentItem } from "@/lib/production-types";
import GearBotPanel from "@/components/equipment/GearBotPanel";
import DialogShell from "@/components/admin/DialogShell";
import { SourceRow, sheetActionClasses, sheetPrimaryClasses } from "@/components/admin/AddSheetParts";
import { MONEY_INPUT_PROPS, parseMoney } from "@/lib/money-input";
import { formatDollars } from "@/lib/money";
import AssistRow, { type AssistItem } from "@/components/admin/ai/AssistRow";

type EquipmentSuggestion = {
  gearItemId: string;
  name: string;
  category: string | null;
  dailyRate: number | null;
  reason: string;
  projectCount: number;
};

export interface EquipmentTabProps {
  projectId: string;
  equipment: ProjectEquipmentItem[];
  inventory: EquipmentItem[];
  inventoryCategories: string[];
  onUpdate: () => void;
}

type ProjectCrewMember = {
  id: string;
  crewMemberId: string | null;
  name: string;
  role: string;
  crewMember?: { email: string | null } | null;
};

/**
 * What became of one item in a browsed selection.
 *
 * "refused" and "unconfirmed" are deliberately not the same thing. A non-ok
 * response is the server answering and declining: nothing was written, the
 * rest of the selection is still worth attempting. A lost request or an
 * answer we cannot read leaves it unknown whether the row exists, so the
 * batch stops there rather than racing the rest of the list past an
 * unresolved write.
 */
type BatchOutcome = "unattempted" | "accepted" | "refused" | "unconfirmed";

type BatchEntry = {
  key: string;
  name: string;
  request: {
    itemName: string;
    category: string;
    dailyRate: number;
    quantity: number;
    notes: null;
  };
  outcome: BatchOutcome;
  /** The server's own words, when it answered and refused this item. */
  reason?: string;
};

type BatchRecovery = {
  entries: BatchEntry[];
  running: "adding" | "reviewing" | null;
  /** Set when an explicit saved-list read failed, so the panel can say so. */
  reviewError: string | null;
};

/**
 * The rows on screen, plus the ids this tab confirmed itself. A confirmed row
 * is retained until the parent's own list carries it, or until this tab
 * removes it.
 */
type EquipmentView = {
  project: string;
  rows: ProjectEquipmentItem[];
  retained: string[];
};

const OUTCOME_GROUPS: ReadonlyArray<readonly [BatchOutcome, string]> = [
  ["accepted", "Added and confirmed"],
  ["refused", "Refused by the server"],
  ["unconfirmed", "Not confirmed"],
  ["unattempted", "Not attempted"],
];

const same = <T,>(a: readonly T[], b: readonly T[]) =>
  a.length === b.length && a.every((value, index) => value === b[index]);

/**
 * A response is a saved row only when it belongs to the project on screen and
 * every field this table renders is present and of the right type.
 *
 * Returning null is what keeps an unreadable answer from being counted as a
 * confirmed add, and keeps an object where a string belongs from reaching the
 * table as an invalid React child. `res.json()` is `any`, so without this the
 * type annotation on the row is a claim about the server, not a check of it.
 */
function savedRow(
  value: unknown,
  projectId: string,
): ProjectEquipmentItem | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return null;
  }
  const row = value as Record<string, unknown>;
  const { id, itemName, quantity, category, dailyRate, dailyRateCents, notes } =
    row;
  if (typeof id !== "string" || !id) return null;
  if (row.projectId !== projectId) return null;
  if (typeof itemName !== "string" || !itemName) return null;
  if (typeof quantity !== "number" || !Number.isFinite(quantity)) return null;
  if (category != null && typeof category !== "string") return null;
  if (notes != null && typeof notes !== "string") return null;
  if (
    dailyRate != null &&
    (typeof dailyRate !== "number" || !Number.isFinite(dailyRate))
  ) {
    return null;
  }
  if (dailyRateCents != null && typeof dailyRateCents !== "number") return null;
  return {
    id,
    itemName,
    quantity,
    name: typeof row.name === "string" ? row.name : itemName,
    category: typeof category === "string" ? category : null,
    notes: typeof notes === "string" ? notes : null,
    dailyRate: typeof dailyRate === "number" ? dailyRate : null,
    dailyRateCents: typeof dailyRateCents === "number" ? dailyRateCents : null,
  };
}

export default function EquipmentTab({
  projectId,
  equipment,
  inventory,
  inventoryCategories,
  onUpdate,
}: EquipmentTabProps) {
  const { confirm, ConfirmDialogEl } = useConfirmDialog();
  const [view, setView] = useState<EquipmentView>(() => ({
    project: projectId,
    rows: equipment,
    retained: [],
  }));
  const localEquipment = view.rows;
  /**
   * Every row write below goes through this. A row this tab just confirmed is
   * remembered as retained, so the next parent prop, which may not carry it
   * yet, cannot erase it; a row removed here stops being retained, so a later
   * parent prop cannot resurrect it.
   */
  const setLocalEquipment = useCallback(
    (update: SetStateAction<ProjectEquipmentItem[]>) => {
      setView((prev) => {
        const rows =
          typeof update === "function" ? update(prev.rows) : update;
        const before = new Set(prev.rows.map((row) => row.id));
        const live = new Set(rows.map((row) => row.id));
        const retained = [
          ...prev.retained.filter((id) => live.has(id)),
          ...rows.filter((row) => !before.has(row.id)).map((row) => row.id),
        ];
        return {
          project: prev.project,
          rows,
          retained: [...new Set(retained)],
        };
      });
    },
    [],
  );
  const [suggestions, setSuggestions] = useState<EquipmentSuggestion[]>([]);
  const [suggestionsLoading, setSuggestionsLoading] = useState(false);
  const suggestionsRequest = useRef(0);

  const loadSuggestions = useCallback(async () => {
    const requestId = ++suggestionsRequest.current;
    setSuggestionsLoading(true);
    try {
      const res = await fetch(
        `/api/production/projects/${projectId}/equipment/suggestions`,
        { credentials: "include" },
      );
      if (suggestionsRequest.current !== requestId) return;
      if (!res.ok) {
        setSuggestions([]);
        return;
      }
      const data = await res.json();
      if (suggestionsRequest.current !== requestId) return;
      setSuggestions(Array.isArray(data?.items) ? data.items : []);
    } catch {
      // failure-honesty: silent because the suggestion row is an aid, not a
      // record; an empty row is its honest state and the tab's own data is
      // untouched.
      if (suggestionsRequest.current === requestId) setSuggestions([]);
    } finally {
      if (suggestionsRequest.current === requestId) setSuggestionsLoading(false);
    }
  }, [projectId]);

  useEffect(() => {
    void loadSuggestions();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectId, localEquipment.length]);

  const applySuggestion = useCallback(
    async (item: EquipmentSuggestion) => {
      try {
        const res = await fetch(
          `/api/production/projects/${projectId}/equipment`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            credentials: "include",
            body: JSON.stringify({
              gearItemId: item.gearItemId,
              itemName: item.name,
              category: item.category,
              dailyRate: item.dailyRate,
              quantity: 1,
            }),
          },
        );
        if (!res.ok) {
          throw new ApiMessageError(
            await readApiError(res, "Could not add the item. Try again."),
          );
        }
        const newItem = await res.json();
        setLocalEquipment((prev) => [...prev, newItem]);
        onUpdate();
        void loadSuggestions();
      } catch (err) {
        toast.error(
          displayErrorMessage(err, "Could not add the item. Try again."),
        );
      }
    },
    [projectId, setLocalEquipment, onUpdate, loadSuggestions],
  );

  const suggestionItems: AssistItem[] = suggestions.slice(0, 8).map((item) => ({
    key: `gear:${item.gearItemId}`,
    label: item.name,
    hint: item.dailyRate != null ? `$${item.dailyRate}/day` : undefined,
    reason: item.reason,
    onApply: () => applySuggestion(item),
  }));

  const [recovery, setRecovery] = useState<BatchRecovery | null>(null);
  /**
   * The recovery state is also held in a ref because the actions that read it
   * are reachable through references that outlive the render they came from:
   * the selector hands out its callback and then closes, and a click can
   * arrive against a button element captured before the last request landed.
   * A stale copy of this state would post a batch that is already finished.
   */
  const recoveryRef = useRef<BatchRecovery | null>(null);
  const commitRecovery = useCallback((next: BatchRecovery | null) => {
    recoveryRef.current = next;
    setRecovery(next);
  }, []);
  /**
   * Moves whenever this tab is unmounted or pointed at a different project.
   * An in-flight batch, continue or review compares its own value and stops
   * where it is, rather than posting the rest of a list nobody is looking at,
   * announcing a result on the wrong project, or clearing the newer batch's
   * pending state when the older one finally fails.
   */
  const generation = useRef(0);
  /**
   * Browse Inventory expresses one intent to add one selection. The selector
   * hands its list to the callback and then closes itself, so that reference
   * outlives the dialog; spending the intent is what stops a retained
   * reference from posting the same batch a second time.
   */
  const selectionIntent = useRef(false);
  const [showAdd, setShowAdd] = useState(false);
  const [addSheetOpen, setAddSheetOpen] = useState(false);
  const [showSelector, setShowSelector] = useState(false);
  const [showSendModal, setShowSendModal] = useState(false);
  const [projectCrew, setProjectCrew] = useState<ProjectCrewMember[]>([]);
  const [crewLoading, setCrewLoading] = useState(false);
  const [crewError, setCrewError] = useState<string | null>(null);
  const [addItemName, setAddItemName] = useState("");
  const [addCategory, setAddCategory] = useState("");
  const [addDailyRate, setAddDailyRate] = useState("");
  const [addQuantity, setAddQuantity] = useState("1");
  const [addNotes, setAddNotes] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editItemName, setEditItemName] = useState("");
  const [editCategory, setEditCategory] = useState("");
  const [editDailyRate, setEditDailyRate] = useState("");
  const [editQuantity, setEditQuantity] = useState("1");
  const [editNotes, setEditNotes] = useState("");
  const [editSaving, setEditSaving] = useState(false);

  // Re-sync local equipment whenever the parent re-fetches it. onUpdate ->
  // router.refresh() re-runs the server loader and passes a fresh `equipment`
  // prop; without this, useState(equipment) stays frozen at its mount value,
  // so equipment established on the project (via GearBot, the cinematography
  // plan, or another surface) never populates the list.
  //
  // The parent wins for every row it carries, because its list is the server's
  // answer. What it may not carry yet is a row this tab confirmed a moment
  // ago: the loader can still be a beat behind the POST that created it, and
  // the old wholesale re-sync made that beat look like the add had failed, on
  // a row the server had already written. A different project is a different
  // gear list, so nothing is carried across one.
  useEffect(() => {
    setView((prev) => {
      if (prev.project !== projectId) {
        return { project: projectId, rows: equipment, retained: [] };
      }
      const fromParent = new Set(equipment.map((row) => row.id));
      const kept = prev.rows.filter(
        (row) => prev.retained.includes(row.id) && !fromParent.has(row.id),
      );
      const rows = kept.length === 0 ? equipment : [...equipment, ...kept];
      const retained = prev.retained.filter((id) => !fromParent.has(id));
      return same(prev.rows, rows) && same(prev.retained, retained)
        ? prev
        : { project: projectId, rows, retained };
    });
  }, [projectId, equipment]);

  // A project change abandons whatever the old one had in flight and clears
  // its batch summary, so the new project never inherits the old one's names,
  // pending state or recovery actions.
  useEffect(() => {
    commitRecovery(null);
    selectionIntent.current = false;
    return () => {
      generation.current += 1;
    };
  }, [projectId, commitRecovery]);

  // Fetch project crew when the send modal is opened.
  //
  // A failure here used to open the send modal over an empty crew list, which
  // reads as "nobody is booked on this project" and stops the producer from
  // sending the gear list at all. The non-ok branch was silent too: `res.ok ?
  // res.json() : []` turned a 500 into an empty roster. Now the modal stays
  // shut on failure and the notice takes its place, because a modal listing
  // nobody is a worse lie than no modal.
  const loadProjectCrew = useCallback(async () => {
    setCrewLoading(true);
    setCrewError(null);
    try {
      const res = await fetch(
        `/api/production/projects/${projectId}/crew`,
        { credentials: "include" }
      );
      if (!res.ok) {
        throw new ApiMessageError(
          await readApiError(res, "Crew for this project could not be loaded."),
        );
      }
      const data: ProjectCrewMember[] = await res.json();
      setProjectCrew(data);
    } catch (err) {
      setProjectCrew([]);
      setCrewError(loadFailureMessage(err, "crew for this project"));
    } finally {
      setCrewLoading(false);
    }
  }, [projectId]);

  useEffect(() => {
    if (!showSendModal) return;
    void loadProjectCrew();
  }, [showSendModal, loadProjectCrew]);

  const handleAdd = async () => {
    if (!addItemName.trim()) return;
    setSubmitting(true);
    try {
      const res = await fetch(`/api/production/projects/${projectId}/equipment`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          itemName: addItemName.trim(),
          category: addCategory.trim() || null,
          dailyRate: parseMoney(addDailyRate),
          quantity: addQuantity ? parseInt(addQuantity) : 1,
          notes: addNotes.trim() || null,
        }),
      });
      if (!res.ok) {
        throw new ApiMessageError(
          await readApiError(res, "Could not add the equipment item. Try again."),
        );
      }
      const newItem = await res.json();
      setLocalEquipment((prev) => [...prev, newItem]);
      setShowAdd(false);
      setAddItemName("");
      setAddCategory("");
      setAddDailyRate("");
      setAddQuantity("1");
      setAddNotes("");
      onUpdate();
    } catch (err) {
      // The form stays open with the typed values in it, so the producer can
      // submit again without retyping.
      toast.error(
        displayErrorMessage(err, "Could not add the equipment item. Try again."),
      );
    } finally {
      setSubmitting(false);
    }
  };

  const startEdit = (eq: ProjectEquipmentItem) => {
    setEditingId(eq.id);
    setEditItemName(eq.itemName);
    setEditCategory(eq.category || "");
    setEditDailyRate(eq.dailyRate != null ? String(eq.dailyRate) : "");
    setEditQuantity(String(eq.quantity));
    setEditNotes(eq.notes || "");
  };

  const cancelEdit = () => {
    setEditingId(null);
  };

  const handleSaveEdit = async () => {
    if (!editingId || !editItemName.trim()) return;
    setEditSaving(true);
    try {
      const res = await fetch(
        `/api/production/projects/${projectId}/equipment/${editingId}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          credentials: "include",
          body: JSON.stringify({
            itemName: editItemName.trim(),
            category: editCategory.trim() || null,
            dailyRate: parseMoney(editDailyRate),
            quantity: editQuantity ? parseInt(editQuantity) : 1,
            notes: editNotes.trim() || null,
          }),
        }
      );
      // A non-ok PATCH used to leave the row in edit mode with no message, so
      // the producer could not tell a rejected save from a slow one.
      if (!res.ok) {
        throw new ApiMessageError(
          await readApiError(res, "Could not save the equipment item. Try again."),
        );
      }
      const updated = await res.json();
      setLocalEquipment((prev) =>
        prev.map((e) => (e.id === editingId ? updated : e))
      );
      setEditingId(null);
      onUpdate();
    } catch (err) {
      // The row stays in edit mode with the entered values, so the producer can
      // save again without retyping.
      toast.error(
        displayErrorMessage(err, "Could not save the equipment item. Try again."),
      );
    } finally {
      setEditSaving(false);
    }
  };

  // GearBot mutation callback. The bot adds/removes ProjectEquipment rows
  // directly via tools; when it does, the parent page is the source of
  // truth (page-level loader fetches equipment), so we ping `onUpdate` to
  // trigger a re-fetch upstream. We do not optimistically merge here
  // because GearBot may have done multiple changes in one turn.
  const handleGearBotMutated = useCallback(() => {
    onUpdate();
  }, [onUpdate]);

  const handleRemove = async (equipmentId: string) => {
    if (!await confirm({ message: "Remove this equipment from the project?", destructive: true })) return;
    try {
      const res = await fetch(
        `/api/production/projects/${projectId}/equipment/${equipmentId}`,
        { method: "DELETE", credentials: "include" }
      );
      if (!res.ok) {
        throw new ApiMessageError(
          await readApiError(res, "Could not remove the equipment item. Try again."),
        );
      }
      setLocalEquipment((prev) => prev.filter((e) => e.id !== equipmentId));
      onUpdate();
    } catch (err) {
      toast.error(
        displayErrorMessage(err, "Could not remove the equipment item. Try again."),
      );
    }
  };

  /**
   * Post one queue of selected items, one at a time, naming what happened to
   * each. Used for the original selection and for Continue, which passes the
   * same entries with only the not-attempted ones queued.
   *
   * A confirmed row is committed to the list the moment it is confirmed, not
   * at the end. The previous loop collected rows in a local array and wrote
   * them after, so a thrown fetch on the second item discarded the first
   * item's row even though the server had written it: the producer was told
   * nothing was added while the gear was on the project.
   *
   * No toast here. Every outcome is named in the panel this fills, which
   * stays on screen and carries the actions; a toast for the same failure
   * would report it twice and outlive nothing.
   */
  const runQueue = async (start: BatchEntry[], queue: BatchEntry[]) => {
    const token = generation.current;
    let entries = start;
    const mark = (key: string, outcome: BatchOutcome, reason?: string) => {
      entries = entries.map((entry) =>
        entry.key === key ? { ...entry, outcome, reason } : entry,
      );
      commitRecovery({ entries, running: "adding", reviewError: null });
    };
    commitRecovery({ entries, running: "adding", reviewError: null });

    let accepted = 0;
    for (const entry of queue) {
      let stop = false;
      try {
        const res = await fetch(
          `/api/production/projects/${projectId}/equipment`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            credentials: "include",
            body: JSON.stringify(entry.request),
          },
        );
        if (generation.current !== token) return;
        if (!res.ok) {
          const reason = await readApiError(
            res,
            "The server refused this item. Nothing was added for it.",
          );
          if (generation.current !== token) return;
          mark(entry.key, "refused", reason);
          continue;
        }
        const row = savedRow(await res.json(), projectId);
        if (generation.current !== token) return;
        if (row === null) {
          // An ok status carrying an answer this tab cannot read is not a
          // confirmed add, so it is named as unknown rather than assumed.
          mark(entry.key, "unconfirmed");
          stop = true;
        } else {
          setLocalEquipment((prev) => [...prev, row]);
          accepted += 1;
          mark(entry.key, "accepted");
        }
      } catch {
        if (generation.current !== token) return;
        // The request was lost. Whether the row was written is unknown, so it
        // is named as unknown and the batch stops rather than sending the
        // rest of the list past an unresolved write.
        mark(entry.key, "unconfirmed");
        toast.error(
          "Could not confirm that item was added. The rest of the selection was not sent.",
        );
        stop = true;
      }
      if (stop) break;
    }

    if (generation.current !== token) return;
    commitRecovery(
      entries.every((entry) => entry.outcome === "accepted")
        ? null
        : { entries, running: null, reviewError: null },
    );
    if (accepted > 0) onUpdate();
  };

  /** Send only the items the interrupted batch never attempted. */
  const continueRemaining = async () => {
    const state = recoveryRef.current;
    if (!state || state.running) return;
    const queue = state.entries.filter(
      (entry) => entry.outcome === "unattempted",
    );
    if (queue.length === 0) return;
    await runQueue(state.entries, queue);
  };

  /**
   * Read the saved list on purpose, because the producer asked. This is never
   * automatic: an unconfirmed item is ambiguous, and a read that happens on
   * its own would look like the answer to that ambiguity when it is not.
   */
  const reviewSaved = async () => {
    const state = recoveryRef.current;
    if (!state || state.running) return;
    const token = generation.current;
    const entries = state.entries;
    commitRecovery({ entries, running: "reviewing", reviewError: null });
    try {
      const res = await fetch(
        `/api/production/projects/${projectId}/equipment`,
        { credentials: "include" },
      );
      if (generation.current !== token) return;
      if (!res.ok) {
        throw new ApiMessageError(
          await readApiError(
            res,
            "The saved equipment list could not be loaded.",
          ),
        );
      }
      const body: unknown = await res.json();
      if (!Array.isArray(body)) throw new Error("saved list was not a list");
      const rows: ProjectEquipmentItem[] = [];
      for (const value of body) {
        const row = savedRow(value, projectId);
        if (!row) throw new Error("saved list carried an unreadable row");
        rows.push(row);
      }
      if (generation.current !== token) return;
      // The server has just stated its list, so nothing needs retaining.
      setView((prev) => ({ project: prev.project, rows, retained: [] }));
      commitRecovery({ entries, running: null, reviewError: null });
    } catch (err) {
      if (generation.current !== token) return;
      commitRecovery({
        entries,
        running: null,
        reviewError: loadFailureMessage(err, "the saved equipment list"),
      });
    }
  };

  /** Clear the summary only. Nothing already saved is touched. */
  const dismissRecovery = () => {
    commitRecovery(null);
  };

  const batchEntries = recovery?.entries ?? [];
  const batchGroups = OUTCOME_GROUPS.map(([outcome, label]) => ({
    label,
    entries: batchEntries.filter((entry) => entry.outcome === outcome),
  })).filter((group) => group.entries.length > 0);
  const unattemptedCount = batchEntries.filter(
    (entry) => entry.outcome === "unattempted",
  ).length;
  const unconfirmedCount = batchEntries.filter(
    (entry) => entry.outcome === "unconfirmed",
  ).length;
  const settledCount = batchEntries.filter(
    (entry) => entry.outcome !== "unattempted",
  ).length;
  const busy = recovery?.running ?? null;

  const inputClasses =
    "w-full bg-black/60 border border-card-border text-white text-sm px-4 py-3 focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60 focus:border-steel transition-colors placeholder:text-muted";
  const labelClasses =
    "block text-xs uppercase tracking-widest text-muted mb-2 font-[family-name:var(--font-heading)]";

  return (
    <div className="space-y-4">
      <div id="project-gearbot" className="scroll-mt-40" aria-hidden="true" />
      <GearBotPanel
        projectId={projectId}
        onEquipmentMutated={handleGearBotMutated}
      />
      <div className="dashboard-card">
        {/* Below sm the title and three buttons cannot share one row, so the buttons
            wrap under the title, and onto a second row of their own, instead of
            squeezing every label onto two lines and running off the card. */}
        <div className="dashboard-card-header max-sm:flex-wrap">
          <h2 className="text-xs uppercase tracking-widest text-white font-[family-name:var(--font-heading)]">
            Project Equipment
          </h2>
          <div className="ml-auto flex items-center gap-3 max-sm:flex-wrap">
            <button
              onClick={async () => {
                try {
                  const res = await fetch(
                    `/api/production/projects/${projectId}/equipment/pdf`
                  );
                  if (!res.ok) {
                    alert("The PDF could not be generated. Try again.");
                    return;
                  }
                  const blob = await res.blob();
                  const url = URL.createObjectURL(blob);
                  const a = document.createElement("a");
                  a.href = url;
                  document.body.appendChild(a);
                  a.click();
                  document.body.removeChild(a);
                  URL.revokeObjectURL(url);
                } catch {
                  alert("Network error while downloading PDF.");
                }
              }}
              className="text-[10px] uppercase tracking-widest text-steel hover:text-white transition-colors font-[family-name:var(--font-heading)]"
            >
              Download PDF
            </button>
            <button
              onClick={() => {
                setShowSendModal(true);
                // showSendModal is already true after a failed crew load, so
                // the effect would not re-run and this button would do nothing.
                if (crewError) void loadProjectCrew();
              }}
              className="text-[10px] uppercase tracking-widest text-steel hover:text-white transition-colors font-[family-name:var(--font-heading)]"
            >
              Send to Crew
            </button>
            {showAdd ? (
              <button
                type="button"
                onClick={() => setShowAdd(false)}
                className="text-[10px] uppercase tracking-widest text-steel hover:text-white transition-colors font-[family-name:var(--font-heading)]"
              >
                Cancel
              </button>
            ) : null}
            <button type="button" hidden data-project-add-door onClick={() => setAddSheetOpen(true)} />
          </div>
        </div>
        {/* One door for every way gear lands on the job: your inventory, an
            item you do not own, or GearBot. Each row opens the same selector,
            form, or panel the separate header buttons used to. */}
        <DialogShell
          open={addSheetOpen}
          onClose={() => setAddSheetOpen(false)}
          title="Add gear"
          description="Pick where this gear comes from."
        >
          <ul className="divide-y divide-card-border">
            <SourceRow
              name="From your inventory"
              detail="Pick owned gear. Rates and categories come with it."
              action={
                <button
                  type="button"
                  disabled={busy !== null}
                  onClick={() => {
                    setAddSheetOpen(false);
                    selectionIntent.current = true;
                    setShowSelector(true);
                  }}
                  className={sheetPrimaryClasses}
                >
                  Browse Inventory
                </button>
              }
            />
            <SourceRow
              name="Something you do not own"
              detail="A rental or one-off item. Type the name, rate and quantity."
              action={
                <button
                  type="button"
                  onClick={() => {
                    setAddSheetOpen(false);
                    setShowAdd(true);
                  }}
                  className={sheetActionClasses}
                >
                  Custom item
                </button>
              }
            />
            <SourceRow
              name="Ask GearBot"
              detail="Describe the shoot and let GearBot build or adjust the package."
              action={
                <button
                  type="button"
                  onClick={() => {
                    setAddSheetOpen(false);
                    document.getElementById("project-gearbot")?.scrollIntoView({ behavior: "smooth", block: "start" });
                  }}
                  className={sheetActionClasses}
                >
                  Go to GearBot
                </button>
              }
            />
          </ul>
        </DialogShell>
        <AssistRow
          label="Suggested"
          items={suggestionItems}
          loading={suggestionsLoading}
        />
        <div className="dashboard-card-body">
          {crewError && (
            <LoadFailureNotice
              what="crew for this project"
              detail={crewError}
              onRetry={() => void loadProjectCrew()}
              retrying={crewLoading}
              className="mb-4"
            />
          )}

          {recovery && (
            <div
              aria-live="polite"
              className="border border-card-border px-4 py-3.5 mb-4 space-y-3"
            >
              <p className="text-[10px] uppercase tracking-widest text-white font-[family-name:var(--font-heading)]">
                Inventory batch
              </p>
              {busy ? (
                <p className="text-sm text-white/90">
                  {busy === "reviewing"
                    ? "Reviewing the saved equipment list..."
                    : `Adding ${Math.min(settledCount + 1, batchEntries.length)} of ${batchEntries.length} selected items...`}
                </p>
              ) : null}
              {batchGroups.map((group) => (
                <div key={group.label}>
                  <p className="text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)]">
                    {group.label}
                  </p>
                  <ul className="mt-1 space-y-0.5">
                    {group.entries.map((entry) => (
                      <li key={entry.key} className="text-sm text-white/90">
                        {entry.name}
                        {entry.reason ? (
                          <span className="text-muted"> {entry.reason}</span>
                        ) : null}
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
              {unconfirmedCount > 0 ? (
                <p className="text-xs leading-relaxed text-muted">
                  A lost answer is not a refusal. That item may or may not have
                  been written, and a row with the same name in the saved list
                  does not confirm it. Review the saved list before adding it
                  again.
                </p>
              ) : null}
              {recovery.reviewError ? (
                <LoadFailureNotice
                  what="the saved equipment list"
                  detail={recovery.reviewError}
                  compact
                />
              ) : null}
              {busy ? null : (
                <div className="flex flex-wrap items-center gap-4 pt-0.5">
                  {unattemptedCount > 0 ? (
                    <button
                      type="button"
                      onClick={() => void continueRemaining()}
                      className="text-[10px] uppercase tracking-widest text-steel hover:text-white transition-colors font-[family-name:var(--font-heading)]"
                    >
                      Continue adding the remaining items
                    </button>
                  ) : null}
                  <button
                    type="button"
                    onClick={() => void reviewSaved()}
                    className="text-[10px] uppercase tracking-widest text-steel hover:text-white transition-colors font-[family-name:var(--font-heading)]"
                  >
                    Review the saved equipment list
                  </button>
                  <button
                    type="button"
                    onClick={dismissRecovery}
                    className="text-[10px] uppercase tracking-widest text-muted hover:text-white transition-colors font-[family-name:var(--font-heading)]"
                  >
                    Dismiss this batch summary
                  </button>
                </div>
              )}
            </div>
          )}

          {showAdd && (
            <div className="border border-card-border p-4 mb-4 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label htmlFor="equipment-tab-item-name" className={labelClasses}>
                    Item Name <span className="text-steel">*</span>
                  </label>
                  <input id="equipment-tab-item-name"
                    type="text"
                    value={addItemName}
                    onChange={(e) => setAddItemName(e.target.value)}
                    className={inputClasses}
                    placeholder="e.g. RED V-Raptor"
                  />
                </div>
                <div>
                  <label htmlFor="equipment-tab-category" className={labelClasses}>Category</label>
                  <input id="equipment-tab-category"
                    type="text"
                    value={addCategory}
                    onChange={(e) => setAddCategory(e.target.value)}
                    className={inputClasses}
                    placeholder="e.g. Camera, Lighting, Grip"
                  />
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label htmlFor="equipment-tab-daily-rate" className={labelClasses}>Daily Rate ($)</label>
                  <input id="equipment-tab-daily-rate"
                    {...MONEY_INPUT_PROPS}
                    value={addDailyRate}
                    onChange={(e) => setAddDailyRate(e.target.value)}
                    className={inputClasses}
                  />
                </div>
                <div>
                  <label htmlFor="equipment-tab-quantity" className={labelClasses}>Quantity</label>
                  <input id="equipment-tab-quantity"
                    type="number"
                    value={addQuantity}
                    onChange={(e) => setAddQuantity(e.target.value)}
                    className={inputClasses}
                    min="1"
                  />
                </div>
                <div>
                  <label htmlFor="equipment-tab-notes" className={labelClasses}>Notes</label>
                  <input id="equipment-tab-notes"
                    type="text"
                    value={addNotes}
                    onChange={(e) => setAddNotes(e.target.value)}
                    className={inputClasses}
                  />
                </div>
              </div>
              <button
                onClick={handleAdd}
                disabled={submitting || !addItemName.trim()}
                className="bg-steel text-black px-6 py-2.5 text-xs uppercase tracking-widest font-semibold hover:bg-steel/80 transition-colors disabled:opacity-50 font-[family-name:var(--font-heading)]"
              >
                {submitting ? "Adding..." : "Add Equipment"}
              </button>
            </div>
          )}

          {localEquipment.length === 0 ? (
            <EmptyState
              title="No equipment assigned yet."
              detail="This is the gear list for this project: item, category, quantity and day rate. Pull rows off your own inventory with Browse Inventory so the rate comes with them, or type a one-off with Custom Item. The list is what the PDF and the crew distribution are built from."
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full">
                <thead>
                  <tr className="border-b border-card-border">
                    <th scope="col" className="text-left text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)] px-4 py-3 sm:min-w-[11rem]">
                      Item
                    </th>
                    <th scope="col" className="text-left text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)] px-4 py-3 hidden sm:table-cell">
                      Category
                    </th>
                    <th scope="col" className="text-right text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)] px-4 py-3 hidden sm:table-cell">
                      Daily Rate
                    </th>
                    <th scope="col" className="text-center text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)] px-4 py-3">
                      Qty
                    </th>
                    <th scope="col" className="text-left text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)] px-4 py-3 hidden md:table-cell">
                      Notes
                    </th>
                    <th scope="col" className="px-4 py-3"></th>
                  </tr>
                </thead>
                <tbody>
                  {localEquipment.map((eq) =>
                    editingId === eq.id ? (
                      <tr
                        key={eq.id}
                        className="border-b border-card-border/50 bg-white/[0.02]"
                      >
                        <td className="px-4 py-2">
                          <input
                            type="text"
                            value={editItemName}
                            onChange={(e) => setEditItemName(e.target.value)}
                            className={inputClasses + " !py-2 !px-3 !text-sm"}
                          />
                        </td>
                        <td className="px-4 py-2 hidden sm:table-cell">
                          <input
                            type="text"
                            value={editCategory}
                            onChange={(e) => setEditCategory(e.target.value)}
                            className={inputClasses + " !py-2 !px-3 !text-sm"}
                          />
                        </td>
                        <td className="px-4 py-2 hidden sm:table-cell">
                          <input
                            {...MONEY_INPUT_PROPS}
                            value={editDailyRate}
                            onChange={(e) => setEditDailyRate(e.target.value)}
                            className={inputClasses + " !py-2 !px-3 !text-sm text-right"}
                          />
                        </td>
                        <td className="px-4 py-2">
                          <input
                            type="number"
                            value={editQuantity}
                            onChange={(e) => setEditQuantity(e.target.value)}
                            className={inputClasses + " !py-2 !px-3 !text-sm text-center"}
                            min="1"
                          />
                        </td>
                        <td className="px-4 py-2 hidden md:table-cell">
                          <input
                            type="text"
                            value={editNotes}
                            onChange={(e) => setEditNotes(e.target.value)}
                            className={inputClasses + " !py-2 !px-3 !text-xs"}
                          />
                        </td>
                        <td className="px-4 py-2 text-right">
                          <div className="flex flex-col items-end gap-2 sm:flex-row sm:items-center sm:justify-end">
                            <button
                              onClick={handleSaveEdit}
                              disabled={editSaving || !editItemName.trim()}
                              className="text-steel hover:text-white text-[10px] uppercase tracking-widest font-[family-name:var(--font-heading)] transition-colors disabled:opacity-50"
                            >
                              {editSaving ? "..." : "Save"}
                            </button>
                            <button
                              onClick={cancelEdit}
                              className="text-muted hover:text-white text-[10px] uppercase tracking-widest font-[family-name:var(--font-heading)] transition-colors"
                            >
                              Cancel
                            </button>
                          </div>
                        </td>
                      </tr>
                    ) : (
                      <tr
                        key={eq.id}
                        className="border-b border-card-border/50 hover:bg-white/[0.02] transition-colors"
                      >
                        <td className="px-4 py-3">
                          <span className="text-white text-sm">{eq.itemName}</span>
                        </td>
                        <td className="px-4 py-3 hidden sm:table-cell">
                          <span className="text-chrome text-sm">
                            {eq.category || ""}
                          </span>
                        </td>
                        <td className="px-4 py-3 text-right hidden sm:table-cell">
                          <span className="text-muted text-sm">
                            {eq.dailyRate ? formatDollars(eq.dailyRate) : ""}
                          </span>
                        </td>
                        <td className="px-4 py-3 text-center">
                          <span className="text-muted text-sm">{eq.quantity}</span>
                        </td>
                        <td className="px-4 py-3 hidden md:table-cell">
                          <span className="text-muted text-xs truncate max-w-xs block">
                            {eq.notes || ""}
                          </span>
                        </td>
                        <td className="px-4 py-3 text-right whitespace-nowrap">
                          <div className="flex flex-col items-end gap-2 sm:flex-row sm:items-center sm:justify-end">
                            <button
                              onClick={() => startEdit(eq)}
                              className="text-steel hover:text-white text-[10px] uppercase tracking-widest font-[family-name:var(--font-heading)] transition-colors"
                            >
                              Edit
                            </button>
                            <button
                              onClick={() => handleRemove(eq.id)}
                              className="text-red-400/60 hover:text-red-400 text-[10px] uppercase tracking-widest font-[family-name:var(--font-heading)] transition-colors"
                            >
                              Remove
                            </button>
                          </div>
                        </td>
                      </tr>
                    )
                  )}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>

      {showSelector && (
        <EquipmentSelector
          inventory={inventory}
          categories={inventoryCategories}
          onSelectMultiple={(items) => {
            // The selector hands its list here and then closes itself, so this
            // reference outlives the dialog it came from. One Browse Inventory
            // click is one intent to add one selection: spending it here is
            // what stops a retained reference, or a second call, from posting
            // the same batch again.
            if (!selectionIntent.current) return;
            selectionIntent.current = false;
            const entries: BatchEntry[] = items.map((item) => ({
              key: item.id,
              name: item.name,
              request: {
                itemName: item.name,
                category: item.category,
                dailyRate: item.dailyRate,
                quantity: item.quantity,
                notes: null,
              },
              outcome: "unattempted",
            }));
            // The entries carry the payloads as selected. A later inventory
            // prop may quote different rates; Continue must send what the
            // producer chose, not what the price list says now.
            return runQueue(entries, entries);
          }}
          onClose={() => {
            selectionIntent.current = false;
            setShowSelector(false);
          }}
          excludeNames={localEquipment.map((e) => e.itemName)}
        />
      )}
      {ConfirmDialogEl}

      <EquipmentDistributionModal
        isOpen={showSendModal && !crewError}
        onClose={() => setShowSendModal(false)}
        projectId={projectId}
        projectCrew={crewLoading ? [] : projectCrew}
      />
    </div>
  );
}
