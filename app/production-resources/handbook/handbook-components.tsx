/**
 * Server-rendered pieces for the production handbook hub and articles.
 * Markup and classes mirror the field guide components so both sit in one
 * paper frame; only layout the field guides lack lives in handbook.module.css.
 */
import type { ReactNode } from "react";
import { GrowthLink } from "@/components/growth/GrowthLink";
import { ProductionEngineIcon } from "@/components/marketing/ProductionEngineMark";
import site from "@/components/marketing/site.module.css";
import { RESOURCE_BASE_PATH } from "@/lib/growth-content";
import {
  HANDBOOK_BASE_PATH,
  handbookPath,
  type HandbookArticle,
  type HandbookBlock,
  type HandbookSection,
} from "@/lib/production-handbook";
import styles from "./handbook.module.css";

export function kebab(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

// ─── READING TIME ───────────────────────────────────────────────────────
function blockText(block: HandbookBlock): string[] {
  switch (block.type) {
    case "paragraph":
      return [block.text];
    case "list":
      return block.items;
    case "checklist":
      return [...(block.title ? [block.title] : []), ...block.items];
    case "table":
      return [block.caption, ...block.columns, ...block.rows.flat()];
    case "definitions":
      return block.items.flatMap((item) => [item.term, item.definition]);
    case "note":
      return [block.label, block.text];
  }
}

export function articleWordCount(article: HandbookArticle): number {
  const parts: string[] = [article.title, article.dek];
  for (const section of article.sections) {
    parts.push(section.heading);
    for (const block of section.blocks) parts.push(...blockText(block));
  }
  if (article.productNote) parts.push(article.productNote);
  for (const faq of article.faqs) parts.push(faq.question, faq.answer);
  return parts.join(" ").split(/\s+/).filter(Boolean).length;
}

export function readMinutes(article: HandbookArticle): number {
  return Math.max(1, Math.ceil(articleWordCount(article) / 230));
}

// ─── BREADCRUMB ─────────────────────────────────────────────────────────
export function HandbookCrumbs({ stage }: { stage?: string }) {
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
        {stage ? (
          <>
            <li>
              <GrowthLink
                href={HANDBOOK_BASE_PATH}
                ctaId="breadcrumb_handbook"
                track={false}
              >
                Production handbook
              </GrowthLink>
            </li>
            <li>{stage}</li>
          </>
        ) : (
          <li>Production handbook</li>
        )}
      </ol>
    </nav>
  );
}

// ─── INDEX ──────────────────────────────────────────────────────────────
export function HandbookList({ articles }: { articles: HandbookArticle[] }) {
  return (
    <ul className={site.index}>
      {articles.map((article) => (
        <li key={article.slug}>
          <GrowthLink
            href={handbookPath(article.slug)}
            ctaId={`handbook_card_${article.slug}`}
            track={false}
            className={site.indexLink}
            aria-label={`Read ${article.title}`}
          >
            <span className={site.indexTitle}>{article.title}</span>
            <span className={site.indexDek}>{article.description}</span>
            <span className={site.indexArrow} aria-hidden>
              →
            </span>
          </GrowthLink>
        </li>
      ))}
    </ul>
  );
}

// ─── ON THIS PAGE ───────────────────────────────────────────────────────
export function HandbookToc({
  sections,
  hasQuestions,
  hasSources = false,
}: {
  sections: HandbookSection[];
  hasQuestions: boolean;
  hasSources?: boolean;
}) {
  return (
    <nav aria-label="On this page" className={styles.toc}>
      <p className={styles.tocTitle}>On this page</p>
      <ol className={styles.tocList}>
        {sections.map((section) => (
          <li key={section.id}>
            <a href={`#${section.id}`}>{section.heading}</a>
          </li>
        ))}
        {hasQuestions ? (
          <li>
            <a href="#questions">Questions producers ask</a>
          </li>
        ) : null}
        {hasSources ? (
          <li>
            <a href="#sources">Sources</a>
          </li>
        ) : null}
      </ol>
    </nav>
  );
}

