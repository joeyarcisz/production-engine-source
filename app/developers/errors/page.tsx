import { RATE_LIMITS } from "@/lib/rate-limit";
import { CodeBlock } from "../_components/CodeBlock";
import { DocArticle, DocSection, Note, RefTable, SubTitle, docMetadata } from "../_components/Doc";

export const metadata = docMetadata("errors");

const UNAUTHORIZED = `HTTP/1.1 401 Unauthorized
WWW-Authenticate: Bearer realm="production-engine", resource_metadata="https://production-engine.com/.well-known/oauth-protected-resource/api/mcp", error="invalid_token"

{
  "jsonrpc": "2.0",
  "id": null,
  "error": {
    "code": -32001,
    "message": "That token is not valid, expired, was revoked, or its owner is no longer a workspace owner or admin."
  }
}`;

const INVALID_PARAMS = `{
  "jsonrpc": "2.0",
  "id": 3,
  "error": { "code": -32602, "message": "limit must be a whole number from 1 to 100." }
}`;

const OAUTH_ERROR = `HTTP/1.1 400 Bad Request

{
  "error": "invalid_grant",
  "error_description": "The authorization code expired."
}`;

const TOO_MANY = `HTTP/1.1 429 Too Many Requests
Retry-After: ${Math.ceil(RATE_LIMITS.oauthToken.windowMs / 1000)}

{ "error": "Too many requests. Please try again later." }`;

function per(windowMs: number): string {
  const minutes = windowMs / 60_000;
  return minutes >= 60 ? `${minutes / 60} hour${minutes === 60 ? "" : "s"}` : `${minutes} minutes`;
}

export default function ErrorsPage() {
  return (
    <DocArticle
      slug="errors"
      title="Errors and limits"
      lead="The MCP server reports problems as JSON-RPC errors or as tool results marked isError. The OAuth endpoints use standard OAuth error objects. This page lists each one and the limits behind them."
    >
      <DocSection id="mcp-http" title="MCP HTTP statuses">
        <RefTable
          head={["Status", "When"]}
          rows={[
            ["200", "Every answered JSON-RPC request, including JSON-RPC errors and tool errors."],
            ["202", "A notification (no id). No body."],
            ["400", "The body is not valid JSON (-32700)."],
            ["401", "No token, or the token is not valid, expired, revoked, or its owner lost access (-32001)."],
            ["405", "GET or DELETE. Only POST is served."],
            ["413", "The body is larger than 256 KB (-32600)."],
          ]}
        />
        <CodeBlock label="401 response" code={UNAUTHORIZED} />
        <p>
          <code>error=&quot;invalid_token&quot;</code> is present only when a
          token was sent. Without one, the challenge still names the metadata
          so a client can start sign-in.
        </p>
      </DocSection>

      <DocSection id="jsonrpc" title="JSON-RPC errors">
        <RefTable
          head={["Code", "Meaning", "Examples"]}
          rows={[
            ["-32700", "Parse error", "Request body is not valid JSON."],
            ["-32600", "Invalid request", "Not a JSON-RPC 2.0 request, a batched array, or a body over 256 KB."],
            ["-32601", "Method not found", "Any method other than initialize, ping, tools/list and tools/call."],
            ["-32602", "Invalid params", "An unknown tool name, a missing required argument, or a value of the wrong type or range."],
            ["-32001", "Unauthorized", "See the 401 above."],
          ]}
        />
        <CodeBlock label="Invalid params" code={INVALID_PARAMS} />
      </DocSection>

      <DocSection id="tool-errors" title="Tool errors">
        <p>
          When the arguments are valid but the tool cannot answer, the result
          has <code>isError: true</code> and one sentence in{" "}
          <code>content</code>. Read the sentence; it says what to change.
        </p>
        <ul>
          <li>A record id that does not exist in this workspace: &quot;No project with id ... in this workspace.&quot;</li>
          <li>A shoot day that does not match: &quot;That project has no shoot day matching that date or id.&quot;</li>
          <li>Starting an estimate when the plan is not active, or the AI allowance is used up.</li>
          <li>An unexpected server failure: &quot;&lt;tool&gt; failed on the server. Try again.&quot; The details are logged on our side, not returned.</li>
        </ul>
        <Note>
          A bank feed or Saturation tool with no account connected is not an
          error. It returns <code>connected: false</code> and a message.
        </Note>
      </DocSection>

      <DocSection id="oauth-errors" title="OAuth errors">
        <CodeBlock label="Token endpoint error" code={OAUTH_ERROR} />
        <RefTable
          head={["error", "Endpoint", "When"]}
          rows={[
            [<code key="e">invalid_redirect_uri</code>, "register", "No redirect URIs, more than 10, or one that is not on the allowed list."],
            [<code key="e">invalid_client_metadata</code>, "register", "A grant type other than authorization_code or refresh_token, or a body over 16 KB."],
            [<code key="e">invalid_request</code>, "token", "A required field is missing, a field is repeated, or the body is over 16 KB."],
            [<code key="e">invalid_scope</code>, "token", "A scope other than read was sent to the token endpoint."],
            [<code key="e">unsupported_grant_type</code>, "token", "grant_type is not authorization_code or refresh_token."],
            [
              <code key="e">invalid_grant</code>,
              "token",
              "The code or refresh token is wrong, expired or already used, the PKCE verifier does not match, the token was issued for another resource, the approving person is no longer an owner or admin, or the plan is not active.",
            ],
          ]}
        />
        <p>
          Errors on the approval page itself are shown to the person and
          never redirected. The one redirect with an error is{" "}
          <code>error=access_denied</code>, when the person declines.
        </p>
      </DocSection>

      <DocSection id="limits" title="Rate limits and size caps">
        <SubTitle>Rate limits</SubTitle>
        <RefTable
          head={["Endpoint", "Limit", "Counted per"]}
          rows={[
            [
              <code key="p">POST /api/oauth/register</code>,
              `${RATE_LIMITS.oauthRegister.maxRequests} requests per ${per(RATE_LIMITS.oauthRegister.windowMs)}`,
              "IP address",
            ],
            [
              <code key="p">POST /api/oauth/token</code>,
              `${RATE_LIMITS.oauthToken.maxRequests} requests per ${per(RATE_LIMITS.oauthToken.windowMs)}`,
              "Client id",
            ],
          ]}
        />
        <p>
          Over the limit, the endpoint answers 429 with a{" "}
          <code>Retry-After</code> header in seconds. The MCP server has no
          per-token request quota today. <code>start_estimate</code> is bound
          by the workspace&apos;s AI allowance instead.
        </p>
        <CodeBlock label="429 response" code={TOO_MANY} />
        <SubTitle>Size caps</SubTitle>
        <ul>
          <li>MCP request body: 256 KB.</li>
          <li>OAuth register and token request bodies: 16 KB.</li>
          <li>Lists: at most 100 rows per page. Summary tools cap their lists and mark them <code>truncated</code>.</li>
          <li>Estimate briefs: 20 to 8,000 characters.</li>
        </ul>
      </DocSection>
    </DocArticle>
  );
}
