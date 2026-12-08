"use client";

/* eslint-disable react-hooks/set-state-in-effect --
   GLM Admin clone (module 3): the donor's init-from-props / fetch-into-state
   effects are kept VERBATIM; PE's stricter compiler rule flags the pattern.
   Revisit per-component when the clone stabilizes. */

import { useCallback, useEffect, useId, useRef, useState } from "react";
import Link from "next/link";
import { toast } from "sonner";
import { useConfirmDialog } from "@/components/admin/ConfirmDialog";
import { LoadFailureNotice } from "@/components/app/LoadFailureNotice";
import { EmptyState } from "@/components/app/EmptyState";
import { copyText } from "@/lib/clipboard";
import {
  ApiMessageError,
  displayErrorMessage,
  readApiError,
} from "@/lib/safe-error";
import { loadFailureMessage } from "@/lib/failure-honesty";
import CrewSelector from "@/components/admin/production/CrewSelector";
import DialogShell from "@/components/admin/DialogShell";
import {
  SourceRow,
  sheetActionClasses,
  sheetPrimaryClasses,
} from "@/components/admin/AddSheetParts";
import ProjectPersonSearchField from "@/components/admin/production/ProjectPersonSearchField";
import type {
  ProjectDetail,
  ProjectCrewMember,
  CrewBookingStatus,
} from "@/lib/production-types";
import { CREW_BOOKING_STATUSES } from "@/lib/production-types";
import { MONEY_INPUT_PROPS, parseMoney } from "@/lib/money-input";
import { formatDollars } from "@/lib/money";
import {
  laborSummary,
  formatCurrency,
  type LaborSummary,
} from "@/lib/budget-utils";
import CrewBotPanel from "@/components/crew/CrewBotPanel";
import AssistRow, { type AssistItem } from "@/components/admin/ai/AssistRow";
import BookingsTab from "./BookingsTab";
import CrewDealTermsDialog from "@/components/production/CrewDealTermsDialog";
import TimecardsPanel from "@/components/production/TimecardsPanel";
import { formatBookedDates } from "@/lib/project-crew-dates";
import {
  buildAvailabilitySmsBody,
  buildAvailabilitySmsHref,
} from "@/lib/crew-availability";
import {
  crewAnswerSignature,
  type AvailabilityRequestView,
} from "@/lib/crew-availability-view";

// Shape returned by GET /api/production/projects/[id]/crew/suggestions. That
// endpoint is owned by a different lane; declared locally so this file
// typechecks whether or not the route (or a lib type for it) exists yet.
interface CrewSuggestionsResponse {
  positions: string[];
  frequent: {
    crewMemberId: string;
    name: string;
    role: string;
    dayRate: number | null;
    kitFee: number | null;
    projectCount: number;
    fillsPosition: string | null;
  }[];
}

const STATUS_PILL_STYLES: Record<CrewBookingStatus, string> = {
  suggested: "bg-amber-500/15 text-amber-300 border-amber-500/40",
  held: "bg-sky-500/15 text-sky-300 border-sky-500/40",
  booked: "bg-emerald-500/15 text-emerald-300 border-emerald-500/40",
  paid: "bg-emerald-700/25 text-emerald-200 border-emerald-700/50",
  cancelled: "bg-red-500/10 text-red-400/80 border-red-500/30",
};

const STATUS_LABELS: Record<CrewBookingStatus, string> = {
  suggested: "Suggested",
  held: "Held",
  booked: "Booked",
  cancelled: "Cancelled",
  paid: "Paid",
};

export interface CrewMemberOption {
  id: string;
  name: string;
  role: string;
  dayRate: number | null;
  kitFee: number | null;
}

export interface CrewTabProps {
  projectId: string;
  project: Pick<
    ProjectDetail,
    | "title"
    | "projectType"
    | "shootLocation"
    | "startDate"
    | "endDate"
    | "description"
    | "deliverableNotes"
  >;
  crew: ProjectCrewMember[];
  crewMembers: CrewMemberOption[];
  onUpdate: () => void;
}

