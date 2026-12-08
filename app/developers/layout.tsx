import type { ReactNode } from "react";
import { SiteFooter, SiteNav, SitePage } from "@/components/marketing/SiteChrome";
import site from "@/components/marketing/site.module.css";
import { apiV1Enabled } from "@/lib/api-v1/flag";
import { DocsNav } from "./_components/DocsNav";
import styles from "./developers.module.css";

/** The public site's nav and footer around a sidebar and one reading column. */
export default function DevelopersLayout({ children }: { children: ReactNode }) {
  return (
    <SitePage>
      <SiteNav trialCtaId="developers_nav_trial" />
      <main className={`${site.container} ${styles.shell}`}>
        <DocsNav rest={apiV1Enabled()} />
        {children}
      </main>
      <SiteFooter trialCtaId="developers_footer_trial" />
    </SitePage>
  );
}
