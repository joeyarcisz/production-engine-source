/**
 * /compare/studiobinder
 *
 * Comparison pages are a credibility test before they are a traffic play. A
 * buyer arrives here already suspicious that the vendor writing the page has
 * rigged the table, and the fastest way to lose them is a grid where the
 * competitor loses every row.
 *
 * So this page says plainly where StudioBinder is the better purchase:
 * script-originated work, breakdown and stripboards, a free tier, a very
 * large install base, and confines our argument to the part we can actually
 * defend: the money and commitment layer after the plan is made.
 *
 * Claims about StudioBinder are limited to what their own public product and
 * marketing pages describe, observed 2026-08-16, and are dated on the page.
 * Anything we cannot verify from their material does not go on the table.
 */
import type { Metadata } from "next";
import Link from "next/link";
import site from "@/components/marketing/site.module.css";
import { buildPageMetadata } from "@/lib/seo";
import { THE_PLAN, formatPlanPrice } from "@/lib/billing/catalog";
import { serializeJsonLd } from "@/lib/json-ld";
import { breadcrumbJsonLd, faqJsonLd } from "@/lib/structured-data";
import { featurePath } from "@/lib/feature-content";
import {
  ComparisonTable,
  EntryList,
  FaqList,
  FeatureCta,
  FeatureShell,
  PageIntro,
  Section,
} from "../../features/feature-components";

const OBSERVED = "2026-08-16";
const OBSERVED_LABEL = new Date(`${OBSERVED}T12:00:00Z`).toLocaleDateString("en-US", {
  month: "long",
  day: "numeric",
  year: "numeric",
  timeZone: "UTC",
});

export const metadata: Metadata = buildPageMetadata({
  title: "Production Engine vs StudioBinder: An Honest Comparison",
  description:
    "Production Engine vs StudioBinder, including where StudioBinder is the better choice: planning a shoot versus running the whole job, from budget to wrap.",
  path: "/compare/studiobinder",
});

const COMPARISON_ROWS = [
  {
    dimension: "Built around",
    planningTool: "Planning a shoot, starting from a script",
    engine: "Running a commercial job, starting from a bid",
  },
  {
    dimension: "Estimating",
    planningTool: "A downloadable budget spreadsheet template",
    engine: "Estimates built on your own rate card, sent as client options",
  },
  {
    dimension: "Client approval",
    planningTool: "Share and export documents",
    engine: "The client picks an option from a link, and that creates the budget",
  },
  {
    dimension: "Committed money",
    planningTool: "Not offered",
    engine: "Purchase orders, vendor commitments, and change orders, tracked",
  },
  {
    dimension: "Cost on the shoot day",
    planningTool: "Not offered",
    engine: "Hot costs logged on the daily production report",
  },
  {
    dimension: "Where the job lands",
    planningTool: "Not offered",
    engine: "Estimated final cost worked out from commitments and actuals",
  },
  {
    dimension: "Payroll and crew payment",
    planningTool: "Not offered",
    engine: "Crew invoices and a payroll closeout step at wrap",
  },
  {
    dimension: "Wrap and closeout",
    planningTool: "Ends at the shoot",
    engine: "Actuals, a billing check, collections and aging, archive, close",
  },
  {
    dimension: "Getting paid",
    planningTool: "Handled outside the tool",
    engine: "What the client owes, and for how long, on the closed job",
  },
];

const STUDIOBINDER_WINS = [
  {
    title: "Projects that start from a script",
    body:
      "StudioBinder starts from the screenplay: screenwriting, AV scripts, and script documents are at its core. If your projects start as a script instead of a client brief, it fits and we don't.",
  },
  {
    title: "Breakdown, stripboards, and sides",
    body:
      "Element tagging, stripboards, and script sides are real StudioBinder features with nothing like them in Production Engine. A narrative or episodic team needs them, and we don't have them.",
  },
  {
    title: "Storyboards and mood boards",
    body:
      "StudioBinder's visual tools go further than ours. We have storyboards. We don't have their mood boards or the same depth of shot visualization.",
  },
  {
    title: "A free tier and a very large user base",
    body:
      "StudioBinder offers a free plan that doesn't expire, and says more than 1.5 million production companies and brands trust it. That is a real advantage for a student, a solo filmmaker, or anyone who needs a tool this afternoon at no cost.",
  },
];

const ENGINE_WINS = [
  {
    title: "The job starts from the bid",
    body:
      "An estimate is built on your company rate card and sent to the client as options, and the approved option becomes the project and its first budget. The number the client agreed to is the number the job starts from, with nothing retyped.",
  },
  {
    title: "Committed money is tracked separately from spend",
    body:
      "Purchase orders, vendor commitments, and change orders are tracked with approvals. Keeping what's promised apart from what's paid is what makes a mid-shoot margin number worth trusting.",
  },
  {
    title: "The day's cost is known on the day",
    body:
      "Hot costs are logged on the daily production report next to set issues and weather events, so an overage is a number you can act on, not a surprise at wrap.",
  },
  {
    title: "Wrap is a set of steps, not a folder",
    body:
      "Actuals against the budget, a check that the job is ready to bill, vendor and payroll closeouts, collections and aging, archive checks, and a close step. This is the half of the job that planning tools leave to spreadsheets.",
  },
];

