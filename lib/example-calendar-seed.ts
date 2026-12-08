/**
 * Give a brand new workspace's Calendar something to show.
 *
 * lib/example-project-seed.ts seeds one guided-example job, and that job is a
 * COMPLETED August shoot: wrapped daily report, paid invoice, closed-out wrap
 * packet. A workspace holding only that fixture opens Production, Calendar to
 * an empty current week and an empty next week, because every date in the
 * walkthrough is already in the past relative to when the seed actually runs.
 * The guided example is a finished-job walkthrough on purpose; it should not
 * also have to pretend to be an upcoming shoot.
 *
 * So this is a second, small fixture: two fictional example clients and two
 * fictional example projects, each carrying a handful of ScheduleDay rows
 * dated relative to `now` rather than pinned to a fixed date, so the current
 * week and next week always show real holds, including the ladder from
 * pencil through confirmed and a same-day collision between a first hold and
 * a second hold from two different clients.
 *
 * It also writes the client and project row of a third job, Mesquite & Main,
 * which has no holds: it is a job that already finished and was closed, and
 * lib/example-jobs/mesquite-main.ts fills in everything it went through. It
 * lives here because this is where an example job's client is created before
 * lib/example-job-seed.ts reads every example client into its context.
 *
 * `isExample` stays FALSE on every project here, on purpose. lib/onboarding.ts
 * picks the guided-tour project with `project.findFirst({ where: { isExample:
 * true, ... } })`, and these two must never become that tour: they exist only
 * to populate the Calendar. They are still classified as fixtures everywhere
 * else, including money aggregates and the removal screen, through the
 * `pe-example-` id prefix every row here carries (see lib/example-project.ts
 * and lib/example-project-removal.ts).
 *
 * IDS ARE DETERMINISTIC AND UPSERTS RE-DATE ON EVERY RUN. Re-running this
 * seed (a reseed, or the CLI's --calendar-only flag) does not duplicate rows;
 * it re-asserts the same seven ScheduleDay ids at fresh dates around the new
 * `now`, which is how a demo workspace's Calendar gets refreshed later
 * without ever accumulating stale example holds.
 */
import type { Prisma } from "@prisma/client";

import { EXAMPLE_CLIENT_LOGOS } from "./example-project";
import { prisma } from "./prisma";

/** UTC midnight of the Monday on or before `now`. Same math as the
 * Calendar's own `getWeekStart` (app/app/production/calendar/
 * CalendarPageClient.tsx), so a hold placed at week offset N always falls in
 * the same on-screen week the Calendar computes for `now`. */
export function exampleCalendarWeekStart(now: Date): Date {
  const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  const day = d.getUTCDay();
  const diff = day === 0 ? -6 : 1 - day;
  d.setUTCDate(d.getUTCDate() + diff);
  return d;
}

/** `weekStart + offsetDays`, at 12:00:00.000Z, the way every other shoot day
 * in this fixture and in lib/example-project-seed.ts is stamped: a fixed
 * midday UTC instant so the calendar's UTC-date rendering never rounds a
 * hold onto the wrong day. */
export function exampleHoldDate(weekStart: Date, offsetDays: number): Date {
  const d = new Date(weekStart);
  d.setUTCDate(d.getUTCDate() + offsetDays);
  d.setUTCHours(12, 0, 0, 0);
  return d;
}

type HoldSeed = {
  key: string;
  clientKey: "harbor" | "ridgeline";
  label: string;
  offset: number;
  holdStatus: Prisma.ScheduleDayUncheckedCreateInput["holdStatus"];
  startTime: string;
  wrapTime: string | null;
};

/**
 * The hold ladder. W+3 and W+4 land in the CURRENT week no matter which
 * weekday `now` falls on (the Calendar's week always spans W to W+6); W+8
 * through W+10 land in next week; W+15 is two weeks out. W+8 is deliberately
 * shared by one Harbor & Pine hold and one Ridgeline hold, from two different
 * clients, at first_hold and second_hold: the collision the hold ladder
 * exists to demonstrate.
 */
