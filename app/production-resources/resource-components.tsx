/**
 * Shared pieces for the field guide hub and guide pages.
 *
 * These pages sit in the same paper frame as the home page (SiteChrome) and
 * use its type roles from site.module.css, mirroring app/features so a
 * visitor moving between the two hubs stays on one site.
 */
import type { ReactNode } from "react";
import { GrowthLink } from "@/components/growth/GrowthLink";
import { ProductionEngineIcon } from "@/components/marketing/ProductionEngineMark";
import site from "@/components/marketing/site.module.css";
import {
  RESOURCE_BASE_PATH,
  type ResourceCategory,
  type ResourcePage,
  resourcePath,
} from "@/lib/growth-content";
import { THE_PLAN, formatPlanPrice } from "@/lib/billing/catalog";

/** The one plan's price, read from the billing catalog so these pages and
 * /pricing can never disagree about it. */
const PLAN_PRICE = formatPlanPrice(THE_PLAN.monthlyCents);

// ─── BREADCRUMB ─────────────────────────────────────────────────────────
/** How each category reads on screen. The stored values stay as they are
 * because the hub's section anchors are built from them. */
export const CATEGORY_LABEL: Record<ResourceCategory, string> = {
  "Use case": "Bidding and budgets",
  Alternatives: "Comparing tools",
  "Workflow failure": "Common problems",
};

export function GuideCrumbs({ category }: { category: ResourceCategory }) {
  return (
    <nav aria-label="Breadcrumb">
      <ol className={site.crumbs}>
        <li>
          <GrowthLink
            href={RESOURCE_BASE_PATH}
            ctaId="breadcrumb_resources"
            track={false}
          >
            Field guides
          </GrowthLink>
        </li>
        <li>{CATEGORY_LABEL[category]}</li>
      </ol>
    </nav>
  );
}

// ─── GUIDE INDEX ────────────────────────────────────────────────────────
export function GuideList({ pages }: { pages: ResourcePage[] }) {
  return (
    <ul className={site.index}>
      {pages.map((page) => (
        <li key={page.slug}>
          <GrowthLink
            href={resourcePath(page.slug)}
            ctaId={`resource_card_${page.slug}`}
            track={false}
            className={site.indexLink}
            aria-label={`Read ${page.title}`}
          >
            <span className={site.indexTitle}>{page.title}</span>
            <span className={site.indexDek}>{page.description}</span>
            <span className={site.indexArrow} aria-hidden>
              →
            </span>
          </GrowthLink>
        </li>
      ))}
    </ul>
  );
}

// ─── SECTION ────────────────────────────────────────────────────────────
export function GuideSection({
  id,
  title,
  lead,
  children,
}: {
  id: string;
  title: string;
  lead?: string;
  children: ReactNode;
}) {
  return (
    <section className={site.split} aria-labelledby={id}>
      <div>
        <h2 id={id} className={site.splitTitle}>
          {title}
        </h2>
        {lead ? <p className={site.splitBody}>{lead}</p> : null}
      </div>
      <div>{children}</div>
    </section>
  );
}

// ─── CTA ────────────────────────────────────────────────────────────────
export function GuideCta({
  resource,
  position,
  title,
}: {
  resource?: ResourcePage;
  position: "end_page" | "hub";
  title: string;
}) {
  return (
    <section
      className={`${site.container} ${site.closing}`}
      aria-labelledby={`guide-cta-${position}`}
    >
      <span className={site.closingMark}>
        <ProductionEngineIcon size={44} ink="#0a0a0a" />
      </span>
      <h2 id={`guide-cta-${position}`} className={site.closingTitle}>
        {title}
      </h2>
      <p className={site.closingLead}>
        Start with a job you have already bid. If the estimate, the
        budget, and the wrap don&apos;t hold up against how you actually
        work, you&apos;ve lost an afternoon.
      </p>
      <div className={site.closingActions}>
        <GrowthLink
          href="/pricing"
          ctaId={`${position}_trial`}
          eventName="trial_signup_handoff"
          eventProperties={{
            cta_position: position,
            resource_slug: resource?.slug ?? "resource_hub",
          }}
          className={`${site.button} ${site.buttonPrimary}`}
        >
          See plans
        </GrowthLink>
        <GrowthLink
          href="/estimator"
          ctaId={`${position}_estimator`}
          eventName="estimator_handoff"
          eventProperties={{
            cta_position: position,
            resource_slug: resource?.slug ?? "resource_hub",
          }}
          className={`${site.button} ${site.buttonSecondary}`}
        >
          Open the estimator
        </GrowthLink>
      </div>
      <p className={site.closingNote}>
        {PLAN_PRICE} a month for your whole team, however many seats. If you
        cancel, your work stays readable.
      </p>
    </section>
  );
}
