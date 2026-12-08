import type { Metadata } from "next";
import { readFileSync } from "node:fs";
import path from "node:path";
import { buildPageMetadata } from "@/lib/seo";
import { SiteFooter, SiteNav, SitePage } from "@/components/marketing/SiteChrome";
import site from "@/components/marketing/site.module.css";
import styles from "./changelog.module.css";

export const metadata: Metadata = buildPageMetadata({
  title: "Changelog | Production Engine",
  description:
    "Everything that has shipped in Production Engine, newest first, written for the producers who use it.",
  path: "/changelog",
});

interface ChangelogEntry {
  month: string;
  title: string;
  body: string;
}

function parseChangelog(markdown: string): ChangelogEntry[] {
  return markdown
    .split(/\n(?=## )/)
    .map((block) => block.trim())
    .filter(Boolean)
    .map((block) => {
      const [headerLine, ...rest] = block.split("\n");
      const header = headerLine.replace(/^##\s*/, "");
      const [month, ...titleParts] = header.split(" · ");
      return {
        month: month.trim(),
        title: titleParts.join(" · ").trim(),
        body: rest.join(" ").trim(),
      };
    });
}

const MONTHS = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

/** "2026-07" reads as "July 2026". A header month in any other shape is
 * shown as written, without a machine-readable date. */
function monthLabel(month: string): { label: string; dateTime?: string } {
  const match = /^(\d{4})-(\d{2})$/.exec(month);
  const name = match ? MONTHS[Number(match[2]) - 1] : undefined;
  return match && name
    ? { label: `${name} ${match[1]}`, dateTime: month }
    : { label: month };
}

export default function ChangelogPage() {
  const markdown = readFileSync(
    path.join(process.cwd(), "content/changelog.md"),
    "utf8",
  );
  const entries = parseChangelog(markdown);

  return (
    <SitePage>
      <SiteNav trialCtaId="changelog_nav_trial" />
      <main className={`${site.container} ${site.intro}`}>
        <h1 className={site.pageTitle}>Changelog</h1>
        <p className={site.lead}>What shipped, and when.</p>

        <ol className={styles.log}>
          {entries.map((entry) => {
            const month = monthLabel(entry.month);
            return (
              <li key={`${entry.month}-${entry.title}`} className={styles.entry}>
                <time dateTime={month.dateTime} className={styles.date}>
                  {month.label}
                </time>
                <div>
                  <h2 className={styles.title}>{entry.title}</h2>
                  <p className={styles.body}>{entry.body}</p>
                </div>
              </li>
            );
          })}
        </ol>
      </main>
      <SiteFooter trialCtaId="changelog_footer_trial" />
    </SitePage>
  );
}
