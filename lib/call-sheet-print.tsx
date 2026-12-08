/**
 * Shared print/preview rendering for a CallSheet.
 *
 * Used by:
 *  - app/cs/[token]/page.tsx          (public crew-facing share view)
 *  - app/app/production/callsheets/[id]/preview/page.tsx (admin Preview Output)
 *
 * Both routes do the same Prisma fetch (CALL_SHEET_PRINT_INCLUDE) and then
 * render <CallSheetPrintBody />. The token route checks expiry first; the
 * admin route is gated by the /admin layout's session check.
 *
 * Phase 2 Call Sheet Editor PR B.
 */

import {
  pickKeyContacts,
  unionCrewRows,
  type CallSheetCrewRow,
} from "@/lib/call-sheet-key-contacts";
import type { Prisma } from "@prisma/client";
import {
  PrintDocShell,
  PrintTitle,
  PrintMetaGrid,
  PrintSection,
  PrintTh,
  PrintTd,
  PrintKVRow,
  PrintDisclaimer,
  formatShootDate,
  emptyIfPlaceholder,
} from "@/components/shared/PrintDocShell";
import { BLOCK_LABELS, formatTime } from "@/lib/printable-helpers";
import { resolveTraveler } from "@/lib/travel";
import { getWorkspaceBrand, type WorkspaceBrand } from "@/lib/tenant-branding";

// ─────────────────────────────────────────────────────────────
// Prisma include shape (shared so both routes fetch consistently)
// ─────────────────────────────────────────────────────────────

export const CALL_SHEET_PRINT_INCLUDE = {
  project: {
    select: {
      id: true,
      // PE seam: donor Project.title is Project.name here (module 3).
      name: true,
      clientName: true,
      clientLogoUrl: true,
      director: true,
      producer: true,
      agency: true,
      projectCrew: {
        include: {
          crewMember: { select: { phone: true, email: true } },
        },
      },
    },
  },
  crewCalls: {
    orderBy: { callTime: "asc" },
    include: {
      crewMember: { select: { phone: true, email: true } },
    },
  },
  scheduleDay: {
    include: {
      crewAssignments: {
        include: {
          crewMember: { select: { phone: true, email: true } },
        },
      },
      // Travel page loop-closer: hotel departures are TravelBooking ground
      // legs tied to this shoot day. Rendered live; no denormalized columns.
      // A flight is never a hotel departure even if it carries a scheduleDayId.
      travelDepartures: {
        where: { mode: { not: "flight" } },
        orderBy: { departAt: "asc" },
        include: {
          crewMember: { select: { id: true, name: true, role: true } },
          castMember: { select: { id: true, name: true } },
          contact: { select: { id: true, name: true, company: true } },
        },
      },
    },
  },
  shootDaySchedule: {
    include: {
      blocks: {
        where: { track: "PRODUCTION" },
        orderBy: [{ sortOrder: "asc" }, { startTime: "asc" }],
        include: { location: true },
      },
    },
  },
  // A call sheet is a SAFETY document. Every per-call-sheet table the editor
  // writes rows into has to reach the printed sheet and the crew-facing
  // /cs/[token] view. Before this, the include stopped at the four relations
  // above, so key contacts, cast calls, catering, transportation, production
  // notes, and emergency contacts existed in the editor and were invisible to
  // the person carrying the sheet. Ported from GLM Admin
  // lib/call-sheet-print.tsx (donor commit 56c54053).
  keyContacts: { orderBy: { sortOrder: "asc" } },
  castCalls: { orderBy: { sortOrder: "asc" } },
  emergencyContacts: { orderBy: { sortOrder: "asc" } },
  meals: { orderBy: { sortOrder: "asc" } },
  vehicles: { orderBy: { sortOrder: "asc" } },
  productionNotes: { orderBy: { sortOrder: "asc" } },
} satisfies Prisma.CallSheetInclude;

export type CallSheetPrintData = Prisma.CallSheetGetPayload<{
  include: typeof CALL_SHEET_PRINT_INCLUDE;
}>;

// ─────────────────────────────────────────────────────────────
// Helpers (copied verbatim from the prior /cs/[token]/page.tsx)
// ─────────────────────────────────────────────────────────────

type CrewRow = CallSheetCrewRow;

