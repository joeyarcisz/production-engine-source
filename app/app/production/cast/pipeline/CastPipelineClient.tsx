"use client";

/* eslint-disable react-hooks/set-state-in-effect --
   The pipeline load is the fetch-into-state effect this page already used; it
   now carries a load-failure state so a 500 stops reading as an empty
   pipeline, and all of its writes happen in promise continuations. Same
   suppression the other production clients use for this pattern. */

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import Image from "next/image";
import { toast } from "sonner";
import { BOOKING_STATUS_CONFIG, roleTypeLabel } from "@/lib/cast-types";
import { LoadFailureNotice } from "@/components/app/LoadFailureNotice";
import { loadFailureMessage } from "@/lib/failure-honesty";
import { ApiMessageError, readApiError } from "@/lib/safe-error";

interface PipelineCastMember {
  id: string;
  name: string;
  photoUrl: string | null;
  instagramHandle: string | null;
  tiktokHandle: string | null;
  youtubeHandle: string | null;
  xHandle: string | null;
  influencerTier: string;
  unionStatus: string;
}

interface PipelineProject {
  id: string;
  title: string;
  phase: string;
}

interface PipelineRow {
  id: string;
  bookingStatus: string;
  roleType: string;
  characterName: string | null;
  dayRate: number | null;
  totalFee: number | null;
  updatedAt: string;
  daysSinceUpdate: number;
  stalled: boolean;
  project: PipelineProject;
  castMember: PipelineCastMember;
}

const COLUMN_ORDER = [
  "SCOUTED",
  "CONTACTED",
  "NEGOTIATING",
  "BOOKED",
  "CONFIRMED",
] as const;

const COLOR_BY_STATUS = Object.fromEntries(
  BOOKING_STATUS_CONFIG.map((c) => [c.value, c.color]),
);

const LABEL_BY_STATUS = Object.fromEntries(
  BOOKING_STATUS_CONFIG.map((c) => [c.value, c.label]),
);

function getHandle(m: PipelineCastMember): string | null {
  if (m.instagramHandle) return `@${m.instagramHandle}`;
  if (m.tiktokHandle) return `@${m.tiktokHandle}`;
  if (m.youtubeHandle) return `@${m.youtubeHandle}`;
  if (m.xHandle) return `@${m.xHandle}`;
  return null;
}

function Avatar({ name, photoUrl }: { name: string; photoUrl: string | null }) {
  if (photoUrl) {
    return (
      <Image
        src={photoUrl}
        alt={name}
        width={28}
        height={28}
        unoptimized
        className="w-7 h-7 rounded-full object-cover shrink-0"
      />
    );
  }
  return (
    <div className="w-7 h-7 rounded-full bg-white/10 flex items-center justify-center shrink-0">
      <span className="text-[10px] text-muted font-[family-name:var(--font-heading)] uppercase">
        {name.charAt(0)}
      </span>
    </div>
  );
}

