"use client";

/* eslint-disable react-hooks/set-state-in-effect --
   GLM Admin clone (module 3): the donor's init-from-props / fetch-into-state
   effects are kept VERBATIM; PE's stricter compiler rule flags the pattern.
   Revisit per-component when the clone stabilizes. */


import { useState, useEffect, useCallback, useRef } from "react";
import Image from "next/image";
import Link from "next/link";
import { toast } from "sonner";
import { LoadFailureNotice } from "@/components/app/LoadFailureNotice";
import { EmptyState } from "@/components/app/EmptyState";
import {
  ApiMessageError,
  displayErrorMessage,
  readApiError,
} from "@/lib/safe-error";
import { loadFailureMessage } from "@/lib/failure-honesty";
import TierBadge from "@/components/admin/production/TierBadge";
import BookingStatusBadge from "@/components/admin/production/BookingStatusBadge";
import DeliverableStatusBadge from "@/components/admin/production/DeliverableStatusBadge";
import DeliverableStatusPipeline from "@/components/admin/production/DeliverableStatusPipeline";
import CastSelector from "@/components/admin/production/CastSelector";
import type { CastMemberOption } from "@/components/admin/production/CastSelector";
import { DELIVERABLE_FORMAT_CONFIG, RELEASE_FORM_STATUS_CONFIG, roleTypeLabel } from "@/lib/cast-types";
import { CALL_SHEET_STATUSES } from "@/lib/production-types";
import { paperChipColor } from "@/lib/paper-chip-colors";
import CastBotPanel from "@/components/cast/CastBotPanel";
import DialogShell from "@/components/admin/DialogShell";
import { SourceRow, sheetActionClasses, sheetPrimaryClasses } from "@/components/admin/AddSheetParts";
import AssistRow, { type AssistItem } from "@/components/admin/ai/AssistRow";
import BookingsTab from "./BookingsTab";
import { formatTime } from "@/lib/printable-helpers";

// Shape returned by GET /api/production/projects/[id]/cast/suggestions. That
// endpoint is owned by a different lane; declared locally so this file
// typechecks whether or not the route (or a lib type for it) exists yet.
interface CastSuggestionsResponse {
  items: {
    castMemberId: string;
    name: string;
    photoUrl: string | null;
    instagramHandle: string | null;
    followerCount: number | null;
    projectCount: number;
    lastBooked: string | null;
    reason: string;
  }[];
}

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

interface ProjectCastEntry {
  id: string;
  roleType: string;
  characterName: string | null;
  bookingStatus: string;
  releaseFormStatus: string;
  dayRate: number | null;
  castMember: {
    id: string;
    name: string;
    photoUrl: string | null;
    instagramHandle: string | null;
    influencerTier: string;
    followerCount: number | null;
  };
}

interface TalentCallSheet {
  id: string;
  shootDate: string | null;
  locationName: string | null;
  generalCallTime: string | null;
  status: string;
  _count?: { talentCalls?: number };
}

interface Deliverable {
  id: string;
  platform: string;
  format: string;
  description: string | null;
  draftDueDate: string | null;
  goLiveDate: string | null;
  status: string;
  projectCast: {
    castMember: {
      id: string;
      name: string;
    };
  };
}

interface CastTabProps {
  projectId: string;
}

// ---------------------------------------------------------------------------
// Small helpers
// ---------------------------------------------------------------------------

function Avatar({ name, photoUrl }: { name: string; photoUrl: string | null }) {
  if (photoUrl) {
    return (
      <Image
        src={photoUrl}
        alt={name}
        width={32}
        height={32}
        unoptimized
        className="w-8 h-8 rounded-full object-cover shrink-0"
      />
    );
  }
  return (
    <div className="w-8 h-8 rounded-full bg-white/10 flex items-center justify-center shrink-0">
      <span className="text-xs text-muted font-[family-name:var(--font-heading)] uppercase">
        {name.charAt(0)}
      </span>
    </div>
  );
}

