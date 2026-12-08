/**
 * /demo: booking that happens on Production Engine's own page.
 *
 * The defect this fixes: a visitor who asked for a demo got an email with a
 * cal.com link, booked, and landed on cal.com's confirmation page. That page
 * belongs to Cal.com, advertises Cal.com, and offers no way back here. The
 * funnel ended on someone else's site.
 *
 * Here, the calendar is embedded, so the booking finishes on this page and
 * this page answers what happens next. It needs no change to anyone's Cal.com
 * account. /demo/booked covers the other entry, a visitor who books from the
 * emailed link, and does need one setting changed there.
 *
 * Robots: this page takes the shared marketing treatment through
 * buildPageMetadata (indexable while MARKETING_INDEXABLE is true) and is in
 * the sitemap. It is not special cased in either direction.
 */
import type { Metadata } from "next";
import Link from "next/link";
import { buildPageMetadata } from "@/lib/seo";
import { CalBookingPanel } from "./CalBookingPanel";
import { DemoBriefing } from "./DemoBriefing";
import { SitePage, SiteFooter, SiteNav } from "@/components/marketing/SiteChrome";
import { demoEmbedTarget } from "./cal-embed";
import site from "@/components/marketing/site.module.css";

export const metadata: Metadata = buildPageMetadata({
  title: "Book a demo | Production Engine",
  description:
    "Pick a demo time without leaving Production Engine, or skip the wait and pick a plan today.",
  path: "/demo",
});

/**
 * Shown when CAL_DEMO_BOOKING_URL is missing or is not an https cal.com URL.
 * The reader gets a working path either way rather than an empty frame.
 */
function SchedulerUnavailable() {
  return (
    <div className={site.intro}>
      <p className={site.kicker}>Book a demo</p>
      <h1 className={site.pageTitle}>The demo calendar is not open right now</h1>
      <p className={site.lead}>
        Send your details and we will reply with a time. Or pick a plan
        below and bring what you find to the call.
      </p>
      <div className={site.actions}>
        <Link
          href="/request-access?from=demo&intent=demo"
          className={`${site.button} ${site.buttonPrimary}`}
        >
          Ask for a time
        </Link>
      </div>
    </div>
  );
}

export const revalidate = 300;

export default async function DemoPage() {
  const target = demoEmbedTarget();

  return (
    <SitePage>
      <SiteNav trialCtaId="demo_nav_trial" />
      <main>
        <section className={site.container}>
          {target ? (
            <CalBookingPanel target={target} />
          ) : (
            <SchedulerUnavailable />
          )}
        </section>
        <DemoBriefing />
      </main>
      <SiteFooter trialCtaId="demo_footer_trial" />
    </SitePage>
  );
}
