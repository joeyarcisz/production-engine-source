/**
 * production-engine.com landing page (standalone site root).
 *
 * Visual language (revised 2026-09-24): one quiet paper page. The previous
 * version put a five-card workflow diagram, an uppercase heading and a mono
 * "SHEET 0X" label on each of twelve bands, and the owner rejected it as far
 * too busy. The page now makes one argument, in order: the headline, one
 * example job from bid to paid, the four parts of the product, why it exists,
 * and a single closing action. Rajdhani stays for display lines only, in
 * sentence case; Inter carries everything else. The nav, footer, buttons
 * and closing come from components/marketing/SiteChrome.tsx and
 * site.module.css, shared with every public page; home.module.css holds only
 * what this page alone uses. Keep it this quiet: a new section should replace
 * one, not join them.
 *
 * POSITIONING (revised 2026-08-24)
 * --------------------------------
 * PE OS is the bid-to-invoice record. Producer-side shoot-day sheets stay on
 * that record so rates and costs do not get retyped. Call sheets the crew
 * confirms, including Sun Path, are CallSheet at calltimes.app, not this
 * product. Copy that said PE "sends the call sheet" or "Call sheets that
 * build themselves" collapsed that split and is not allowed back.
 *
 * Two rules hold this page honest going forward:
 *   1. Every capability named here has a page under /features that cites the
 *      surfaces implementing it. If a claim cannot survive that citation, it
 *      does not belong on this page.
 *   2. The offer shown here must match /pricing. The price is the one plan
 *      in lib/billing/catalog.ts (THE_PLAN), never typed by hand. The paid
 *      design-partner offer was retired on 2026-09-24.
 */
import { foundingSpotsLeft } from "@/lib/billing/founding";
import Link from "next/link";
import type { Metadata } from "next";
import { GrowthLink } from "@/components/growth/GrowthLink";
import { ProductionEngineIcon } from "@/components/marketing/ProductionEngineMark";
import { SiteFooter, SiteNav, SitePage } from "@/components/marketing/SiteChrome";
import site from "@/components/marketing/site.module.css";
import styles from "@/components/marketing/home.module.css";
import {
  CALLSHEET_CANONICAL_URL,
  CALLSHEET_PRODUCT_NAME,
  FOUNDER_DP_PAGE_URL,
  FOUNDER_NAME,
  STUDIO_PARENT_NAME,
} from "@/lib/entity";
import {
  organizationJsonLd,
  personJsonLd,
  softwareApplicationJsonLd,
  webSiteJsonLd,
} from "@/lib/structured-data";
import { serializeJsonLd } from "@/lib/json-ld";
import {
  FEATURE_STAGES,
  FEATURE_STAGE_BLURB,
  featurePagesByStage,
  featurePath,
} from "@/lib/feature-content";
import { THE_PLAN, formatPlanPrice } from "@/lib/billing/catalog";

/** The one plan's price, read from the billing catalog so this page and
 * /pricing can never disagree about it. */
const PLAN_PRICE = formatPlanPrice(THE_PLAN.monthlyCents);

export const metadata: Metadata = {
  title:
    "Production Engine | End-to-End Production Management Software",
  description:
    "Production management software for commercial film and photo companies. Estimate on your rate card, run the shoot, track hot costs, then bill and close the job.", // pragma: allowlist secret
  alternates: {
    canonical: "https://production-engine.com",
  },
};

export const revalidate = 300;

export default function ProductionEngineHome() {
  return (
    <SitePage>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: serializeJsonLd(organizationJsonLd()) }}
      />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: serializeJsonLd(personJsonLd()) }}
      />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: serializeJsonLd(webSiteJsonLd()) }}
      />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: serializeJsonLd(softwareApplicationJsonLd()) }}
      />
      <SiteNav trialCtaId="home_nav_trial" />
      <main>
        <PeHero />
        <PeStages />
        <PeFounder />
        <PeCta />
      </main>
      <SiteFooter trialCtaId="home_footer_trial" />
    </SitePage>
  );
}

