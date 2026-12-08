/**
 * /marketplace: what Production Engine connects to, and the other apps we make.
 *
 * Laid out like the features hub: one row per group, the group and what it is
 * for on the left, its listings on the right. Every connection opens a page
 * that says what moves, which way, and which plan includes it. Apps link
 * straight out to their own sites. Listings come from lib/marketplace/listings.ts,
 * which leaves off anything this deployment cannot offer.
 */
import type { Metadata } from "next";
import Link from "next/link";
import site from "@/components/marketing/site.module.css";
import {
  CONNECTION_GROUPS,
  CONNECTION_GROUP_BLURB,
  MARKETPLACE_PATH,
  availableApps,
  availableConnections,
  connectionPath,
} from "@/lib/marketplace/listings";
import { MARKETPLACE_DOWNLOADS, downloadPagePath } from "@/lib/marketplace/downloads";
import { buildPageMetadata } from "@/lib/seo";
import { serializeJsonLd } from "@/lib/json-ld";
import { breadcrumbJsonLd } from "@/lib/structured-data";
import { FeatureCta, FeatureShell, PageIntro } from "../features/feature-components";

export const metadata: Metadata = buildPageMetadata({
  title: "Marketplace: Connections, Apps and Downloads | Production Engine",
  description:
    "Everything Production Engine connects to: Google Contacts, Calendar, Drive and Sheets, Vimeo, Frame.io, QuickBooks Online, your bank through Plaid, Saturation, Claude and ChatGPT, webhooks and developer tokens. Each one says what moves and which plan includes it. Download free fillable call sheet, manual budget top sheet and shot list PDFs.",
  path: MARKETPLACE_PATH,
});

export default function MarketplacePage() {
  const connections = availableConnections();
  const apps = availableApps();

  return (
    <FeatureShell>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: serializeJsonLd(
            breadcrumbJsonLd([
              { name: "Home", path: "/" },
              { name: "Marketplace", path: MARKETPLACE_PATH },
            ]),
          ),
        }}
      />

      <PageIntro title="Connect the tools you already run jobs with.">
        <p className={site.lead}>
          Production Engine brings in your contacts, files, budgets and bank
          activity, and sends shoot days, clients and invoices back out. Each
          connection below says what moves, which way, and which plan includes
          it.
        </p>
      </PageIntro>

      <div className={`${site.container} ${site.section}`}>
        <section id="downloads" className={site.split} aria-labelledby="downloads-title">
          <div>
            <h2 id="downloads-title" className={site.splitTitle}>Downloads</h2>
            <p className={site.splitBody}>Free production templates. Fill in a PDF or print it for the set. Enter your email to download, with no marketing subscription.</p>
          </div>
          <ul className={site.index}>
            {MARKETPLACE_DOWNLOADS.map((entry) => (
              <li key={entry.slug}>
                <Link href={downloadPagePath(entry.slug)} className={site.indexLink}>
                  <span className={site.indexTitle}>{entry.name}</span>
                  <span className={site.indexDek}>{entry.summary} Fillable PDF, US Letter {entry.orientation}.</span>
                  <span className={site.indexArrow} aria-hidden>→</span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
        {CONNECTION_GROUPS.map((group) => {
          const listings = connections.filter((listing) => listing.group === group);
          if (listings.length === 0) return null;
          const id = `group-${group.toLowerCase().replace(/[^a-z]+/g, "-")}`;
          return (
            <section key={group} className={site.split} aria-labelledby={id}>
              <div>
                <h2 id={id} className={site.splitTitle}>
                  {group}
                </h2>
                <p className={site.splitBody}>{CONNECTION_GROUP_BLURB[group]}</p>
              </div>
              <ul className={site.index}>
                {listings.map((listing) => (
                  <li key={listing.slug}>
                    <Link href={connectionPath(listing.slug)} className={site.indexLink}>
                      <span className={site.indexTitle}>{listing.name}</span>
                      <span className={site.indexDek}>{listing.summary}</span>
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

        {apps.length > 0 ? (
          <section className={site.split} aria-labelledby="group-apps">
            <div>
              <h2 id="group-apps" className={site.splitTitle}>
                Apps
              </h2>
              <p className={site.splitBody}>
                Other apps from Production Engine, each on its own site.
              </p>
            </div>
            <ul className={site.index}>
              {apps.map((app) => (
                <li key={app.name}>
                  <a href={app.href} rel="noopener noreferrer" className={site.indexLink}>
                    <span className={site.indexTitle}>{app.name}</span>
                    <span className={site.indexDek}>{app.summary}</span>
                    <span className={site.indexArrow} aria-hidden>
                      ↗
                    </span>
                  </a>
                </li>
              ))}
            </ul>
          </section>
        ) : null}
      </div>

      <FeatureCta
        ctaId="marketplace_hub"
        headline="Connect them to a real job."
        body="Pick a plan, connect what it includes, and run a brief you already priced through it. Connections live in your workspace under Company Settings, Integrations."
      />
    </FeatureShell>
  );
}
