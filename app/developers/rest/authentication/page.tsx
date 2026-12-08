import Link from "next/link";
import { RATE_LIMITS } from "@/lib/rate-limit";
import { DOCS_ORIGIN } from "@/lib/developer-docs/discovery";
import { V1_ROUTES, offeredScopes } from "@/lib/api-v1/registry";
import { V1_SCOPE_DESCRIPTIONS } from "@/lib/api-v1/scopes";
import { CodeBlock } from "../../_components/CodeBlock";
import { DocArticle, DocSection, Note, RefTable, docMetadata } from "../../_components/Doc";
import { THE_PLAN } from "@/lib/billing/catalog";

export const metadata = docMetadata("rest/authentication");

const HEADER = `curl ${DOCS_ORIGIN}/api/v1/projects \\
  -H "Authorization: Bearer pe_EXAMPLE_replace_with_your_token"`;

export default function RestAuthenticationPage() {
  const limit = RATE_LIMITS.apiV1;
  const burst = RATE_LIMITS.apiV1Write;
  return (
    <DocArticle
      slug="rest/authentication"
      lead="The REST API takes one credential: a workspace API token that holds scopes. Each scope opens part of the API, so a partner gets only what it needs."
    >
      <DocSection id="make" title="Make a token">
        <ol>
          <li>A workspace owner or admin opens Settings, then Integrations, then API tokens for developers.</li>
          <li>They name the token, tick the scopes it needs, and optionally choose when it expires.</li>
          <li>
            The token is shown once. Production Engine keeps only a SHA-256 fingerprint of it, so copy it
            then. It starts with <code>pe_</code>.
          </li>
        </ol>
        <p>
          The same token also works with the <Link href="/developers/mcp">MCP server</Link>. A token made
          with no scopes works only there: every REST route answers it with 403.
        </p>
      </DocSection>

      <DocSection id="send" title="Send it">
        <CodeBlock label="Authorization header" code={HEADER} />
        <p>
          The token decides the workspace; nothing in the request can choose another one. An access token
          from connecting Claude or ChatGPT by sign-in is not a REST credential and answers 401.
        </p>
      </DocSection>

      <DocSection id="scopes" title="Scopes">
        <RefTable
          head={["Scope", "Opens", "Endpoints"]}
          rows={offeredScopes().map((scope) => [
            <code key="s">{scope}</code>,
            V1_SCOPE_DESCRIPTIONS[scope],
            <span key="e">
              {V1_ROUTES.filter((route) => route.scopes.includes(scope) || route.optionalScopes?.some((extra) => extra.scope === scope)).map(
                (route, i) => (
                  <span key={route.id}>
                    {i > 0 ? ", " : ""}
                    <Link href={`/developers/rest/endpoints#${route.id}`}>
                      <code>
                        {route.method} {route.path.replace(/^\/api\/v1/, "")}
                      </code>
                    </Link>
                    {route.scopes.includes(scope) ? "" : " (adds crew calls)"}
                  </span>
                ),
              )}
            </span>,
          ])}
        />
        <p>
          <code>GET /me</code> needs a token holding at least one scope, whichever it is. A route that needs
          a scope the token lacks answers 403 with <code>insufficient_scope</code>, and{" "}
          <code>error.param</code> names the scope.
        </p>
      </DocSection>

      <DocSection id="lifetime" title="When a token stops working">
        <p>A token answers 401 from the first request after any of these:</p>
        <ul>
          <li>An admin revokes it in Settings.</li>
          <li>Its expiry passes.</li>
          <li>The admin who made it is removed, suspended, or no longer an owner or admin. The token acts as them, and that is checked on every request.</li>
        </ul>
        <p>
          If the workspace&apos;s plan is not active, every request answers 402 with{" "}
          <code>plan_inactive</code> until an owner chooses a plan. Existing tokens keep working once it is
          active again.
        </p>
        <p>
          The API comes with the {THE_PLAN.name} plan. On a workspace without it, every request answers 402 with{" "}
          <code>plan_required</code>. Tokens are kept, and work again once the workspace is on the plan.
        </p>
      </DocSection>

      <DocSection id="rate-limit" title="Rate limit">
        <p>
          Each token may make {limit.maxRequests} requests per {limit.windowMs / 1000} seconds. The next one
          answers 429 with <code>rate_limited</code> and a <code>Retry-After</code> header in seconds. Tokens
          are counted separately, and a refused request does not count.
        </p>
        <p>
          Writes (POST, PATCH and DELETE) also count against a burst of {burst.maxRequests} per{" "}
          {burst.windowMs / 1000} seconds, so a retry loop cannot flood a job with records. Reads are not in
          the burst.
        </p>
        <Note>Requests refused before the limit is checked (401, 402 and 403) do not count either.</Note>
      </DocSection>
    </DocArticle>
  );
}
