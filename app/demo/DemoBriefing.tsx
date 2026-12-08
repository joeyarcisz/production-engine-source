/**
 * Everything on /demo and /demo/booked below the booking panel.
 *
 * Order is deliberate. The reader has already said yes to a meeting, so the
 * job here is not to sell again: it is to give the impatient reader a door
 * that opens today, then hand the patient one six specific things they will
 * not have guessed from the marketing pages, then a way to keep reading.
 *
 * Every capability below was read out of the code that implements it before
 * it was written down. Nothing here is aspirational, and two candidate claims
 * were cut rather than softened: call sheet "safety notes" (the crew sheet has
 * hospital, emergency contacts, and a safety meeting block, but no safety
 * notes section) and a "locked" final cost record (a wrapped daily report does
 * refuse writes, but vendor closeout is deliberately reopenable). The
 * implementing modules, for whoever edits a claim next:
 *
 *   Estimate   lib/estimator-tools.ts (the three path keys), lib/rate-cards.ts
 *              (floor/middle/ceiling of each tenant rate range)
 *   Client     lib/estimate-portal.ts (32 random bytes, public field allowlist),
 *              app/estimate/[token]/page.tsx, proxy.ts (route is not protected)
 *   Call sheet lib/call-sheet-print.tsx (hospital and weather sections),
 *              lib/weather/tomorrow-io.ts (three period forecast)
 *   Shoot day  lib/meal-penalty.ts, app/api/shoot/dprs/[id]/wrap/route.ts
 *   Cost       lib/commitment-ledger.ts, lib/purchase-order-ledger.ts
 *   Wrap       lib/dpr-lock.ts, lib/dpr-actualization.ts, app/api/wrap/packets
 *
 * The paths stay in this comment and off the page: a producer reading the
 * page does not need our file tree, and the page should not publish it.
 *
 * Reworded into plain producer language on 2026-09-26 ("post to one ledger in
 * whole cents" and the like). No claim was added or strengthened; the one
 * dropped detail is "whole cents", which a producer never asked about.
 */
import Link from "next/link";
import { GrowthLink } from "@/components/growth/GrowthLink";
import site from "@/components/marketing/site.module.css";
import demo from "./demo.module.css";

interface Capability {
  /** Where in the job this happens. Doubles as the list marker. */
  stage: string;
  /** One sentence a producer would say, not a feature name. */
  claim: string;
}

const CAPABILITIES: Capability[] = [
  {
    stage: "Estimate",
    claim:
      "The estimator prices every job three ways at once: Minimum, Right and Premium. Once your rate card is in, those land near the low end, the middle and the high end of the ranges you set.",
  },
  {
    stage: "Client",
    claim:
      "Your client opens the estimate from a link, with no account and no password, and never sees your base rates, your markup or your internal notes.",
  },
  {
    stage: "Call sheet",
    claim:
      "Every call sheet carries the nearest hospital, with a number crew can tap from a phone, and the shoot day's weather for morning, midday and evening.",
  },
  {
    stage: "Shoot day",
    claim:
      "Late lunches count themselves. When you wrap the day, each started half hour past six hours from crew call goes on the daily report as a meal penalty.",
  },
  {
    stage: "Cost",
    claim:
      "A vendor commitment and the purchase order you issue against it go on the same cost ledger. Issuing the PO cancels the commitment's own line, so the same money is never committed twice.",
  },
  {
    stage: "Wrap",
    claim:
      "A wrapped day's report stops taking edits. Approved hot costs count toward actuals once, never twice, and fixing a wrap packet you already sent makes a new version instead of changing the one you sent.",
  },
];

const KEEP_READING: Array<{ href: string; label: string; note: string }> = [
  {
    href: "/pricing",
    label: "Pricing",
    note: "Every plan, monthly or yearly, with the seats, live jobs, storage and features stated on each.",
  },
  {
    href: "/security",
    label: "Security",
    note: "How each company's data is kept apart, how sign-in works, and what we don't claim.",
  },
  {
    href: "/estimator",
    label: "The estimator",
    note: "Open it on a brief of your own before the meeting, without signing in.",
  },
  {
    href: "/production-resources",
    label: "Field guides",
    note: "Written for estimating, rate cards, and the places margin leaks.",
  },
  {
    href: "/changelog",
    label: "Changelog",
    note: "What shipped, and when.",
  },
];

/** The impatient path. Every new workspace starts on a paid plan, so a reader
 * who does not want to wait for a meeting is sent to /pricing. */
function StartNow() {
  return (
    <section className={site.split} aria-labelledby="demo-start-now">
      <div>
        <h2 id="demo-start-now" className={site.splitTitle}>
          You do not have to wait to try it
        </h2>
      </div>
      <div>
        <p className={demo.prose}>
          Signup is open. Pick a plan and your workspace opens as soon as
          checkout completes. You confirm your email, then checkout opens for
          the plan you picked. The workspace comes with an example project
          already in it, so the estimator and the call sheet have real work to
          show you before you load a single rate of your own.
        </p>
        <div className={site.actions}>
          <GrowthLink
            href="/pricing"
            ctaId="demo_start_trial"
            className={`${site.button} ${site.buttonPrimary}`}
          >
            See plans
          </GrowthLink>
          <span className={demo.actionNote}>
            Keep the meeting either way. Bring what you find.
          </span>
        </div>
      </div>
    </section>
  );
}

/** Six specific behaviors, cited. Deliberately a numbered schedule rather
 * than a row of benefit cards: the reader is scanning, not shopping. */
function WorthKnowing() {
  return (
    <section className={site.split} aria-labelledby="demo-worth-knowing">
      <div>
        <h2 id="demo-worth-knowing" className={site.splitTitle}>
          A few things worth knowing before we talk
        </h2>
        <p className={site.splitBody}>
          These are in the product today. Each one is easier to ask about than to
          discover on your own.
        </p>
      </div>
      <div>
        <ul className={demo.stack}>
          {CAPABILITIES.map((capability) => (
            <li key={capability.stage}>
              <h3 className={site.entryTitle}>{capability.stage}</h3>
              <p className={site.entryBody}>{capability.claim}</p>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}

function KeepReading() {
  return (
    <section className={site.split} aria-labelledby="demo-keep-reading">
      <div>
        <h2 id="demo-keep-reading" className={site.splitTitle}>
          Keep looking around
        </h2>
      </div>
      <div>
        <ul className={site.index}>
          {KEEP_READING.map((item) => (
            <li key={item.href}>
              <Link href={item.href} className={site.indexLink}>
                <span className={site.indexTitle}>{item.label}</span>
                <span className={site.indexDek}>{item.note}</span>
                <span className={site.indexArrow} aria-hidden>
                  →
                </span>
              </Link>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}

/**
 * Rendered by both pages, in both states. It is plain server-rendered markup
 * with no client dependency, so it is readable and its links are clickable
 * whether or not the Cal.com embed script ever loads.
 */
export function DemoBriefing() {
  return (
    <div className={`${site.container} ${site.section} ${site.sectionEnd}`}>
      <StartNow />
      <WorthKnowing />
      <KeepReading />
    </div>
  );
}
