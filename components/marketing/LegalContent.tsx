import type { ReactNode } from "react";
import { SiteFooter, SiteNav, SitePage } from "@/components/marketing/SiteChrome";
import site from "@/components/marketing/site.module.css";

/** The frame the legal and trust pages (privacy, terms, security, dpa,
 * status) share: the public site's nav and footer around one readable
 * column. The footer already links all five pages to each other. */
export function LegalDocument({
  title,
  dateLine,
  children,
}: {
  title: string;
  /** "Effective July 31, 2026", "Reviewed ...", "Last updated ...". */
  dateLine: string;
  children: ReactNode;
}) {
  return (
    <SitePage>
      <SiteNav trialCtaId="legal_nav_trial" />
      <main className={`${site.container} ${site.intro}`}>
        <article className={site.document}>
          <h1 className={site.pageTitle}>{title}</h1>
          <p className={site.documentDate}>{dateLine}</p>
          <div className={site.documentBody}>{children}</div>
        </article>
      </main>
      <SiteFooter trialCtaId="legal_footer_trial" />
    </SitePage>
  );
}

/** Shared prose building blocks for the legal pages, so heading rhythm and
 * list styling stay identical across all five instead of being redefined
 * per page. */
export function Section({
  title,
  children,
}: {
  title: string;
  children: ReactNode;
}) {
  return (
    <section className={site.documentSection}>
      <h2 className={site.documentSectionTitle}>{title}</h2>
      {children}
    </section>
  );
}

export function List({ items }: { items: string[] }) {
  return (
    <ul className={site.documentList}>
      {items.map((item) => (
        <li key={item}>{item}</li>
      ))}
    </ul>
  );
}

/**
 * Visually marks text the owner must confirm before a legal page should be
 * treated as final and reviewed by counsel: things like the operating
 * entity's legal name, its state or country of formation, and the governing
 * law. Rendered as normal-weight prose in a dashed box, not an alarming
 * banner, matching how a real draft legal document marks an open field.
 * See the pull request description for the full list of placeholders and
 * why each one is left blank rather than invented.
 */
export function Placeholder({ children }: { children: ReactNode }) {
  return <span className={site.placeholder}>[{children}]</span>;
}
