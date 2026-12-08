/**
 * /features: the capability hub.
 *
 * This page exists for two audiences at once. A buyer comparing production
 * software wants to know the scope in one screen. A search engine needs a
 * crawlable index that connects the category term to each capability page.
 * The stage grouping (Plan / Shoot / Money / Client) does both jobs: it is
 * how a production actually runs, and it is the argument: planning-only
 * tools cover the first column and stop.
 */
import type { Metadata } from "next";
import Link from "next/link";
import { GrowthLink } from "@/components/growth/GrowthLink";
import site from "@/components/marketing/site.module.css";
import {
  FEATURE_STAGES,
  FEATURE_STAGE_BLURB,
  featurePagesByStage,
  featurePath,
} from "@/lib/feature-content";
import { buildPageMetadata } from "@/lib/seo";
import { serializeJsonLd } from "@/lib/json-ld";
import { breadcrumbJsonLd, featureListJsonLd } from "@/lib/structured-data";
import { FeatureCta, FeatureShell, PageIntro, TRIAL_HREF } from "./feature-components";

export const metadata: Metadata = buildPageMetadata({
  title:
    "End-to-End Production Management Software | Production Engine",
  description:
    "Everything Production Engine does, from the estimate and call sheet through hot costs, actuals, collections, and close. The whole job, not just the shoot.",
  path: "/features",
});

export default function FeaturesHubPage() {
  return (
    <FeatureShell current="features">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: serializeJsonLd(featureListJsonLd()),
        }}
      />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: serializeJsonLd(
            breadcrumbJsonLd([
              { name: "Home", path: "/" },
              { name: "Features", path: "/features" },
            ]),
          ),
        }}
      />

      <PageIntro title="End-to-end production management, from the bid to getting paid.">
        <p className={site.lead}>
          Most production software plans the shoot and stops. Production
          Engine runs the whole job: what you bid, what you committed, what
          the day actually cost, what you billed, and what you collected.
        </p>
        <div className={site.actions}>
          <GrowthLink
            href={TRIAL_HREF}
            ctaId="features_hub_trial"
            eventName="trial_signup_handoff"
            eventProperties={{ cta_position: "hero" }}
            className={`${site.button} ${site.buttonPrimary}`}
          >
            See plans
          </GrowthLink>
          <Link href="/compare/studiobinder" className={site.textLink}>
            Compare with StudioBinder{" "}
            <span className={site.arrow} aria-hidden>
              →
            </span>
          </Link>
        </div>
      </PageIntro>

      {/* One row per stage: the stage and what it covers on the left, its
          capabilities on the right, each named short with its promise. */}
      <div className={`${site.container} ${site.section}`}>
        {FEATURE_STAGES.map((stage) => {
          const pages = featurePagesByStage(stage);
          if (pages.length === 0) return null;
          const id = `stage-${stage.toLowerCase()}`;
          return (
            <section key={stage} className={site.split} aria-labelledby={id}>
              <div>
                <h2 id={id} className={site.splitTitle}>
                  {stage}
                </h2>
                <p className={site.splitBody}>{FEATURE_STAGE_BLURB[stage]}</p>
              </div>
              <ul className={site.index}>
                {pages.map((page) => (
                  <li key={page.slug}>
                    <Link href={featurePath(page.slug)} className={site.indexLink}>
                      <span className={site.indexTitle}>{page.navLabel}</span>
                      <span className={site.indexDek}>{page.title}</span>
                      <span className={site.indexArrow} aria-hidden>
                        →
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          );
        })}
      </div>

      <FeatureCta
        ctaId="features_hub"
        headline="See the whole job in one system."
        body="Start with a brief you already priced. The estimate, the budget, the shoot days, and the close all stay on the same job."
      />
    </FeatureShell>
  );
}