export default function CastPipelineClient() {
  const [rows, setRows] = useState<PipelineRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [stalledOnly, setStalledOnly] = useState(false);

  // A failed load used to fall through `r.ok ? r.json() : { rows: [] }` into an
  // empty board: five columns each reading "Nothing here", byte-identical to a
  // pipeline with nobody in it. A producer checking whether anyone was still
  // unconfirmed read "no bookings" when the real answer was "we do not know".
  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/production/cast/pipeline", { credentials: "include" });
      if (!res.ok) {
        throw new ApiMessageError(
          await readApiError(res, "The casting pipeline could not be loaded."),
        );
      }
      const data: { rows?: PipelineRow[] } = await res.json();
      setRows(data.rows ?? []);
      setLoadError(null);
    } catch (error) {
      setRows([]);
      setLoadError(loadFailureMessage(error, "the casting pipeline"));
    } finally {
      setLoading(false);
    }
  }, []);

  const retryLoad = useCallback(() => {
    setLoading(true);
    void load();
  }, [load]);

  useEffect(() => {
    void load();
  }, [load]);

  const visible = useMemo(
    () => (stalledOnly ? rows.filter((r) => r.stalled) : rows),
    [rows, stalledOnly],
  );

  const groupedByStatus = useMemo(() => {
    const map = new Map<string, PipelineRow[]>();
    for (const status of COLUMN_ORDER) {
      map.set(status, []);
    }
    for (const r of visible) {
      const list = map.get(r.bookingStatus);
      if (list) list.push(r);
    }
    return map;
  }, [visible]);

  const stalledCount = useMemo(
    () => rows.filter((r) => r.stalled).length,
    [rows],
  );

  // The card jumped columns the moment the producer picked a status, and a
  // failed PATCH quietly slid it back. A silent revert reads as a mis-click on
  // a select, so the producer tries again instead of learning the write failed.
  // The revert is right here (nothing they authored is lost by it) but it is
  // not enough on its own.
  async function handleAdvance(row: PipelineRow, next: string) {
    setRows((prev) =>
      prev.map((r) =>
        r.id === row.id ? { ...r, bookingStatus: next, stalled: false } : r,
      ),
    );
    try {
      const res = await fetch(
        `/api/production/projects/${row.project.id}/cast/${row.id}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          credentials: "include",
          body: JSON.stringify({ bookingStatus: next }),
        },
      );
      if (!res.ok) throw new Error("Booking status update failed");
    } catch {
      setRows((prev) =>
        prev.map((r) =>
          r.id === row.id
            ? { ...r, bookingStatus: row.bookingStatus, stalled: row.stalled }
            : r,
        ),
      );
      toast.error(
        `Could not move ${row.castMember.name} to ${LABEL_BY_STATUS[next] ?? next}. The card moved back. Try again.`,
        { id: "cast-pipeline-advance" },
      );
    }
  }

  if (loading) {
    return <div className="p-6 text-muted text-sm">Loading pipeline...</div>;
  }

  return (
    <div className="admin-paper p-4 sm:p-6 space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div className="flex items-center gap-4">
          <h1 className="text-xs uppercase tracking-widest text-white font-[family-name:var(--font-heading)]">
            Casting Pipeline
          </h1>
          {!loadError && (
            <span className="text-muted text-[10px] uppercase tracking-widest font-[family-name:var(--font-heading)]">
              {visible.length} bookings
            </span>
          )}
        </div>
        <div className="flex items-center gap-3">
          {!loadError && (
          <label
            className={`flex items-center gap-2 text-[10px] uppercase tracking-widest font-[family-name:var(--font-heading)] cursor-pointer px-3 py-1.5 rounded border ${
              stalledOnly
                ? "bg-red-500/30 text-red-100 border-red-500/60"
                : stalledCount > 0
                  ? "bg-red-500/10 text-red-300 border-red-500/40 hover:bg-red-500/20"
                  : "bg-transparent text-muted border-card-border"
            }`}
          >
            <input
              type="checkbox"
              checked={stalledOnly}
              onChange={(e) => setStalledOnly(e.target.checked)}
              className="accent-red-400"
            />
            Stalled only
            {stalledCount > 0 && (
              <span
                className={`text-[9px] px-1.5 py-0.5 rounded ${
                  stalledOnly ? "bg-red-100 text-red-700" : "bg-red-500/30"
                }`}
              >
                {stalledCount}
              </span>
            )}
          </label>
          )}
          <Link
            href="/app/production/cast"
            className="text-[10px] uppercase tracking-widest text-muted hover:text-steel transition-colors font-[family-name:var(--font-heading)]"
          >
            Roster view →
          </Link>
        </div>
      </div>

      {/* The notice replaces the whole kanban on a failed load. The per-column
          "Nothing here" copy below is left alone; it is correct for a column
          that really is empty, and that is exactly what it must stop meaning
          when the request failed. */}
      {loadError && (
        <LoadFailureNotice
          what="the casting pipeline"
          detail={loadError}
          onRetry={retryLoad}
          className="max-w-xl"
        />
      )}

      {/* Kanban */}
      {!loadError && (
      <div className="grid grid-cols-1 md:grid-cols-3 lg:grid-cols-5 gap-3">
        {COLUMN_ORDER.map((status) => {
          const items = groupedByStatus.get(status) ?? [];
          const color = COLOR_BY_STATUS[status] ?? "#707070";
          return (
            <div
              key={status}
              className="border border-card-border bg-card/40 rounded-sm overflow-hidden flex flex-col min-h-[300px]"
            >
              <div
                className="border-b border-card-border px-3 py-2 flex items-center justify-between"
                style={{ borderTop: `2px solid ${color}` }}
              >
                <div className="text-[10px] uppercase tracking-widest font-[family-name:var(--font-heading)] text-white">
                  {LABEL_BY_STATUS[status] ?? status}
                </div>
                <span className="text-[10px] text-muted">{items.length}</span>
              </div>
              <div className="flex-1 p-2 space-y-2 overflow-y-auto">
                {items.length === 0 ? (
                  <div className="text-[10px] text-muted/60 italic px-2 py-3">
                    Nothing here
                  </div>
                ) : (
                  items.map((row) => (
                    <PipelineCard
                      key={row.id}
                      row={row}
                      onAdvance={(next) => handleAdvance(row, next)}
                    />
                  ))
                )}
              </div>
            </div>
          );
        })}
      </div>
      )}

      {/* Cancelled section: separate so it doesn't steal column real estate */}
      {!loadError && rows.some((r) => r.bookingStatus === "CANCELLED") && (
        <div className="border border-card-border bg-card/40 rounded-sm">
          <div className="border-b border-card-border px-3 py-2">
            <div className="text-[10px] uppercase tracking-widest font-[family-name:var(--font-heading)] text-muted">
              Cancelled (
              {rows.filter((r) => r.bookingStatus === "CANCELLED").length})
            </div>
          </div>
          <div className="p-2 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
            {rows
              .filter((r) => r.bookingStatus === "CANCELLED")
              .map((row) => (
                <PipelineCard
                  key={row.id}
                  row={row}
                  onAdvance={(next) => handleAdvance(row, next)}
                />
              ))}
          </div>
        </div>
      )}
    </div>
  );
}

function PipelineCard({
  row,
  onAdvance,
}: {
  row: PipelineRow;
  onAdvance: (next: string) => void;
}) {
  const handle = getHandle(row.castMember);
  const updatedDays = row.daysSinceUpdate;

  return (
    <div
      className={`border rounded-sm p-2.5 bg-black/40 hover:bg-black/60 transition-colors ${
        row.stalled ? "border-red-500/50" : "border-card-border"
      }`}
    >
      <div className="flex items-start gap-2">
        <Avatar name={row.castMember.name} photoUrl={row.castMember.photoUrl} />
        <div className="flex-1 min-w-0">
          <Link
            href={`/app/production/cast/${row.castMember.id}`}
            className="text-white text-sm font-medium hover:underline truncate block"
          >
            {row.castMember.name}
          </Link>
          {handle && (
            <div className="text-[10px] text-muted truncate">{handle}</div>
          )}
        </div>
      </div>
      <div className="mt-2 space-y-1">
        <Link
          href={`/app/production/projects/${row.project.id}?tab=cast`}
          className="text-[10px] text-chrome hover:text-steel transition-colors block truncate"
        >
          {row.project.title}
        </Link>
        {row.characterName && (
          <div className="text-[10px] text-muted truncate">
            as {row.characterName}
          </div>
        )}
      </div>
      <div className="mt-2 flex items-center justify-between text-[9px] text-muted">
        <span>{roleTypeLabel(row.roleType)}</span>
        <span className={row.stalled ? "text-red-400" : ""}>
          {updatedDays === 0 ? "today" : `${updatedDays}d ago`}
        </span>
      </div>
      <div className="mt-2 pt-2 border-t border-card-border/50">
        <select
          value={row.bookingStatus}
          onChange={(e) => onAdvance(e.target.value)}
          className="w-full text-[10px] uppercase tracking-widest font-[family-name:var(--font-heading)] bg-transparent border border-card-border rounded text-chrome px-2 py-1 cursor-pointer hover:border-steel"
        >
          {BOOKING_STATUS_CONFIG.map((s) => (
            <option key={s.value} value={s.value}>
              {s.label}
            </option>
          ))}
        </select>
      </div>
    </div>
  );
}
