import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import site from "@/components/marketing/site.module.css";
import { FeatureShell, PageIntro } from "@/app/features/feature-components";
import { MARKETPLACE_DOWNLOADS, downloadPagePath, getMarketplaceDownload } from "@/lib/marketplace/downloads";
import { buildPageMetadata } from "@/lib/seo";
import { DownloadForm } from "./download-form";

type Props = { params: Promise<{ slug: string }> };
export function generateStaticParams() {
  return MARKETPLACE_DOWNLOADS.map(({ slug }) => ({ slug }));
}
export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const entry = getMarketplaceDownload((await params).slug);
  if (!entry) return { title: "Template not found", robots: { index: false, follow: false } };
  return buildPageMetadata({ title: `Free ${entry.name.toLowerCase()} PDF | Production Engine`, description: entry.summary, path: downloadPagePath(entry.slug) });
}
export default async function DownloadPage({ params }: Props) {
  const entry = getMarketplaceDownload((await params).slug);
  if (!entry) notFound();
  return <FeatureShell>
    <PageIntro crumbs={[{ label: "Marketplace", href: "/marketplace" }, { label: "Downloads" }]} title={entry.name}>
      <p className={site.lead}>{entry.summary}</p>
    </PageIntro>
    <section className={`${site.container} ${site.section} ${site.formSplit}`} aria-label={`${entry.name} download`}>
      <div>
        <h2 className={site.splitTitle}>A PDF for your next shoot.</h2>
        <p className={site.splitBody}>Free, fillable and printable. {entry.pages} {entry.pages === 1 ? "page" : "pages"}, US Letter, {entry.orientation}. Fill it in with a PDF reader or print it and write by hand.</p>
        <Link href="/marketplace#downloads" className={site.textLink}>Back to Marketplace</Link>
      </div>
      <DownloadForm slug={entry.slug} name={entry.name} />
    </section>
    <section className={`${site.container} ${site.section} ${site.sectionEnd}`} aria-labelledby="other-downloads-title">
      <h2 id="other-downloads-title" className={site.sectionLabel}>Other free downloads</h2>
      <ul className={site.footerList}>
        {MARKETPLACE_DOWNLOADS.filter((other) => other.slug !== entry.slug).map((other) => (
          <li key={other.slug}><Link href={downloadPagePath(other.slug)} className={site.inlineLink}>{other.name}</Link></li>
        ))}
      </ul>
    </section>
  </FeatureShell>;
}
