"use client";

/**
 * The half of /demo that changes: Cal.com's inline embed, and the confirmation
 * that replaces it once a booking lands.
 *
 * This exists because booking used to end on cal.com's own confirmation page,
 * which is a third party surface we do not control and which advertises
 * Cal.com back to our visitor. Embedding the same calendar keeps the visitor
 * on production-engine.com through the booking, so the page can answer "what
 * now" itself.
 *
 * FAILURE IS THE DESIGN CONSTRAINT. Everything the reader needs (the trial
 * link, the capability list, the rest of the site) is server-rendered by the
 * page around this panel, never by this panel. If cal.com is blocked by an
 * extension, an ad blocker, a corporate proxy, or a bad network, this region
 * degrades to a plain link and the page stays useful. It never gates content
 * behind a script that may not arrive.
 */
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { captureBrowserEvent } from "@/lib/analytics-client";
import { BookingConfirmation } from "./BookingConfirmation";
import { parseBookedMeeting, type BookedMeeting } from "./booking-params";
import type { CalEmbedTarget } from "./cal-embed";
import site from "@/components/marketing/site.module.css";
import demo from "./demo.module.css";

const CONTAINER_ID = "pe-cal-inline";
/** How long to wait for Cal to paint its iframe before offering the plain
 * link instead. Long enough for a slow phone, short enough to still be an
 * answer rather than a spinner the reader gives up on. */
const EMBED_TIMEOUT_MS = 12_000;

type EmbedState = "loading" | "ready" | "unavailable";

type CalFn = ((...args: unknown[]) => void) & {
  q?: unknown[][];
  ns?: Record<string, unknown>;
};

type CalWindow = Window & { Cal?: CalFn };

/**
 * "Is this running in a browser that executes our JavaScript?" Answered
 * without a state write, so the server rendering and a JavaScript free
 * browser both get `false` and are shown the plain link instead of a spinner
 * that will never resolve.
 */
const NEVER_CHANGES = () => () => {};
const IN_BROWSER = () => true;
const ON_SERVER = () => false;

/**
 * Cal's embed script expects a global queue to already exist so calls made
 * before it finishes downloading are replayed on arrival. This is that queue,
 * written out rather than pasted as the vendor's minified one liner.
 */
function bootstrapCal(scriptSrc: string, onScriptError: () => void): void {
  const holder = window as CalWindow;
  if (holder.Cal) return;

  const queued: unknown[][] = [];
  const cal = function queueCall(...args: unknown[]) {
    queued.push(args);
  } as CalFn;
  cal.q = queued;
  cal.ns = {};
  holder.Cal = cal;

  const script = document.createElement("script");
  script.src = scriptSrc;
  script.async = true;
  script.addEventListener("error", onScriptError);
  document.head.appendChild(script);
}

/** Always call through window.Cal: the queue stub above is replaced by the
 * real API once the script lands, and a captured reference would go stale. */
function cal(...args: unknown[]): void {
  (window as CalWindow).Cal?.(...args);
}

/**
 * Cal's bookingSuccessful payload is not a contract we control, so the start
 * time is looked for in the few places it has been known to sit and then
 * validated by the same parser the redirect path uses. Anything unrecognized
 * yields no time, and the confirmation simply omits it.
 */
function meetingFromEvent(detail: unknown): BookedMeeting | null {
  if (typeof detail !== "object" || detail === null) return null;
  const data = (detail as { data?: unknown }).data;
  if (typeof data !== "object" || data === null) return null;

  const record = data as Record<string, unknown>;
  const booking = record.booking;
  const nested =
    typeof booking === "object" && booking !== null
      ? (booking as Record<string, unknown>)
      : {};

  for (const value of [record.startTime, record.date, nested.startTime]) {
    if (typeof value !== "string") continue;
    const parsed = parseBookedMeeting({ startTime: value });
    if (parsed) return parsed;
  }
  return null;
}