const DEPARTMENTS: { name: string; match: (role: string) => boolean }[] = [
  {
    name: "Production",
    match: (r) =>
      /\b(producer|coordinator|script supervisor|production assistant|^pa$|\bpa\b|^1st ad|^2nd ad|first ad|second ad)\b/i.test(
        r,
      ) ||
      (/\bdirector\b/i.test(r) &&
        !/\b(director of photography|art director|set decorator|set director|production designer)\b/i.test(
          r,
        )),
  },
  {
    name: "Camera",
    match: (r) =>
      /\b(dp|director of photography|cinematographer|camera|1st ac|2nd ac|first ac|second ac|focus puller|loader|dit|b-cam|b cam|steadicam|gimbal|drone)\b/i.test(
        r,
      ),
  },
  {
    name: "Grip & Electric",
    match: (r) =>
      /\b(gaffer|electric|electrician|grip|best boy|dolly|bbe|bbg|swing|rigging)\b/i.test(
        r,
      ),
  },
  {
    name: "Sound",
    match: (r) => /\b(sound|boom|mixer|audio|playback)\b/i.test(r),
  },
  {
    name: "Art Department",
    match: (r) =>
      /\b(art director|production designer|set dresser|set decorator|set decoration|prop|art department|graphics)\b/i.test(
        r,
      ),
  },
  { name: "Wardrobe", match: (r) => /\b(wardrobe|stylist|costume)\b/i.test(r) },
  {
    name: "Hair & Makeup",
    match: (r) => /\b(hmu|hair|makeup|mua|groom)\b/i.test(r),
  },
  {
    name: "Transport",
    match: (r) => /\b(driver|transport|captain|teamster)\b/i.test(r),
  },
];

function classifyDept(role: string): string {
  for (const d of DEPARTMENTS) {
    if (d.match(role)) return d.name;
  }
  return "Other";
}

function groupByDept(rows: CrewRow[]): { dept: string; members: CrewRow[] }[] {
  const order = [...DEPARTMENTS.map((d) => d.name), "Other"];
  const groups = new Map<string, CrewRow[]>(order.map((d) => [d, []]));
  for (const row of rows) {
    groups.get(classifyDept(row.role))?.push(row);
  }
  return order
    .map((dept) => ({ dept, members: groups.get(dept) ?? [] }))
    .filter((g) => g.members.length > 0);
}



// Departure times are stored as UTC wall-clock (see lib/travel.ts); render in
// UTC so the call sheet shows exactly what the producer entered on the Travel tab.
function formatDepartTime(date: Date | null): string {
  if (!date) return "";
  return date.toLocaleTimeString("en-US", {
    hour: "numeric",
    minute: "2-digit",
    timeZone: "UTC",
  });
}

// ─────────────────────────────────────────────────────────────
// CallSheetPrintBody · the shared rendered body
// ─────────────────────────────────────────────────────────────

export async function CallSheetPrintBody(props: {
  callSheet: CallSheetPrintData;
  sentWithFrom?: string | null;
  brand?: WorkspaceBrand;
}) {
  // React renders this async child after the calling page's scope can unwind.
  // Re-enter from the already-authorized row so both admin preview and public
  // token views keep their follow-up reads tenant scoped.
  //
  // The re-entry builds a FRESH context, so any timezone the auth seam stamped
  // is gone. Resolve it and put it back before rendering: the /cs/[token] view
  // has no session to have stamped one in the first place, and every day this
  // document prints has to be the day the crew is actually on set.
  const { withTenant } = await import("@/lib/tenant-context");
  const { getTenantTimeZone } = await import("@/lib/tenant-timezone");
  const tenantId = props.callSheet.tenantId;
  const timeZone = await withTenant({ tenantId }, () => getTenantTimeZone());
  return withTenant({ tenantId, timezone: timeZone }, () =>
    CallSheetPrintBodyInner({ ...props, timeZone }),
  );
}

