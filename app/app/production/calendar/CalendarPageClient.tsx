"use client";

/* eslint-disable react-hooks/set-state-in-effect --
   GLM Admin clone (module 3): the donor client component is kept VERBATIM;
   PE's stricter compiler rules flag the donor patterns. Revisit per-component
   when the clone stabilizes. */

import ConnectPrompt from "@/components/integrations/ConnectPrompt";
import { useEffect, useMemo, useState, useCallback } from "react";
import Link from "next/link";
import { AdminPaperHeader, AdminPaperPage } from "@/components/admin/AdminPaper";
import DialogShell from "@/components/admin/DialogShell";
import {
  SourceRow,
  sheetActionClasses,
  sheetPrimaryClasses,
} from "@/components/admin/AddSheetParts";
import ExampleRecordTag from "@/components/admin/ExampleRecordTag";
import { copyText } from "@/lib/clipboard";
import { EXAMPLE_ROW_LABEL, isExampleRecordId } from "@/lib/example-project";
import { formatTime } from "@/lib/printable-helpers";
import { LoadFailureNotice } from "@/components/app/LoadFailureNotice";

// ── Types ──────────────────────────────────────────────────────────

type HoldStatus = "pencil" | "first_hold" | "second_hold" | "confirmed" | "released";

const HOLD_STATUSES: HoldStatus[] = ["pencil", "first_hold", "second_hold", "confirmed", "released"];

const HOLD_LABEL: Record<HoldStatus, string> = {
  pencil: "Pencil",
  first_hold: "1st Hold",
  second_hold: "2nd Hold",
  confirmed: "Confirmed",
  released: "Released",
};

// Compact tier markers used in chip prefixes so a producer can read the
// hold tier without parsing the visual treatment (which itself reinforces
// the same info redundantly).
const HOLD_MARKER: Record<HoldStatus, string> = {
  pencil: "P",
  first_hold: "1°",
  second_hold: "2°",
  confirmed: "✓",
  released: "R",
};

interface ShootDay {
  id: string;
  projectId: string;
  date: string;
  startTime: string;
  wrapTime: string | null;
  locationName: string | null;
  holdStatus: HoldStatus;
  project: { id: string; title: string; color: string | null };
}

interface NativeEvent {
  id: string;
  title: string;
  description: string | null;
  location: string | null;
  startAt: string;
  endAt: string | null;
  allDay: boolean;
  color: string | null;
  projectId: string | null;
  project: { id: string; title: string } | null;
}

interface FeedEvent {
  id: string;
  title: string;
  description: string | null;
  location: string | null;
  startAt: string;
  endAt: string | null;
  allDay: boolean;
  feed: { id: string; name: string; color: string | null };
}

interface CalendarFeed {
  id: string;
  name: string;
  url: string;
  color: string | null;
  enabled: boolean;
  lastSyncedAt: string | null;
  lastSyncError: string | null;
  eventCount: number;
}

interface Project {
  id: string;
  title: string;
  color: string | null;
}

type UnifiedEvent =
  | { kind: "shoot"; id: string; start: Date; end: Date | null; allDay: boolean; title: string; color: string; holdStatus: HoldStatus; data: ShootDay }
  | { kind: "native"; id: string; start: Date; end: Date | null; allDay: boolean; title: string; color: string; data: NativeEvent }
  | { kind: "feed"; id: string; start: Date; end: Date | null; allDay: boolean; title: string; color: string; data: FeedEvent };

type SidePanelMode =
  | { kind: "empty" }
  | { kind: "detail"; event: UnifiedEvent }
  | { kind: "new"; date?: string }
  | { kind: "sources" }
  | { kind: "subscribe" };

// ── Color palette ──────────────────────────────────────────────────

const PROJECT_COLORS = ["#4488ff", "#44cc88", "#d4a054", "#cc4466", "#8866cc", "#44aaaa", "#cc8844", "#6688cc"];
const NATIVE_DEFAULT_COLOR = "#9e9e9e";
const FEED_DEFAULT_COLOR = "#7a8aa0";

// Stable palette fallback when a project has no stored color. Same hash
// scheme as before so existing rows keep their visual identity until a
// producer picks a real color on the project page.
function paletteColorFor(projectId: string): string {
  let hash = 0;
  for (let i = 0; i < projectId.length; i++) {
    hash = ((hash << 5) - hash + projectId.charCodeAt(i)) | 0;
  }
  return PROJECT_COLORS[Math.abs(hash) % PROJECT_COLORS.length];
}

function projectColorOf(projectId: string, stored: string | null | undefined): string {
  return stored && /^#[0-9a-fA-F]{6}$/.test(stored) ? stored : paletteColorFor(projectId);
}

// ── Date helpers ───────────────────────────────────────────────────

function getWeekStart(date: Date): Date {
  const d = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  const day = d.getUTCDay();
  const diff = day === 0 ? -6 : 1 - day;
  d.setUTCDate(d.getUTCDate() + diff);
  return d;
}

function getWeekRange(weekStart: Date) {
  const endDate = new Date(weekStart);
  endDate.setUTCDate(weekStart.getUTCDate() + 6);
  return {
    startDate: weekStart.toISOString().split("T")[0],
    endDate: endDate.toISOString().split("T")[0],
  };
}

function getMonthRange(year: number, month: number) {
  const startDate = new Date(Date.UTC(year, month, 1)).toISOString().split("T")[0];
  const endDate = new Date(Date.UTC(year, month + 1, 0)).toISOString().split("T")[0];
  return { startDate, endDate };
}

function formatWeekLabel(weekStart: Date): string {
  const weekEnd = new Date(weekStart);
  weekEnd.setUTCDate(weekStart.getUTCDate() + 6);
  const opts: Intl.DateTimeFormatOptions = { month: "short", day: "numeric", timeZone: "UTC" };
  const startStr = weekStart.toLocaleDateString("en-US", opts);
  const endStr = weekEnd.toLocaleDateString("en-US", { ...opts, year: "numeric" });
  return `${startStr} – ${endStr}`;
}

function isSameUtcDay(d1: Date, d2: Date) {
  return d1.getUTCFullYear() === d2.getUTCFullYear() && d1.getUTCMonth() === d2.getUTCMonth() && d1.getUTCDate() === d2.getUTCDate();
}

function isTodayUtc(d: Date) {
  const now = new Date();
  return d.getUTCFullYear() === now.getFullYear() && d.getUTCMonth() === now.getMonth() && d.getUTCDate() === now.getDate();
}

function isPastUtc(d: Date) {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const dCmp = new Date(d);
  dCmp.setHours(0, 0, 0, 0);
  return dCmp < today;
}

function formatEventTime(date: Date): string {
  return date.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", hour12: true });
}

function dateKeyUtc(d: Date): string {
  return d.toISOString().split("T")[0];
}

// `<input type="datetime-local">` produces "YYYY-MM-DDTHH:MM" in the local
// tz. We send a full ISO string to the API so the server stores UTC. The
// browser-supplied value is interpreted as local by `new Date(...)`, which
// is what the user typed, so this round-trips correctly.
function toIsoFromLocalInput(local: string): string {
  return new Date(local).toISOString();
}

