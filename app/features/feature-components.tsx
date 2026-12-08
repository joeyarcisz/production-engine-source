/**
 * Shared pieces for the feature and comparison pages.
 *
 * These pages sit in the same paper frame as the home page (SiteChrome) and
 * use its type roles from site.module.css: a sentence-case title, one lead,
 * sections with a single heading each, and hairline rules instead of boxes.
 * Each piece below is one of those roles filled with feature content, so a
 * page reads as a short article rather than a stack of panels.
 */
import Link from "next/link";
import type { ReactNode } from "react";
import { GrowthLink } from "@/components/growth/GrowthLink";
import { ProductionEngineIcon } from "@/components/marketing/ProductionEngineMark";
import {
  SiteFooter,
  SiteNav,
  SitePage,
  type SiteSection,
} from "@/components/marketing/SiteChrome";
import site from "@/components/marketing/site.module.css";

/** Self-serve trial is the primary door sitewide (owner decision 2026-08-16). */
export const TRIAL_HREF = "/pricing";
export const ACCESS_HREF = "/request-access";

// ─── PAGE SHELL ─────────────────────────────────────────────────────────
export function FeatureShell({
  children,
  current,
}: {
  children: ReactNode;
  current?: SiteSection;
}) {
  return (
    <SitePage>
      <SiteNav trialCtaId="feature_nav_trial" current={current} />
      <main>{children}</main>
      <SiteFooter trialCtaId="feature_footer_trial" />
    </SitePage>
  );
}

// ─── INTRO ──────────────────────────────────────────────────────────────
export function PageIntro({
  crumbs,
  title,
  children,
}: {
  crumbs?: { label: string; href?: string }[];
  title: ReactNode;
  children?: ReactNode;
}) {
  return (
    <header className={`${site.container} ${site.intro}`}>
      {crumbs ? <Breadcrumbs trail={crumbs} /> : null}
      <h1 className={site.pageTitle}>{title}</h1>
      {children}
    </header>
  );
}

export function Breadcrumbs({
  trail,
}: {
  trail: { label: string; href?: string }[];
}) {
  return (
    <nav aria-label="Breadcrumb">
      <ol className={site.crumbs}>
        {trail.map((crumb) => (
          <li key={crumb.label}>
            {crumb.href ? (
              <Link href={crumb.href}>{crumb.label}</Link>
            ) : (
              <span>{crumb.label}</span>
            )}
          </li>
        ))}
      </ol>
    </nav>
  );
}

// ─── SECTION ────────────────────────────────────────────────────────────
export function Section({
  id,
  title,
  lead,
  children,
}: {
  id: string;
  title: ReactNode;
  lead?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <section className={`${site.container} ${site.section}`} aria-labelledby={id}>
      <h2 id={id} className={site.sectionTitle}>
        {title}
      </h2>
      {lead ? <p className={site.sectionLead}>{lead}</p> : null}
      {children}
    </section>
  );
}

// ─── ENTRIES ────────────────────────────────────────────────────────────
export function EntryList({
  items,
}: {
  items: { title: string; body: string }[];
}) {
  return (
    <ul className={site.entries}>
      {items.map((item) => (
        <li key={item.title} className={site.entry}>
          <h3 className={site.entryTitle}>{item.title}</h3>
          <p className={site.entryBody}>{item.body}</p>
        </li>
      ))}
    </ul>
  );
}

// ─── COMPARISON TABLE ───────────────────────────────────────────────────
/**
 * Below 768px each row restacks into a block with its column named above
 * each cell. Changing a table's display drops its semantics in some
 * browsers, so the roles are stated explicitly to keep it a table for
 * screen readers at every width.
 */
export function ComparisonTable({
  rows,
  planningLabel = "Planning-only production tools",
  engineLabel = "Production Engine",
}: {
  rows: { dimension: string; planningTool: string; engine: string }[];
  planningLabel?: string;
  engineLabel?: string;
}) {
  return (
    <div className={site.tableWrap}>
      <table className={site.table} role="table">
        <thead role="rowgroup">
          <tr role="row">
            <th scope="col" role="columnheader">
              <span className="sr-only">Compared on</span>
            </th>
            <th scope="col" role="columnheader">
              {planningLabel}
            </th>
            <th scope="col" role="columnheader">
              {engineLabel}
            </th>
          </tr>
        </thead>
        <tbody role="rowgroup">
          {rows.map((row) => (
            <tr key={row.dimension} role="row">
              <th scope="row" role="rowheader">
                {row.dimension}
              </th>
              <td role="cell" data-label={planningLabel}>
                {row.planningTool}
              </td>
              <td role="cell" data-label={engineLabel}>
                {row.engine}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

// ─── QUESTIONS ──────────────────────────────────────────────────────────
export function FaqList({
  faqs,
}: {
  faqs: { question: string; answer: string }[];
}) {
  return (
    <div className={site.faq}>
      {faqs.map((faq) => (
        <div key={faq.question} className={site.faqItem}>
          <h3 className={site.faqQuestion}>{faq.question}</h3>
          <p className={site.faqAnswer}>{faq.answer}</p>
        </div>
      ))}
    </div>
  );
}

// ─── CTA ────────────────────────────────────────────────────────────────
export function FeatureCta({
  ctaId,
  headline = "Run one real job through it.",
  body = "Start and bring a brief you already priced. If the estimate, the budget, and the close do not hold up against how you actually work, you have lost an afternoon.",
}: {
  ctaId: string;
  headline?: string;
  body?: string;
}) {
  return (
    <section className={`${site.container} ${site.closing}`} aria-labelledby="closing-title">
      <span className={site.closingMark}>
        <ProductionEngineIcon size={44} ink="#0a0a0a" />
      </span>
      <h2 id="closing-title" className={site.closingTitle}>
        {headline}
      </h2>
      <p className={site.closingLead}>{body}</p>
      <div className={site.closingActions}>
        <GrowthLink
          href={TRIAL_HREF}
          ctaId={`${ctaId}_trial`}
          eventName="trial_signup_handoff"
          eventProperties={{ cta_position: "end_page" }}
          className={`${site.button} ${site.buttonPrimary}`}
        >
          See plans
        </GrowthLink>
        <GrowthLink
          href={ACCESS_HREF}
          ctaId={`${ctaId}_access`}
          eventName="access_request_handoff"
          eventProperties={{ cta_position: "end_page" }}
          className={`${site.button} ${site.buttonSecondary}`}
        >
          Talk to us first
        </GrowthLink>
      </div>
    </section>
  );
}