const HOLDS: readonly HoldSeed[] = [
  { key: "cal-harbor-scout", clientKey: "harbor", label: "Tech scout", offset: 3, holdStatus: "confirmed", startTime: "09:00", wrapTime: "13:00" },
  { key: "cal-harbor-day-1", clientKey: "harbor", label: "Shoot day 1", offset: 8, holdStatus: "first_hold", startTime: "07:00", wrapTime: "19:00" },
  { key: "cal-harbor-day-2", clientKey: "harbor", label: "Shoot day 2", offset: 9, holdStatus: "first_hold", startTime: "07:00", wrapTime: "19:00" },
  { key: "cal-ridgeline-scout", clientKey: "ridgeline", label: "Location scout", offset: 4, holdStatus: "pencil", startTime: "08:00", wrapTime: null },
  { key: "cal-ridgeline-day-1", clientKey: "ridgeline", label: "Shoot day 1", offset: 8, holdStatus: "second_hold", startTime: "06:30", wrapTime: "18:30" },
  { key: "cal-ridgeline-pickup", clientKey: "ridgeline", label: "Pickup day", offset: 10, holdStatus: "released", startTime: "07:00", wrapTime: null },
  { key: "cal-ridgeline-day-2", clientKey: "ridgeline", label: "Shoot day 2", offset: 15, holdStatus: "pencil", startTime: "06:30", wrapTime: null },
] as const;

const LOCATION_NAME: Record<HoldSeed["clientKey"], string> = {
  harbor: "Dallas, TX",
  ridgeline: "Fort Worth, TX",
};

const EXAMPLE_MONEY_NOTE = "Fictional client created only to show holds on the Calendar.";
const EXAMPLE_PROJECT_NOTE = "TRAINING PROJECT: fictional job that exists to show holds on the Calendar.";
const CLOSED_JOB_CLIENT_NOTE = "Fictional client created only for a finished example job.";
const CLOSED_JOB_PROJECT_NOTE = "TRAINING PROJECT: all people, companies, rates, documents, and events are fictional.";

/**
 * Seed (or re-seed) the Calendar's example holds for one tenant.
 *
 * Assumes an ambient writable tenant scope, exactly like
 * lib/example-project-seed.ts's `seedInScope`: the caller has already entered
 * `withTenant({ tenantId, writable: true }, ...)`. Every id is built from
 * `exampleId`, so this works whether the tenant is mid-walkthrough-seed (keys
 * share the walkthrough's namespace) or has no walkthrough at all (the
 * `seedExampleCalendarHoldsForTenant` wrapper resolves its own namespace).
 */
