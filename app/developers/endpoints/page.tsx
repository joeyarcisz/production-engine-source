import Link from "next/link";
import { apiV1Enabled } from "@/lib/api-v1/flag";
import {
  AUTHORIZATION_SERVER_METADATA,
  DOCS_ORIGIN,
  PROTECTED_RESOURCE_METADATA,
} from "@/lib/developer-docs/discovery";
import { CodeBlock } from "../_components/CodeBlock";
import { DocArticle, DocSection, Note, RefTable, docMetadata } from "../_components/Doc";

export const metadata = docMetadata("endpoints");

export default function EndpointsPage() {
  return (
    <DocArticle
      slug="endpoints"
      lead={`Every public endpoint a developer calls, all on ${DOCS_ORIGIN}. Workspace data is read through the MCP server; the rest is OAuth.`}
    >
      <DocSection id="summary" title="Summary">
        <RefTable
          head={["Method and path", "Auth", "Purpose"]}
          rows={[
            [<code key="p">POST /api/mcp</code>, "Bearer token", <Link key="l" href="/developers/mcp">MCP server</Link>],
            [<code key="p">GET /.well-known/oauth-protected-resource/api/mcp</code>, "None", "Protected-resource metadata (RFC 9728)"],
            [<code key="p">GET /.well-known/oauth-protected-resource</code>, "None", "The same document"],
            [<code key="p">GET /.well-known/oauth-authorization-server</code>, "None", "Authorization-server metadata (RFC 8414)"],
            [<code key="p">POST /api/oauth/register</code>, "None", <Link key="l" href="/developers/authentication#register">Dynamic client registration</Link>],
            [<code key="p">GET /oauth/authorize</code>, "Signs the person in", <Link key="l" href="/developers/authentication#authorize">Approval page</Link>],
            [<code key="p">POST /api/oauth/token</code>, "PKCE or refresh token", <Link key="l" href="/developers/authentication#token">Token endpoint</Link>],
          ]}
        />
        {apiV1Enabled() ? (
          <Note>
            Records are also read through the{" "}
            <Link href="/developers/rest/endpoints">REST API</Link> at{" "}
            <code>/api/v1</code>. Everything else under <code>/api</code>{" "}
            serves the Production Engine app itself, is tied to a signed-in
            browser session, and can change without notice. Do not build on it.
          </Note>
        ) : (
          <Note>
            There is no REST API for reading or writing records directly.
            Everything else under <code>/api</code> serves the Production
            Engine app itself, is tied to a signed-in browser session, and can
            change without notice. Do not build on it.
          </Note>
        )}
      </DocSection>

      <DocSection id="mcp" title="POST /api/mcp">
        <p>
          One JSON-RPC 2.0 message per request, up to 256 KB, answered with
          JSON. <code>GET</code> and <code>DELETE</code> return 405. A
          request without a valid token gets a 401 with a{" "}
          <code>WWW-Authenticate</code> challenge. Full reference:{" "}
          <Link href="/developers/mcp">MCP server</Link>.
        </p>
      </DocSection>

      <DocSection id="discovery" title="Discovery documents">
        <p>
          Both documents are public JSON, sent with{" "}
          <code>Access-Control-Allow-Origin: *</code> and{" "}
          <code>Cache-Control: no-store</code>, so a browser-based client can
          read them.
        </p>
        <CodeBlock
          label="GET /.well-known/oauth-protected-resource/api/mcp"
          code={JSON.stringify(PROTECTED_RESOURCE_METADATA, null, 2)}
        />
        <CodeBlock
          label="GET /.well-known/oauth-authorization-server"
          code={JSON.stringify(AUTHORIZATION_SERVER_METADATA, null, 2)}
        />
      </DocSection>

      <DocSection id="oauth" title="OAuth endpoints">
        <RefTable
          head={["Endpoint", "Body", "Success"]}
          rows={[
            [<code key="p">POST /api/oauth/register</code>, "JSON, up to 16 KB", "201 with the client record"],
            [<code key="p">POST /api/oauth/token</code>, "Form-encoded or JSON, up to 16 KB", "200 with a token pair"],
          ]}
        />
        <p>
          Both answer CORS preflight requests and send{" "}
          <code>Access-Control-Allow-Origin: *</code>, so they can be called
          from a browser. Errors use the OAuth shape{" "}
          <code>{`{ "error": "...", "error_description": "..." }`}</code>.
          Request fields and examples are on the{" "}
          <Link href="/developers/authentication">Authentication</Link> page;
          error codes and rate limits are on{" "}
          <Link href="/developers/errors">Errors and limits</Link>.
        </p>
      </DocSection>
    </DocArticle>
  );
}