function toLocalInputValue(d: Date): string {
  const pad = (n: number) => n.toString().padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

// ── Component ──────────────────────────────────────────────────────

export default function CalendarPageClient() {
  const [calMode, setCalMode] = useState<"week" | "month">("week");
  const [shoots, setShoots] = useState<ShootDay[]>([]);
  const [events, setEvents] = useState<NativeEvent[]>([]);
  const [feedEvents, setFeedEvents] = useState<FeedEvent[]>([]);
  const [feeds, setFeeds] = useState<CalendarFeed[]>([]);
  const [projects, setProjects] = useState<Project[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);
  const [panel, setPanel] = useState<SidePanelMode>({ kind: "empty" });
  const [addOpen, setAddOpen] = useState(false);

  const [calMonth, setCalMonth] = useState(() => {
    const now = new Date();
    return { year: now.getFullYear(), month: now.getMonth() };
  });
  const [weekStart, setWeekStart] = useState<Date>(() => getWeekStart(new Date()));

  // Fetch everything for the current date range
  const fetchAll = useCallback(async (startDate: string, endDate: string) => {
    setLoading(true);
    try {
      const [shootsRes, eventsRes] = await Promise.all([
        fetch(`/api/production/schedule?startDate=${startDate}&endDate=${endDate}`),
        fetch(`/api/production/calendar/events?startDate=${startDate}&endDate=${endDate}`),
      ]);
      // Either half failing used to leave the grid drawing whatever it still
      // had, which on a first load is nothing. An empty calendar and a
      // calendar that could not be fetched looked identical, and the empty one
      // is the reading a producer acts on.
      let failed = false;
      if (shootsRes.ok) {
        const data = await shootsRes.json();
        setShoots(data.scheduleDays || data || []);
      } else {
        failed = true;
      }
      if (eventsRes.ok) {
        const data = await eventsRes.json();
        setEvents(data.events || []);
        setFeedEvents(data.feedEvents || []);
      } else {
        failed = true;
      }
      setLoadFailed(failed);
    } finally {
      setLoading(false);
    }
  }, []);

  // Feeds + projects: tenant-scoped lists, fetched once at mount.
  useEffect(() => {
    fetch("/api/production/calendar/feeds").then((r) => (r.ok ? r.json() : [])).then(setFeeds);
    fetch("/api/production/projects").then((r) => (r.ok ? r.json() : [])).then(setProjects);
  }, []);

  useEffect(() => {
    if (calMode === "month") {
      const { startDate, endDate } = getMonthRange(calMonth.year, calMonth.month);
      fetchAll(startDate, endDate);
    } else {
      const { startDate, endDate } = getWeekRange(weekStart);
      fetchAll(startDate, endDate);
    }
  }, [calMode, calMonth.year, calMonth.month, weekStart, fetchAll]);

  // Merge all three sources into one list keyed by date
  const unified = useMemo<UnifiedEvent[]>(() => {
    const out: UnifiedEvent[] = [];
    for (const s of shoots) {
      const date = new Date(s.date);
      out.push({
        kind: "shoot",
        id: s.id,
        start: date,
        end: null,
        allDay: false,
        title: s.project.title,
        color: projectColorOf(s.projectId, s.project.color),
        holdStatus: s.holdStatus ?? "pencil",
        data: s,
      });
    }
    for (const e of events) {
      out.push({
        kind: "native",
        id: e.id,
        start: new Date(e.startAt),
        end: e.endAt ? new Date(e.endAt) : null,
        allDay: e.allDay,
        title: e.title,
        color: e.color || NATIVE_DEFAULT_COLOR,
        data: e,
      });
    }
    for (const f of feedEvents) {
      out.push({
        kind: "feed",
        id: f.id,
        start: new Date(f.startAt),
        end: f.endAt ? new Date(f.endAt) : null,
        allDay: f.allDay,
        title: f.title,
        color: f.feed.color || FEED_DEFAULT_COLOR,
        data: f,
      });
    }
    return out;
  }, [shoots, events, feedEvents]);

  const weekDays = useMemo(() => {
    const days: { date: Date; dateKey: string; items: UnifiedEvent[] }[] = [];
    for (let i = 0; i < 7; i++) {
      const date = new Date(weekStart);
      date.setUTCDate(weekStart.getUTCDate() + i);
      const dateKey = dateKeyUtc(date);
      const items = unified.filter((u) => {
        // For shoots & all-day, compare in UTC. For timed events, compare
        // by the user's local day (which is what they'll see on screen).
        if (u.kind === "shoot" || u.allDay) return isSameUtcDay(u.start, date);
        return u.start.getFullYear() === date.getUTCFullYear() && u.start.getMonth() === date.getUTCMonth() && u.start.getDate() === date.getUTCDate();
      });
      days.push({ date, dateKey, items });
    }
    return days;
  }, [weekStart, unified]);

  const calendarDays = useMemo(() => {
    const { year, month } = calMonth;
    const firstDay = new Date(Date.UTC(year, month, 1));
    const lastDay = new Date(Date.UTC(year, month + 1, 0));
    const startOffset = firstDay.getUTCDay();
    const totalDays = lastDay.getUTCDate();

    const days: { date: Date | null; items: UnifiedEvent[]; dateKey: string }[] = [];
    for (let i = 0; i < startOffset; i++) {
      days.push({ date: null, items: [], dateKey: "" });
    }
    for (let d = 1; d <= totalDays; d++) {
      const date = new Date(Date.UTC(year, month, d));
      const dateKey = dateKeyUtc(date);
      const items = unified.filter((u) => {
        if (u.kind === "shoot" || u.allDay) return isSameUtcDay(u.start, date);
        return u.start.getFullYear() === year && u.start.getMonth() === month && u.start.getDate() === d;
      });
      days.push({ date, items, dateKey });
    }
    return days;
  }, [calMonth, unified]);

  const monthLabel = new Date(Date.UTC(calMonth.year, calMonth.month, 1)).toLocaleDateString("en-US", { month: "long", year: "numeric", timeZone: "UTC" });

  function goToday() {
    setPanel({ kind: "empty" });
    const now = new Date();
    setCalMonth({ year: now.getFullYear(), month: now.getMonth() });
    setWeekStart(getWeekStart(now));
  }

  function navPrev() {
    setPanel({ kind: "empty" });
    if (calMode === "week") {
      setWeekStart((prev) => {
        const d = new Date(prev);
        d.setUTCDate(d.getUTCDate() - 7);
        return d;
      });
    } else {
      setCalMonth((prev) => {
        const m = prev.month - 1;
        if (m < 0) return { year: prev.year - 1, month: 11 };
        return { ...prev, month: m };
      });
    }
  }
  function navNext() {
    setPanel({ kind: "empty" });
    if (calMode === "week") {
      setWeekStart((prev) => {
        const d = new Date(prev);
        d.setUTCDate(d.getUTCDate() + 7);
        return d;
      });
    } else {
      setCalMonth((prev) => {
        const m = prev.month + 1;
        if (m > 11) return { year: prev.year + 1, month: 0 };
        return { ...prev, month: m };
      });
    }
  }

  function refreshRange() {
    if (calMode === "month") {
      const { startDate, endDate } = getMonthRange(calMonth.year, calMonth.month);
      fetchAll(startDate, endDate);
    } else {
      const { startDate, endDate } = getWeekRange(weekStart);
      fetchAll(startDate, endDate);
    }
  }

  return (
    <AdminPaperPage width="wide" className="space-y-4">
      <AdminPaperHeader
        title="Calendar"
        action={
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setPanel({ kind: "subscribe" })}
            className={`text-[10px] uppercase tracking-widest border border-card-border px-3 py-1.5 rounded font-[family-name:var(--font-heading)] transition-colors ${
              panel.kind === "subscribe" ? "bg-card text-white border-steel" : "text-muted hover:text-white hover:border-steel"
            }`}
          >
            Subscribe
          </button>
          <button
            type="button"
            onClick={() => setAddOpen(true)}
            className={sheetPrimaryClasses}
          >
            Add to calendar
          </button>
        </div>
        }
      />

      <ConnectPrompt provider="google_calendar" />

      <Legend />

      <div className="flex gap-0" style={{ minHeight: "500px" }}>
        <div className="flex-1 dashboard-card overflow-hidden">
          {/*
            The header band recomposes instead of running off the card.

            Range label, Today and the Week/Month toggle sat in one unbreakable
            row between the two arrows. The card clips (`overflow-hidden`), so at
            a phone width the row did not scroll or wrap, it was cut: the toggle
            read "MONT" and the producer could not see which view was even
            selected. Wrapping the middle group turns that into two stacked rows
            under the arrows, which keeps every control whole and keeps the
            arrows where a thumb expects them.

            `gap-x-3` between the label and the Today/toggle pair, and `gap-3`
            inside that pair, reproduce the old flat `gap-3` row exactly, so a
            wide viewport renders the same single line it always did.
          */}
          <div className="dashboard-card-header flex items-center justify-between gap-2">
            <button onClick={navPrev} aria-label="Previous period" className="shrink-0 text-muted hover:text-white transition-colors text-sm px-2">&larr;</button>
            <div className="flex min-w-0 flex-wrap items-center justify-center gap-x-3 gap-y-1.5">
              <h2 className="text-xs uppercase tracking-widest text-white font-[family-name:var(--font-heading)]">
                {calMode === "week" ? formatWeekLabel(weekStart) : monthLabel}
              </h2>
              <div className="flex items-center gap-3">
                <button onClick={goToday} className="text-[9px] uppercase tracking-widest text-muted hover:text-white border border-card-border px-2 py-0.5 rounded transition-colors">
                  Today
                </button>
                <div className="flex border border-card-border/60 rounded overflow-hidden">
                  <button
                    onClick={() => { setCalMode("week"); setPanel({ kind: "empty" }); }}
                    className={`px-2 py-0.5 text-[9px] uppercase tracking-widest font-[family-name:var(--font-heading)] transition-colors ${calMode === "week" ? "bg-steel/80 text-black" : "text-muted hover:text-white"}`}
                  >Week</button>
                  <button
                    onClick={() => { setCalMode("month"); setPanel({ kind: "empty" }); }}
                    className={`px-2 py-0.5 text-[9px] uppercase tracking-widest font-[family-name:var(--font-heading)] transition-colors ${calMode === "month" ? "bg-steel/80 text-black" : "text-muted hover:text-white"}`}
                  >Month</button>
                </div>
              </div>
            </div>
            <button onClick={navNext} aria-label="Next period" className="shrink-0 text-muted hover:text-white transition-colors text-sm px-2">&rarr;</button>
          </div>

          <div className="dashboard-card-body p-0">
            {loading ? (
              <div className="grid grid-cols-7">
                {Array.from({ length: calMode === "week" ? 7 : 35 }).map((_, i) => (
                  <div key={i} className="min-h-[90px] border-b border-r border-card-border/30 p-1.5 animate-pulse">
                    <div className="w-4 h-3 bg-card-border/30 rounded mb-2" />
                  </div>
                ))}
              </div>
            ) : loadFailed ? (
              <div className="p-4">
                <LoadFailureNotice
                  what="this calendar"
                  onRetry={refreshRange}
                />
              </div>
            ) : calMode === "week" ? (
              <WeekGrid days={weekDays} selectedId={panel.kind === "detail" ? panel.event.id : null} onSelect={(ev) => setPanel({ kind: "detail", event: ev })} onAdd={(dateKey) => setPanel({ kind: "new", date: dateKey })} />
            ) : (
              <MonthGrid days={calendarDays} selectedId={panel.kind === "detail" ? panel.event.id : null} onSelect={(ev) => setPanel({ kind: "detail", event: ev })} />
            )}
          </div>
        </div>

        {panel.kind !== "empty" && (
          <SidePanel
            panel={panel}
            projects={projects}
            feeds={feeds}
            onClose={() => setPanel({ kind: "empty" })}
            onCreatedEvent={() => { refreshRange(); setPanel({ kind: "empty" }); }}
            onUpdatedEvent={() => { refreshRange(); setPanel({ kind: "empty" }); }}
            onDeletedEvent={() => { refreshRange(); setPanel({ kind: "empty" }); }}
            onShootRefresh={refreshRange}
            onFeedsChanged={async () => {
              const r = await fetch("/api/production/calendar/feeds");
              if (r.ok) setFeeds(await r.json());
              refreshRange();
            }}
          />
        )}
      </div>

      {!loading && unified.length === 0 && (
        <EmptyRangeNote hasProjects={projects.length > 0} />
      )}
      {/*
        The one door for putting something on this grid. The header used to
        carry "Add to my calendar" (which sends this calendar OUT to a phone),
        "Sources" and "+ New Event" side by side, and the fourth route, a shoot
        day, was a footnote under an empty grid. Sending the calendar out is a
        different verb, so it stays in the header as Subscribe.
      */}
      <DialogShell
        open={addOpen}
        onClose={() => setAddOpen(false)}
        title="Add to calendar"
        description="Three kinds of thing show on this grid, and each is added in a different place."
        maxWidthClass="max-w-2xl"
      >
        <ul className="-my-1 divide-y divide-card-border">
          <SourceRow
            name="An event"
            detail="A meeting, a hold, or a travel day. It can be tied to a project or stand on its own."
            action={
              <button
                type="button"
                onClick={() => {
                  setAddOpen(false);
                  setPanel({ kind: "new" });
                }}
                className={sheetPrimaryClasses}
              >
                New event
              </button>
            }
          />
          <SourceRow
            name="A shoot day"
            detail="Shoot days belong to a project. Add one on the project's Schedule tab and it shows here with its hold status."
            action={
              <Link href="/app/production/projects" className={sheetActionClasses}>
                Open Projects
              </Link>
            }
          />
          <SourceRow
            name="Another calendar"
            detail={`Show your Google, Apple or Outlook calendar on this grid from its ICS link, so personal conflicts sit next to the work. ${
              feeds.length === 0
                ? "None connected yet."
                : `${feeds.length} connected.`
            }`}
            action={
              <button
                type="button"
                onClick={() => {
                  setAddOpen(false);
                  setPanel({ kind: "sources" });
                }}
                className={sheetActionClasses}
              >
                {feeds.length === 0 ? "Connect a calendar" : "Manage calendars"}
              </button>
            }
          />
        </ul>
      </DialogShell>
    </AdminPaperPage>
  );
}