export async function seedExampleCalendarHolds(
  tenantId: string,
  exampleId: (key: string) => string,
  now: Date,
): Promise<void> {
  const weekStart = exampleCalendarWeekStart(now);

  const harborClient = await prisma.client.upsert({
    where: { tenantId_name: { tenantId, name: "Harbor & Pine Coffee (Example)" } },
    create: {
      id: exampleId("client-harbor-pine"),
      tenantId,
      name: "Harbor & Pine Coffee (Example)",
      notes: EXAMPLE_MONEY_NOTE,
    },
    update: { notes: EXAMPLE_MONEY_NOTE },
  });

  const ridgelineClient = await prisma.client.upsert({
    where: { tenantId_name: { tenantId, name: "Ridgeline Outdoor (Example)" } },
    create: {
      id: exampleId("client-ridgeline"),
      tenantId,
      name: "Ridgeline Outdoor (Example)",
      notes: EXAMPLE_MONEY_NOTE,
    },
    update: { notes: EXAMPLE_MONEY_NOTE },
  });

  const mesquiteClient = await prisma.client.upsert({
    where: { tenantId_name: { tenantId, name: "Mesquite & Main Hardware (Example)" } },
    create: {
      id: exampleId("client-mesquite-main"),
      tenantId,
      name: "Mesquite & Main Hardware (Example)",
      notes: CLOSED_JOB_CLIENT_NOTE,
    },
    update: { notes: CLOSED_JOB_CLIENT_NOTE },
  });

  // Closed the way POST /api/wrap/projects/[id]/close leaves a job: phase and
  // status "closed", with closedAt and deletedAt stamped together. The job
  // spec re-asserts the same fields with the job's own close date; this row
  // only has to exist so the spec's context can read its client.
  const closedAt = exampleHoldDate(weekStart, -5);
  await prisma.project.upsert({
    where: { id: exampleId("project-mesquite-main") },
    create: {
      id: exampleId("project-mesquite-main"),
      tenantId,
      clientId: mesquiteClient.id,
      clientName: mesquiteClient.name,
      name: "Mesquite & Main Store Reopening Campaign (Example)",
      clientLogoUrl: EXAMPLE_CLIENT_LOGOS.mesquiteMain,
      color: "#B5653A",
      status: "closed",
      phase: "closed",
      closedAt,
      deletedAt: closedAt,
      notes: CLOSED_JOB_PROJECT_NOTE,
      isExample: false,
    },
    update: {
      name: "Mesquite & Main Store Reopening Campaign (Example)",
      clientLogoUrl: EXAMPLE_CLIENT_LOGOS.mesquiteMain,
      clientId: mesquiteClient.id,
      clientName: mesquiteClient.name,
      isExample: false,
    },
  });

  const harborProject = await prisma.project.upsert({
    where: { id: exampleId("project-harbor-pine") },
    create: {
      id: exampleId("project-harbor-pine"),
      tenantId,
      clientId: harborClient.id,
      clientName: harborClient.name,
      name: "Harbor & Pine Spring Spot (Example)",
      clientLogoUrl: EXAMPLE_CLIENT_LOGOS.harborPine,
      color: "#C9A227",
      status: "pre_production",
      phase: "pre_pro",
      notes: EXAMPLE_PROJECT_NOTE,
      // Never true here: this must not become the project the guided tour
      // links to. See the header comment.
      isExample: false,
    },
    update: {
      name: "Harbor & Pine Spring Spot (Example)",
      clientLogoUrl: EXAMPLE_CLIENT_LOGOS.harborPine,
      clientId: harborClient.id,
      clientName: harborClient.name,
      deletedAt: null,
      isExample: false,
    },
  });

  const ridgelineProject = await prisma.project.upsert({
    where: { id: exampleId("project-ridgeline") },
    create: {
      id: exampleId("project-ridgeline"),
      tenantId,
      clientId: ridgelineClient.id,
      clientName: ridgelineClient.name,
      name: "Ridgeline Trail Catalog (Example)",
      clientLogoUrl: EXAMPLE_CLIENT_LOGOS.ridgeline,
      color: "#7FA36B",
      status: "pre_production",
      phase: "pre_pro",
      notes: EXAMPLE_PROJECT_NOTE,
      isExample: false,
    },
    update: {
      name: "Ridgeline Trail Catalog (Example)",
      clientLogoUrl: EXAMPLE_CLIENT_LOGOS.ridgeline,
      clientId: ridgelineClient.id,
      clientName: ridgelineClient.name,
      deletedAt: null,
      isExample: false,
    },
  });

  const projectsByKey: Record<HoldSeed["clientKey"], { id: string }> = {
    harbor: harborProject,
    ridgeline: ridgelineProject,
  };

  for (const hold of HOLDS) {
    const date = exampleHoldDate(weekStart, hold.offset);
    const projectId = projectsByKey[hold.clientKey].id;
    // Re-asserted on the update branch so a reseed re-dates every hold to
    // whatever week `now` falls in now, which is how a demo workspace's
    // Calendar gets refreshed later.
    await prisma.scheduleDay.upsert({
      where: { id: exampleId(hold.key) },
      create: {
        id: exampleId(hold.key),
        tenantId,
        projectId,
        date,
        startTime: hold.startTime,
        wrapTime: hold.wrapTime,
        holdStatus: hold.holdStatus,
        label: hold.label,
        locationName: LOCATION_NAME[hold.clientKey],
      },
      update: {
        date,
        holdStatus: hold.holdStatus,
        label: hold.label,
        startTime: hold.startTime,
        wrapTime: hold.wrapTime,
        locationName: LOCATION_NAME[hold.clientKey],
      },
    });
  }
}