async function CallSheetPrintBodyInner({
  callSheet,
  sentWithFrom,
  brand: suppliedBrand,
  timeZone,
}: {
  callSheet: CallSheetPrintData;
  sentWithFrom?: string | null;
  brand?: WorkspaceBrand;
  timeZone: string;
}) {
  // Day index needs an extra small query (kept here so callers stay simple).
  // Done as a separate import to avoid importing prisma at module top.
  const { prisma } = await import("@/lib/prisma");
  const {
    getProjectShootDays,
    findShootDayForCallSheet,
    shootDayLabel,
    daysAfter,
    hotelsForShootDay,
  } = await import("@/lib/call-sheet-days");
  const [shootDays, brand] = await Promise.all([
    getProjectShootDays(callSheet.project.id),
    suppliedBrand ? Promise.resolve(suppliedBrand) : getWorkspaceBrand(),
  ]);
  // Day N of M counts SHOOT DAYS (ScheduleDay), not call sheets. Counting the
  // documents made a three-day job with one sheet print "Day 1 of 1". When the
  // sheet is not in the project's day list at all the cell is omitted rather
  // than guessed: crew act on this document.
  const currentDay = findShootDayForCallSheet(shootDays, callSheet.id);
  const dayLabel = shootDayLabel(shootDays, callSheet.id);
  // Phase 2 Call Sheet Editor PR H: the advance schedule is every shoot day
  // after this one, whether or not its call sheet has been built yet. Producers
  // print this on each day's call sheet so crew can see what is coming without
  // flipping between documents.
  const advanceSchedule = currentDay
    ? daysAfter(shootDays, currentDay.dayNumber).map((d) => ({
        id: d.key,
        dayNumber: d.dayNumber,
        shootDate: d.date,
        callTime: d.callTime,
        locationName: d.locationName,
        locationAddress: d.locationAddress,
        hasCallSheet: d.callSheetId !== null,
      }))
    : [];

  const project = callSheet.project;

  // Travel page loop-closer: live-render the Hotel block + Hotel Departures for
  // this shoot day from the travel tables. No denormalized CallSheet columns,
  // so the intentional CallSheet<->ScheduleDay dup-field set stays untouched.
  //
  // Both sides of the stay comparison go through shootDayKey (the tenant's
  // wall-clock zone), never `toISOString().slice(0, 10)`. The UTC slice used to
  // decide this: an evening check-in west of UTC stores as the NEXT UTC day, so
  // the arrival read as starting after the shoot day, the row was skipped, and
  // the whole Hotel block disappeared from a printed call sheet. The same
  // document already prints its day label through the tenant zone two lines up.
  // Crew drove to location with no hotel on the page.
  //
  // A missing checkout is treated as an open-ended stay rather than a reason to
  // drop the row. A hotel with a TBD checkout is still where the crew sleeps;
  // omitting it silently is the failure this block exists to prevent.
  const lodgingRows = await prisma.lodgingBooking.findMany({
    where: { projectId: callSheet.project.id },
    select: {
      hotelName: true,
      address: true,
      checkInAt: true,
      checkOutAt: true,
    },
  });
  const hotels = hotelsForShootDay(callSheet.shootDate, lodgingRows);
  const departures = (callSheet.scheduleDay?.travelDepartures ?? []).map(
    (d) => ({
      id: d.id,
      time: formatDepartTime(d.departAt),
      traveler: resolveTraveler(d).name,
      from: d.fromLocation,
      to: d.toLocation,
    }),
  );

  const crewCallRows: CrewRow[] = callSheet.crewCalls.map((c) => ({
    id: `cc:${c.id}`,
    crewMemberId: c.crewMemberId ?? null,
    name: c.name,
    role: c.role,
    callTime: c.callTime,
    phone: c.crewMember?.phone ?? null,
    email: c.crewMember?.email ?? null,
    notes: c.notes ?? null,
  }));
  const scheduleCrewRows: CrewRow[] = (
    callSheet.scheduleDay?.crewAssignments ?? []
  ).map((c) => ({
    id: `sca:${c.id}`,
    crewMemberId: c.crewMemberId ?? null,
    name: c.name,
    role: c.role,
    callTime: c.callTime,
    phone: c.crewMember?.phone ?? null,
    email: c.crewMember?.email ?? null,
    // Null on purpose. ScheduleCrewAssignment.notes is not typed on the call
    // sheet, so a producer has no way to know it would be published to
    // everyone carrying the sheet.
    notes: null,
  }));
  const projectCrewRows: CrewRow[] = (project.projectCrew ?? []).map((c) => ({
    id: `pc:${c.id}`,
    crewMemberId: c.crewMemberId ?? null,
    name: c.name,
    role: c.role,
    callTime: null,
    phone: c.crewMember?.phone ?? null,
    email: c.crewMember?.email ?? null,
    // Null on purpose, and this one matters. ProjectCrew.notes is edited on the
    // project Crew tab in the same row as dayRate and kitFee, so it holds deal
    // terms. Printing it here would hand every crew member somebody else's rate
    // negotiation.
    notes: null,
  }));

  const crew = unionCrewRows([crewCallRows, scheduleCrewRows, projectCrewRows]);
  // Prefer the producer's own CallSheetKeyContact rows; the role-regex scan of
  // the crew list is only a fallback for sheets where that table is empty, and
  // it carries no phone or email for a name pulled from the project's
  // director/producer strings (donor 56c54053).
  const keyContacts =
    callSheet.keyContacts.length > 0
      ? callSheet.keyContacts.map((kc) => ({
          role: kc.role,
          name: kc.name,
          phone: kc.phone,
          email: kc.email,
        }))
      : pickKeyContacts(crew, {
          director: emptyIfPlaceholder(project.director),
          producer: emptyIfPlaceholder(project.producer),
        });
  const crewByDept = groupByDept(crew);
  /*
   * Decided once over the whole crew, not per department, so every block on
   * the sheet has the same columns. Most call sheets carry no crew notes at
   * all, and the crew list is the densest table on the page, so an always
   * present empty column would cost width on every row for nothing.
   */
  const anyCrewNotes = crew.some((c) => !!c.notes);
  const blocks = callSheet.shootDaySchedule?.blocks ?? [];
  const generalCallTime = formatTime(callSheet.callTime);
  // Lunch on the call bar falls back to the producer's own meal row when the
  // call sheet's own lunchTime is blank (donor 56c54053).
  const lunchTime =
    formatTime(callSheet.lunchTime) ??
    formatTime(
      callSheet.meals.find((m) => /lunch/i.test(m.meal))?.time ?? null,
    );
  const wrapTime = formatTime(callSheet.wrapTime);
  const hasWeather =
    !!emptyIfPlaceholder(callSheet.weatherSummary) ||
    !!emptyIfPlaceholder(callSheet.weatherTemp) ||
    !!emptyIfPlaceholder(callSheet.weatherMorningSummary) ||
    !!emptyIfPlaceholder(callSheet.weatherMorningTemp) ||
    !!emptyIfPlaceholder(callSheet.weatherEveningSummary) ||
    !!emptyIfPlaceholder(callSheet.weatherEveningTemp) ||
    !!emptyIfPlaceholder(callSheet.sunrise) ||
    !!emptyIfPlaceholder(callSheet.sunset);
  const hasThreePeriodWeather =
    !!emptyIfPlaceholder(callSheet.weatherMorningSummary) ||
    !!emptyIfPlaceholder(callSheet.weatherMorningTemp) ||
    !!emptyIfPlaceholder(callSheet.weatherEveningSummary) ||
    !!emptyIfPlaceholder(callSheet.weatherEveningTemp);

  return (
    <PrintDocShell
      clientLogoUrl={emptyIfPlaceholder(project.clientLogoUrl)}
      clientName={emptyIfPlaceholder(project.clientName)}
      brand={brand}
      sentWithFrom={brand.showPoweredByOnPublicPages ? sentWithFrom : null}
    >
      <PrintTitle title="Call Sheet" />

      <PrintMetaGrid
        cells={[
          // PE seam: donor Project.title is Project.name here (module 3).
          { label: "Production", value: project.name },
          { label: "Client", value: emptyIfPlaceholder(project.clientName) },
          { label: "Date", value: formatShootDate(callSheet.shootDate, timeZone) },
          { label: "Day", value: dayLabel },
        ]}
      />

      <div className="bg-black text-white px-4 py-3 my-3 flex flex-wrap items-baseline gap-x-6 gap-y-2">
        <div className="flex items-baseline gap-2">
          <span className="font-heading uppercase tracking-[0.1em] text-[11px] text-gray-400">
            General Crew Call
          </span>
          <span className="font-heading text-2xl font-bold tabular-nums">
            {generalCallTime ?? "TBD"}
          </span>
        </div>
        <CallStat
          label="Sunrise"
          value={emptyIfPlaceholder(callSheet.sunrise)}
        />
        <CallStat label="Sunset" value={emptyIfPlaceholder(callSheet.sunset)} />
        <CallStat label="Lunch" value={lunchTime} />
        <CallStat label="Est. Wrap" value={wrapTime} />
      </div>

      {keyContacts.length > 0 && (
        <PrintSection title="Key Contacts">
          <table className="w-full text-xs border border-gray-300">
            <thead>
              <tr className="bg-gray-100">
                <PrintTh className="w-32">Role</PrintTh>
                <PrintTh>Name</PrintTh>
                <PrintTh className="w-32">Phone</PrintTh>
                <PrintTh>Email</PrintTh>
              </tr>
            </thead>
            <tbody>
              {keyContacts.map((kc) => (
                <tr
                  key={`${kc.role}:${kc.name ?? ""}`}
                  className="border-t border-gray-200"
                >
                  <PrintTd className="font-heading uppercase tracking-[0.06em] text-[11px] font-semibold bg-gray-50">
                    {kc.role}
                  </PrintTd>
                  <PrintTd>{kc.name ?? ""}</PrintTd>
                  <PrintTd>
                    {kc.phone ? (
                      <a
                        href={`tel:${kc.phone}`}
                        className="text-black hover:underline"
                      >
                        {kc.phone}
                      </a>
                    ) : (
                      ""
                    )}
                  </PrintTd>
                  <PrintTd>
                    {kc.email ? (
                      <a
                        href={`mailto:${kc.email}`}
                        className="text-black hover:underline break-all"
                      >
                        {kc.email}
                      </a>
                    ) : (
                      ""
                    )}
                  </PrintTd>
                </tr>
              ))}
            </tbody>
          </table>
        </PrintSection>
      )}

      {hasWeather && (
        <PrintSection title="Weather Forecast">
          <div className="border border-gray-300 p-3">
            {hasThreePeriodWeather ? (
              <div className="grid grid-cols-3 gap-3 mb-3">
                <WeatherPeriodCard
                  label="Morning"
                  summary={callSheet.weatherMorningSummary}
                  temp={callSheet.weatherMorningTemp}
                />
                <WeatherPeriodCard
                  label="Midday"
                  summary={callSheet.weatherSummary}
                  temp={callSheet.weatherTemp}
                />
                <WeatherPeriodCard
                  label="Evening"
                  summary={callSheet.weatherEveningSummary}
                  temp={callSheet.weatherEveningTemp}
                />
              </div>
            ) : (
              emptyIfPlaceholder(callSheet.weatherSummary) && (
                <p className="text-xs text-black leading-relaxed mb-2 whitespace-pre-wrap">
                  {callSheet.weatherSummary}
                </p>
              )
            )}
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
              {!hasThreePeriodWeather &&
                emptyIfPlaceholder(callSheet.weatherTemp) && (
                  <KV label="Temp" value={callSheet.weatherTemp!} />
                )}
              {emptyIfPlaceholder(callSheet.sunrise) && (
                <KV label="Sunrise" value={callSheet.sunrise!} />
              )}
              {emptyIfPlaceholder(callSheet.sunset) && (
                <KV label="Sunset" value={callSheet.sunset!} />
              )}
            </div>
          </div>
        </PrintSection>
      )}

      {callSheet.hospitalName && (
        <PrintSection title="Nearest Hospital">
          <table className="w-full text-xs border border-gray-300">
            <tbody>
              <PrintKVRow label="Hospital" value={callSheet.hospitalName} />
              {callSheet.hospitalAddress && (
                <PrintKVRow
                  label="Address"
                  value={
                    <a
                      href={`https://maps.apple.com/?q=${encodeURIComponent(callSheet.hospitalAddress)}`}
                      className="text-black underline"
                    >
                      {callSheet.hospitalAddress}
                    </a>
                  }
                />
              )}
              {callSheet.hospitalPhone && (
                <PrintKVRow
                  label="Phone"
                  value={
                    <a
                      href={`tel:${callSheet.hospitalPhone}`}
                      className="text-black"
                    >
                      {callSheet.hospitalPhone}
                    </a>
                  }
                />
              )}
              {callSheet.hospitalDistance && (
                <PrintKVRow
                  label="Distance"
                  value={callSheet.hospitalDistance}
                />
              )}
            </tbody>
          </table>
        </PrintSection>
      )}

      {callSheet.emergencyContacts.length > 0 && (
        <PrintSection title="Emergency Contacts">
          <table className="w-full text-xs border border-gray-300">
            <tbody>
              {callSheet.emergencyContacts.map((ec) => (
                <PrintKVRow key={ec.id} label={ec.label} value={ec.info} />
              ))}
            </tbody>
          </table>
        </PrintSection>
      )}

      {blocks.length > 0 && (
        <PrintSection title="Schedule / Scene Breakdown">
          <table className="w-full text-xs border border-gray-300">
            <thead>
              <tr className="bg-gray-100">
                <PrintTh className="w-20">Time</PrintTh>
                <PrintTh>Description</PrintTh>
                <PrintTh className="w-32 hidden sm:table-cell">
                  Location
                </PrintTh>
              </tr>
            </thead>
            <tbody>
              {blocks.map((b) => (
                <tr key={b.id} className="border-t border-gray-200">
                  <PrintTd className="tabular-nums whitespace-nowrap font-semibold">
                    {formatTime(b.startTime) ?? ""}
                  </PrintTd>
                  <PrintTd>
                    <div className="font-heading uppercase tracking-[0.06em] text-[11px] font-semibold">
                      {b.title?.trim() || BLOCK_LABELS[b.blockType] || b.blockType}
                    </div>
                    {b.description && (
                      <div className="text-gray-700 mt-0.5">
                        {b.description}
                      </div>
                    )}
                  </PrintTd>
                  <PrintTd className="hidden sm:table-cell text-gray-700">
                    {b.location?.name ?? ""}
                  </PrintTd>
                </tr>
              ))}
            </tbody>
          </table>
        </PrintSection>
      )}

      {crew.length > 0 && (
        <PrintSection title="Crew List">
          <table className="w-full text-xs border border-gray-300">
            {crewByDept.map(({ dept, members }) => (
              <tbody key={dept} className="border-t border-gray-300">
                <tr>
                  <td
                    colSpan={anyCrewNotes ? 5 : 4}
                    className="bg-gray-200 px-2 py-1.5 font-heading uppercase tracking-[0.08em] text-[11px] font-bold text-black"
                  >
                    {dept}
                  </td>
                </tr>
                <tr className="bg-gray-50">
                  <PrintTh className="w-32">Name</PrintTh>
                  <PrintTh>Role</PrintTh>
                  <PrintTh className="w-20">Call</PrintTh>
                  <PrintTh className="w-32">Phone</PrintTh>
                  {anyCrewNotes ? <PrintTh>Notes</PrintTh> : null}
                </tr>
                {members.map((c) => (
                  <tr key={c.id} className="border-t border-gray-200">
                    <PrintTd className="font-medium">{c.name}</PrintTd>
                    <PrintTd className="text-gray-700">{c.role}</PrintTd>
                    <PrintTd className="tabular-nums whitespace-nowrap">
                      {formatTime(c.callTime) ?? ""}
                    </PrintTd>
                    <PrintTd>
                      {c.phone ? (
                        <a
                          href={`tel:${c.phone}`}
                          className="text-black hover:underline"
                        >
                          {c.phone}
                        </a>
                      ) : (
                        ""
                      )}
                    </PrintTd>
                    {anyCrewNotes ? (
                      <PrintTd className="text-gray-700">{c.notes ?? ""}</PrintTd>
                    ) : null}
                  </tr>
                ))}
              </tbody>
            ))}
          </table>
        </PrintSection>
      )}

      {callSheet.castCalls.length > 0 && (
        <PrintSection title="Cast">
          <table className="w-full text-xs border border-gray-300">
            <thead>
              <tr className="bg-gray-100">
                <PrintTh>Cast</PrintTh>
                <PrintTh>Character</PrintTh>
                <PrintTh className="w-24">Pickup</PrintTh>
                <PrintTh className="w-24">H/MU</PrintTh>
                <PrintTh className="w-24">On Set</PrintTh>
                <PrintTh>Notes</PrintTh>
              </tr>
            </thead>
            <tbody>
              {callSheet.castCalls.map((cc) => (
                <tr key={cc.id} className="border-t border-gray-200">
                  <PrintTd className="font-medium">
                    {cc.actorName ?? ""}
                  </PrintTd>
                  <PrintTd className="text-gray-700">
                    {cc.characterName ?? ""}
                  </PrintTd>
                  <PrintTd className="tabular-nums whitespace-nowrap">
                    {formatTime(cc.pickupTime) ?? ""}
                  </PrintTd>
                  <PrintTd className="tabular-nums whitespace-nowrap">
                    {formatTime(cc.hmuCall) ?? ""}
                  </PrintTd>
                  <PrintTd className="tabular-nums whitespace-nowrap">
                    {formatTime(cc.onSetCall) ?? ""}
                  </PrintTd>
                  <PrintTd className="text-gray-700">
                    {[cc.scenes, cc.notes].filter(Boolean).join(" · ")}
                  </PrintTd>
                </tr>
              ))}
            </tbody>
          </table>
        </PrintSection>
      )}

      {callSheet.meals.length > 0 && (
        <PrintSection title="Catering">
          <table className="w-full text-xs border border-gray-300">
            <thead>
              <tr className="bg-gray-100">
                <PrintTh className="w-32">Meal</PrintTh>
                <PrintTh className="w-24">Time</PrintTh>
                <PrintTh>Vendor</PrintTh>
                <PrintTh>Notes</PrintTh>
              </tr>
            </thead>
            <tbody>
              {callSheet.meals.map((m) => (
                <tr key={m.id} className="border-t border-gray-200">
                  <PrintTd className="font-medium">{m.meal}</PrintTd>
                  <PrintTd className="tabular-nums whitespace-nowrap">
                    {formatTime(m.time) ?? m.time ?? ""}
                  </PrintTd>
                  <PrintTd className="text-gray-700">{m.vendor ?? ""}</PrintTd>
                  <PrintTd className="text-gray-700">{m.notes ?? ""}</PrintTd>
                </tr>
              ))}
            </tbody>
          </table>
        </PrintSection>
      )}

      {callSheet.vehicles.length > 0 && (
        <PrintSection title="Transportation">
          <table className="w-full text-xs border border-gray-300">
            <thead>
              <tr className="bg-gray-100">
                <PrintTh>Vehicle</PrintTh>
                <PrintTh>Assignment</PrintTh>
                <PrintTh className="w-32">Driver</PrintTh>
                <PrintTh>Notes</PrintTh>
              </tr>
            </thead>
            <tbody>
              {callSheet.vehicles.map((v) => (
                <tr key={v.id} className="border-t border-gray-200">
                  <PrintTd className="font-medium">{v.vehicle}</PrintTd>
                  <PrintTd className="text-gray-700">
                    {v.assignment ?? ""}
                  </PrintTd>
                  <PrintTd className="text-gray-700">{v.driver ?? ""}</PrintTd>
                  <PrintTd className="text-gray-700">{v.notes ?? ""}</PrintTd>
                </tr>
              ))}
            </tbody>
          </table>
        </PrintSection>
      )}

      {(callSheet.locationName || callSheet.locationAddress) && (
        <PrintSection title="Locations">
          <div className="border border-gray-300 p-3 text-xs">
            {callSheet.locationName && (
              <div className="font-heading uppercase tracking-[0.08em] text-[12px] font-bold text-black mb-2">
                Location 1: {callSheet.locationName}
              </div>
            )}
            <table className="w-full text-xs">
              <tbody>
                {callSheet.locationAddress && (
                  <PrintKVRow
                    label="Address"
                    value={
                      <a
                        href={`https://maps.apple.com/?q=${encodeURIComponent(callSheet.locationAddress)}`}
                        className="text-black underline"
                      >
                        {callSheet.locationAddress}
                      </a>
                    }
                  />
                )}
                {callSheet.parkingNotes && (
                  <PrintKVRow
                    label="Parking"
                    value={
                      <span className="whitespace-pre-wrap">
                        {callSheet.parkingNotes}
                      </span>
                    }
                  />
                )}
              </tbody>
            </table>
          </div>
        </PrintSection>
      )}

      {hotels.length > 0 && (
        <PrintSection title="Hotel">
          <table className="w-full text-xs border border-gray-300">
            <tbody>
              {hotels.map((h) => (
                <tr
                  key={`${h.propertyName}-${h.address ?? ""}`}
                  className="border-t border-gray-200 first:border-t-0"
                >
                  <PrintTd className="font-heading uppercase tracking-[0.06em] text-[11px] font-semibold bg-gray-50 w-48 align-top">
                    {h.propertyName}
                  </PrintTd>
                  <PrintTd>
                    {h.address ? (
                      <a
                        href={`https://maps.apple.com/?q=${encodeURIComponent(h.address)}`}
                        className="text-black underline"
                      >
                        {h.address}
                      </a>
                    ) : (
                      ""
                    )}
                  </PrintTd>
                </tr>
              ))}
            </tbody>
          </table>
        </PrintSection>
      )}

      {departures.length > 0 && (
        <PrintSection title="Hotel Departures">
          <table className="w-full text-xs border border-gray-300">
            <thead>
              <tr className="bg-gray-100">
                <PrintTh className="w-24">Depart</PrintTh>
                <PrintTh>Traveler</PrintTh>
                <PrintTh>Route</PrintTh>
              </tr>
            </thead>
            <tbody>
              {departures.map((d) => (
                <tr key={d.id} className="border-t border-gray-200">
                  <PrintTd className="tabular-nums whitespace-nowrap font-semibold">
                    {d.time || "TBD"}
                  </PrintTd>
                  <PrintTd>{d.traveler}</PrintTd>
                  <PrintTd className="text-gray-700">
                    {[d.from, d.to].filter(Boolean).join(" → ")}
                  </PrintTd>
                </tr>
              ))}
            </tbody>
          </table>
        </PrintSection>
      )}

      {advanceSchedule.length === 0 && currentDay && shootDays.length > 1 && (
        <PrintSection title="Advance Schedule">
          <div className="border border-gray-300 p-3 text-xs text-black">
            This is the last shoot day on the project.
          </div>
        </PrintSection>
      )}

      {advanceSchedule.length > 0 && (
        <PrintSection title="Advance Schedule">
          <table className="w-full text-xs border border-gray-300">
            <thead>
              <tr className="bg-gray-100">
                <PrintTh className="w-16">Day</PrintTh>
                <PrintTh className="w-32">Date</PrintTh>
                <PrintTh className="w-24">Call</PrintTh>
                <PrintTh>Location</PrintTh>
              </tr>
            </thead>
            <tbody>
              {advanceSchedule.map((d) => (
                <tr key={d.id} className="border-t border-gray-200">
                  <PrintTd className="font-heading uppercase tracking-[0.06em] text-[11px] font-semibold bg-gray-50">
                    Day {d.dayNumber}
                  </PrintTd>
                  <PrintTd>{formatShootDate(d.shootDate, timeZone)}</PrintTd>
                  <PrintTd className="tabular-nums">
                    {formatTime(d.callTime) ?? "TBD"}
                  </PrintTd>
                  <PrintTd>
                    {d.locationName ?? d.locationAddress ?? ""}
                    {!d.hasCallSheet && (
                      <span className="block text-[10px] text-gray-500">
                        Call sheet not issued yet. Times may change.
                      </span>
                    )}
                  </PrintTd>
                </tr>
              ))}
            </tbody>
          </table>
        </PrintSection>
      )}

      <EquipmentNotesPrint callSheet={callSheet} />

      {callSheet.productionNotes.length > 0 && (
        <PrintSection title="Production Notes">
          <div className="border border-gray-300 p-3 text-xs text-black leading-relaxed space-y-2">
            {callSheet.productionNotes.map((n) => (
              <div key={n.id} className="whitespace-pre-wrap">
                {n.body}
              </div>
            ))}
          </div>
        </PrintSection>
      )}

      {callSheet.specialInstructions && (
        <PrintSection title="Special Instructions">
          <div className="text-xs text-black leading-relaxed whitespace-pre-wrap border border-gray-300 p-3">
            {callSheet.specialInstructions}
          </div>
        </PrintSection>
      )}

      {callSheet.generalNotes && (
        <PrintSection title="Notes">
          <div className="text-xs text-black leading-relaxed whitespace-pre-wrap border border-gray-300 p-3">
            {callSheet.generalNotes}
          </div>
        </PrintSection>
      )}

      <PrintDisclaimer>
        <strong>Call times are CREW CALL.</strong> Report ready to work at your
        department. No forced calls without prior arrangement. If you are going
        to be late, contact the 1st AD or Production Coordinator immediately.
      </PrintDisclaimer>
    </PrintDocShell>
  );
}

