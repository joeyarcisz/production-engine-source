import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import CheckoutCanceledNotice from "./CheckoutCanceledNotice";
import PricingClient from "./PricingClient";
import styles from "./pricing.module.css";
import { SiteFooter, SiteNav, SitePage } from "@/components/marketing/SiteChrome";
import site from "@/components/marketing/site.module.css";
import { softwareApplicationJsonLd } from "@/lib/structured-data";
import { buildPageMetadata, SITE_URL } from "@/lib/seo";
import { serializeJsonLd } from "@/lib/json-ld";
import { FOUNDING_CAP, foundingSpotsLeft } from "@/lib/billing/founding";
import { formatPlanPrice, THE_PLAN } from "@/lib/billing/catalog";

const MONTHLY = formatPlanPrice(THE_PLAN.monthlyCents);
const YEARLY = formatPlanPrice(THE_PLAN.yearlyCents);

export const revalidate = 60;

export const metadata: Metadata = buildPageMetadata({
  title: "Pricing | Production Engine",
  description:
    `One Production Engine plan for commercial video production companies: estimates, budgets, crew, schedules and client invoices in one workspace, for your whole team. ${MONTHLY} a month or ${YEARLY} a year.`,
  path: "/pricing",
  // The Founding 100 share card (app/pricing/opengraph-image.tsx), not the sitewide one.
  ogImage: `${SITE_URL}/pricing/opengraph-image`,
});

// Every value is a list price from lib/billing/catalog.ts or the guided
// implementation fee. Nothing on this sheet is an invented number.
const FOUNDING_STACK = [
  {
    term: "Production Engine, free until your clients pay you",
    detail:
      "90 days minimum. No client has paid you through a Production Engine invoice yet? Another month free, automatically, for up to a year.",
    value: `Up to ${formatPlanPrice(THE_PLAN.monthlyCents * 12)}`,
  },
  {
    term: "Guided setup",
    detail: "We build the workspace with you: rates, crew, templates, your first job.",
    value: "$2,500",
  },
  {
    term: "Unlimited team seats",
    detail: "Your whole team, for the whole free run and after it.",
    value: "Included",
  },
  {
    term: "Your last 3 jobs imported",
    detail: "Send the budgets, crew lists and schedules in any format. We load them for you.",
    value: "Done for you",
  },
  {
    term: `${MONTHLY} a month, after`,
    detail: `The one plan, at the price everyone pays: ${MONTHLY} a month or ${YEARLY} a year for the whole team.`,
    value: "Every feature",
  },
] as const;

const CATCH = [
  [
    "What's the catch?",
    "We want 100 production companies running real jobs on Production Engine and telling us what breaks. That is the whole trade.",
  ],
  [
    "What counts as a client paying me?",
    "An invoice you send from Production Engine that your client pays. Until that happens, you keep getting another month free, up to a year from signup.",
  ],
  [
    "Do I need a card?",
    "No. Nothing is charged unless you choose a plan, and your work stays readable and exportable either way.",
  ],
  [
    "Can I earn more free time?",
    "Yes. Every production company that claims a spot through your referral link adds another month to your free run, up to the one-year cap. Your link is in your workspace.",
  ],
  [
    "What happens at 101?",
    "The offer closes. Everyone after that pays for the plan below from the first day.",
  ],
] as const;

const SEATS_NOTE =
  "One plan with every feature, one price for your whole team. Clients, crew and cast never take a seat either.";

