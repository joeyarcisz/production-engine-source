/**
 * The frame every public page shares: the paper ground, the nav and the
 * footer. Pages differ in what sits between them, never in the frame, so a
 * visitor moving from the home page to a feature page to pricing stays on
 * one site. Styles live in site.module.css.
 */
import Link from "next/link";
import type { ReactNode } from "react";
import { GrowthLink } from "@/components/growth/GrowthLink";
import { ProductionEngineIcon } from "@/components/marketing/ProductionEngineMark";
import { CALLSHEET_CANONICAL_URL, CALLSHEET_PRODUCT_NAME } from "@/lib/entity";
import site from "./site.module.css";

/** Painted on html and body as well, so overscroll shows paper, not white. */
export const SITE_GROUND = "#ebe6dc";

export type SiteSection = "features" | "pricing" | "guides";

export function SitePage({ children }: { children: ReactNode }) {
  return (
    <div className={site.page}>
      {children}
      <style>{`html, body { background: ${SITE_GROUND}; }`}</style>
    </div>
  );
}

export function SiteNav({
  trialCtaId,
  current,
}: {
  trialCtaId: string;
  current?: SiteSection;
}) {
  return (
    <header>
      <nav className={`${site.container} ${site.navInner}`} aria-label="Main">
        <Brand />
        <div className={site.navLinks}>
          <NavLink href="/features" current={current === "features"} className={site.navLinkOptional}>
            Features
          </NavLink>
          <NavLink href="/pricing" current={current === "pricing"} className={site.navLinkOptional}>
            Pricing
          </NavLink>
          <NavLink href="/production-resources" current={current === "guides"} className={site.navLinkWide}>
            Field guides
          </NavLink>
          <Link href="/sign-in" className={`${site.navLink} ${site.navLinkSignIn}`}>
            Sign in
          </Link>
          {/* Self-serve trial is the primary door (owner decision 2026-08-16). */}
          <GrowthLink
            href="/pricing"
            ctaId={trialCtaId}
            eventName="trial_signup_handoff"
            eventProperties={{ cta_position: "header" }}
            className={`${site.button} ${site.buttonSmall} ${site.buttonPrimary}`}
          >
            See plans
          </GrowthLink>
        </div>
      </nav>
    </header>
  );
}

/** The home link every public page opens with. e2e specs find pages by its
 * accessible name, so keep the label. */
function Brand() {
  return (
    <Link href="/" className={site.brand} aria-label="Production Engine home">
      <ProductionEngineIcon size={28} ink="#0a0a0a" />
      <span className={site.brandName}>Production Engine</span>
    </Link>
  );
}

function NavLink({
  href,
  current,
  className,
  children,
}: {
  href: string;
  current: boolean;
  className: string;
  children: ReactNode;
}) {
  return (
    <Link
      href={href}
      className={`${site.navLink} ${className}`}
      aria-current={current ? "page" : undefined}
    >
      {children}
    </Link>
  );
}

/**
 * The quiet frame for sign in and sign up: the brand as the way back, a
 * title, and the form on a paper sheet. There is no nav, because the only
 * thing to do on these pages is finish the form.
 */
export function AuthPage({
  mark,
  title,
  lead,
  aside,
  children,
}: {
  /** Set above the title: a workspace's own logo on its invitation page. */
  mark?: ReactNode;
  title: string;
  lead?: ReactNode;
  /** Lines under the sheet, each a `<p className={site.authAside}>`. */
  aside?: ReactNode;
  children: ReactNode;
}) {
  return (
    <SitePage>
      <header>
        <div className={`${site.container} ${site.navInner}`}>
          <Brand />
        </div>
      </header>
      <main className={site.authMain}>
        <div className={site.authColumn}>
          {mark ? <div className={site.authMark}>{mark}</div> : null}
          <h1 className={site.authTitle}>{title}</h1>
          {lead ? <p className={site.authLead}>{lead}</p> : null}
          <div className={`${site.sheet} ${site.authSheet}`}>{children}</div>
          {aside}
        </div>
      </main>
    </SitePage>
  );
}

export function SiteFooter({ trialCtaId }: { trialCtaId: string }) {
  return (
    <footer className={site.footer}>
      <div className={site.container}>
        <div className={site.footerTop}>
          <div>
            <Link href="/" className={site.footerBrand}>
              <ProductionEngineIcon size={22} ink="#0a0a0a" />
              <span className={site.brandName}>Production Engine</span>
            </Link>
            <p className={site.footerAbout}>
              End-to-end production management software for commercial film
              and photo companies.
            </p>
          </div>
          <FooterColumn
            title="Product"
            links={[
              ["/features", "All features"],
              ["/pricing", "Pricing"],
              ["/estimator", "Sample estimates"],
              ["/connect", "Use in Claude or ChatGPT"],
              ["/marketplace", "Marketplace"],
              ["/demo", "Book a demo"],
              [CALLSHEET_CANONICAL_URL, CALLSHEET_PRODUCT_NAME],
              ["/changelog", "Changelog"],
              ["/developers", "Developers"],
            ]}
          />
          <FooterColumn
            title="Features"
            links={[
              ["/features/call-sheet-software", "Call sheets"],
              ["/features/production-estimating-software", "Estimating"],
              ["/features/production-budgeting-software", "Budgeting"],
              ["/features/wrap-and-closeout-software", "Wrap and closeout"],
            ]}
          />
          <FooterColumn
            title="Compare"
            links={[
              ["/compare/studiobinder", "vs StudioBinder"],
              ["/production-resources", "Field guides"],
              ["/production-resources/production-spreadsheet-alternative", "vs Spreadsheets"],
              ["/production-resources/notion-production-management-alternative", "vs Notion"],
            ]}
          />
        </div>
        <div className={site.footerBottom}>
          <div className={site.footerLegal}>
            <Link href="/sign-in">Sign in</Link>
            <GrowthLink
              href="/pricing"
              ctaId={trialCtaId}
              eventName="trial_signup_handoff"
              eventProperties={{ cta_position: "footer" }}
            >
              See plans
            </GrowthLink>
            <Link href="/privacy">Privacy</Link>
            <Link href="/terms">Terms</Link>
            <Link href="/security">Security</Link>
            <Link href="/dpa">DPA</Link>
            <Link href="/status">Status</Link>
          </div>
          <span>© {new Date().getFullYear()} Production Engine. All rights reserved.</span>
        </div>
      </div>
    </footer>
  );
}

function FooterColumn({ title, links }: { title: string; links: [string, string][] }) {
  return (
    <div>
      <p className={site.footerHeading}>{title}</p>
      <ul className={site.footerList}>
        {links.map(([href, label]) => (
          <li key={href}>
            {href.startsWith("http") ? (
              <a href={href} rel="noopener noreferrer">
                {label}
              </a>
            ) : (
              <Link href={href}>{label}</Link>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}