/**
 * What an empty grid means, and where the work actually starts.
 *
 * This page rendered NOTHING when a range was empty: a grid of blank cells, a
 * legend for colors that were not on screen, and one "+ New Event" button. A
 * producer sent here by Getting Started, which calls this the Shoot stage, had
 * no way to learn that the button in front of them writes a CalendarEvent and
 * that a shoot day is a different record they cannot create from this page at
 * all. It is written from a project's Schedule tab and only from there.
 *
 * Two versions, because the true next step differs. With no projects the
 * missing thing is the project. With projects the missing thing is a day on
 * one of them, and naming the project count keeps the sentence honest about
 * what this workspace already holds.
 *
 * Below the grid, in the muted type, no border and no icon. It is the answer to
 * a question the empty grid asks, not a warning about it.
 */
function EmptyRangeNote({ hasProjects }: { hasProjects: boolean }) {
  return (
    <p className="max-w-2xl text-xs leading-relaxed text-muted">
      Nothing is scheduled in this range.{" "}
      {hasProjects ? (
        <>
          Shoot days are added on a project&apos;s Schedule tab and show up here
          once they exist.{" "}
          <Link
            href="/app/production/projects"
            className="underline decoration-dotted underline-offset-4 transition-colors hover:text-steel"
          >
            Open a project
          </Link>
          .
        </>
      ) : (
        <>
          A shoot day belongs to a project, and this workspace has none yet. A
          project is created by accepting an estimate, which is the sequence{" "}
          <Link
            href="/app/getting-started"
            className="underline decoration-dotted underline-offset-4 transition-colors hover:text-steel"
          >
            Getting Started
          </Link>{" "}
          lays out.
        </>
      )}{" "}
      Add to calendar above puts a meeting, a hold, or a travel day on this
      grid. It does not create a shoot day.
    </p>
  );
}

