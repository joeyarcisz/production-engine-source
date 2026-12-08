import type { Metadata } from "next";
import type { ReactNode } from "react";
import { buildPageMetadata } from "@/lib/seo";
import { developerDocPage, developerDocPath } from "@/lib/developer-docs/pages";
import styles from "../developers.module.css";

/** Title, description and canonical URL for one docs page, from the shared page list. */
export function docMetadata(slug: string): Metadata {
  const page = developerDocPage(slug);
  return buildPageMetadata({
    title: slug ? `${page.title} | Production Engine developers` : "Developers | Production Engine",
    description: page.description,
    path: developerDocPath(slug),
  });
}

export function DocArticle({ slug, title, lead, children }: { slug: string; title?: string; lead: ReactNode; children: ReactNode }) {
  const page = developerDocPage(slug);
  return (
    <article className={styles.article}>
      <p className={styles.kicker}>Developers</p>
      <h1 className={styles.title}>{title ?? page.title}</h1>
      <p className={styles.lead}>{lead}</p>
      <div className={styles.body}>{children}</div>
    </article>
  );
}

export function DocSection({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return (
    <section id={id} className={styles.section} aria-labelledby={`${id}-title`}>
      <h2 id={`${id}-title`} className={styles.sectionTitle}>
        {title}
      </h2>
      {children}
    </section>
  );
}

export function SubTitle({ id, children }: { id?: string; children: ReactNode }) {
  return (
    <h3 id={id} className={styles.subTitle}>
      {children}
    </h3>
  );
}

export function Note({ children }: { children: ReactNode }) {
  return <p className={styles.note}>{children}</p>;
}

/** A plain reference table: first column is the row's name. */
export function RefTable({ head, rows }: { head: string[]; rows: ReactNode[][] }) {
  return (
    <div className={styles.tableWrap}>
      <table className={styles.table}>
        <thead>
          <tr>
            {head.map((cell) => (
              <th key={cell} scope="col">
                {cell}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, i) => (
            <tr key={i}>
              {row.map((cell, j) =>
                j === 0 ? (
                  <th key={j} scope="row">
                    {cell}
                  </th>
                ) : (
                  <td key={j} data-label={head[j]}>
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
}
