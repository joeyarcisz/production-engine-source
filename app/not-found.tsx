import type { Metadata } from "next";
import Link from "next/link";
import { SiteFooter, SiteNav, SitePage } from "@/components/marketing/SiteChrome";
import site from "@/components/marketing/site.module.css";

/**
 * The 404 for any URL that matches nothing outside the signed-in app.
 *
 * Without this file an unmatched public URL fell through to Next's built-in
 * page: black text on white, outside the paper design, with no way back to
 * the site. The signed-in app and the token links (estimates, portals, W-9s)
 * keep their own not-found pages, which render closer to where the visitor
 * was.
 */
// Next adds its own robots noindex to every 404, but the root layout's
// "index, follow" would still render beside it. Setting robots here replaces
// the layout's, so the page's two robots tags agree.
export const metadata: Metadata = {
  title: "Page not found | Production Engine",
  robots: { index: false, follow: true },
};

const WAYS_BACK = [
  { href: "/", label: "Home" },
  { href: "/features", label: "Features" },
  { href: "/pricing", label: "Pricing" },
  { href: "/production-resources", label: "Field guides" },
];

export default function NotFound() {
  return (
    <SitePage>
      <SiteNav trialCtaId="not_found_nav_trial" />
      <main>
        <header className={`${site.container} ${site.intro} ${site.sectionEnd}`}>
          <p className={site.kicker}>404</p>
          <h1 className={site.pageTitle}>There&apos;s no page at this address.</h1>
          <p className={site.lead}>
            The link may be old, or it may have a typo. Everything on the site
            is one of these away.
          </p>
          <div className={site.actions}>
            {WAYS_BACK.map(({ href, label }) => (
              <Link key={href} href={href} className={site.textLink}>
                {label}{" "}
                <span className={site.arrow} aria-hidden>
                  →
                </span>
              </Link>
            ))}
          </div>
        </header>
      </main>
      <SiteFooter trialCtaId="not_found_footer_trial" />
    </SitePage>
  );
}