export default async function PricingPage() {
  const spotsLeft = await foundingSpotsLeft();
  const open = spotsLeft > 0;
  return (
    <SitePage>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: serializeJsonLd(softwareApplicationJsonLd()) }}
      />
      <SiteNav trialCtaId="pricing_nav_trial" current="pricing" />
      <main>
        <Suspense fallback={null}>
          <CheckoutCanceledNotice />
        </Suspense>
        {open ? <FoundingOffer spotsLeft={spotsLeft} /> : null}

        <section
          className={`${site.container} ${open ? site.section : site.intro}`}
          aria-labelledby="plans-title"
        >
          {open ? (
            <>
              <p className={site.sectionLabel}>After the founding spots</p>
              <h2 id="plans-title" className={site.sectionTitle}>
                The plan
              </h2>
              <p className={site.sectionLead}>{SEATS_NOTE}</p>
            </>
          ) : (
            <>
              <h1 id="plans-title" className={site.pageTitle}>
                Pricing
              </h1>
              <p className={site.lead}>{SEATS_NOTE}</p>
            </>
          )}
          <PricingClient />
        </section>

        <section className={`${site.container} ${site.section} ${site.sectionEnd}`} aria-labelledby="deciding-title">
          <div className={site.split}>
            <div>
              <h2 id="deciding-title" className={site.splitTitle}>
                Still deciding
              </h2>
              <p className={site.splitBody}>
                Every feature has its own page, and the StudioBinder
                comparison says plainly where they are the better buy.
              </p>
            </div>
            <ul className={site.index}>
              <li>
                <Link href="/features" className={site.indexLink}>
                  <span className={site.indexTitle}>All features</span>
                  <span className={site.indexDek}>From the estimate to the close, stage by stage.</span>
                  <span className={site.indexArrow} aria-hidden>
                    →
                  </span>
                </Link>
              </li>
              <li>
                <Link href="/compare/studiobinder" className={site.indexLink}>
                  <span className={site.indexTitle}>Production Engine vs StudioBinder</span>
                  <span className={site.indexDek}>Where each product stops, and when to choose theirs.</span>
                  <span className={site.indexArrow} aria-hidden>
                    →
                  </span>
                </Link>
              </li>
            </ul>
          </div>
        </section>
      </main>
      <SiteFooter trialCtaId="pricing_footer_trial" />
    </SitePage>
  );
}

function FoundingOffer({ spotsLeft }: { spotsLeft: number }) {
  return (
    <>
      <section className={`${site.container} ${site.intro}`} aria-labelledby="founding-title">
        <p className={site.kicker}>Founding 100</p>
        <h1 id="founding-title" className={`${site.pageTitle} ${styles.offerTitle}`}>
          Don&apos;t pay us until your clients pay you.
        </h1>
        <p className={site.lead}>
          The first {FOUNDING_CAP} production companies run Production Engine free until a client pays
          an invoice they sent from Production Engine. At least 90 days, up to a full year. Then it is
          {" "}{MONTHLY} a month for the whole team. AI estimates run on credits you buy, and the bank
          feed starts with that first payment.
        </p>
        <div className={site.actions}>
          <Link href="/signup?from=pricing&offer=founding" className={`${site.button} ${site.buttonPrimary}`}>
            Claim a founding spot
          </Link>
        </div>
        <p className={styles.offerNote}>
          No card. Two minutes to a working workspace. Want the guided setup first?{" "}
          <Link
            href="/request-access?from=pricing&intent=demo&topic=guided%20implementation"
            className={site.inlineLink}
          >
            Book it
          </Link>
          .
        </p>
      </section>
      <section className={`${site.container} ${site.section}`} aria-labelledby="stack-title">
        <div className={site.split}>
          <div>
            <h2 id="stack-title" className={site.splitTitle}>
              What a founding spot gets you
            </h2>
            <p className={styles.spots}>
              <span className={styles.spotsValue}>{spotsLeft}</span>
              <span className={styles.spotsLabel}>of {FOUNDING_CAP} spots left</span>
            </p>
          </div>
          <div>
            <dl className={styles.stack}>
              {FOUNDING_STACK.map((row) => (
                <div key={row.term} className={styles.stackRow}>
                  <dt className={styles.stackTerm}>{row.term}</dt>
                  <dd className={styles.stackValue}>{row.value}</dd>
                  <dd className={styles.stackDetail}>{row.detail}</dd>
                </div>
              ))}
            </dl>
            <div className={styles.stackTotal}>
              <p>
                <span className={styles.stackTotalLabel}>Total value</span>
                <span className={styles.stackTotalValue}>
                  Up to {formatPlanPrice(THE_PLAN.monthlyCents * 12 + 250_000)}
                </span>
              </p>
              <p>
                <span className={styles.stackTotalLabel}>You pay</span>
                <span className={styles.stackTotalValue}>$0 until your clients pay you</span>
              </p>
            </div>
          </div>
        </div>
      </section>
      <section className={`${site.container} ${site.section}`} aria-labelledby="catch-title">
        <h2 id="catch-title" className={site.sectionTitle}>
          Sounds too good to be true
        </h2>
        <dl className={styles.catch}>
          {CATCH.map(([q, a]) => (
            <div key={q} className={styles.catchItem}>
              <dt>{q}</dt>
              <dd>{a}</dd>
            </div>
          ))}
        </dl>
      </section>
    </>
  );
}
