/**
 * Deterministic run-of-day generator for the call sheet auto-builder.
 *
 * Given a call sheet's anchor times (callTime, lunchTime, wrapTime) and an
 * optional shot count, returns a sensible default sequence of schedule
 * blocks that fills the day with industry-standard milestones (load-in,
 * safety meeting, HMU, blocking, shooting, lunch, wrap). Producers can
 * then refine the result in the existing ShootDayScheduleEditor; this
 * function only seeds a starting point.
 *
 * The intent is "Intel auto-build" without an LLM round trip. A future
 * upgrade can swap this template for an LLM-generated plan; the API
 * surface stays the same.
 */
import type { ScheduleBlockType } from "@prisma/client";

export interface AutoBlock {
  blockType: ScheduleBlockType;
  startTime: string; // "HH:MM"
  endTime: string;   // "HH:MM"
  title: string;
  description: string | null;
  sortOrder: number;
}

export interface BuildInput {
  callTime: string; // "HH:MM" required
  lunchTime: string | null;
  wrapTime: string | null;
  /** Optional shot count, used to label the AM/PM shooting blocks. */
  shotCount?: number | null;
}

function parseHHMM(s: string | null | undefined): number | null {
  if (!s) return null;
  const m = s.trim().match(/^(\d{1,2}):(\d{2})$/);
  if (!m) return null;
  const h = parseInt(m[1], 10);
  const min = parseInt(m[2], 10);
  if (h < 0 || h > 23 || min < 0 || min > 59) return null;
  return h * 60 + min;
}

function formatHHMM(minutes: number): string {
  const m = ((minutes % (24 * 60)) + 24 * 60) % (24 * 60);
  const h = Math.floor(m / 60);
  const mm = m % 60;
  return `${h.toString().padStart(2, "0")}:${mm.toString().padStart(2, "0")}`;
}

/**
 * Builds a default block sequence. Returns null if callTime can't be
 * parsed (caller should surface an error rather than write garbage).
 */
export function buildRunOfDayTemplate(input: BuildInput): AutoBlock[] | null {
  const start = parseHHMM(input.callTime);
  if (start === null) return null;

  const lunch = parseHHMM(input.lunchTime);
  const wrap = parseHHMM(input.wrapTime);

  // Fall back to a 12-hour day if no wrap time was given.
  const endOfDay = wrap ?? start + 12 * 60;
  // Lunch defaults to 6 hours after call if not specified.
  const lunchStart = lunch ?? start + 6 * 60;
  const lunchEnd = lunchStart + 60;

  const blocks: AutoBlock[] = [];
  let sortOrder = 0;
  const push = (
    blockType: ScheduleBlockType,
    durationMin: number,
    title: string,
    startMin: number,
    description: string | null = null,
  ): number => {
    const endMin = startMin + durationMin;
    blocks.push({
      blockType,
      startTime: formatHHMM(startMin),
      endTime: formatHHMM(endMin),
      title,
      description,
      sortOrder: sortOrder++,
    });
    return endMin;
  };

  // Pre-production morning sequence.
  let cursor = start;
  cursor = push("CREW_CALL", 15, "General Crew Call", cursor);
  cursor = push("LOAD_IN", 30, "Load In", cursor);
  cursor = push("SAFETY_MEETING", 15, "Safety Meeting", cursor);
  cursor = push("HMU", 60, "Hair & Makeup", cursor, "Cast through HMU");
  cursor = push("BLOCKING_REHEARSAL", 30, "Blocking / Rehearsal", cursor, "First setup");

  // AM shooting block fills the time up to lunch.
  if (cursor < lunchStart) {
    const amDuration = lunchStart - cursor;
    push(
      "SHOT",
      amDuration,
      input.shotCount && input.shotCount > 0 ? `Shoot Block 1 (AM)` : "Shoot Block 1",
      cursor,
      input.shotCount ? `Targeting first half of ${input.shotCount} shot${input.shotCount === 1 ? "" : "s"}` : null,
    );
  }

  // Lunch.
  push("MEAL_BREAK", 60, "Lunch", lunchStart);

  // PM shooting block fills lunch end through wrap-prep.
  const wrapPrepStart = Math.max(endOfDay - 30, lunchEnd + 30);
  if (lunchEnd < wrapPrepStart) {
    push(
      "SHOT",
      wrapPrepStart - lunchEnd,
      input.shotCount && input.shotCount > 0 ? `Shoot Block 2 (PM)` : "Shoot Block 2",
      lunchEnd,
      input.shotCount ? `Targeting back half of ${input.shotCount} shot${input.shotCount === 1 ? "" : "s"}` : null,
    );
  }

  // Wrap.
  push("WRAP_LOAD_OUT", endOfDay - wrapPrepStart, "Wrap / Load Out", wrapPrepStart);

  return blocks;
}