// ─── HERO ─────────────────────────────────────────────────────────────
async function PeHero() {
  const foundingOpen = (await foundingSpotsLeft()) > 0;
  return (
    <section className={`${site.container} ${styles.hero}`} aria-labelledby="home-title">
      <h1 id="home-title" className={styles.headline}>
        <span>From the bid</span>{" "}
        <span>to the last invoice.</span>
        <span className="sr-only"> Production Engine</span>
      </h1>
      <p className={styles.lead}>
        Production management for commercial film and photo companies.
        Estimate on your own rate card, run the shoot, and close the job in
        one place.
      </p>
      <div className={site.actions}>
        <GrowthLink
          href="/pricing"
          ctaId="home_hero_trial"
          eventName="trial_signup_handoff"
          eventProperties={{ cta_position: "hero" }}
          className={`${site.button} ${site.buttonPrimary}`}
        >
          See plans
        </GrowthLink>
        <GrowthLink
          href="/estimator"
          ctaId="home_hero_estimator"
          eventName="estimator_handoff"
          eventProperties={{ cta_position: "hero" }}
          className={site.textLink}
        >
          See sample estimates <span className={site.arrow} aria-hidden="true">→</span>
        </GrowthLink>
      </div>
      <p className={styles.offer}>
        {foundingOpen ? (
          <Link href="/pricing">
            Founding 100: don&apos;t pay us until your clients pay you. No card.
          </Link>
        ) : (
          <>{PLAN_PRICE} a month for your whole team.</>
        )}
      </p>
      <ExampleJob />
    </section>
  );
}

// ─── EXAMPLE JOB ──────────────────────────────────────────────────────
// One job told the way its record keeps it: the approved estimate, the budget
// it became, the cost of each shoot day on the day, the close, and the last
// payment. Illustrative figures, but the arithmetic holds:
// 41,200 + 1,140 - 380 = 41,960 cost, and 52,800 - 41,960 = 10,840 margin.
const EXAMPLE_JOB = [
  { date: "Apr 12", event: "Estimate approved", note: "Standard option, 2 shoot days", amount: "$52,800" },
  { date: "Apr 12", event: "Budget set", note: "Carried over from the estimate", amount: "$41,200" },
  { date: "Apr 26", event: "Day 1 hot costs", note: "Crew overtime, 1.5 hours", amount: "+$1,140" },
  { date: "Apr 27", event: "Day 2 hot costs", note: "Location came in under", amount: "−$380" },
  { date: "May 3", event: "Actuals closed", note: "Vendors and payroll reconciled", amount: "$41,960" },
  { date: "Jun 2", event: "Last invoice paid", note: "INV-1042", amount: "$52,800" },
];

function ExampleJob() {
  return (
    <figure className={styles.sheetFigure} aria-label="An example job, from the approved estimate to the last payment">
      <div className={site.sheet}>
        <div className={styles.sheetHead}>
          <div>
            <p className={styles.sheetKicker}>Example job</p>
            <p className={styles.sheetTitle}>Spring beverage spot</p>
          </div>
          <p className={styles.sheetStatus}>Closed, paid in full</p>
        </div>
        <ol className={styles.ledger}>
          {EXAMPLE_JOB.map((row) => (
            <li key={row.event} className={styles.ledgerRow}>
              <span className={styles.ledgerDate}>{row.date}</span>
              <span className={styles.ledgerEvent}>{row.event}</span>
              <span className={styles.ledgerNote}>{row.note}</span>
              <span className={styles.ledgerAmount}>{row.amount}</span>
            </li>
          ))}
        </ol>
        <div className={styles.sheetFoot}>
          <dl className={styles.sheetTotals}>
            <div>
              <dt>Contract</dt>
              <dd>$52,800</dd>
            </div>
            <div>
              <dt>Cost</dt>
              <dd>$41,960</dd>
            </div>
          </dl>
          <div className={styles.margin}>
            <div className={styles.marginLabel}>Margin</div>
            <div className={styles.marginValue}>
              $10,840 <span className={styles.marginPercent}>20.5%</span>
            </div>
          </div>
        </div>
      </div>
    </figure>
  );
}

