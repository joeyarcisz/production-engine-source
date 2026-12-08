/**
 * /marketplace/[slug]: one page per connection.
 *
 * The shape is the same for every connection: what it does, what moves and
 * which way, the plan that includes it, and where to connect it. "Connect"
 * opens the connection's own card on /app/system/integrations, which is where
 * a connection is made. Sign-in does not carry a return path, so the page also
 * names the way there in the app's menu. Claude and ChatGPT are the exception:
 * they connect from their own directories, so their button opens /connect.
 */
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { GrowthLink } from "@/components/growth/GrowthLink";
import site from "@/components/marketing/site.module.css";
import {
  INTEGRATIONS_MENU_TRAIL,
  MARKETPLACE_PATH,
  availableConnections,
  connectHref,
  connectionPath,
  getConnectionListing,
  planLine,
} from "@/lib/marketplace/listings";
import { buildPageMetadata } from "@/lib/seo";
import { serializeJsonLd } from "@/lib/json-ld";
import { breadcrumbJsonLd } from "@/lib/structured-data";
import { EntryList, FeatureShell, PageIntro, Section, TRIAL_HREF } from "../../features/feature-components";

type PageProps = {
  params: Promise<{ slug: string }> | { slug: string };
};

export function generateStaticParams() {
  return availableConnections().map((listing) => ({ slug: listing.slug }));
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { slug } = await params;
  const listing = getConnectionListing(slug);
  if (!listing) {
    return {
      title: "Not Found | Production Engine",
      robots: { index: false, follow: false },
    };
  }
  return buildPageMetadata({
    title: `Production Engine + ${listing.name} | Marketplace`,
    description: `${listing.summary} ${planLine(listing)}`,
    path: connectionPath(listing.slug),
  });
}

export default async function ConnectionPage({ params }: PageProps) {
  const { slug } = await params;
  const listing = getConnectionListing(slug);
  if (!listing) notFound();

  return (
    <FeatureShell>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: serializeJsonLd(
            breadcrumbJsonLd([
              { name: "Home", path: "/" },
              { name: "Marketplace", path: MARKETPLACE_PATH },
              { name: listing.name, path: connectionPath(listing.slug) },
            ]),
          ),
        }}
      />

      <PageIntro
        crumbs={[{ label: "Marketplace", href: MARKETPLACE_PATH }, { label: listing.group }]}
        title={listing.name}
      >
        <p className={site.lead}>{listing.summary}</p>
        <div className={site.actions}>
          <a href={connectHref(listing)} className={`${site.button} ${site.buttonPrimary}`}>
            {listing.connectElsewhere?.label ?? "Connect in your workspace"}
          </a>
          {listing.guide ? (
            <Link href={listing.guide.href} className={site.textLink}>
              {listing.guide.label}{" "}
              <span className={site.arrow} aria-hidden>
                →
              </span>
            </Link>
          ) : null}
        </div>
      </PageIntro>

      <Section id="moves-title" title="What moves">
        <EntryList items={listing.details} />
      </Section>

      <section className={`${site.container} ${site.section}`} aria-labelledby="plan-title">
        <h2 id="plan-title" className={site.sectionLabel}>
          Plan
        </h2>
        <p className={site.statement}>{planLine(listing)}</p>
      </section>

      <section className={`${site.container} ${site.section}`} aria-labelledby="where-title">
        <h2 id="where-title" className={site.sectionLabel}>
          Where to connect it
        </h2>
        <p className={site.statement}>
          {listing.connectElsewhere?.where ?? `In your workspace, open ${INTEGRATIONS_MENU_TRAIL}.`}
        </p>
        <p className={site.note}>
          No workspace yet?{" "}
          <GrowthLink
            href={TRIAL_HREF}
            ctaId={`marketplace_${listing.slug.replace(/-/g, "_")}_trial`}
            eventName="trial_signup_handoff"
            eventProperties={{ cta_position: "end_page" }}
            className={site.inlineLink}
          >
            Pick a plan
          </GrowthLink>
          , then connect it from there.{" "}
          <Link href={MARKETPLACE_PATH} className={site.inlineLink}>
            See every connection
          </Link>
          .
        </p>
      </section>

      <section
        className={`${site.container} ${site.section} ${site.sectionEnd}`}
        aria-labelledby="other-connections-title"
      >
        <h2 id="other-connections-title" className={site.sectionLabel}>
          Other connections
        </h2>
        <ul className={site.footerList}>
          {availableConnections()
            .filter((other) => other.slug !== listing.slug)
            .map((other) => (
              <li key={other.slug}>
                <Link href={connectionPath(other.slug)} className={site.inlineLink}>
                  {other.name}
                </Link>
              </li>
            ))}
        </ul>
      </section>
    </FeatureShell>
  );
}