function WeatherPeriodCard({
  label,
  summary,
  temp,
}: {
  label: string;
  summary: string | null | undefined;
  temp: string | null | undefined;
}) {
  const s = emptyIfPlaceholder(summary);
  const t = emptyIfPlaceholder(temp);
  return (
    <div className="border border-gray-200 p-2">
      <div className="font-heading uppercase tracking-[0.06em] text-[9px] text-gray-600 font-semibold mb-1">
        {label}
      </div>
      <div className="text-[11px] text-black font-semibold tabular-nums">
        {t ?? "-"}
      </div>
      <div className="text-[10px] text-gray-700">{s ?? ""}</div>
    </div>
  );
}

function EquipmentNotesPrint({
  callSheet,
}: {
  callSheet: {
    equipmentCamera?: string | null;
    equipmentLighting?: string | null;
    equipmentGrip?: string | null;
    equipmentSpecialty?: string | null;
    equipmentArriving?: string | null;
    equipmentReturning?: string | null;
    equipmentNotes?: string | null;
  };
}) {
  const rows: { label: string; value: string | null | undefined }[] = [
    { label: "Camera", value: callSheet.equipmentCamera },
    { label: "Lighting", value: callSheet.equipmentLighting },
    { label: "Grip", value: callSheet.equipmentGrip },
    { label: "Specialty", value: callSheet.equipmentSpecialty },
    { label: "Rentals Arriving", value: callSheet.equipmentArriving },
    { label: "Rentals Returning", value: callSheet.equipmentReturning },
    { label: "Notes", value: callSheet.equipmentNotes },
  ];
  const filled = rows.filter((r) => r.value && r.value.trim());
  if (filled.length === 0) return null;
  return (
    <PrintSection title="Equipment Notes">
      <div className="grid grid-cols-2 gap-3 border border-gray-300 p-3">
        {filled.map((r) => (
          <div key={r.label}>
            <div className="font-heading uppercase tracking-[0.06em] text-[9px] text-gray-600 font-semibold mb-0.5">
              {r.label}
            </div>
            <div className="text-[11px] text-black whitespace-pre-wrap leading-snug">
              {r.value}
            </div>
          </div>
        ))}
      </div>
    </PrintSection>
  );
}

function CallStat({ label, value }: { label: string; value: string | null }) {
  if (!value) return null;
  return (
    <div className="flex items-baseline gap-1.5">
      <span className="font-heading uppercase tracking-[0.06em] text-[10px] text-gray-400 font-semibold">
        {label}
      </span>
      <span className="text-sm font-semibold tabular-nums">{value}</span>
    </div>
  );
}

function KV({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <div className="font-heading uppercase tracking-[0.06em] text-[9px] text-gray-600 font-semibold">
        {label}
      </div>
      <div className="text-[11px] text-black">{value}</div>
    </div>
  );
}
