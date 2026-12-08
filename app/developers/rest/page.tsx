import Link from "next/link";
import { DOCS_ORIGIN } from "@/lib/developer-docs/discovery";
import { REST_DOC_PAGES, developerDocPath } from "@/lib/developer-docs/pages";
import { REST_GROUP_TITLES } from "@/lib/developer-docs/rest";
import { V1_ROUTES } from "@/lib/api-v1/registry";
import { REST_RESPONSE_EXAMPLES } from "@/lib/developer-docs/rest-examples";
import { CodeBlock } from "../_components/CodeBlock";
import { DocArticle, DocSection, RefTable, docMetadata } from "../_components/Doc";
import styles from "../developers.module.css";

export const metadata = docMetadata("rest");

const BASE = `${DOCS_ORIGIN}/api/v1`;

const FIRST_CALL = `curl ${BASE}/me \\
  -H "Authorization: Bearer $PE_TOKEN"`;

export default function RestOverviewPage() {
  const groups = [...new Set(V1_ROUTES.filter((route) => !route.public).map((route) => route.group))];
  return (
    <DocArticle
      slug="rest"
      lead="A versioned HTTPS API for software a production company already uses: read its jobs, shoot days and deliverables, and write cuts, review notes and links to footage back, without anyone copying between tools."
    >
      <DocSection id="basics" title="Basics">
        <ul>
          <li>
            Base URL: <code>{BASE}</code>
          </li>
          <li>
            Every request sends a workspace API token that holds scopes, as{" "}
            <code>Authorization: Bearer</code>. See{" "}
            <Link href="/developers/rest/authentication">Tokens and scopes</Link>.
          </li>
          <li>JSON in and out. Keys are snake_case. Enum values are the stored values, never display labels.</li>
          <li>
            Lists page with a cursor. See{" "}
            <Link href="/developers/rest/pagination">Pagination and filters</Link>.
          </li>
          <li>
            Every error has one shape. See <Link href="/developers/rest/errors">REST errors</Link>.
          </li>
          <li>
            The token decides the workspace. Another workspace&apos;s ids, and deleted records, answer 404.
          </li>
          <li>
            Writes create and update projects and deliverables, add link versions and review notes, and link a
            job to its assets in your system. They run the same code as the app, and each is logged in the
            project&apos;s activity under the token&apos;s name.
          </li>
          <li>
            A POST can carry an <code>Idempotency-Key</code>, so a retry never writes twice. See{" "}
            <Link href="/developers/rest/errors#idempotency">Retries and idempotency</Link>.
          </li>
          <li>Money, crew start paperwork and crew contact details are never returned or written.</li>
          <li>
            An OpenAPI 3.1 description is public at <code>{BASE}/openapi.json</code>.
          </li>
        </ul>
      </DocSection>

      <DocSection id="first-call" title="Your first call">
        <p>Check the token and read the workspace&apos;s time zone:</p>
        <CodeBlock label="Request" code={FIRST_CALL} />
        <CodeBlock label="Response" code={JSON.stringify(REST_RESPONSE_EXAMPLES.getMe, null, 2)} />
      </DocSection>

      <DocSection id="resources" title="Resources">
        <RefTable
          head={["Resource", "Endpoints"]}
          rows={groups.map((group) => [
            REST_GROUP_TITLES[group],
            <span key={group}>
              {V1_ROUTES.filter((route) => route.group === group && !route.public).map((route, i) => (
                <span key={route.id}>
                  {i > 0 ? ", " : ""}
                  <Link href={`/developers/rest/endpoints#${route.id}`}>
                    <code>
                      {route.method} {route.path.replace(/^\/api\/v1/, "")}
                    </code>
                  </Link>
                </span>
              ))}
            </span>,
          ])}
        />
      </DocSection>

      <DocSection id="pages" title="REST documentation">
        <ul className={styles.index}>
          {REST_DOC_PAGES.filter((page) => page.slug !== "rest").map((page) => (
            <li key={page.slug}>
              <Link href={developerDocPath(page.slug)} className={styles.indexLink}>
                <span className={styles.indexTitle}>{page.title}</span>
                <span className={styles.indexDek}>{page.description}</span>
                <span className={styles.indexArrow} aria-hidden="true">
                  →
                </span>
              </Link>
            </li>
          ))}
        </ul>
      </DocSection>
    </DocArticle>
  );
}