// ── Legend ────────────────────────────────────────────────────────

/**
 * Every hold tier keeps its word at every width.
 *
 * The outer row already wrapped, but the five hold tiers were one atomic flex
 * child inside it, so the group could only ever be placed whole. At a phone
 * width it did not fit, and the tiers past the edge were cut mid-word: the last
 * one read "REL". A swatch is not the label. These five words ARE the hold
 * vocabulary a producer books against, and a shorn one carries no meaning, so
 * the group wraps on its own now and each swatch stays welded to its word.
 *
 * The tier group still fits on one line at desktop width, so the wide layout is
 * the same row it was, with the same two gap rhythms: `gap-x-5` between the
 * three legend groups and `gap-2` inside the hold group.
 */
function Legend() {
  const sample = "#4488ff";
  return (
    <div className="flex items-center gap-x-5 gap-y-1 flex-wrap text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)]">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-muted/60">Hold:</span>
        {HOLD_STATUSES.map((status) => (
          <span key={status} className="flex items-center gap-1.5 whitespace-nowrap">
            <HoldSwatch color={sample} status={status} />
            {HOLD_LABEL[status]}
          </span>
        ))}
      </div>
      <span className="flex items-center gap-1.5 whitespace-nowrap">
        <span className="inline-block w-2 h-2 rounded-sm" style={{ backgroundColor: NATIVE_DEFAULT_COLOR }} />
        Event
      </span>
      <span className="flex items-center gap-1.5 whitespace-nowrap">
        <span className="inline-block w-2 h-2 rounded-sm" style={{ backgroundColor: FEED_DEFAULT_COLOR }} />
        External feed
      </span>
    </div>
  );
}

function HoldSwatch({ color, status }: { color: string; status: HoldStatus }) {
  const { style, extraClass } = holdChipStyle(color, status);
  return (
    <span
      className={`inline-block w-3 h-2 rounded-[2px] ${extraClass}`}
      style={style}
      aria-hidden
    />
  );
}

// Per-tier visual treatment for shoot-day chips and legend swatches. Pencil
// reads as ghost (no fill, dashed). 1st/2nd hold both fill but 2nd carries a
// diagonal-stripe overlay so a producer can tell at a glance which day is
// behind someone else's hold. Confirmed is the brightest fill; released is
// muted + strikethrough.
//
// The project color carries the fill and the border, never the words. On the
// paper canvas a project color as text (sage, gold) read at about 2:1, and the
// confirmed tier's white text on a tinted fill was close to invisible. The
// words take `text-white`, which the paper theme remaps to its ink.
function holdChipStyle(
  color: string,
  status: HoldStatus,
): { style: React.CSSProperties; extraClass: string } {
  switch (status) {
    case "pencil":
      return {
        style: { backgroundColor: "transparent", borderColor: `${color}80`, borderStyle: "dashed" },
        extraClass: "text-white",
      };
    case "first_hold":
      return {
        style: { backgroundColor: `${color}26`, borderColor: `${color}80` },
        extraClass: "text-white",
      };
    case "second_hold":
      return {
        style: {
          backgroundColor: `${color}26`,
          borderColor: `${color}80`,
          backgroundImage: `repeating-linear-gradient(45deg, ${color}33 0 2px, transparent 2px 6px)`,
        },
        extraClass: "text-white",
      };
    case "confirmed":
      return {
        style: { backgroundColor: `${color}55`, borderColor: color },
        extraClass: "text-white shadow-[inset_0_0_0_1px_rgba(255,255,255,0.06)]",
      };
    case "released":
      return {
        style: { backgroundColor: `${color}10`, borderColor: `${color}30` },
        extraClass: "text-muted line-through opacity-60",
      };
  }
}

// ── Week grid ─────────────────────────────────────────────────────

function WeekGrid({
  days,
  selectedId,
  onSelect,
  onAdd,
}: {
  days: { date: Date; dateKey: string; items: UnifiedEvent[] }[];
  selectedId: string | null;
  onSelect: (e: UnifiedEvent) => void;
  onAdd: (dateKey: string) => void;
}) {
  return (
    <>
      <div className="grid grid-cols-7 border-b border-card-border">
        {days.map(({ date }) => {
          const today = isTodayUtc(date);
          const dayName = date.toLocaleDateString("en-US", { weekday: "short", timeZone: "UTC" });
          const dayNum = date.toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
          return (
            <div key={date.toISOString()} className={`text-center py-2 border-r border-card-border/30 last:border-r-0 ${today ? "bg-steel/10" : ""}`}>
              <div className={`text-[10px] uppercase tracking-widest font-[family-name:var(--font-heading)] ${today ? "text-steel" : "text-muted"}`}>{dayName}</div>
              <div className={`text-[11px] font-[family-name:var(--font-heading)] mt-0.5 ${today ? "text-steel font-bold" : "text-chrome"}`}>{dayNum}</div>
            </div>
          );
        })}
      </div>
      <div className="grid grid-cols-7" style={{ minHeight: "400px" }}>
        {days.map(({ date, dateKey, items }) => {
          const today = isTodayUtc(date);
          const past = isPastUtc(date);
          return (
            <div key={dateKey} className={`border-r border-card-border/30 last:border-r-0 p-1.5 flex flex-col gap-1 ${today ? "bg-steel/5 ring-1 ring-inset ring-steel/20" : ""} ${past ? "opacity-60" : ""}`}>
              {items.map((ev) => (
                <EventChip key={`${ev.kind}-${ev.id}`} ev={ev} selected={selectedId === ev.id} onClick={() => onSelect(ev)} />
              ))}
              <button onClick={() => onAdd(dateKey)} aria-label={`Add event for ${dateKey}`} className="block w-full text-center py-1 text-muted hover:text-muted transition-colors text-[14px] rounded hover:bg-white/5" title={`Add event for ${dateKey}`}>+</button>
            </div>
          );
        })}
      </div>
    </>
  );
}

// ── Month grid ────────────────────────────────────────────────────