export default function CrewTab({
  projectId,
  project,
  crew,
  crewMembers,
  onUpdate,
}: CrewTabProps) {
  const { confirm, ConfirmDialogEl } = useConfirmDialog();
  const [localCrew, setLocalCrew] = useState(crew);
  const [crewExpanded, setCrewExpanded] = useState(false);
  const [showAdd, setShowAdd] = useState(false);
  const [addSheetOpen, setAddSheetOpen] = useState(false);
  const [showCrewSelector, setShowCrewSelector] = useState(false);
  const [selectedCrewMember, setSelectedCrewMember] = useState("");
  const [addName, setAddName] = useState("");
  const [addRole, setAddRole] = useState("");
  const [addDayRate, setAddDayRate] = useState("");
  const [addKitFee, setAddKitFee] = useState("");
  const [addNotes, setAddNotes] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [syncResult, setSyncResult] = useState<string | null>(null);
  const [crewBudgetVersion, setCrewBudgetVersion] = useState(0);
  // Availability requests, keyed by roster line. Loaded separately from the
  // project payload (same split the call sheet distribution worklist uses) so
  // the two big project selects don't each have to carry it.
  const [availability, setAvailability] = useState<
    Record<string, AvailabilityRequestView>
  >({});
  const [askingCrewId, setAskingCrewId] = useState<string | null>(null);
  const [availError, setAvailError] = useState<string | null>(null);
  // Crew start packet status (deal memo / W-9 / contact details), keyed by
  // roster line. Loaded once, same split as availability above.
  const [startPacket, setStartPacket] = useState<Record<string, { doneCount: number; total: number }>>({});
  const [startPacketError, setStartPacketError] = useState<string | null>(null);
  const [startPacketNotice, setStartPacketNotice] = useState<{ crewId: string; message: string } | null>(null);
  const [startPacketBusyId, setStartPacketBusyId] = useState<string | null>(null);
  // Crew lines that currently have a live start packet link, so "Revoke link"
  // only shows where there is something to revoke.
  const [startPacketLinked, setStartPacketLinked] = useState<Record<string, boolean>>({});

  useEffect(() => {
    setLocalCrew(crew);
  }, [crew]);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const res = await fetch(`/api/production/projects/${projectId}/crew/start-packet`, {
          credentials: "include",
          cache: "no-store",
        });
        if (!active) return;
        if (!res.ok) {
          const message = await readApiError(res, "Start packet status could not be loaded.");
          if (active) setStartPacketError(message);
          return;
        }
        const data = (await res.json()) as {
          statuses?: { projectCrewId: string; hasLink?: boolean; status: { doneCount: number; total: number } }[];
        };
        if (!active) return;
        const next: Record<string, { doneCount: number; total: number }> = {};
        const linked: Record<string, boolean> = {};
        for (const row of data.statuses ?? []) {
          next[row.projectCrewId] = row.status;
          linked[row.projectCrewId] = row.hasLink === true;
        }
        setStartPacket(next);
        setStartPacketLinked(linked);
        setStartPacketError(null);
      } catch (error) {
        if (active) setStartPacketError(loadFailureMessage(error, "start packet status"));
      }
    })();
    return () => {
      active = false;
    };
  }, [projectId]);

  /**
   * Copies the crew line's start packet link. Same shape as the timecards
   * sign-off link in components/production/TimecardsPanel.tsx: PE sends
   * nothing, and the link is shown as text too since clipboard access can be
   * refused.
   */
  const copyStartPacketLink = async (crewId: string) => {
    setStartPacketBusyId(crewId);
    setStartPacketNotice(null);
    setStartPacketError(null);
    try {
      const res = await fetch(`/api/production/projects/${projectId}/crew/start-packet`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ projectCrewId: crewId }),
      });
      if (!res.ok) throw new ApiMessageError(await readApiError(res, "The packet link could not be made."));
      const { url } = (await res.json()) as { url: string };
      // failure-honesty: silent because the link is shown as text below
      // either way; only the word "Copied" depends on the clipboard.
      const copied = await copyText(url);
      setStartPacketLinked((prev) => ({ ...prev, [crewId]: true }));
      setStartPacketNotice({ crewId, message: copied ? `Copied: ${url}` : url });
    } catch (error) {
      setStartPacketError(displayErrorMessage(error, "The packet link could not be made."));
    } finally {
      setStartPacketBusyId(null);
    }
  };

  /**
   * Revokes the crew line's start packet link. The old URL stops working at
   * once; "Copy packet link" afterwards makes a new one.
   */
  const revokeStartPacketLink = async (crewId: string) => {
    if (
      !(await confirm({
        message: "Revoke this packet link? Anyone holding the old link loses access. Copying the link again makes a new one.",
        destructive: true,
      }))
    )
      return;
    setStartPacketBusyId(crewId);
    setStartPacketNotice(null);
    setStartPacketError(null);
    try {
      const res = await fetch(`/api/production/projects/${projectId}/crew/start-packet`, {
        method: "DELETE",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ projectCrewId: crewId }),
      });
      if (!res.ok) throw new ApiMessageError(await readApiError(res, "The packet link could not be revoked."));
      setStartPacketLinked((prev) => ({ ...prev, [crewId]: false }));
      setStartPacketNotice({ crewId, message: "Packet link revoked. The old link no longer works." });
    } catch (error) {
      setStartPacketError(displayErrorMessage(error, "The packet link could not be revoked."));
    } finally {
      setStartPacketBusyId(null);
    }
  };

  // Signature of the answers we have already rendered. An answer arrives from
  // the crew member's phone, not from anything the producer did here, so when
  // it changes we also have to pull the roster: saying "available" flips the
  // line to held server-side and the status pill would otherwise stay stale
  // until a manual reload.
  const answerSignatureRef = useRef("");
  // ProjectDetailClient passes onUpdate as an inline arrow, so its identity
  // changes every render. Depending on it directly would re-fire the effects
  // below on every render, and each onUpdate() is a router.refresh() that
  // re-renders the parent: a fetch loop. Read it through a ref instead.
  const onUpdateRef = useRef(onUpdate);
  useEffect(() => {
    onUpdateRef.current = onUpdate;
  }, [onUpdate]);

  // `isActive` lets the mount effect drop a response that lands after the tab
  // unmounted or switched project, so no state is written to a dead tree.
  const loadAvailability = useCallback(async (isActive: () => boolean = () => true) => {
    try {
      const res = await fetch(
        `/api/production/projects/${projectId}/crew/availability`,
        { credentials: "include", cache: "no-store" },
      );
      if (!isActive()) return;
      if (!res.ok) {
        const message = await readApiError(res, "Availability requests could not be loaded.");
        if (isActive()) setAvailError(message);
        return;
      }
      const data = (await res.json()) as { requests?: AvailabilityRequestView[] };
      if (!isActive()) return;
      const rows = data.requests ?? [];
      const next: Record<string, AvailabilityRequestView> = {};
      for (const row of rows) next[row.projectCrewId] = row;
      setAvailability(next);
      setAvailError(null);

      const signature = crewAnswerSignature(rows);
      const previous = answerSignatureRef.current;
      answerSignatureRef.current = signature;
      if (previous && previous !== signature) onUpdateRef.current();
    } catch (error) {
      if (isActive()) setAvailError(loadFailureMessage(error, "availability requests"));
    }
  }, [projectId]);

  useEffect(() => {
    answerSignatureRef.current = "";
  }, [projectId]);

  useEffect(() => {
    let active = true;
    void loadAvailability(() => active);
    return () => {
      active = false;
    };
  }, [loadAvailability]);

  // Refresh when the producer comes back to the tab, rather than on a timer.
  // Answers land while they are somewhere else, and this is the moment they
  // look.
  useEffect(() => {
    if (typeof window === "undefined") return;
    const onFocus = () => {
      if (document.visibilityState === "visible") void loadAvailability();
    };
    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onFocus);
    return () => {
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", onFocus);
    };
  }, [loadAvailability]);

  const handleAskAvailability = async (c: ProjectCrewMember) => {
    setAskingCrewId(c.id);
    setAvailError(null);
    try {
      const res = await fetch(
        `/api/production/projects/${projectId}/crew/${c.id}/availability`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          credentials: "include",
          body: JSON.stringify({}),
        },
      );
      const data = (await res.json().catch(() => ({}))) as {
        error?: string;
        emailError?: string | null;
        request?: AvailabilityRequestView;
      };
      if (data.request) {
        setAvailability((prev) => ({ ...prev, [c.id]: data.request! }));
      }
      if (!res.ok) {
        setAvailError(
          data.error ?? data.emailError ?? `Could not send to ${c.name}.`,
        );
        return;
      }
    } catch {
      setAvailError(`Could not send to ${c.name}. Try again.`);
    } finally {
      setAskingCrewId(null);
    }
  };

  const handleSyncRoster = async () => {
    setSyncing(true);
    setSyncResult(null);
    try {
      const res = await fetch(
        `/api/production/projects/${projectId}/sync-crew`,
        {
          method: "POST",
          credentials: "include",
        },
      );
      const data = await res.json();
      if (!res.ok) {
        setSyncResult(data.error || "Sync failed");
        return;
      }
      const added =
        (data.crewCallsImported ?? 0) + (data.scheduleAssignmentsCreated ?? 0);
      setSyncResult(
        data.callSheets === 0
          ? "No call sheets yet"
          : added === 0
            ? "Call sheets already up to date"
            : `Synced ${data.callSheets} call sheet${data.callSheets === 1 ? "" : "s"}`,
      );
      onUpdate();
    } catch {
      setSyncResult("Sync failed");
    } finally {
      setSyncing(false);
    }
  };

  const handleCrewSelectMultiple = async (
    items: { id: string; name: string; role: string; dayRate: number | null; kitFee?: number | null }[],
  ) => {
    if (items.length === 0) return;
    setSubmitting(true);
    try {
      const results: ProjectCrewMember[] = [];
      let failed = 0;
      for (const item of items) {
        const res = await fetch(`/api/production/projects/${projectId}/crew`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          credentials: "include",
          body: JSON.stringify({
            crewMemberId: item.id,
            name: item.name,
            role: item.role,
            dayRate: item.dayRate ?? null,
            kitFee: item.kitFee ?? null,
            notes: null,
          }),
        });
        if (res.ok) {
          const newCrew = await res.json();
          results.push(newCrew);
        } else {
          failed += 1;
        }
      }
      if (results.length > 0) {
        setLocalCrew((prev) => [...prev, ...results]);
        onUpdate();
      }
      // A partial add used to read as a complete one: the rows whose POST came
      // back non-ok were dropped inside the loop and nothing said so, so the
      // producer walked away believing the whole selection was on the project.
      if (failed > 0) {
        toast.error(
          items.length === 1
            ? "Could not add the crew member. Try again."
            : `Could not add ${failed} of ${items.length} crew members. Try again.`,
        );
      }
    } catch {
      toast.error("Could not add crew from the CRM. Try again.");
    } finally {
      setSubmitting(false);
    }
  };

  // Crew suggestions row: the crew this workspace books most, and the
  // positions the roster still lacks. An aid, not a record, so a non-ok
  // response or a network failure just leaves the row empty rather than
  // surfacing an error. The request counter guards against an in-flight
  // response landing after a newer one already resolved.
  const [suggestLoading, setSuggestLoading] = useState(false);
  const [suggestItems, setSuggestItems] = useState<AssistItem[]>([]);
  const suggestRequestRef = useRef(0);

  const loadCrewSuggestions = useCallback(async () => {
    const requestId = ++suggestRequestRef.current;
    setSuggestLoading(true);
    try {
      const res = await fetch(
        `/api/production/projects/${projectId}/crew/suggestions`,
        { credentials: "include" },
      );
      if (!res.ok) {
        if (suggestRequestRef.current === requestId) setSuggestItems([]);
        return;
      }
      const data: CrewSuggestionsResponse = await res.json();
      if (suggestRequestRef.current !== requestId) return;
      const items: AssistItem[] = [];
      for (const person of data.frequent.slice(0, 5)) {
        const hint =
          person.projectCount > 1
            ? `${person.role} · ${person.projectCount} jobs`
            : person.role;
        items.push({
          key: `crew:${person.crewMemberId}`,
          label: person.name,
          hint,
          reason: person.fillsPosition
            ? `Fills ${person.fillsPosition}`
            : `Booked on ${person.projectCount} projects`,
          onApply: async () => {
            await handleCrewSelectMultiple([
              {
                id: person.crewMemberId,
                name: person.name,
                role: person.role,
                dayRate: person.dayRate,
                kitFee: person.kitFee,
              },
            ]);
            // The effect below reloads when the roster grows.
          },
        });
      }
      for (const position of data.positions.slice(0, 4)) {
        items.push({
          key: `pos:${position}`,
          label: position,
          hint: "open",
          reason: "Nobody on the roster for this yet",
          onApply: () => {
            setCrewExpanded(true);
            setShowAdd(true);
            setSelectedCrewMember("");
            setAddRole(position);
          },
        });
      }
      setSuggestItems(items);
    } catch {
      // failure-honesty: silent because the suggestion row is an aid, not a
      // record; an empty row is its honest state and the tab's own data is
      // untouched.
      if (suggestRequestRef.current === requestId) setSuggestItems([]);
    } finally {
      if (suggestRequestRef.current === requestId) setSuggestLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectId]);

  useEffect(() => {
    void loadCrewSuggestions();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectId, localCrew.length]);

  const handleCrewMemberSelect = (cmId: string) => {
    setSelectedCrewMember(cmId);
    const cm = crewMembers.find((c) => c.id === cmId);
    if (cm) {
      setAddName(cm.name);
      setAddRole(cm.role);
      setAddDayRate(cm.dayRate?.toString() ?? "");
      setAddKitFee(cm.kitFee?.toString() ?? "");
    }
  };

  const handleAddCrew = async () => {
    if (!addName.trim() || !addRole.trim()) return;
    setSubmitting(true);
    try {
      const res = await fetch(`/api/production/projects/${projectId}/crew`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          crewMemberId: selectedCrewMember || null,
          name: addName.trim(),
          role: addRole.trim(),
          dayRate: parseMoney(addDayRate),
          kitFee: parseMoney(addKitFee),
          notes: addNotes.trim() || null,
        }),
      });
      if (!res.ok) {
        throw new ApiMessageError(
          await readApiError(res, "Could not add the crew member. Try again."),
        );
      }
      const newCrew = await res.json();
      setLocalCrew((prev) => [...prev, newCrew]);
      setShowAdd(false);
      setSelectedCrewMember("");
      setAddName("");
      setAddRole("");
      setAddDayRate("");
      setAddKitFee("");
      setAddNotes("");
      onUpdate();
    } catch (err) {
      // The form stays open with the typed values still in it, so the producer
      // can submit again without retyping.
      toast.error(
        displayErrorMessage(err, "Could not add the crew member. Try again."),
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleRemoveCrew = async (crewId: string) => {
    if (
      !(await confirm({
        message: "Remove this crew member from the project?",
        destructive: true,
      }))
    )
      return;
    try {
      const res = await fetch(
        `/api/production/projects/${projectId}/crew/${crewId}`,
        { method: "DELETE", credentials: "include" },
      );
      if (!res.ok) {
        throw new ApiMessageError(
          await readApiError(
            res,
            "Could not remove the crew member. Try again.",
          ),
        );
      }
      setLocalCrew((prev) => prev.filter((c) => c.id !== crewId));
      onUpdate();
    } catch (err) {
      toast.error(
        displayErrorMessage(err, "Could not remove the crew member. Try again."),
      );
    }
  };

  const handleStatusChange = async (
    crewId: string,
    next: CrewBookingStatus | null,
  ) => {
    const current = localCrew.find((c) => c.id === crewId);
    const previousStatus = current?.bookingStatus ?? null;
    if (next === "paid" && previousStatus !== "paid") {
      const ok = await confirm({
        message: `Mark ${current?.name ?? "this crew member"} paid? This only records a payment already made; it does not send money.`,
      });
      if (!ok) return;
    }

    setLocalCrew((prev) =>
      prev.map((c) => (c.id === crewId ? { ...c, bookingStatus: next } : c)),
    );
    try {
      const res = await fetch(
        `/api/production/projects/${projectId}/crew/${crewId}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          credentials: "include",
          body: JSON.stringify({ bookingStatus: next }),
        },
      );
      if (!res.ok) {
        throw new ApiMessageError(
          await readApiError(
            res,
            "Could not change the booking status. Try again.",
          ),
        );
      }
      onUpdate();
    } catch (err) {
      // The select already showed the new status, and "Mark paid" already read
      // as paid. Reverting on its own looks like the click missed, so the
      // revert and the message ship together.
      setLocalCrew((prev) =>
        prev.map((c) =>
          c.id === crewId ? { ...c, bookingStatus: previousStatus } : c,
        ),
      );
      toast.error(
        displayErrorMessage(
          err,
          "Could not change the booking status. Try again.",
        ),
      );
    }
  };

  const [termsCrewId, setTermsCrewId] = useState<string | null>(null);
  const termsCrew = termsCrewId ? localCrew.find((c) => c.id === termsCrewId) ?? null : null;

  // Day rate, kit fee, and notes used to be read-only text. Crew added by
  // CrewBot or "+ From CRM" arrive with kitFee and notes null, so the only way
  // to put a rate on one was to remove it and re-add it through the manual
  // form, which loses the booking status and the budget line with it. The
  // PATCH endpoint already accepted all three and re-syncs the budget line.
  const handleFieldSave = async (
    crewId: string,
    patch: Partial<Pick<ProjectCrewMember, "dayRate" | "kitFee" | "notes">>,
  ) => {
    const current = localCrew.find((c) => c.id === crewId);
    if (!current) {
      throw new ApiMessageError("This crew entry is no longer available. Reload Crew & Pay before editing it.");
    }
    const fieldLabel =
      "dayRate" in patch
        ? "day rate"
        : "kitFee" in patch
          ? "kit fee"
          : "note";
    const res = await fetch(
      `/api/production/projects/${projectId}/crew/${crewId}`,
      {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify(patch),
      },
    );
    if (!res.ok) {
      throw new ApiMessageError(
        await readApiError(res, `Could not save the ${fieldLabel}. Try again.`),
      );
    }
    // Only confirmed fields reach the row. A failed save owns no rollback
    // over another field that may have completed while this request waited.
    setLocalCrew((prev) =>
      prev.map((c) => (c.id === crewId ? { ...c, ...patch } : c)),
    );
    if ("dayRate" in patch || "kitFee" in patch) {
      setCrewBudgetVersion((version) => version + 1);
    }
    onUpdate();
  };

  const inputClasses =
    "w-full bg-black/60 border border-card-border text-white text-sm px-4 py-3 focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60 focus:border-steel transition-colors placeholder:text-muted";
  const labelClasses =
    "block text-xs uppercase tracking-widest text-muted mb-2 font-[family-name:var(--font-heading)]";
  const selectClasses =
    "w-full bg-black/60 border border-card-border text-white text-sm px-4 py-3 focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60 focus:border-steel transition-colors appearance-none cursor-pointer";

  const existingCrewMemberIds = localCrew
    .filter((c) => c.crewMemberId)
    .map((c) => c.crewMemberId as string);

  return (
    <div className="space-y-4">
      <CrewBotPanel
        projectId={projectId}
        project={project}
        crew={localCrew}
        onCrewMutated={onUpdate}
      />
      <LaborContextBand
        projectId={projectId}
        crewCount={localCrew.length}
        crewBudgetVersion={crewBudgetVersion}
      />
      <div className="dashboard-card">
        <div className="dashboard-card-header">
          <button
            type="button"
            onClick={() => setCrewExpanded((v) => !v)}
            className="flex items-center gap-2 text-xs uppercase tracking-widest text-white transition-colors hover:text-steel font-[family-name:var(--font-heading)]"
            aria-expanded={crewExpanded}
            aria-controls="project-crew-body"
          >
            <span
              aria-hidden
              className={`inline-block text-[10px] text-muted transition-transform ${crewExpanded ? "rotate-90" : ""}`}
            >
              ▸
            </span>
            <h2 className="text-xs uppercase tracking-widest text-white font-[family-name:var(--font-heading)]">
              Project Crew
            </h2>
            <span className="text-[10px] text-muted font-[family-name:var(--font-heading)]">
              ({localCrew.length})
            </span>
          </button>
          <div className="ml-auto flex flex-wrap items-center justify-end gap-3">
            <Link
              href={`/app/production/projects/${projectId}?tab=documents`}
              className="text-[10px] uppercase tracking-widest text-steel hover:text-white transition-colors font-[family-name:var(--font-heading)]"
            >
              Documents
            </Link>
            <Link
              href={`/app/production/projects/${projectId}/wrap/closeouts`}
              className="text-[10px] uppercase tracking-widest text-steel hover:text-white transition-colors font-[family-name:var(--font-heading)]"
            >
              Payment closeout
            </Link>
            {syncResult && (
              <span className="text-[10px] text-muted font-[family-name:var(--font-heading)]">
                {syncResult}
              </span>
            )}
            <button
              onClick={handleSyncRoster}
              disabled={syncing}
              title="Add the project crew roster to every call sheet and schedule day. Never removes crew."
              className="text-[10px] uppercase tracking-widest text-steel hover:text-white transition-colors font-[family-name:var(--font-heading)] disabled:opacity-50"
            >
              {syncing ? "Syncing..." : "Sync to call sheets"}
            </button>
            <button type="button" hidden data-project-add-door onClick={() => setAddSheetOpen(true)} />
          </div>
        </div>
        {/* One door for putting someone on this crew. It replaced two header
            buttons ("+ From CRM", "+ Manual") and names the third way in, the
            date booking form further down, which was easy to miss. Each row
            opens the same selector, form, or section it always did. */}
        <DialogShell
          open={addSheetOpen}
          onClose={() => setAddSheetOpen(false)}
          title="Add crew"
          description="Pick how this person comes onto the job."
        >
          <ul className="divide-y divide-card-border">
            <SourceRow
              name="Someone you have worked with"
              detail="Pick from your crew list. Their rate and kit fee come with them."
              action={
                <button
                  type="button"
                  onClick={() => {
                    setAddSheetOpen(false);
                    setCrewExpanded(true);
                    setShowCrewSelector(true);
                  }}
                  className={sheetPrimaryClasses}
                >
                  Pick from list
                </button>
              }
            />
            <SourceRow
              name="Someone new"
              detail="Type their name, role, and rate. They join your crew list too."
              action={
                <button
                  type="button"
                  onClick={() => {
                    setAddSheetOpen(false);
                    setCrewExpanded(true);
                    setShowAdd(true);
                  }}
                  className={sheetActionClasses}
                >
                  Type one in
                </button>
              }
            />
            <SourceRow
              name="Book someone for dates"
              detail="Hold or book a person for specific shoot days. It lands on the roster too."
              action={
                <button
                  type="button"
                  onClick={() => {
                    setAddSheetOpen(false);
                    document
                      .getElementById("project-crew-bookings")
                      ?.scrollIntoView({ behavior: "smooth", block: "start" });
                  }}
                  className={sheetActionClasses}
                >
                  Go to bookings
                </button>
              }
            />
          </ul>
        </DialogShell>
        <AssistRow
          label="Suggested"
          items={suggestItems}
          loading={suggestLoading}
        />
        {crewExpanded && (
          <div id="project-crew-body" className="dashboard-card-body">
            {showAdd && (
              <div className="border border-card-border p-4 mb-4 space-y-4">
                <div>
                  <label
                    htmlFor="crew-tab-select-from-crew-database"
                    className={labelClasses}
                  >
                    Select from Crew Database
                  </label>
                  <select
                    id="crew-tab-select-from-crew-database"
                    value={selectedCrewMember}
                    onChange={(e) => handleCrewMemberSelect(e.target.value)}
                    className={selectClasses}
                  >
                    <option value="">Manual Entry :</option>
                    {crewMembers.map((cm) => (
                      <option key={cm.id} value={cm.id}>
                        {cm.name} ({cm.role})
                      </option>
                    ))}
                  </select>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <ProjectPersonSearchField
                      id="crew-tab-name"
                      label="Name *"
                      value={addName}
                      onChange={(v) => setAddName(v)}
                      onSelect={(person) => setAddName(person.displayName)}
                      inputClassName={inputClasses}
                      labelClassName={labelClasses}
                      placeholder="Crew member name"
                    />
                  </div>
                  <div>
                    <label htmlFor="crew-tab-role" className={labelClasses}>
                      Role <span className="text-steel">*</span>
                    </label>
                    <input
                      id="crew-tab-role"
                      type="text"
                      value={addRole}
                      onChange={(e) => setAddRole(e.target.value)}
                      className={inputClasses}
                      placeholder="e.g. Gaffer, AC, PA"
                    />
                  </div>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  <div>
                    <label htmlFor="crew-tab-day-rate" className={labelClasses}>
                      Day Rate ($)
                    </label>
                    <input
                      id="crew-tab-day-rate"
                      {...MONEY_INPUT_PROPS}
                      value={addDayRate}
                      onChange={(e) => setAddDayRate(e.target.value)}
                      className={inputClasses}
                    />
                  </div>
                  <div>
                    <label htmlFor="crew-tab-kit-fee" className={labelClasses}>
                      Kit Fee ($)
                    </label>
                    <input
                      id="crew-tab-kit-fee"
                      {...MONEY_INPUT_PROPS}
                      value={addKitFee}
                      onChange={(e) => setAddKitFee(e.target.value)}
                      className={inputClasses}
                    />
                  </div>
                  <div>
                    <label htmlFor="crew-tab-notes" className={labelClasses}>
                      Notes
                    </label>
                    <input
                      id="crew-tab-notes"
                      type="text"
                      value={addNotes}
                      onChange={(e) => setAddNotes(e.target.value)}
                      className={inputClasses}
                    />
                  </div>
                </div>
                <button
                  onClick={handleAddCrew}
                  disabled={submitting || !addName.trim() || !addRole.trim()}
                  className="bg-steel text-black px-6 py-2.5 text-xs uppercase tracking-widest font-semibold hover:bg-steel/80 transition-colors disabled:opacity-50 font-[family-name:var(--font-heading)]"
                >
                  {submitting ? "Adding..." : "Add Crew Member"}
                </button>
                <button
                  type="button"
                  onClick={() => setShowAdd(false)}
                  className="ml-3 text-[10px] uppercase tracking-widest text-steel hover:text-white transition-colors font-[family-name:var(--font-heading)]"
                >
                  Cancel
                </button>
              </div>
            )}

            {availError ? (
              <div className="mb-4">
                <LoadFailureNotice
                  what="availability requests"
                  compact
                  detail={availError}
                  onRetry={() => void loadAvailability()}
                />
              </div>
            ) : null}

            {startPacketError ? (
              <div className="mb-4">
                <LoadFailureNotice what="start packet status" compact detail={startPacketError} />
              </div>
            ) : null}

            {localCrew.length === 0 ? (
              <EmptyState
                title="No crew assigned yet."
                detail="The roster is who is booked on this project, at what day rate and kit fee. Add people with the project's + Add. Picking someone from your crew list brings their day rate and kit fee with them. Once the roster is set, Sync to call sheets adds it to every call sheet and schedule day."
              />
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full">
                  <thead>
                    <tr className="border-b border-card-border">
                      <th
                        scope="col"
                        className="text-left text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)] px-4 py-3"
                      >
                        Name
                      </th>
                      <th
                        scope="col"
                        className="text-left text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)] px-4 py-3"
                      >
                        Role
                      </th>
                      <th
                        scope="col"
                        className="text-left text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)] px-4 py-3"
                      >
                        Status
                      </th>
                      <th
                        scope="col"
                        className="text-left text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)] px-4 py-3 hidden sm:table-cell"
                      >
                        Dates
                      </th>
                      <th
                        scope="col"
                        className="text-right text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)] px-4 py-3 hidden sm:table-cell"
                      >
                        Day Rate
                      </th>
                      <th
                        scope="col"
                        className="text-right text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)] px-4 py-3 hidden sm:table-cell"
                      >
                        Kit Fee
                      </th>
                      <th
                        scope="col"
                        className="text-left text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)] px-4 py-3 hidden md:table-cell"
                      >
                        Notes
                      </th>
                      <th
                        scope="col"
                        className="text-right text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)] px-4 py-3"
                      >
                        Actions
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {localCrew.map((c) => (
                      <tr
                        key={c.id}
                        className="border-b border-card-border/50 hover:bg-white/[0.02] transition-colors"
                      >
                        <td className="px-4 py-3">
                          <span className="text-white text-sm">{c.name}</span>
                          {/* NO-DASHBOARD-THEATER Rule 5: absent until the ask
                              has actually been made. Most roster lines never
                              render this at all. */}
                          <AvailabilityLine request={availability[c.id]} />
                          {startPacket[c.id] ? (
                            <span className="mt-1 block text-[10px] uppercase tracking-widest font-[family-name:var(--font-heading)] text-muted">
                              Start packet: {startPacket[c.id].doneCount} of {startPacket[c.id].total} done
                            </span>
                          ) : null}
                        </td>
                        <td className="px-4 py-3">
                          <span className="text-chrome text-sm">{c.role}</span>
                        </td>
                        <td className="px-4 py-3">
                          <select
                            value={c.bookingStatus ?? ""}
                            onChange={(e) =>
                              handleStatusChange(
                                c.id,
                                e.target.value === ""
                                  ? null
                                  : (e.target.value as CrewBookingStatus),
                              )
                            }
                            className={`text-[10px] uppercase tracking-widest font-[family-name:var(--font-heading)] px-2 py-1 rounded border bg-transparent cursor-pointer ${
                              c.bookingStatus
                                ? STATUS_PILL_STYLES[c.bookingStatus]
                                : "bg-card-border/30 text-muted border-card-border"
                            }`}
                          >
                            <option value="">Set status</option>
                            {CREW_BOOKING_STATUSES.map((s) => (
                              <option key={s} value={s}>
                                {STATUS_LABELS[s]}
                              </option>
                            ))}
                          </select>
                        </td>
                        <td className="px-4 py-3 hidden sm:table-cell">
                          {/*
                            Booked dates come from the Bookings section below,
                            not from this row. A roster row with no booking
                            has no dates, and says so, rather than reading as
                            a booking that happens to be blank.
                          */}
                          {c.bookings && c.bookings.length > 0 ? (
                            <span className="text-chrome text-xs whitespace-nowrap">
                              {formatBookedDates(c.bookings)}
                            </span>
                          ) : c.crewMemberId ? (
                            <span className="text-muted text-[10px] uppercase tracking-widest font-[family-name:var(--font-heading)] whitespace-nowrap">
                              No dates booked
                            </span>
                          ) : (
                            <span className="text-muted/60 text-[10px] uppercase tracking-widest font-[family-name:var(--font-heading)] whitespace-nowrap">
                              Not in directory
                            </span>
                          )}
                        </td>
                        <td className="px-4 py-3 text-right hidden sm:table-cell">
                          <InlineEditableCell
                            display={c.dayRate == null ? "" : formatDollars(c.dayRate)}
                            rawValue={c.dayRate?.toString() ?? ""}
                            emptyLabel="Set rate"
                            align="right"
                            money
                            widthClass="w-24"
                            ariaLabel={`Day rate for ${c.name}`}
                            onSave={(draft) => {
                              const value = parseRateDraft(draft);
                              if (value === undefined) {
                                throw new ApiMessageError("Enter a valid amount of zero or more, or clear the field.");
                              }
                              return handleFieldSave(c.id, { dayRate: value });
                            }}
                          />
                        </td>
                        <td className="px-4 py-3 text-right hidden sm:table-cell">
                          <InlineEditableCell
                            display={c.kitFee == null ? "" : formatDollars(c.kitFee)}
                            rawValue={c.kitFee?.toString() ?? ""}
                            emptyLabel="Set fee"
                            align="right"
                            money
                            widthClass="w-24"
                            ariaLabel={`Kit fee for ${c.name}`}
                            onSave={(draft) => {
                              const value = parseRateDraft(draft);
                              if (value === undefined) {
                                throw new ApiMessageError("Enter a valid amount of zero or more, or clear the field.");
                              }
                              return handleFieldSave(c.id, { kitFee: value });
                            }}
                          />
                        </td>
                        <td className="px-4 py-3 hidden md:table-cell">
                          <InlineEditableCell
                            display={c.notes ?? ""}
                            rawValue={c.notes ?? ""}
                            emptyLabel="Add note"
                            align="left"
                            widthClass="w-full min-w-40"
                            ariaLabel={`Notes for ${c.name}`}
                            textClass="text-xs truncate max-w-xs block"
                            onSave={(draft) =>
                              handleFieldSave(c.id, { notes: draft.trim() || null })
                            }
                          />
                        </td>
                        <td className="px-4 py-3">
                          <div className="flex flex-wrap justify-end gap-2">
                            <button
                              type="button"
                              onClick={() => handleAskAvailability(c)}
                              disabled={askingCrewId === c.id}
                              title={
                                availability[c.id]
                                  ? "Email the availability request again. Same link, same history."
                                  : "Email this crew member the dates, role, and rate, and ask if they are free. Saying yes puts them on hold."
                              }
                              className="text-[10px] uppercase tracking-widest text-steel hover:underline font-[family-name:var(--font-heading)] disabled:opacity-50"
                            >
                              {askingCrewId === c.id
                                ? "Sending..."
                                : availability[c.id]
                                  ? "Re-ask"
                                  : "Ask avail"}
                            </button>
                            {availability[c.id]?.phone ? (
                              <a
                                href={buildAvailabilitySmsHref(
                                  availability[c.id].phone,
                                  buildAvailabilitySmsBody({
                                    // Every field comes off the snapshot, not the
                                    // live roster row. A rate edited after the
                                    // email went out must not make the text quote
                                    // a different number than the email and the
                                    // page the crew member is looking at.
                                    name: availability[c.id].name,
                                    role: availability[c.id].role,
                                    projectTitle: project.title,
                                    startDate: availability[c.id].startDate,
                                    endDate: availability[c.id].endDate,
                                    dayRate: availability[c.id].dayRate,
                                    url: availability[c.id].url,
                                  }),
                                )}
                                title="Text them the same link from your own phone"
                                className="text-[10px] uppercase tracking-widest text-steel hover:underline font-[family-name:var(--font-heading)]"
                              >
                                Text
                              </a>
                            ) : null}
{/*
                              A booking, not a person: `projectCrewId` names the
                              row this button sits on. crewMemberId alone is
                              ambiguous when someone is booked twice on a project
                              (two roles, two rates, nothing stops that), and
                              empty when the booking has no linked crew member at
                              all, which is a plain name-and-rate row. Both cases
                              opened a blank memo or the wrong rate; the row
                              carries name, role, day rate and kit fee, and
                              DocumentCreator already prefers the ProjectCrew
                              override over the CrewMember default.
                            */}
                            <button
                              type="button"
                              onClick={() => setTermsCrewId(c.id)}
                              title="Guaranteed hours, overtime, per diem and mileage for this person on this job"
                              className="text-[10px] uppercase tracking-widest text-steel hover:text-white transition-colors font-[family-name:var(--font-heading)]"
                            >
                              Terms
                            </button>
                            <Link
                              href={`/app/documents/new?template=crew-deal-memo&projectId=${projectId}&projectCrewId=${c.id}&crewMemberId=${c.crewMemberId ?? ""}`}
                              className="text-[10px] uppercase tracking-widest text-steel hover:text-white transition-colors font-[family-name:var(--font-heading)]"
                            >
                              Memo
                            </Link>
                            <Link
                              href={`/app/documents/new?template=crew-invoice&projectId=${projectId}&projectCrewId=${c.id}&crewMemberId=${c.crewMemberId ?? ""}`}
                              className="text-[10px] uppercase tracking-widest text-steel hover:text-white transition-colors font-[family-name:var(--font-heading)]"
                            >
                              Invoice
                            </Link>
                            {c.bookingStatus !== "paid" &&
                            c.bookingStatus !== "cancelled" ? (
                              <button
                                type="button"
                                onClick={() => handleStatusChange(c.id, "paid")}
                                className="text-[10px] uppercase tracking-widest text-steel hover:text-white transition-colors font-[family-name:var(--font-heading)]"
                              >
                                Mark paid
                              </button>
                            ) : null}
                            <button
                              type="button"
                              onClick={() => copyStartPacketLink(c.id)}
                              disabled={startPacketBusyId === c.id}
                              title="Copy the crew member's start packet link: deal memo status, W-9 status, and their contact details form"
                              className="text-[10px] uppercase tracking-widest text-steel hover:text-white transition-colors font-[family-name:var(--font-heading)] disabled:opacity-50"
                            >
                              {startPacketBusyId === c.id ? "Working..." : "Copy packet link"}
                            </button>
                            {startPacketLinked[c.id] ? (
                              <button
                                type="button"
                                onClick={() => revokeStartPacketLink(c.id)}
                                disabled={startPacketBusyId === c.id}
                                title="Revoke the start packet link so the old URL stops working"
                                className="text-red-400/60 hover:text-red-400 text-[10px] uppercase tracking-widest font-[family-name:var(--font-heading)] transition-colors disabled:opacity-50"
                              >
                                Revoke link
                              </button>
                            ) : null}
                            <button
                              onClick={() => handleRemoveCrew(c.id)}
                              className="text-red-400/60 hover:text-red-400 text-[10px] uppercase tracking-widest font-[family-name:var(--font-heading)] transition-colors"
                            >
                              Remove
                            </button>
                          </div>
                          {startPacketNotice?.crewId === c.id ? (
                            <p className="mt-1 break-all text-right text-[10px] text-muted">{startPacketNotice.message}</p>
                          ) : null}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}
      </div>

      {/*
        Booking someone below writes their roster row above (created, or
        marked booked) and adds dates to it; the route refresh re-reads both.
      */}
      <div id="project-crew-bookings" className="scroll-mt-40">
        <BookingsTab projectId={projectId} onCreated={() => onUpdate()} />
      </div>

      <TimecardsPanel
        projectId={projectId}
        crew={localCrew
          .filter((c) => c.bookingStatus !== "cancelled")
          .map((c) => ({ id: c.id, name: c.name, role: c.role }))}
      />

      {showCrewSelector && (
        <CrewSelector
          onSelectMultiple={handleCrewSelectMultiple}
          onClose={() => setShowCrewSelector(false)}
          excludeIds={existingCrewMemberIds}
        />
      )}
      {termsCrew ? (
        <CrewDealTermsDialog
          key={termsCrew.id}
          open
          onClose={() => setTermsCrewId(null)}
          projectId={projectId}
          crew={termsCrew}
          onSaved={(terms) => {
            setLocalCrew((prev) => prev.map((c) => (c.id === termsCrew.id ? { ...c, ...terms } : c)));
            onUpdate();
          }}
        />
      ) : null}
      {ConfirmDialogEl}
    </div>
  );
}

/**
 * The one line of availability state under a crew member's name. Answers the
 * only question the producer has at this stage: did they come back, and with
 * what. Renders nothing at all until the ask has been made.
 */
function AvailabilityLine({
  request,
}: {
  request: AvailabilityRequestView | undefined;
}) {
  if (!request || request.revoked) return null;

  const { text } = availabilityLineState(request);

  return (
    <span
      title={request.responseNote ?? undefined}
      className="mt-1 block text-[10px] uppercase tracking-widest font-[family-name:var(--font-heading)] text-muted"
    >
      {text}
      {request.responseNote ? " *" : ""}
    </span>
  );
}

function availabilityLineState(request: AvailabilityRequestView): {
  text: string;
} {
  // An answer outranks a bounced email: the producer may have texted the same
  // link, and a "yes" that arrived that way must not read as undelivered.
  if (request.response === "available") return { text: "Avail: yes" };
  if (request.response === "unavailable") return { text: "Avail: no" };
  if (request.response === "tentative") return { text: "Avail: tentative" };
  if (request.failed) return { text: "Avail: not delivered" };
  return {
    text: request.viewed ? "Avail: asked, opened" : "Avail: asked",
  };
}

// Accepts "$450", "1,200", "450.50". Empty clears the field to null. Returns
// undefined for input that is not a number, which callers read as "do not
// save" rather than writing a zero or a NaN over a real rate.
function parseRateDraft(draft: string): number | null | undefined {
  const cleaned = draft.replace(/[$,\s]/g, "");
  if (cleaned === "") return null;
  const amount = Number(cleaned);
  if (!Number.isFinite(amount) || amount < 0) return undefined;
  const value = parseMoney(cleaned);
  return value != null && value >= 0 ? value : undefined;
}

// Keep the draft until the server accepts it. Enter or leaving the editor
// saves; its own Save/Cancel controls do not submit as a side effect of focus.
function InlineEditableCell({
  display,
  rawValue,
  emptyLabel,
  align,
  money = false,
  widthClass,
  ariaLabel,
  textClass = "text-sm",
  onSave,
}: {
  display: string;
  rawValue: string;
  emptyLabel: string;
  align: "left" | "right";
  money?: boolean;
  widthClass: string;
  ariaLabel: string;
  textClass?: string;
  onSave: (draft: string) => Promise<void>;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState("");
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const cancelledRef = useRef(false);
  const savingRef = useRef(false);
  const helpId = useId();

  function cancel() {
    if (savingRef.current) return;
    cancelledRef.current = true;
    setSaveError(null);
    setEditing(false);
  }

  async function save() {
    if (savingRef.current || cancelledRef.current) return;
    if (draft === rawValue) {
      setEditing(false);
      return;
    }
    savingRef.current = true;
    setSaving(true);
    setSaveError(null);
    try {
      await onSave(draft);
      setEditing(false);
    } catch (error) {
      const message = displayErrorMessage(error, "Could not save this edit. Check your connection and try again.");
      setSaveError(message);
      toast.error(message);
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  }

  if (editing) {
    return (
      <div className="min-w-28 space-y-1 text-left">
        <input
          {...(money ? MONEY_INPUT_PROPS : { type: "text" as const })}
          {...(money ? { min: "0" } : {})}
          autoFocus
          value={draft}
          readOnly={saving}
          onChange={(e) => {
            if (savingRef.current) return;
            setDraft(e.target.value);
            setSaveError(null);
          }}
          onBlur={(e) => {
            if (e.currentTarget.parentElement?.contains(e.relatedTarget)) return;
            void save();
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              void save();
            } else if (e.key === "Escape") {
              e.preventDefault();
              cancel();
            }
          }}
          aria-label={ariaLabel}
          aria-describedby={helpId}
          aria-invalid={Boolean(saveError)}
          aria-busy={saving}
          className={`${widthClass} bg-transparent border border-steel/60 text-white text-sm px-2 py-1 focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60 ${align === "right" ? "ml-auto block text-right" : "text-left"}`}
        />
        <div className={`flex flex-wrap items-center gap-x-3 gap-y-1 text-[10px] uppercase tracking-widest font-[family-name:var(--font-heading)] ${align === "right" ? "justify-end" : ""}`}>
          <button
            type="button"
            onClick={() => void save()}
            disabled={saving}
            aria-label={`${saving ? "Saving" : saveError ? "Retry save" : "Save"} ${ariaLabel.toLowerCase()}`}
            className="min-h-6 py-1 text-steel hover:underline focus-visible:ring-1 focus-visible:ring-steel/60 disabled:opacity-60"
          >
            {saving ? "Saving..." : saveError ? "Retry save" : "Save"}
          </button>
          <button
            type="button"
            onClick={cancel}
            disabled={saving}
            aria-label={`Cancel ${ariaLabel.toLowerCase()}`}
            className="min-h-6 py-1 text-muted hover:underline focus-visible:ring-1 focus-visible:ring-steel/60 disabled:opacity-60"
          >
            Cancel
          </button>
        </div>
        {saveError ? (
          <p id={helpId} role="alert" className="max-w-xs text-xs leading-relaxed text-red-300">
            Not saved. {saveError} Your edit is still here.
          </p>
        ) : (
          <p id={helpId} className="text-[10px] text-muted">
            {saving ? "Waiting for the save to finish." : "Enter saves. Escape cancels."}
          </p>
        )}
      </div>
    );
  }

  return (
    <button
      type="button"
      onClick={() => {
        cancelledRef.current = false;
        setSaveError(null);
        setDraft(rawValue);
        setEditing(true);
      }}
      aria-label={ariaLabel}
      title={`Edit ${ariaLabel.toLowerCase()}`}
      className={`group/edit w-full cursor-text px-1 py-1 ${align === "right" ? "text-right" : "text-left"}`}
    >
      {display ? (
        <span
          className={`text-muted group-hover/edit:text-white transition-colors ${textClass}`}
        >
          {display}
        </span>
      ) : (
        <span className="text-[10px] uppercase tracking-widest text-muted/60 group-hover/edit:text-steel transition-colors font-[family-name:var(--font-heading)]">
          {emptyLabel}
        </span>
      )}
    </button>
  );
}

// Read-only labor-budget context strip. Surfaces categories B + C totals from
// the same shared helper BudgetTab uses, so the producer can see headroom
// without leaving the Crew tab. A missing first budget has an onboarding path;
// real read failures remain failures. Confirmed rate edits refetch synced costs.
function LaborContextBand({
  projectId,
  crewCount,
  crewBudgetVersion,
}: {
  projectId: string;
  crewCount: number;
  crewBudgetVersion: number;
}) {
  const [summary, setSummary] = useState<LaborSummary | null>(null);
  const [noBudget, setNoBudget] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [retryKey, setRetryKey] = useState(0);

  // A non-ok budget response used to resolve to null and a thrown one used to
  // set the band back to null, so a 500 hid the band exactly the way a project
  // with no labor budget does. A refetch failure also wiped a good value that
  // was already on screen, which is why this cannot stay quiet.
  useEffect(() => {
    let cancelled = false;
    async function load() {
      setLoading(true);
      setNoBudget(false);
      setSummary(null);
      setLoadError(null);
      try {
        const res = await fetch(`/api/production/projects/${projectId}/budget`, {
          credentials: "include",
        });
        if (res.status === 404) {
          if (!cancelled) setNoBudget(true);
          return;
        }
        if (!res.ok) {
          throw new ApiMessageError(
            await readApiError(res, "The labor budget could not be loaded."),
          );
        }
        const data = await res.json();
        if (cancelled) return;
        const s = laborSummary(data, data.burdenProfile);
        if (![s.laborBudget, s.workingActual, s.headroom].every(Number.isFinite)) {
          throw new ApiMessageError("The labor budget could not be read. Try loading it again.");
        }
        setSummary(s.laborBudget > 0 ? s : null);
        setLoadError(null);
      } catch (error) {
        if (cancelled) return;
        setSummary(null);
        setLoadError(loadFailureMessage(error, "the labor budget"));
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, [projectId, crewCount, crewBudgetVersion, retryKey]);

  if (loading) {
    return <p role="status" className="text-xs text-muted">Loading labor budget...</p>;
  }

  if (loadError) {
    return (
      <LoadFailureNotice
        what="the labor budget"
        compact
        detail={loadError}
        onRetry={() => setRetryKey((k) => k + 1)}
      />
    );
  }

  if (noBudget) {
    return (
      <EmptyState
        title="No budget yet for this project."
        detail="You can still add crew here. In Budget, choose Create Blank Budget, or Import from Estimate when an existing estimate is available."
        action={{ label: "Open Budget", href: `/app/production/projects/${projectId}?tab=budget` }}
      />
    );
  }

  if (!summary) return null;

  const headroomTone =
    summary.headroomState === "over"
      ? "text-red-400"
      : summary.headroomState === "tight"
        ? "text-amber-300"
        : "text-green-400";

  const headroomDisplay =
    summary.headroom < 0
      ? `-${formatCurrency(Math.abs(summary.headroom))}`
      : formatCurrency(summary.headroom);

  return (
    <Link
      href={`/app/production/projects/${projectId}?tab=budget`}
      className="dashboard-card block group"
      aria-label="View labor budget on Budget tab"
    >
      <div className="dashboard-card-body flex flex-wrap items-baseline gap-x-6 gap-y-2">
        <span className="text-[10px] uppercase tracking-widest text-steel font-[family-name:var(--font-heading)]">
          Labor budget
        </span>
        <BandTile label="Budget" value={formatCurrency(summary.laborBudget)} />
        {summary.hasWorkingActual && (
          <BandTile
            label="Actual so far"
            value={formatCurrency(summary.workingActual)}
          />
        )}
        <BandTile
          label="Left in budget"
          value={headroomDisplay}
          tone={headroomTone}
        />
        <span className="ml-auto text-[10px] uppercase tracking-widest text-muted group-hover:text-white transition-colors font-[family-name:var(--font-heading)]">
          View budget →
        </span>
      </div>
    </Link>
  );
}

function BandTile({
  label,
  value,
  tone,
}: {
  label: string;
  value: string;
  tone?: string;
}) {
  return (
    <span className="inline-flex items-baseline gap-1.5">
      <span className="text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)]">
        {label}
      </span>
      <span className={`text-sm tabular-nums ${tone ?? "text-white"}`}>
        {value}
      </span>
    </span>
  );
}
