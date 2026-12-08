import Link from "next/link";
import { REST_GROUP_TITLES, restEndpointDocs } from "@/lib/developer-docs/rest";
import { CodeBlock } from "../../_components/CodeBlock";
import { DocArticle, DocSection, Note, RefTable, SubTitle, docMetadata } from "../../_components/Doc";
import styles from "../../developers.module.css";

export const metadata = docMetadata("rest/endpoints");

function scopeLine(doc: ReturnType<typeof restEndpointDocs>[number]) {
  const { route } = doc;
  if (route.public) return "None. This document is public.";
  if (route.anyScope) return "Any one scope.";
  return route.scopes.join(" and ");
}

export default function RestEndpointsPage() {
  const docs = restEndpointDocs();
  const groups = [...new Set(docs.map((doc) => doc.route.group))];
  return (
    <DocArticle
      slug="rest/endpoints"
      lead="Every REST endpoint, generated from the same route table and schemas the API validates with. Paths are relative to /api/v1."
    >
      <DocSection id="summary" title="Summary">
        <RefTable
          head={["Method and path", "Scope"]}
          rows={docs.map((doc) => [
            <Link key="p" href={`#${doc.anchor}`}>
              <code>
                {doc.route.method} {doc.route.path.replace(/^\/api\/v1/, "")}
              </code>
            </Link>,
            scopeLine(doc),
          ])}
        />
        <Note>
          Every list is newest first and pages with a cursor. See{" "}
          <Link href="/developers/rest/pagination">Pagination and filters</Link>. Dates follow{" "}
          <Link href="/developers/rest/dates">Dates and time zones</Link>. Writes take a JSON body, reject
          unknown fields, and accept an <code>Idempotency-Key</code> on every POST. See{" "}
          <Link href="/developers/rest/errors#idempotency">Retries and idempotency</Link>.
        </Note>
      </DocSection>

      {groups.map((group) => (
        <DocSection key={group} id={`group-${group}`} title={REST_GROUP_TITLES[group]}>
          {docs
            .filter((doc) => doc.route.group === group)
            .map((doc) => (
              <div key={doc.anchor} className={styles.endpoint}>
                <SubTitle id={doc.anchor}>
                  <code>
                    {doc.route.method} {doc.route.path.replace(/^\/api\/v1/, "")}
                  </code>
                </SubTitle>
                <p>{doc.route.description}</p>
                <p>
                  <strong>Scope:</strong> {scopeLine(doc)}
                  {doc.route.optionalScopes?.map((extra) => (
                    <span key={extra.scope}>
                      {" "}
                      With <code>{extra.scope}</code> as well, <code>{extra.adds}</code> is filled in; without it,{" "}
                      <code>{extra.adds}</code> is null.
                    </span>
                  ))}
                </p>
                {doc.params.length > 0 ? (
                  <RefTable
                    head={["Parameter", "In", "Type", "Description"]}
                    rows={doc.params.map((param) => [
                      <code key="n">{param.name}</code>,
                      param.required ? `${param.where}, required` : param.where,
                      param.type,
                      param.description,
                    ])}
                  />
                ) : null}
                {doc.bodyFields.length > 0 ? (
                  <RefTable
                    head={["Body field", "Type", "Description"]}
                    rows={doc.bodyFields.map((field) => [
                      <code key="n">{field.name}</code>,
                      field.required ? `${field.type}, required` : field.type,
                      field.description,
                    ])}
                  />
                ) : null}
                {doc.fields.length > 0 ? (
                  <RefTable
                    head={[doc.route.list ? "Field of each item in data" : "Field", "Type", "Description"]}
                    rows={doc.fields.map((field) => [<code key="n">{field.name}</code>, field.type, field.description])}
                  />
                ) : null}
                <CodeBlock label="Request" code={doc.exampleRequest} />
                {doc.exampleResponse ? <CodeBlock label="Response" code={doc.exampleResponse} /> : null}
              </div>
            ))}
        </DocSection>
      ))}
    </DocArticle>
  );
}