function MonthGrid({
  days,
  selectedId,
  onSelect,
}: {
  days: { date: Date | null; items: UnifiedEvent[]; dateKey: string }[];
  selectedId: string | null;
  onSelect: (e: UnifiedEvent) => void;
}) {
  // Span info per shoot: does the adjacent cell IN THE SAME ROW carry the
  // same project? If so, draw the chip as a connected segment of a bar that
  // visually crosses the day boundary. We deliberately do not connect
  // across week-row breaks (Sat→Sun) since the chips would be in different
  // rows and the visual link would be misleading.
  function spanFor(idx: number, ev: UnifiedEvent): { connectLeft: boolean; connectRight: boolean } {
    if (ev.kind !== "shoot") return { connectLeft: false, connectRight: false };
    const col = idx % 7;
    const projectId = ev.data.projectId;
    const prev = col > 0 ? days[idx - 1] : null;
    const next = col < 6 ? days[idx + 1] : null;
    const adjHasSameProject = (cell: typeof days[number] | null) =>
      // Defensive (cell?.items ?? []): `cell?.items` returns undefined if
      // cell is non-null but the items slot was never populated (e.g. a
      // synthetic gap day produced without an `items` field). Calling
      // .some on undefined throws the same TypeError class that bit the
      // cinematography-chat route a few days ago. Guard at the access.
      (cell?.items ?? []).some(
        (i) => i.kind === "shoot" && i.data.projectId === projectId,
      );
    return { connectLeft: adjHasSameProject(prev), connectRight: adjHasSameProject(next) };
  }

  return (
    <>
      <div className="grid grid-cols-7 border-b border-card-border">
        {["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((d) => (
          <div key={d} className="text-center py-2 text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)]">{d}</div>
        ))}
      </div>
      <div className="grid grid-cols-7">
        {days.map((cell, idx) => {
          if (!cell.date) {
            return <div key={`empty-${idx}`} className="min-h-[90px] border-b border-r border-card-border/30 bg-black/20" />;
          }
          const dayNum = cell.date.getUTCDate();
          const today = isTodayUtc(cell.date);
          const past = isPastUtc(cell.date);
          return (
            <div key={cell.dateKey} className={`min-h-[90px] border-b border-r border-card-border/30 p-1.5 ${today ? "bg-steel/10 ring-1 ring-inset ring-steel/30" : ""} ${past ? "opacity-50" : ""}`}>
              <div className="flex items-center justify-between mb-1">
                <span className={`text-[11px] font-[family-name:var(--font-heading)] ${today ? "text-steel font-bold" : "text-muted"}`}>{dayNum}</span>
              </div>
              <div className="space-y-0.5">
                {cell.items.slice(0, 4).map((ev) => {
                  const span = spanFor(idx, ev);
                  return (
                    <EventChip
                      key={`${ev.kind}-${ev.id}`}
                      ev={ev}
                      compact
                      selected={selectedId === ev.id}
                      connectLeft={span.connectLeft}
                      connectRight={span.connectRight}
                      onClick={() => onSelect(ev)}
                    />
                  );
                })}
                {cell.items.length > 4 && (
                  <span className="text-[9px] text-muted">+{cell.items.length - 4} more</span>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </>
  );
}

// ── Event chip ────────────────────────────────────────────────────

function EventChip({
  ev,
  selected,
  onClick,
  compact,
  connectLeft = false,
  connectRight = false,
}: {
  ev: UnifiedEvent;
  selected: boolean;
  onClick: () => void;
  compact?: boolean;
  connectLeft?: boolean;
  connectRight?: boolean;
}) {
  // Shoot days use the per-hold-status visual; native + feed events keep the
  // original tinted-fill look since hold status doesn't apply to them.
  const isShoot = ev.kind === "shoot";
  const chipStyle = isShoot
    ? holdChipStyle(ev.color, ev.holdStatus)
    : {
        style: { backgroundColor: `${ev.color}20`, borderColor: `${ev.color}40` },
        extraClass: "text-white",
      };

  const tierMark = isShoot ? HOLD_MARKER[ev.holdStatus] : ev.kind === "native" ? "◆" : "▲";

  // Multi-day spanning: when the previous/next cell holds the same project,
  // drop the corresponding rounding + border and bleed into the cell padding
  // so the chip reads as one continuous bar across days. Pencil tier uses
  // dashed borders so we keep the dashed side intact for visual continuity.
  const spanClass = [
    connectLeft ? "rounded-l-none border-l-0 -ml-1.5 pl-3" : "",
    connectRight ? "rounded-r-none border-r-0 -mr-1.5 pr-3" : "",
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <button
      onClick={onClick}
      className={`block w-full text-left ${compact ? "px-1.5 py-0.5" : "px-1.5 py-1.5"} rounded text-[10px] truncate transition-all border ${
        selected ? "ring-1 ring-white/50" : "hover:brightness-125"
      } ${chipStyle.extraClass} ${spanClass}`}
      style={chipStyle.style}
      title={
        // The chip is 10px and truncates, so the marker can be clipped on a
        // narrow cell. The tooltip carries it too, and cannot be clipped.
        `${isShoot ? `${ev.title} (${HOLD_LABEL[ev.holdStatus]})` : ev.title}${
          isExampleRecordId(ev.id) ? ` (${EXAMPLE_ROW_LABEL})` : ""
        }`
      }
    >
      <span className="font-semibold">
        {!connectLeft && (
          <span className="opacity-70 mr-1 tabular-nums">{tierMark}</span>
        )}
        {connectLeft ? "" : ev.title}
        {connectLeft ? null : <ExampleRecordTag recordId={ev.id} className="ml-1" />}
      </span>
      {!compact && ev.kind !== "shoot" && !ev.allDay && (
        <div className="text-[9px] opacity-80 mt-0.5">{formatEventTime(ev.start)}</div>
      )}
      {!compact && ev.kind === "shoot" && !connectLeft && (
        <div className="text-[9px] opacity-80 mt-0.5">{formatTime(ev.data.startTime)}</div>
      )}
    </button>
  );
}

// ── Side Panel ────────────────────────────────────────────────────

function SidePanel(props: {
  panel: SidePanelMode;
  projects: Project[];
  feeds: CalendarFeed[];
  onClose: () => void;
  onCreatedEvent: () => void;
  onUpdatedEvent: () => void;
  onDeletedEvent: () => void;
  onShootRefresh: () => void;
  onFeedsChanged: () => void;
}) {
  const { panel, projects, feeds, onClose, onCreatedEvent, onUpdatedEvent, onDeletedEvent, onShootRefresh, onFeedsChanged } = props;
  return (
    <div className="w-96 border-l border-card-border bg-card overflow-y-auto">
      <div className="flex items-center justify-between p-4 border-b border-card-border">
        <h3 className="text-[11px] uppercase tracking-widest text-white font-[family-name:var(--font-heading)]">
          {panel.kind === "detail" && "Detail"}
          {panel.kind === "new" && "New Event"}
          {panel.kind === "sources" && "Calendar Sources"}
          {panel.kind === "subscribe" && "Subscribe"}
        </h3>
        <button onClick={onClose} aria-label="Close panel" className="text-muted hover:text-white text-xs">&#x2715;</button>
      </div>
      <div className="p-5 space-y-4">
        {panel.kind === "detail" && <DetailView event={panel.event} projects={projects} onUpdated={onUpdatedEvent} onDeleted={onDeletedEvent} onShootRefresh={onShootRefresh} />}
        {panel.kind === "new" && <NewEventForm projects={projects} initialDate={panel.date} onCreated={onCreatedEvent} />}
        {panel.kind === "sources" && <SourcesManager feeds={feeds} onChanged={onFeedsChanged} />}
        {panel.kind === "subscribe" && <SubscribePanel />}
      </div>
    </div>
  );
}

// ── Detail view ───────────────────────────────────────────────────

function DetailView({ event, projects, onUpdated, onDeleted, onShootRefresh }: { event: UnifiedEvent; projects: Project[]; onUpdated: () => void; onDeleted: () => void; onShootRefresh: () => void }) {
  const labelClasses = "text-[10px] uppercase tracking-widest text-muted/60 font-[family-name:var(--font-heading)]";

  if (event.kind === "shoot") {
    const s = event.data;
    return (
      <div className="space-y-4">
        <div>
          <Link href={`/app/production/projects/${s.project.id}`} className="text-sm font-semibold text-white hover:text-steel transition-colors">{s.project.title}</Link>
          <p className="text-xs text-muted mt-0.5">{new Date(s.date).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", year: "numeric", timeZone: "UTC" })}</p>
        </div>
        <HoldStatusSwitcher
          scheduleDayId={s.id}
          initialStatus={event.holdStatus}
          color={event.color}
          onChanged={onShootRefresh}
        />
        {s.locationName && (
          <div>
            <span className={labelClasses}>Location</span>
            <p className="text-sm text-white mt-0.5">{s.locationName}</p>
          </div>
        )}
        <div className="grid grid-cols-2 gap-3">
          <div><span className={labelClasses}>Call</span><p className="text-sm text-white mt-0.5">{formatTime(s.startTime)}</p></div>
          {s.wrapTime && <div><span className={labelClasses}>Wrap</span><p className="text-sm text-white mt-0.5">{formatTime(s.wrapTime)}</p></div>}
        </div>
        <Link href={`/app/production/projects/${s.projectId}/schedule/${s.id}`} className="block text-center text-[10px] uppercase tracking-widest text-muted hover:text-white border border-card-border hover:border-steel px-3 py-2 rounded transition-colors">
          Edit Shoot Day
        </Link>
      </div>
    );
  }

  if (event.kind === "feed") {
    const f = event.data;
    return (
      <div className="space-y-4">
        <div>
          <p className="text-sm font-semibold text-white">{f.title}</p>
          <p className="text-[10px] uppercase tracking-widest text-muted mt-0.5">From {f.feed.name}</p>
        </div>
        <div>
          <span className={labelClasses}>{f.allDay ? "Date" : "When"}</span>
          <p className="text-sm text-white mt-0.5">
            {event.start.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", year: "numeric" })}
            {!f.allDay && ` · ${formatEventTime(event.start)}`}
            {f.endAt && !f.allDay && ` → ${formatEventTime(new Date(f.endAt))}`}
          </p>
        </div>
        {f.location && (<div><span className={labelClasses}>Location</span><p className="text-sm text-white mt-0.5">{f.location}</p></div>)}
        {f.description && (<div><span className={labelClasses}>Notes</span><p className="text-sm text-muted mt-0.5 whitespace-pre-line">{f.description}</p></div>)}
        <p className="text-[10px] text-muted/60 italic">Read-only: events from external feeds can only be edited in their source calendar.</p>
      </div>
    );
  }

  // Native event: editable inline.
  return <NativeEventEditor event={event.data} projects={projects} onUpdated={onUpdated} onDeleted={onDeleted} />;
}

// ── Hold-status switcher ──────────────────────────────────────────

function HoldStatusSwitcher({
  scheduleDayId,
  initialStatus,
  color,
  onChanged,
}: {
  scheduleDayId: string;
  initialStatus: HoldStatus;
  color: string;
  onChanged: () => void;
}) {
  // Local state so a producer can step through tiers without the panel
  // closing each click. The background refresh keeps the calendar grid in
  // sync; if the PATCH fails we roll the local state back.
  const [status, setStatus] = useState<HoldStatus>(initialStatus);
  const [busy, setBusy] = useState<HoldStatus | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function change(next: HoldStatus) {
    if (next === status || busy) return;
    const prev = status;
    setStatus(next);
    setBusy(next);
    setError(null);
    const res = await fetch(`/api/production/schedule/${scheduleDayId}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ holdStatus: next }),
    });
    setBusy(null);
    if (!res.ok) {
      setStatus(prev);
      const data = await res.json().catch(() => null);
      setError(data?.error || "Failed to update hold status");
      return;
    }
    onChanged();
  }

  return (
    <div>
      <span className="text-[10px] uppercase tracking-widest text-muted/60 font-[family-name:var(--font-heading)] block mb-1.5">Hold status</span>
      <div className="grid grid-cols-5 gap-1">
        {HOLD_STATUSES.map((tier) => {
          const isActive = status === tier;
          const tierStyle = holdChipStyle(color, tier);
          return (
            <button
              key={tier}
              onClick={() => change(tier)}
              disabled={busy !== null}
              aria-pressed={isActive}
              className={`text-[9px] uppercase tracking-widest font-[family-name:var(--font-heading)] px-1 py-1.5 rounded border transition-all disabled:opacity-50 ${
                isActive ? "ring-1 ring-white/60" : "opacity-70 hover:opacity-100"
              } ${tierStyle.extraClass}`}
              style={tierStyle.style}
              title={HOLD_LABEL[tier]}
            >
              {HOLD_MARKER[tier]}
            </button>
          );
        })}
      </div>
      <p className="text-[10px] text-muted/60 mt-1">{HOLD_LABEL[status]}{busy ? " ..." : ""}</p>
      {error && <p className="text-[10px] text-red-400 mt-1">{error}</p>}
    </div>
  );
}

// ── Native event editor ───────────────────────────────────────────

function NativeEventEditor({ event, projects, onUpdated, onDeleted }: { event: NativeEvent; projects: Project[]; onUpdated: () => void; onDeleted: () => void }) {
  const [title, setTitle] = useState(event.title);
  const [description, setDescription] = useState(event.description ?? "");
  const [location, setLocation] = useState(event.location ?? "");
  const [allDay, setAllDay] = useState(event.allDay);
  const [startAt, setStartAt] = useState(toLocalInputValue(new Date(event.startAt)));
  const [endAt, setEndAt] = useState(event.endAt ? toLocalInputValue(new Date(event.endAt)) : "");
  const [projectId, setProjectId] = useState(event.projectId ?? "");
  const [status, setStatus] = useState<"idle" | "saving" | "error">("idle");
  const [error, setError] = useState<string | null>(null);

  async function save() {
    setStatus("saving");
    setError(null);
    const res = await fetch(`/api/production/calendar/events/${event.id}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        title,
        description,
        location,
        startAt: toIsoFromLocalInput(startAt),
        endAt: endAt ? toIsoFromLocalInput(endAt) : null,
        allDay,
        projectId: projectId || null,
      }),
    });
    if (res.ok) {
      onUpdated();
    } else {
      setStatus("error");
      const data = await res.json().catch(() => null);
      setError(data?.error || "Failed to save");
    }
  }

  async function remove() {
    if (!confirm("Delete this event?")) return;
    setError(null);
    const res = await fetch(`/api/production/calendar/events/${event.id}`, { method: "DELETE" });
    if (res.ok) {
      onDeleted();
      return;
    }
    // The save handler two functions up already reports a refused write. This
    // one did not, so a delete the server turned down left the panel open and
    // unchanged, which reads as a button that never fired.
    const data = await res.json().catch(() => null);
    setError(data?.error || "Failed to delete this event");
  }

  return (
    <div className="space-y-3">
      <EventFormFields
        title={title} setTitle={setTitle}
        description={description} setDescription={setDescription}
        location={location} setLocation={setLocation}
        allDay={allDay} setAllDay={setAllDay}
        startAt={startAt} setStartAt={setStartAt}
        endAt={endAt} setEndAt={setEndAt}
        projectId={projectId} setProjectId={setProjectId}
        projects={projects}
      />
      {error && <p className="text-xs text-red-400">{error}</p>}
      <div className="flex gap-2 pt-2">
        <button onClick={save} disabled={status === "saving" || !title.trim()} className="flex-1 text-[10px] uppercase tracking-widest bg-steel text-black px-3 py-2 rounded hover:bg-white disabled:opacity-40 transition-colors font-[family-name:var(--font-heading)]">
          {status === "saving" ? "Saving..." : "Save"}
        </button>
        <button onClick={remove} className="text-[10px] uppercase tracking-widest text-red-400 border border-red-400/30 hover:border-red-400 px-3 py-2 rounded transition-colors font-[family-name:var(--font-heading)]">
          Delete
        </button>
      </div>
    </div>
  );
}

// ── New event form ────────────────────────────────────────────────

function NewEventForm({ projects, initialDate, onCreated }: { projects: Project[]; initialDate?: string; onCreated: () => void }) {
  // Default start to noon local on the chosen date, or now if no date.
  const defaultStart = useMemo(() => {
    if (initialDate) {
      const d = new Date(initialDate + "T12:00:00");
      return toLocalInputValue(d);
    }
    return toLocalInputValue(new Date());
  }, [initialDate]);

  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [location, setLocation] = useState("");
  const [allDay, setAllDay] = useState(false);
  const [startAt, setStartAt] = useState(defaultStart);
  const [endAt, setEndAt] = useState("");
  const [projectId, setProjectId] = useState("");
  const [status, setStatus] = useState<"idle" | "saving" | "error">("idle");
  const [error, setError] = useState<string | null>(null);

  async function submit() {
    setStatus("saving");
    setError(null);
    const res = await fetch("/api/production/calendar/events", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        title,
        description,
        location,
        startAt: toIsoFromLocalInput(startAt),
        endAt: endAt ? toIsoFromLocalInput(endAt) : null,
        allDay,
        projectId: projectId || null,
      }),
    });
    if (res.ok) {
      onCreated();
    } else {
      setStatus("error");
      const data = await res.json().catch(() => null);
      setError(data?.error || "Failed to create");
    }
  }

  return (
    <div className="space-y-3">
      <EventFormFields
        title={title} setTitle={setTitle}
        description={description} setDescription={setDescription}
        location={location} setLocation={setLocation}
        allDay={allDay} setAllDay={setAllDay}
        startAt={startAt} setStartAt={setStartAt}
        endAt={endAt} setEndAt={setEndAt}
        projectId={projectId} setProjectId={setProjectId}
        projects={projects}
      />
      {error && <p className="text-xs text-red-400">{error}</p>}
      <button onClick={submit} disabled={status === "saving" || !title.trim()} className="w-full text-[10px] uppercase tracking-widest bg-steel text-black px-3 py-2 rounded hover:bg-white disabled:opacity-40 transition-colors font-[family-name:var(--font-heading)]">
        {status === "saving" ? "Creating..." : "Create Event"}
      </button>
    </div>
  );
}

function EventFormFields(p: {
  title: string; setTitle: (v: string) => void;
  description: string; setDescription: (v: string) => void;
  location: string; setLocation: (v: string) => void;
  allDay: boolean; setAllDay: (v: boolean) => void;
  startAt: string; setStartAt: (v: string) => void;
  endAt: string; setEndAt: (v: string) => void;
  projectId: string; setProjectId: (v: string) => void;
  projects: Project[];
}) {
  const labelClasses = "text-[10px] uppercase tracking-widest text-muted/60 font-[family-name:var(--font-heading)] block mb-1";
  const inputClasses = "w-full bg-black/60 border border-card-border text-white text-sm px-2.5 py-1.5 focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60 focus:border-steel transition-colors";
  return (
    <>
      <div>
        <label htmlFor="calendar-page-client-title" className={labelClasses}>Title</label>
        <input id="calendar-page-client-title" value={p.title} onChange={(e) => p.setTitle(e.target.value)} className={inputClasses} autoFocus />
      </div>
      <div>
        <label htmlFor="calendar-page-client-project-optional" className={labelClasses}>Project (optional)</label>
        <select id="calendar-page-client-project-optional" value={p.projectId} onChange={(e) => p.setProjectId(e.target.value)} className={inputClasses}>
          <option value="">- None -</option>
          {p.projects.map((proj) => (<option key={proj.id} value={proj.id}>{proj.title}</option>))}
        </select>
      </div>
      <label className="flex items-center gap-2 text-xs text-muted">
        <input type="checkbox" checked={p.allDay} onChange={(e) => p.setAllDay(e.target.checked)} />
        All-day
      </label>
      <div className="grid grid-cols-2 gap-2">
        <div>
          <label htmlFor="calendar-page-client-start" className={labelClasses}>Start</label>
          <input id="calendar-page-client-start" type="datetime-local" value={p.startAt} onChange={(e) => p.setStartAt(e.target.value)} className={inputClasses} />
        </div>
        <div>
          <label htmlFor="calendar-page-client-end-optional" className={labelClasses}>End (optional)</label>
          <input id="calendar-page-client-end-optional" type="datetime-local" value={p.endAt} onChange={(e) => p.setEndAt(e.target.value)} className={inputClasses} />
        </div>
      </div>
      <div>
        <label htmlFor="calendar-page-client-location" className={labelClasses}>Location</label>
        <input id="calendar-page-client-location" value={p.location} onChange={(e) => p.setLocation(e.target.value)} className={inputClasses} />
      </div>
      <div>
        <label htmlFor="calendar-page-client-notes" className={labelClasses}>Notes</label>
        <textarea id="calendar-page-client-notes" value={p.description} onChange={(e) => p.setDescription(e.target.value)} rows={3} className={inputClasses} />
      </div>
    </>
  );
}

// ── Sources manager ──────────────────────────────────────────────

// ── Subscribe (PE -> the member's own calendar app) ─────────────

interface CalendarSubscriptionView {
  feedUrl: string;
  webcalUrl: string;
  googleUrl: string;
  lastFetchedAt: string | null;
}

/**
 * The way out of Production Engine: one private link per member that Apple
 * Calendar, Google Calendar or Outlook subscribes to (lib/calendar-subscription.ts).
 *
 * The two app buttons carry the page. Apple takes a webcal:// link and opens
 * its own subscribe sheet; Google takes the feed in its cid parameter and opens
 * "add by URL" already filled in. The raw link is for everything else. "Last
 * pulled" is the honest answer to "is it working?": it moves only when a
 * calendar app actually fetched the feed.
 */
function SubscribePanel() {
  const [sub, setSub] = useState<CalendarSubscriptionView | null>(null);
  const [state, setState] = useState<"loading" | "ready" | "failed">("loading");
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetch("/api/production/calendar/subscription")
      .then((r) => (r.ok ? r.json() : Promise.reject(r)))
      .then((data) => {
        setSub(data.subscription);
        setState("ready");
      })
      .catch(() => setState("failed"));
  }, []);

  async function request(reset: boolean) {
    if (reset && !confirm("Reset your calendar link? The old link stops working everywhere it was added.")) return;
    setBusy(true);
    setError(null);
    const res = await fetch("/api/production/calendar/subscription", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ reset }),
    });
    if (res.ok) {
      setSub((await res.json()).subscription);
      setCopied(false);
    } else {
      const data = await res.json().catch(() => null);
      setError(data?.error || "Could not make your calendar link");
    }
    setBusy(false);
  }

  async function copy() {
    if (!sub) return;
    if (await copyText(sub.feedUrl)) {
      setCopied(true);
    } else {
      setError("Copy failed. Select the link and copy it by hand.");
    }
  }

  const primary = "block w-full text-center text-[10px] uppercase tracking-widest bg-steel text-black px-3 py-2 rounded hover:bg-white transition-colors font-[family-name:var(--font-heading)] disabled:opacity-40";
  const secondary = "block w-full text-center text-[10px] uppercase tracking-widest text-muted hover:text-white border border-card-border hover:border-steel px-3 py-2 rounded transition-colors font-[family-name:var(--font-heading)]";
  const term = "text-[10px] uppercase tracking-widest text-muted/60 font-[family-name:var(--font-heading)]";

  if (state === "loading") return <p className="text-xs text-muted">Loading...</p>;
  if (state === "failed") return <p className="text-xs text-red-400">Could not load your calendar link. Close this panel and try again.</p>;

  if (!sub) {
    return (
      <div className="space-y-4">
        <p className="text-sm text-white">Every shoot day and hold, on your phone.</p>
        <p className="text-xs text-muted">It updates on its own. Changes are made here, not in the calendar app.</p>
        {error && <p className="text-xs text-red-400">{error}</p>}
        <button onClick={() => request(false)} disabled={busy} className={primary}>
          {busy ? "Making your link..." : "Make my calendar link"}
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <div className="space-y-2">
        <a href={sub.webcalUrl} className={primary}>Add to Apple Calendar</a>
        <a href={sub.googleUrl} target="_blank" rel="noopener noreferrer" className={secondary}>Add to Google Calendar</a>
      </div>

      <div>
        <label htmlFor="calendar-subscription-link" className={`${term} block mb-1`}>Link for Outlook or any other app</label>
        <div className="flex gap-2">
          <input
            id="calendar-subscription-link"
            readOnly
            value={sub.feedUrl}
            onFocus={(e) => e.currentTarget.select()}
            className="min-w-0 flex-1 bg-black/60 border border-card-border text-white text-xs px-2.5 py-1.5 focus:outline-none focus:border-steel"
          />
          <button onClick={copy} className="shrink-0 text-[10px] uppercase tracking-widest text-muted hover:text-white border border-card-border hover:border-steel px-2 py-1 rounded transition-colors">
            {copied ? "Copied" : "Copy"}
          </button>
        </div>
      </div>

      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-xs">
        <dt className={term}>Shows</dt>
        <dd className="text-white">Shoot days by hold, plus events added here</dd>
        <dt className={term}>Updates</dt>
        <dd className="text-white">Apple every 15 to 60 min, Google every few hours</dd>
        <dt className={term}>Last pulled</dt>
        <dd className="text-white">{sub.lastFetchedAt ? new Date(sub.lastFetchedAt).toLocaleString() : "Not yet"}</dd>
      </dl>

      {error && <p className="text-xs text-red-400">{error}</p>}

      <p className="text-[10px] text-muted/60">
        Private to you. Anyone with this link can see your schedule.{" "}
        <button onClick={() => request(true)} disabled={busy} className="underline decoration-dotted underline-offset-4 hover:text-white disabled:opacity-40">
          {busy ? "Resetting..." : "Reset link"}
        </button>
      </p>
    </div>
  );
}

