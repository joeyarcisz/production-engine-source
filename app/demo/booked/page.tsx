/**
 * /demo/booked: the confirmation a visitor lands on after booking from the
 * emailed cal.com link.
 *
 * Cal.com event types have a "Redirect on booking" setting. Pointed here, it
 * ends the funnel on our own page instead of cal.com's. Cal appends booking
 * details to the URL when it redirects, so this page reads them, but every
 * one of them is optional and untrusted: see app/demo/booking-params.ts. With
 * no parameters at all the page still confirms the booking, still offers the
 * trial, and still says what the product does. That no parameter rendering is
 * the default, not a fallback, because a visitor can reach this URL directly
 * and because Cal's parameter names are not ours to depend on.
 *
 * Nothing on this page is derived from a parameter except the meeting time
 * and a booking reference, both shape checked, neither used for navigation.
 * Rendering is React's own escaping; there is no raw HTML on this page.
 */
import type { Metadata } from "next";
import { buildPageMetadata } from "@/lib/seo";
import { BookingConfirmation } from "../BookingConfirmation";
import { DemoBriefing } from "../DemoBriefing";
import { SitePage, SiteFooter, SiteNav } from "@/components/marketing/SiteChrome";
import { parseBookedMeeting, type RawSearchParams } from "../booking-params";
import site from "@/components/marketing/site.module.css";

export const metadata: Metadata = buildPageMetadata({
  title: "Your demo is booked | Production Engine",
  description:
    "Your Production Engine demo is on the calendar. Here is what happens next, and what you can start today.",
  path: "/demo/booked",
});

export default async function DemoBookedPage({
  searchParams,
}: {
  searchParams: Promise<RawSearchParams>;
}) {
  const meeting = parseBookedMeeting(await searchParams);

  return (
    <SitePage>
      <SiteNav trialCtaId="demo_booked_nav_trial" />
      <main>
        <section className={site.container}>
          <BookingConfirmation meeting={meeting} />
        </section>
        <DemoBriefing />
      </main>
      <SiteFooter trialCtaId="demo_booked_footer_trial" />
    </SitePage>
  );
}
