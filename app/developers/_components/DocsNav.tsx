"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { DEVELOPER_DOC_PAGES, REST_DOC_PAGES, developerDocPath, type DeveloperDocPage } from "@/lib/developer-docs/pages";
import styles from "../developers.module.css";

function Group({ label, pages, pathname }: { label: string; pages: readonly DeveloperDocPage[]; pathname: string }) {
  return (
    <>
      <p className={styles.sidebarLabel}>{label}</p>
      <ul className={styles.sidebarList}>
        {pages.map((page) => {
          const href = developerDocPath(page.slug);
          return (
            <li key={href}>
              <Link href={href} className={styles.sidebarLink} aria-current={pathname === href ? "page" : undefined}>
                {page.title}
              </Link>
            </li>
          );
        })}
      </ul>
    </>
  );
}

/**
 * The developer docs sidebar. A client component only to mark the current
 * page. `rest` comes from the server layout (the API_V1_ENABLED switch, which
 * the browser cannot read), so the REST group shows only while the API is on.
 */
export function DocsNav({ rest = false }: { rest?: boolean }) {
  const pathname = usePathname();
  return (
    <nav className={styles.sidebar} aria-label="Developer documentation">
      <Group label="Developers" pages={DEVELOPER_DOC_PAGES} pathname={pathname} />
      {rest && <Group label="REST API" pages={REST_DOC_PAGES} pathname={pathname} />}
    </nav>
  );
}
