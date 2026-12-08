import { FALLBACK_TIME_ZONE } from "@/lib/tenant-timezone";
import { DocArticle, DocSection, Note, RefTable, docMetadata } from "../../_components/Doc";

export const metadata = docMetadata("rest/dates");

export default function RestDatesPage() {
  return (
    <DocArticle
      slug="rest/dates"
      lead="The API returns three kinds of time value. Each is read the way the Production Engine app itself reads it, so the API and the app always show the same day."
    >
      <DocSection id="kinds" title="Three kinds">
        <RefTable
          head={["Kind", "Format", "Fields"]}
          rows={[
            [
              "Shoot-day date, in the workspace time zone",
              <code key="f">YYYY-MM-DD</code>,
              <span key="x">
                a shoot day&apos;s <code>date</code>
              </span>,
            ],
            [
              "Calendar date, as entered",
              <code key="f">YYYY-MM-DD</code>,
              <span key="x">
                a project&apos;s <code>start_date</code> and <code>end_date</code>, a deliverable&apos;s <code>due_date</code>
              </span>,
            ],
            [
              "Instant, in UTC",
              <code key="f">2026-10-01T15:00:00.000Z</code>,
              <span key="x">
                every <code>created_at</code>, <code>updated_at</code> and other <code>_at</code> field
              </span>,
            ],
          ]}
        />
      </DocSection>

      <DocSection id="workspace-zone" title="The workspace time zone">
        <p>
          <code>GET /me</code> returns the workspace&apos;s zone as <code>workspace.time_zone</code>, an IANA name such as{" "}
          <code>America/Los_Angeles</code>. Every shoot day also carries it as <code>time_zone</code>. A workspace that has not
          chosen a zone uses <code>{FALLBACK_TIME_ZONE}</code>.
        </p>
        <p>
          A shoot day&apos;s <code>date</code> is the day in that zone, and its <code>call_time</code> and{" "}
          <code>wrap_time</code> are clock times there, exactly as the producer typed them (usually HH:MM).
        </p>
      </DocSection>

      <DocSection id="calendar-dates" title="Calendar dates">
        <p>
          Project start and end dates and deliverable due dates are the dates the producer picked. They carry no time zone:
          read them as plain calendar dates, and do not convert them.
        </p>
        <Note>Parse a <code>YYYY-MM-DD</code> value as a date, not as midnight UTC, or a client west of UTC will show the day before.</Note>
      </DocSection>
    </DocArticle>
  );
}