function formatDate(iso: string | null) {
  if (!iso) return "";
  const d = new Date(iso);
  return d.toLocaleDateString("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  });
}

function formatLabel(value: string, config: readonly { value: string; label: string }[]) {
  return config.find((c) => c.value === value)?.label ?? value;
}

function ReleaseFormChip({ status }: { status: string }) {
  const config = RELEASE_FORM_STATUS_CONFIG.find((c) => c.value === status);
  const color = paperChipColor(config?.color ?? "#707070");
  const label = config?.label ?? status;
  return (
    <span
      className="inline-flex items-center px-2 py-0.5 text-[10px] uppercase tracking-widest font-[family-name:var(--font-heading)] rounded-full"
      style={{ backgroundColor: `${color}20`, color }}
    >
      {label}
    </span>
  );
}

// ---------------------------------------------------------------------------
// Section 1: Roster
// ---------------------------------------------------------------------------

function RemoveCastInline({
  name,
  onConfirm,
}: {
  name: string;
  onConfirm: () => void | Promise<void>;
}) {
  const [confirming, setConfirming] = useState(false);
  const [pending, setPending] = useState(false);

  if (!confirming) {
    return (
      <button
        type="button"
        aria-label={`Remove ${name} from project`}
        onClick={() => setConfirming(true)}
        className="text-[10px] uppercase tracking-widest text-muted hover:text-red-300 underline underline-offset-2 font-[family-name:var(--font-heading)] transition-colors"
      >
        Remove
      </button>
    );
  }

  return (
    <span className="flex items-center gap-1.5">
      <button
        type="button"
        disabled={pending}
        onClick={async () => {
          setPending(true);
          await onConfirm();
          // A remove that failed leaves the row in place, so the control has to
          // come back rather than sit on "Removing..." for the rest of the day.
          setPending(false);
          setConfirming(false);
        }}
        className="text-[10px] uppercase tracking-widest bg-red-500/20 text-red-200 border border-red-500/40 hover:bg-red-500/30 px-2 py-0.5 rounded-sm font-[family-name:var(--font-heading)] transition-colors disabled:opacity-50"
      >
        {pending ? "Removing..." : "Confirm"}
      </button>
      <button
        type="button"
        disabled={pending}
        onClick={() => setConfirming(false)}
        className="text-[10px] uppercase tracking-widest text-muted hover:text-chrome font-[family-name:var(--font-heading)] transition-colors disabled:opacity-50"
      >
        Dismiss
      </button>
    </span>
  );
}

function RosterSection({
  projectId,
  refreshKey,
}: {
  projectId: string;
  refreshKey: number;
}) {
  const [roster, setRoster] = useState<ProjectCastEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [showSelector, setShowSelector] = useState(false);
  const [addSheetOpen, setAddSheetOpen] = useState(false);
  const [addingId, setAddingId] = useState<string | null>(null);

  // A 500 here used to skip the catch entirely and leave the roster at [], so
  // a project with cast on it rendered "No cast assigned yet." and an invite to
  // add the people who were already booked.
  // The failure clears on success rather than at the top of the call: this runs
  // again after every add, and blanking the notice first would flash "No cast
  // assigned yet." over a roster that is only unknown, not empty.
  const fetchRoster = useCallback(async () => {
    try {
      const res = await fetch(`/api/production/projects/${projectId}/cast`);
      if (!res.ok) {
        throw new ApiMessageError(
          await readApiError(res, "The cast roster could not be loaded."),
        );
      }
      const data = await res.json();
      setRoster(data);
      setLoadError(null);
    } catch (error) {
      setLoadError(loadFailureMessage(error, "the cast roster"));
    } finally {
      setLoading(false);
    }
  }, [projectId]);

  // Re-fetch when CastBot mutates the roster (refreshKey bumps from parent).
  useEffect(() => {
    fetchRoster();
  }, [fetchRoster, refreshKey]);

  // Cast suggestions row: the people this workspace books most for a role
  // like this one. An aid, not a record, so a non-ok response or a network
  // failure just leaves the row empty rather than surfacing an error. The
  // request counter guards against an in-flight response landing after a
  // newer one already resolved.
  const [suggestLoading, setSuggestLoading] = useState(false);
  const [suggestItems, setSuggestItems] = useState<AssistItem[]>([]);
  const suggestRequestRef = useRef(0);

  const loadCastSuggestions = useCallback(async () => {
    const requestId = ++suggestRequestRef.current;
    setSuggestLoading(true);
    try {
      const res = await fetch(
        `/api/production/projects/${projectId}/cast/suggestions`,
        { credentials: "include" },
      );
      if (!res.ok) {
        if (suggestRequestRef.current === requestId) setSuggestItems([]);
        return;
      }
      const data: CastSuggestionsResponse = await res.json();
      if (suggestRequestRef.current !== requestId) return;
      const rawItems = Array.isArray(data?.items) ? data.items : [];
      const items: AssistItem[] = rawItems.slice(0, 6).map((suggestion) => {
        const hint =
          typeof suggestion.followerCount === "number" &&
          suggestion.followerCount > 0
            ? `${new Intl.NumberFormat("en-US", {
                notation: "compact",
              }).format(suggestion.followerCount)} followers`
            : suggestion.projectCount > 1
              ? `${suggestion.projectCount} jobs`
              : undefined;
        return {
          key: `cast:${suggestion.castMemberId}`,
          label: suggestion.name,
          hint,
          reason: suggestion.reason,
          onApply: async () => {
            await handleSelect({
              id: suggestion.castMemberId,
              name: suggestion.name,
              instagramHandle: suggestion.instagramHandle,
              tiktokHandle: null,
              influencerTier: "",
              followerCount: suggestion.followerCount,
              photoUrl: suggestion.photoUrl,
            });
          },
        };
      });
      setSuggestItems(items);
    } catch {
      // failure-honesty: silent because the suggestion row is an aid, not a
      // record; an empty row is its honest state and the roster is
      // untouched.
      if (suggestRequestRef.current === requestId) setSuggestItems([]);
    } finally {
      if (suggestRequestRef.current === requestId) setSuggestLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectId]);

  useEffect(() => {
    void loadCastSuggestions();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectId, roster.length]);

  async function handleSelect(castMember: CastMemberOption) {
    setAddingId(castMember.id);
    try {
      const res = await fetch(`/api/production/projects/${projectId}/cast`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ castMemberId: castMember.id, roleType: "PRINCIPAL" }),
      });
      if (!res.ok) {
        throw new ApiMessageError(
          await readApiError(
            res,
            `Could not add ${castMember.name} to the project. Try again.`,
          ),
        );
      }
      await fetchRoster();
    } catch (err) {
      toast.error(
        displayErrorMessage(
          err,
          `Could not add ${castMember.name} to the project. Try again.`,
        ),
      );
    } finally {
      setAddingId(null);
    }
  }

  async function handleRemove(projectCastId: string) {
    try {
      const res = await fetch(
        `/api/production/projects/${projectId}/cast/${projectCastId}`,
        { method: "DELETE", credentials: "include" },
      );
      if (!res.ok) {
        throw new ApiMessageError(
          await readApiError(res, "Could not remove that cast member. Try again."),
        );
      }
      setRoster((prev) => prev.filter((r) => r.id !== projectCastId));
    } catch (err) {
      toast.error(
        displayErrorMessage(err, "Could not remove that cast member. Try again."),
      );
    }
  }

  const excludeIds = roster.map((r) => r.castMember.id);

  return (
    <div className="dashboard-card">
      <div className="dashboard-card-header">
        <h2 className="text-xs uppercase tracking-widest text-white font-[family-name:var(--font-heading)]">
          Cast {roster.length > 0 && <span className="text-muted">({roster.length})</span>}
        </h2>
        <button type="button" hidden data-project-add-door onClick={() => setAddSheetOpen(true)} />
      </div>
      {/* One door for every way talent comes onto the job: someone in your
          talent list, someone new, CastBot, or a date booking further down the
          tab. Each row opens the same selector, page or section as before. */}
      <DialogShell
        open={addSheetOpen}
        onClose={() => setAddSheetOpen(false)}
        title="Add cast"
        description="Pick how this person comes onto the job."
      >
        <ul className="divide-y divide-card-border">
          <SourceRow
            name="From your talent"
            detail="Pick someone already in your talent list."
            action={
              <button
                type="button"
                onClick={() => {
                  setAddSheetOpen(false);
                  setShowSelector(true);
                }}
                className={sheetPrimaryClasses}
              >
                Pick from list
              </button>
            }
          />
          <SourceRow
            name="Someone new"
            detail="Add them to your talent list first, then attach them here."
            action={
              <Link href="/app/production/cast/new" className={sheetActionClasses}>
                New talent
              </Link>
            }
          />
          <SourceRow
            name="Ask CastBot"
            detail="Describe the role and let CastBot find and attach talent."
            action={
              <button
                type="button"
                onClick={() => {
                  setAddSheetOpen(false);
                  document.getElementById("project-castbot")?.scrollIntoView({ behavior: "smooth", block: "start" });
                }}
                className={sheetActionClasses}
              >
                Go to CastBot
              </button>
            }
          />
          <SourceRow
            name="Book someone for dates"
            detail="Hold or book talent against shoot dates."
            action={
              <button
                type="button"
                onClick={() => {
                  setAddSheetOpen(false);
                  document.getElementById("project-cast-bookings")?.scrollIntoView({ behavior: "smooth", block: "start" });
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
      <div className="dashboard-card-body">
        {loading ? (
          <p className="text-muted text-sm">Loading cast...</p>
        ) : loadError ? (
          <LoadFailureNotice
            what="the cast roster"
            detail={loadError}
            onRetry={() => void fetchRoster()}
          />
        ) : roster.length === 0 ? (
          <EmptyState
            title="No cast assigned yet."
            detail="Cast members live in your talent database, and Add cast attaches one to this project. Booking status, release forms, call times and deliverables all hang off that attachment, so nothing else on this tab fills in until the roster does."
          />
        ) : (
          <div className="space-y-2">
            {roster.map((entry) => (
              // Below sm the name takes the first line and the status badges wrap
              // on the next, under the name. Side by side, the unshrinkable badge
              // group crushed the name link to 0px on a phone and ran off the page.
              <div
                key={entry.id}
                className="flex items-center gap-3 p-3 border border-card-border/50 hover:border-card-border transition-colors max-sm:flex-wrap"
              >
                <Link
                  href={`/app/production/cast/${entry.castMember.id}`}
                  className="flex items-center gap-3 flex-1 min-w-0 max-sm:basis-full"
                >
                  <Avatar
                    name={entry.castMember.name}
                    photoUrl={entry.castMember.photoUrl}
                  />
                  <div className="flex-1 min-w-0">
                    <div className="text-sm text-white">{entry.castMember.name}</div>
                    <div className="text-[10px] text-muted mt-0.5">
                      {entry.characterName ? (
                        <span className="text-chrome">as {entry.characterName}</span>
                      ) : (
                        <span>{roleTypeLabel(entry.roleType)}</span>
                      )}
                    </div>
                  </div>
                </Link>
                <div className="flex items-center gap-2 shrink-0 flex-wrap justify-end max-sm:shrink max-sm:justify-start max-sm:pl-11">
                  <TierBadge tier={entry.castMember.influencerTier} />
                  <BookingStatusBadge status={entry.bookingStatus} />
                  <ReleaseFormChip status={entry.releaseFormStatus} />
                  {entry.dayRate != null && (
                    <span className="text-sm text-steel">${entry.dayRate}/day</span>
                  )}
                  <RemoveCastInline
                    name={entry.castMember.name}
                    onConfirm={() => handleRemove(entry.id)}
                  />
                </div>
              </div>
            ))}
          </div>
        )}
        {addingId && (
          <p className="text-muted text-xs mt-2 font-[family-name:var(--font-heading)] uppercase tracking-widest">
            Adding...
          </p>
        )}
      </div>

      {showSelector && (
        <CastSelector
          excludeIds={excludeIds}
          onSelect={handleSelect}
          onClose={() => setShowSelector(false)}
        />
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Section 2: Talent Call Sheets
// ---------------------------------------------------------------------------

function TalentCallSheetsSection({ projectId }: { projectId: string }) {
  const [callSheets, setCallSheets] = useState<TalentCallSheet[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  // The old "404 = API not built yet: stay empty, no error" tolerance is spent:
  // app/api/production/talent-callsheets/route.ts ships, so any non-ok status
  // here is a real failure and used to render as "No talent call sheets yet."
  const load = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const res = await fetch(
        `/api/production/talent-callsheets?projectId=${projectId}`
      );
      if (!res.ok) {
        throw new ApiMessageError(
          await readApiError(res, "Talent call sheets could not be loaded."),
        );
      }
      const data = await res.json();
      setCallSheets(data);
    } catch (error) {
      setLoadError(loadFailureMessage(error, "talent call sheets"));
    } finally {
      setLoading(false);
    }
  }, [projectId]);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <div className="dashboard-card">
      <div className="dashboard-card-header">
        <h2 className="text-xs uppercase tracking-widest text-white font-[family-name:var(--font-heading)]">
          Talent Call Sheets
        </h2>
        <Link
          href={`/app/production/projects/${projectId}/talent-callsheets/new`}
          className="ml-auto text-[10px] uppercase tracking-widest text-steel hover:text-white transition-colors font-[family-name:var(--font-heading)]"
        >
          + New Talent Call Sheet
        </Link>
      </div>
      <div className="dashboard-card-body">
        {loading ? (
          <p className="text-muted text-sm">Loading talent call sheets...</p>
        ) : loadError ? (
          <LoadFailureNotice
            what="talent call sheets"
            detail={loadError}
            onRetry={() => void load()}
          />
        ) : callSheets.length === 0 ? (
          <EmptyState
            title="No talent call sheets yet."
            detail="The talent call sheet is the version that goes to cast, not to crew: their call time, the holding area, wardrobe and meal notes, and the entrance they use. It is a separate sheet from the crew call sheet on the Call Sheets tab, so a shoot day usually has one of each."
            action={{
              label: "New talent call sheet",
              href: `/app/production/projects/${projectId}/talent-callsheets/new`,
            }}
          />
        ) : (
          <div className="space-y-2">
            {callSheets.map((cs) => (
              <Link
                key={cs.id}
                href={`/app/production/projects/${projectId}/talent-callsheets/${cs.id}`}
                className="flex items-center justify-between p-3 border border-card-border/50 hover:border-card-border transition-colors"
              >
                <div>
                  <span className="text-white text-sm">{formatDate(cs.shootDate)}</span>
                  {cs.locationName && (
                    <span className="text-muted text-xs ml-3">{cs.locationName}</span>
                  )}
                  <p className="text-muted text-[10px] mt-0.5">
                    {cs.generalCallTime ? `Call: ${formatTime(cs.generalCallTime)}` : "No call time set"}
                    {" | "}
                    {cs._count?.talentCalls ?? 0} talent
                  </p>
                </div>
                <span
                  className="inline-flex items-center px-2.5 py-0.5 text-[10px] uppercase tracking-widest font-[family-name:var(--font-heading)] rounded-full"
                  style={{ backgroundColor: "#4a556020", color: "#4a5560" }}
                >
                  {formatLabel(cs.status, CALL_SHEET_STATUSES)}
                </span>
              </Link>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Section 3: Deliverables
// ---------------------------------------------------------------------------

function DeliverablesSection({ projectId }: { projectId: string }) {
  const [deliverables, setDeliverables] = useState<Deliverable[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [activeFilter, setActiveFilter] = useState<string | null>(null);

  // app/api/production/deliverables/route.ts ships, so the old 404 tolerance is
  // gone: a failed load has to say so instead of drawing an empty pipeline that
  // reads as "nothing is due".
  const load = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const res = await fetch(
        `/api/production/deliverables?projectId=${projectId}`
      );
      if (!res.ok) {
        throw new ApiMessageError(
          await readApiError(res, "Deliverables could not be loaded."),
        );
      }
      const data = await res.json();
      setDeliverables(data);
    } catch (error) {
      setLoadError(loadFailureMessage(error, "deliverables"));
    } finally {
      setLoading(false);
    }
  }, [projectId]);

  useEffect(() => {
    void load();
  }, [load]);

  const filtered = activeFilter
    ? deliverables.filter((d) => d.status === activeFilter)
    : deliverables;

  // Build counts for the pipeline
  const counts: Record<string, number> = {};
  for (const d of deliverables) {
    counts[d.status] = (counts[d.status] ?? 0) + 1;
  }

  // Group filtered deliverables by cast member name
  const grouped: Record<string, Deliverable[]> = {};
  for (const d of filtered) {
    const key = d.projectCast?.castMember?.name ?? "Unassigned";
    if (!grouped[key]) grouped[key] = [];
    grouped[key].push(d);
  }

  return (
    <div className="dashboard-card">
      <div className="dashboard-card-header">
        <h2 className="text-xs uppercase tracking-widest text-white font-[family-name:var(--font-heading)]">
          Deliverables
        </h2>
        <Link
          href={`/app/production/projects/${projectId}?tab=media`}
          className="ml-auto text-[10px] uppercase tracking-widest text-steel hover:text-white transition-colors font-[family-name:var(--font-heading)]"
        >
          View All Deliverables
        </Link>
      </div>
      <div className="dashboard-card-body">
        {loading ? (
          <p className="text-muted text-sm">Loading deliverables...</p>
        ) : loadError ? (
          <LoadFailureNotice
            what="deliverables"
            detail={loadError}
            onRetry={() => void load()}
          />
        ) : deliverables.length === 0 ? (
          <EmptyState
            title="No deliverables yet."
            detail="Deliverables are added on the Media tab, not here. This panel is the cast-facing read of the same list: it groups each deliverable under the cast member it is assigned to, so you can see who still owes what."
            action={{
              label: "Media tab",
              href: `/app/production/projects/${projectId}?tab=media`,
            }}
          />
        ) : (
          <div className="space-y-4">
            {/* Status Pipeline */}
            <DeliverableStatusPipeline
              counts={counts}
              activeFilter={activeFilter}
              onFilter={setActiveFilter}
            />

            {/* Grouped rows */}
            {Object.entries(grouped).map(([castMemberName, items]) => (
              <div key={castMemberName}>
                <p className="text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)] mb-2">
                  {castMemberName}
                </p>
                <div className="space-y-1">
                  {items.map((d) => (
                    <div
                      key={d.id}
                      className="flex items-center gap-3 p-3 border border-card-border/50"
                    >
                      <div className="flex-1 min-w-0">
                        <div className="text-sm text-white">
                          {d.format
                            ? formatLabel(d.format, DELIVERABLE_FORMAT_CONFIG)
                            : ""}
                        </div>
                        {d.description && (
                          <p className="text-[10px] text-muted mt-0.5 truncate">
                            {d.description}
                          </p>
                        )}
                        <p className="text-[10px] text-muted/70 mt-0.5">
                          Draft: {formatDate(d.draftDueDate)}
                          {" | "}
                          Live: {formatDate(d.goLiveDate)}
                        </p>
                      </div>
                      <DeliverableStatusBadge status={d.status} />
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Main CastTab export
// ---------------------------------------------------------------------------

export default function CastTab({ projectId }: CastTabProps) {
  // refreshKey bumps when CastBot mutates the roster (add_cast_to_project,
  // update_cast_status). Forces RosterSection to re-fetch so the panel and
  // the page stay in sync.
  const [refreshKey, setRefreshKey] = useState(0);
  const handleCastMutated = useCallback(() => {
    setRefreshKey((k) => k + 1);
  }, []);

  return (
    <div className="space-y-6">
      <div id="project-castbot" className="scroll-mt-40" aria-hidden="true" />
      <CastBotPanel projectId={projectId} onCastMutated={handleCastMutated} />
      <RosterSection projectId={projectId} refreshKey={refreshKey} />
      <TalentCallSheetsSection projectId={projectId} />
      <DeliverablesSection projectId={projectId} />
      <div id="project-cast-bookings" className="scroll-mt-40" aria-hidden="true" />
      <BookingsTab projectId={projectId} />
    </div>
  );
}