function SourcesManager({ feeds, onChanged }: { feeds: CalendarFeed[]; onChanged: () => void }) {
  const [name, setName] = useState("");
  const [url, setUrl] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const labelClasses = "text-[10px] uppercase tracking-widest text-muted/60 font-[family-name:var(--font-heading)] block mb-1";
  const inputClasses = "w-full bg-black/60 border border-card-border text-white text-sm px-2.5 py-1.5 focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60 focus:border-steel transition-colors";

  async function addFeed() {
    setBusy("add");
    setError(null);
    const res = await fetch("/api/production/calendar/feeds", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ name, url }),
    });
    if (res.ok) {
      const created = await res.json();
      // Refresh it immediately so events appear without a second user click.
      await fetch(`/api/production/calendar/feeds/${created.id}/refresh`, { method: "POST" });
      setName("");
      setUrl("");
      onChanged();
    } else {
      const data = await res.json().catch(() => null);
      setError(data?.error || "Failed to add");
    }
    setBusy(null);
  }

  async function refreshFeed(id: string) {
    setBusy(`refresh:${id}`);
    setError(null);
    const res = await fetch(`/api/production/calendar/feeds/${id}/refresh`, { method: "POST" });
    if (!res.ok) {
      const data = await res.json().catch(() => null);
      setError(data?.error || "Refresh failed");
    }
    onChanged();
    setBusy(null);
  }

  async function deleteFeed(id: string) {
    if (!confirm("Remove this calendar source? Cached events will be deleted.")) return;
    setBusy(`delete:${id}`);
    setError(null);
    const res = await fetch(`/api/production/calendar/feeds/${id}`, { method: "DELETE" });
    if (!res.ok) {
      // The response was thrown away, so onChanged() re-read the same list and
      // drew the source still sitting there. Indistinguishable from a click
      // that missed the button.
      const data = await res.json().catch(() => null);
      setError(data?.error || "Failed to remove this calendar source");
    }
    onChanged();
    setBusy(null);
  }

  return (
    <div className="space-y-5">
      <div className="space-y-3">
        <h4 className="text-[11px] uppercase tracking-widest text-white font-[family-name:var(--font-heading)]">Add ICS Subscription</h4>
        <div>
          <label htmlFor="calendar-page-client-display-name" className={labelClasses}>Display name</label>
          <input id="calendar-page-client-display-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="My iCloud" className={inputClasses} />
        </div>
        <div>
          <label htmlFor="calendar-page-client-ics-url" className={labelClasses}>ICS URL</label>
          <input id="calendar-page-client-ics-url" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://... or webcal://..." className={inputClasses} />
          <p className="text-[10px] text-muted/60 mt-1">Find this under Settings → Share Calendar → Public URL in your calendar app.</p>
        </div>
        {error && <p className="text-xs text-red-400">{error}</p>}
        <button onClick={addFeed} disabled={busy === "add" || !name.trim() || !url.trim()} className="w-full text-[10px] uppercase tracking-widest bg-steel text-black px-3 py-2 rounded hover:bg-white disabled:opacity-40 transition-colors font-[family-name:var(--font-heading)]">
          {busy === "add" ? "Adding..." : "Add Source"}
        </button>
      </div>

      <div className="border-t border-card-border" />

      <div className="space-y-3">
        <h4 className="text-[11px] uppercase tracking-widest text-white font-[family-name:var(--font-heading)]">Active Sources ({feeds.length})</h4>
        <p className="text-[10px] text-muted/60">These calendars refresh on their own about every 15 minutes.</p>
        {feeds.length === 0 ? (
          <p className="text-xs text-muted">No external calendars yet.</p>
        ) : (
          <ul className="space-y-2">
            {feeds.map((f) => (
              <li key={f.id} className="border border-card-border rounded p-3 space-y-1">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-sm text-white truncate">{f.name}</p>
                    <p className="text-[10px] text-muted truncate">{f.url}</p>
                    <p className="text-[10px] text-muted mt-1">
                      {f.eventCount} events
                      {f.lastSyncedAt && ` · last sync ${new Date(f.lastSyncedAt).toLocaleString()}`}
                    </p>
                    {f.lastSyncError && (
                      <p className="text-[10px] text-red-400 mt-1">Error: {f.lastSyncError}</p>
                    )}
                  </div>
                </div>
                <div className="flex gap-2 pt-1">
                  <button onClick={() => refreshFeed(f.id)} disabled={busy === `refresh:${f.id}`} className="text-[10px] uppercase tracking-widest text-muted hover:text-white border border-card-border hover:border-steel px-2 py-1 rounded transition-colors disabled:opacity-40">
                    {busy === `refresh:${f.id}` ? "Syncing..." : "Refresh"}
                  </button>
                  <button onClick={() => deleteFeed(f.id)} disabled={busy === `delete:${f.id}`} className="text-[10px] uppercase tracking-widest text-red-400 border border-red-400/30 hover:border-red-400 px-2 py-1 rounded transition-colors disabled:opacity-40">
                    Remove
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