// ─── STAGES ───────────────────────────────────────────────────────────
// Each capability links to a page that cites the surfaces implementing it.
function PeStages() {
  return (
    <section className={`${site.container} ${styles.section}`} aria-labelledby="stages-title">
      <h2 id="stages-title" className={styles.sectionTitle}>
        The whole job in one place.
      </h2>
      <p className={styles.sectionLead}>
        Each part works on its own. Start with estimates and budgets, then
        bring the shoot day across once you trust the numbers.
      </p>
      <ol className={styles.stages}>
        {FEATURE_STAGES.map((stage) => (
          <li key={stage} className={styles.stage}>
            <h3 className={styles.stageName}>{stage}</h3>
            <p className={styles.stageBlurb}>{FEATURE_STAGE_BLURB[stage]}</p>
            <ul className={styles.stageLinks}>
              {featurePagesByStage(stage).map((page) => (
                <li key={page.slug}>
                  <Link href={featurePath(page.slug)}>{page.navLabel}</Link>
                </li>
              ))}
            </ul>
            {stage === "Shoot" ? (
              <p className={styles.stageAside}>
                Crew confirm and Sun Path live on{" "}
                <a href={CALLSHEET_CANONICAL_URL} rel="noopener noreferrer">
                  {CALLSHEET_PRODUCT_NAME}
                </a>
                .
              </p>
            ) : null}
          </li>
        ))}
      </ol>
      <div className={styles.sectionMore}>
        <Link href="/features" className={site.textLink}>
          See everything it does <span className={site.arrow} aria-hidden="true">→</span>
        </Link>
      </div>
    </section>
  );
}

// ─── WHY IT EXISTS ────────────────────────────────────────────────────
function PeFounder() {
  return (
    <section className={`${site.container} ${styles.section}`} aria-labelledby="founder-title">
      <div className={styles.founder}>
        <h2 id="founder-title" className={styles.founderLabel}>Why it exists</h2>
        <p className={styles.founderStatement}>
          Built inside active commercial production. The parts that make money
          visible exist because{" "}
          <a href={FOUNDER_DP_PAGE_URL}>{FOUNDER_NAME}, a Dallas director of photography</a>,
          was losing that money first, running {STUDIO_PARENT_NAME}.
        </p>
      </div>
    </section>
  );
}

// ─── CTA ──────────────────────────────────────────────────────────────
function PeCta() {
  return (
    <section className={`${site.container} ${site.closing}`} aria-labelledby="closing-title">
      <span className={site.closingMark}>
        <ProductionEngineIcon size={44} ink="#0a0a0a" />
      </span>
      <h2 id="closing-title" className={site.closingTitle}>
        Know what a job made while you can still do something about it.
      </h2>
      <p className={site.closingLead}>
        Start with a brief you have already priced. If the estimate, the
        budget, and the close do not hold up against how you actually work,
        you have lost an afternoon.
      </p>
      <div className={site.closingActions}>
        <GrowthLink
          href="/pricing"
          ctaId="home_final_trial"
          eventName="trial_signup_handoff"
          eventProperties={{ cta_position: "end_page" }}
          className={`${site.button} ${site.buttonPrimary}`}
        >
          See plans
        </GrowthLink>
        <GrowthLink
          href="/request-access"
          ctaId="home_final_access"
          eventName="access_request_handoff"
          eventProperties={{ cta_position: "end_page" }}
          className={`${site.button} ${site.buttonSecondary}`}
        >
          Talk to us first
        </GrowthLink>
      </div>
      <p className={site.closingNote}>
        {PLAN_PRICE} a month for your whole team, however many seats. If you
        cancel, your work stays readable.
      </p>
    </section>
  );
}