// ─── BLOCKS ─────────────────────────────────────────────────────────────
export function HandbookBlockView({ block }: { block: HandbookBlock }) {
  switch (block.type) {
    case "paragraph":
      return <p className={styles.paragraph}>{block.text}</p>;
    case "list": {
      const Tag = block.ordered ? "ol" : "ul";
      return (
        <Tag
          className={`${styles.list} ${
            block.ordered ? styles.listOrdered : styles.listBullet
          }`}
        >
          {block.items.map((item, i) => (
            <li key={`${i}-${item}`}>{item}</li>
          ))}
        </Tag>
      );
    }
    case "checklist":
      return (
        <div className={styles.checklist}>
          {block.title ? (
            <h3 className={site.entryTitle}>{block.title}</h3>
          ) : null}
          <ul className={styles.checkItems}>
            {block.items.map((item, i) => (
              <li key={`${i}-${item}`}>{item}</li>
            ))}
          </ul>
        </div>
      );
    case "table":
      return (
        <div className={`${site.tableWrap} ${styles.tableScroll}`}>
          <table className={`${site.table} ${styles.table}`}>
            <caption className={styles.caption}>{block.caption}</caption>
            <thead>
              <tr>
                {block.columns.map((column, i) => (
                  <th key={`${i}-${column}`} scope="col">
                    {column}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {block.rows.map((row, i) => (
                <tr key={`${i}-${row.join("|")}`}>
                  {row.map((cell, index) =>
                    index === 0 ? (
                      <th key={`${index}-${cell}`} scope="row">
                        {cell}
                      </th>
                    ) : (
                      <td
                        key={`${index}-${cell}`}
                        data-label={block.columns[index]}
                      >
                        {cell}
                      </td>
                    ),
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
    case "definitions":
      return (
        <dl className={styles.definitions}>
          {block.items.map((item, i) => (
            <div key={`${i}-${item.term}`} className={styles.definition}>
              <dt id={`term-${kebab(item.term)}`}>{item.term}</dt>
              <dd>{item.definition}</dd>
            </div>
          ))}
        </dl>
      );
    case "note":
      return (
        <aside aria-label={block.label} className={styles.note}>
          <p>
            <strong>{block.label}</strong> {block.text}
          </p>
        </aside>
      );
  }
}

export function HandbookSectionView({ section }: { section: HandbookSection }) {
  return (
    <section
      id={section.id}
      aria-labelledby={`${section.id}-heading`}
      className={styles.section}
    >
      <h2 id={`${section.id}-heading`} className={site.splitTitle}>
        {section.heading}
      </h2>
      <div className={styles.sectionBody}>
        {section.blocks.map((block, index) => (
          <HandbookBlockView key={index} block={block} />
        ))}
      </div>
    </section>
  );
}

// ─── CLOSING CTA ────────────────────────────────────────────────────────
export function HandbookCta({
  position,
  slug,
  trialCtaId,
  estimatorCtaId,
  headingId,
}: {
  position: "end_page" | "hub";
  slug?: string;
  trialCtaId: string;
  estimatorCtaId: string;
  headingId: string;
}): ReactNode {
  const eventProperties = {
    cta_position: position,
    ...(slug ? { handbook_slug: slug } : {}),
  };
  return (
    <section
      className={`${site.container} ${site.closing}`}
      aria-labelledby={headingId}
    >
      <span className={site.closingMark}>
        <ProductionEngineIcon size={44} ink="#0a0a0a" />
      </span>
      <h2 id={headingId} className={site.closingTitle}>
        Run your next job from one place.
      </h2>
      <p className={site.closingLead}>
        Production Engine keeps the estimate, the budget, the crew and the
        call sheets for a job in one place.
      </p>
      <div className={site.closingActions}>
        <GrowthLink
          href="/pricing"
          ctaId={trialCtaId}
          eventName="trial_signup_handoff"
          eventProperties={eventProperties}
          className={`${site.button} ${site.buttonPrimary}`}
        >
          See plans
        </GrowthLink>
        <GrowthLink
          href="/estimator"
          ctaId={estimatorCtaId}
          eventName="estimator_handoff"
          eventProperties={eventProperties}
          className={`${site.button} ${site.buttonSecondary}`}
        >
          Open the estimator
        </GrowthLink>
      </div>
    </section>
  );
}
