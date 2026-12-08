import Link from "next/link";
import { DOCS_ORIGIN } from "@/lib/developer-docs/discovery";
import { DEFAULT_LIMIT, MAX_LIMIT } from "@/lib/api-v1/pagination";
import { V1_ROUTES } from "@/lib/api-v1/registry";
import { CodeBlock } from "../../_components/CodeBlock";
import { DocArticle, DocSection, RefTable, docMetadata } from "../../_components/Doc";

export const metadata = docMetadata("rest/pagination");

const FIRST = `curl "${DOCS_ORIGIN}/api/v1/projects?limit=50" \\
  -H "Authorization: Bearer $PE_TOKEN"`;

const NEXT = `curl "${DOCS_ORIGIN}/api/v1/projects?limit=50&cursor=NEXT_CURSOR_FROM_THE_LAST_PAGE" \\
  -H "Authorization: Bearer $PE_TOKEN"`;

const SHAPE = `{
  "data": [ ... ],
  "next_cursor": "eyJjIjoiMjAyNi0xMC0wMVQxNTowMDowMC4wMDBaIiwiaSI6ImNtX3Byb2oifQ"
}`;

function filterRoutes(param: string) {
  return V1_ROUTES.filter((route) => param in route.query.shape).map((route) => (
    <code key={route.id}>
      {route.method} {route.path.replace(/^\/api\/v1/, "")}
    </code>
  ));
}

function joined(nodes: React.ReactNode[]) {
  return nodes.flatMap((node, i) => (i === 0 ? [node] : [", ", node]));
}

export default function RestPaginationPage() {
  return (
    <DocArticle
      slug="rest/pagination"
      lead="Every list endpoint answers one page at a time, newest first, with a cursor for the next page."
    >
      <DocSection id="shape" title="The list shape">
        <CodeBlock label="Every list" code={SHAPE} />
        <ul>
          <li>
            Rows are ordered by when they were created, newest first. Rows made in the same millisecond keep one fixed order.
          </li>
          <li>
            <code>next_cursor</code> is null on the last page. An empty list is <code>{`{"data": [], "next_cursor": null}`}</code>, never
            an error.
          </li>
          <li>The cursor is opaque. Send it back as you got it; a cursor this API did not return answers 422.</li>
        </ul>
      </DocSection>

      <DocSection id="parameters" title="Paging parameters">
        <RefTable
          head={["Parameter", "Meaning"]}
          rows={[
            [<code key="l">limit</code>, `Rows per page, 1 to ${MAX_LIMIT}. Default ${DEFAULT_LIMIT}.`],
            [<code key="c">cursor</code>, "The next_cursor from the previous page. Omit it for the first page."],
          ]}
        />
        <CodeBlock label="First page" code={FIRST} />
        <CodeBlock label="Next page" code={NEXT} />
      </DocSection>

      <DocSection id="filters" title="Filters">
        <RefTable
          head={["Parameter", "Meaning", "On"]}
          rows={[
            [
              <code key="s">status</code>,
              "Only rows with this status. The allowed values are listed on each endpoint.",
              <span key="r">{joined(filterRoutes("status"))}</span>,
            ],
            [
              <code key="u">updated_since</code>,
              "Only rows changed at or after this ISO 8601 instant, e.g. 2026-10-01T00:00:00Z. Use it to sync changes since your last run.",
              <span key="r">{joined(filterRoutes("updated_since"))}</span>,
            ],
          ]}
        />
        <p>
          A parameter an endpoint does not take answers 422 with <code>invalid_parameter</code>, and so does a parameter given twice.
          See <Link href="/developers/rest/errors">REST errors</Link>.
        </p>
      </DocSection>
    </DocArticle>
  );
}