export function CalBookingPanel({ target }: { target: CalEmbedTarget }) {
  const [embed, setEmbed] = useState<EmbedState>("loading");
  const started = useSyncExternalStore(NEVER_CHANGES, IN_BROWSER, ON_SERVER);
  const [booked, setBooked] = useState(false);
  const [meeting, setMeeting] = useState<BookedMeeting | null>(null);
  const startedRef = useRef(false);
  const headingRef = useRef<HTMLHeadingElement>(null);

  const onBooked = useCallback((event: unknown) => {
    setMeeting(
      meetingFromEvent((event as { detail?: unknown } | null)?.detail ?? null),
    );
    setBooked(true);
    try {
      captureBrowserEvent("demo_booking_confirmed", { surface: "demo_inline_embed" });
    } catch {
      // Analytics must never be able to swallow the confirmation.
    }
  }, []);

  useEffect(() => {
    let live = true;
    const markUnavailable = () => {
      if (live) setEmbed("unavailable");
    };

    // React runs effects twice in development. Only the Cal calls are guarded,
    // because initializing twice would paint two calendars. The watchers below
    // are torn down and rebuilt with every run, so a development remount does
    // not leave the panel with no watcher at all.
    if (!startedRef.current) {
      startedRef.current = true;
      bootstrapCal(`${target.origin}/embed/embed.js`, markUnavailable);
      cal("init", { origin: target.origin });
      cal("inline", {
        elementOrSelector: `#${CONTAINER_ID}`,
        calLink: target.calLink,
        config: { layout: "month_view", theme: "light" },
      });
      cal("on", { action: "bookingSuccessful", callback: onBooked });
    }

    const container = () => document.getElementById(CONTAINER_ID);
    const painted = () => Boolean(container()?.querySelector("iframe"));
    /** Cal marks its own wrapper when the calendar cannot be shown, which is
     * what a wrong event path or a Cal outage looks like from here. Treating
     * it as unavailable turns a blank frame into the plain link. */
    const failed = () =>
      container()?.querySelector("cal-inline")?.getAttribute("loading") ===
      "failed";

    // Watching continues past the first painted frame on purpose: Cal inserts
    // its iframe first and only then marks the wrapper failed, so a check that
    // stopped at "painted" would call a broken calendar ready.
    const poll = window.setInterval(() => {
      if (!live) return;
      if (failed()) {
        markUnavailable();
        window.clearInterval(poll);
        return;
      }
      if (painted()) setEmbed("ready");
    }, 400);
    const timeout = window.setTimeout(() => {
      if (!painted() || failed()) markUnavailable();
      window.clearInterval(poll);
    }, EMBED_TIMEOUT_MS);

    return () => {
      live = false;
      window.clearInterval(poll);
      window.clearTimeout(timeout);
    };
  }, [target, onBooked]);

  // Send the reader, and a screen reader, to the confirmation rather than
  // leaving focus on a calendar that is no longer there.
  useEffect(() => {
    if (booked) headingRef.current?.focus();
  }, [booked]);

  if (booked) {
    return (
      <div aria-live="polite">
        <BookingConfirmation meeting={meeting} headingRef={headingRef} />
      </div>
    );
  }

  return (
    <div className={site.intro}>
      <p className={site.kicker}>Book a demo</p>
      <h1 className={site.pageTitle}>Pick a time</h1>
      <p className={site.lead}>
        Choose a slot below and you stay on this page. Cal.com sends the
        calendar invitation and the meeting link, and this page tells you what
        happens next.
      </p>

      <div className={`${site.sheet} ${demo.embed}`}>
        <div
          id={CONTAINER_ID}
          style={{
            minHeight: started && embed !== "unavailable" ? 620 : 0,
            overflow: "auto",
            // A frame Cal could not fill is worse than no frame: hide it and
            // let the plain link below stand on its own.
            display: embed === "unavailable" ? "none" : "block",
          }}
        />

        {started && embed === "loading" ? (
          <div role="status" className={`${demo.panelNote} ${demo.loading}`}>
            <p className={site.formText}>
              Loading the calendar from cal.com.
            </p>
          </div>
        ) : null}

        {embed === "unavailable" ? (
          <div role="status" className={demo.panelNote}>
            <p className={site.formHeading}>
              The calendar did not load in this browser.
            </p>
            <p className={site.formText}>
              This is usually an ad blocker, an extension, or a network that
              blocks cal.com. The scheduler still works in a new tab.
            </p>
            <a
              href={target.bookingUrl}
              target="_blank"
              rel="noreferrer"
              className={`${site.button} ${site.buttonSecondary}`}
            >
              Open the calendar on cal.com
            </a>
          </div>
        ) : null}

        <noscript>
          <div className={demo.panelNote}>
            <p className={site.formText}>
              The inline calendar needs JavaScript.{" "}
              <a href={target.bookingUrl} className={site.inlineLink}>
                Open the demo calendar on cal.com
              </a>{" "}
              instead, or pick a plan from the section below.
            </p>
          </div>
        </noscript>
      </div>
    </div>
  );
}