/** The one plan's price, so the answer below moves with /pricing. */
const PLAN_MONTHLY_PRICE = formatPlanPrice(THE_PLAN.monthlyCents);

const FAQS = [
  {
    question: "Is Production Engine a StudioBinder replacement?",
    answer:
      "For a commercial production company, usually yes: call sheets, shot lists, scheduling, and the client portal are covered, plus the estimating, budget, payroll, and wrap tools StudioBinder doesn't have. For narrative work that starts from a script and depends on breakdown, stripboards, or sides, no. We don't have those, and we wouldn't tell you to switch for them.",
  },
  {
    question: "Do you have a free plan like StudioBinder does?",
    answer:
      `No, there is no free tier. There is one plan, ${PLAN_MONTHLY_PRICE} a month for your whole team. If a free-forever plan is a hard requirement, StudioBinder's free plan is the better answer, and we'd rather say so than waste your time.`,
  },
  {
    question: "Can we run both?",
    answer:
      "Some teams do, especially when narrative and commercial work run side by side. The overlap is call sheets and shot lists. The money side doesn't overlap at all. If you keep both, use StudioBinder for script and breakdown, and Production Engine for the commercial jobs where the margin has to hold up.",
  },
  {
    question: "How do we compare them fairly?",
    answer:
      "Take one recent job you already priced and closed, and run it through both from brief to final invoice. Compare the number each system gives you for what the job actually made. That one test tells you more than any feature grid, including this one.",
  },
];

export default function CompareStudioBinderPage() {
  return (
    <FeatureShell>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: serializeJsonLd(
            faqJsonLd(FAQS.map((f) => ({ q: f.question, a: f.answer }))),
          ),
        }}
      />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: serializeJsonLd(
            breadcrumbJsonLd([
              { name: "Home", path: "/" },
              { name: "Compare", path: "/compare/studiobinder" },
              { name: "StudioBinder", path: "/compare/studiobinder" },
            ]),
          ),
        }}
      />

      <PageIntro title="Production Engine vs StudioBinder">
        <p className={site.lead}>
          These are different kinds of product. StudioBinder plans a shoot,
          starting from a script. Production Engine runs a commercial job,
          starting from the bid and ending when the invoice is collected.
        </p>
        <p className={site.leadNote}>
          If your work starts as a screenplay, StudioBinder is probably the
          better buy. That section is first on purpose.
        </p>
      </PageIntro>

      <Section
        id="studiobinder-title"
        title="Four cases where StudioBinder is the better purchase"
        lead="We'd rather lose you now than have you switch back in month three. If any of these sound like your work, stop here."
      >
        <EntryList items={STUDIOBINDER_WINS} />
        <p className={site.note}>
          Based on StudioBinder&apos;s public product and marketing pages,
          checked {OBSERVED_LABEL}. Their product changes, so check what it
          does today at{" "}
          <a
            href="https://www.studiobinder.com"
            rel="nofollow noopener noreferrer"
            target="_blank"
            className={site.inlineLink}
          >
            studiobinder.com
          </a>
          .
        </p>
      </Section>

      <Section
        id="engine-title"
        title="The half of the job that happens after the plan"
        lead="A commercial production company does not lose money because the call sheet was late. It loses money in the gap between what was bid, what was committed, what the day cost, and what was eventually collected. That gap is where this product lives."
      >
        <EntryList items={ENGINE_WINS} />
      </Section>

      <Section id="table-title" title="Where each product stops">
        <ComparisonTable
          rows={COMPARISON_ROWS}
          planningLabel="StudioBinder"
          engineLabel="Production Engine"
        />
        <p className={site.note}>
          &ldquo;Not offered&rdquo; means StudioBinder&apos;s own pages
          don&apos;t describe it, not that their product falls short. It
          plans shoots well. We left screenwriting, breakdown, stripboards,
          and sides off this table on purpose, because we&apos;d lose every
          one of those rows.
        </p>
      </Section>

      <Section
        id="overlap-title"
        title="What both do"
        lead="Both have a producer-side call sheet, shot lists, a schedule, and a contact list. Crew confirm and Sun Path are CallSheet, not this comparison. If planning documents are all you need, choose on feel and price, because neither of us wins this part outright."
      >
        <div className={site.actions}>
          {[
            ["call-sheet-software", "Call sheets"],
            ["shot-list-software", "Shot lists"],
            ["production-scheduling-software", "Scheduling"],
            ["crew-management-software", "Crew"],
          ].map(([slug, label]) => (
            <Link key={slug} href={featurePath(slug)} className={site.textLink}>
              {label}{" "}
              <span className={site.arrow} aria-hidden>
                →
              </span>
            </Link>
          ))}
        </div>
      </Section>

      <Section id="questions-title" title="Questions producers ask">
        <FaqList faqs={FAQS} />
      </Section>

      <FeatureCta
        ctaId="compare_studiobinder"
        headline="Test it on a job you already closed."
        body="You know what that job actually made. Start, run it through, and see whether the system agrees with you."
      />
    </FeatureShell>
  );
}
