/**
 * The confirmation state, rendered by both entry paths.
 *
 * /demo/booked renders it on the server from Cal.com's redirect parameters.
 * /demo renders the same component in the browser when Cal's inline embed
 * reports a successful booking, so the visitor never leaves the site to see
 * it. One component, so the two paths cannot drift apart.
 *
 * It states only what we know. The meeting time appears when Cal sent one and
 * is otherwise absent, because the calendar invitation is the authority on the
 * time and a guessed one would be worse than none.
 */
import Link from "next/link";
import type { Ref } from "react";
import { formatMeetingTime, type BookedMeeting } from "./booking-params";
import site from "@/components/marketing/site.module.css";
import demo from "./demo.module.css";

export function BookingConfirmation({
  meeting,
  headingRef,
  headingId = "demo-confirmed",
}: {
  meeting: BookedMeeting | null;
  headingRef?: Ref<HTMLHeadingElement>;
  headingId?: string;
}) {
  return (
    <div className={site.intro}>
      <p className={site.kicker}>Demo booked</p>
      <h1 id={headingId} ref={headingRef} tabIndex={-1} className={site.pageTitle}>
        Your demo is booked
      </h1>

      {meeting ? (
        <dl className={demo.details}>
          <div className={demo.detail}>
            <dt className={demo.detailLabel}>Meeting time</dt>
            <dd className={demo.detailValue}>
              {formatMeetingTime(meeting)}
              {meeting.timeZoneFromCal ? null : (
                <span className={demo.detailNote}>
                  Shown in UTC, because the confirmation did not name a time
                  zone. Your calendar invitation shows it in yours.
                </span>
              )}
            </dd>
          </div>
          {meeting.reference ? (
            <div className={demo.detail}>
              <dt className={demo.detailLabel}>Booking reference</dt>
              <dd className={`${demo.detailValue} ${demo.reference}`}>{meeting.reference}</dd>
            </div>
          ) : null}
        </dl>
      ) : null}

      <p className={site.lead}>
        Cal.com emailed the calendar invitation and the meeting link. Reschedule
        and cancel run through the links inside that invitation, not through
        Production Engine. If it is not in your inbox within a few minutes,
        check spam for a message from Cal.com.
      </p>

      <p className={site.leadNote}>
        Landed here without booking?{" "}
        <Link href="/demo" className={site.inlineLink}>
          Pick a demo time
        </Link>
        .
      </p>
    </div>
  );
}
