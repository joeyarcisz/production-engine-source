import Link from "next/link";
import { CodeBlock } from "../_components/CodeBlock";
import { DocArticle, DocSection, Note, RefTable, SubTitle, docMetadata } from "../_components/Doc";

export const metadata = docMetadata("authentication");

const ORIGIN = "https://production-engine.com";

const BEARER = `Authorization: Bearer pe_exampleEXAMPLEexampleEXAMPLEexampleEXAMPLE0`;

const CHALLENGE = `HTTP/1.1 401 Unauthorized
WWW-Authenticate: Bearer realm="production-engine", resource_metadata="${ORIGIN}/.well-known/oauth-protected-resource/api/mcp"`;

const REGISTER = `curl -X POST ${ORIGIN}/api/oauth/register \\
  -H "Content-Type: application/json" \\
  -d '{
    "client_name": "My production tool",
    "redirect_uris": ["http://127.0.0.1:8765/callback"]
  }'`;

const REGISTER_RESPONSE = `{
  "client_id": "pec_exampleEXAMPLEexample000",
  "client_id_issued_at": 1790000000,
  "client_name": "My production tool",
  "redirect_uris": ["http://127.0.0.1:8765/callback"],
  "grant_types": ["authorization_code", "refresh_token"],
  "response_types": ["code"],
  "token_endpoint_auth_method": "none",
  "scope": "read estimate"
}`;

const PKCE = `import { createHash, randomBytes } from "node:crypto";

// 43 to 128 characters from A-Z a-z 0-9 . _ ~ -
const codeVerifier = randomBytes(32).toString("base64url");
const codeChallenge = createHash("sha256").update(codeVerifier).digest("base64url");`;

const AUTHORIZE = `${ORIGIN}/oauth/authorize
  ?response_type=code
  &client_id=pec_exampleEXAMPLEexample000
  &redirect_uri=http%3A%2F%2F127.0.0.1%3A8765%2Fcallback
  &code_challenge=<code_challenge>
  &code_challenge_method=S256
  &scope=read
  &state=<random value>
  &resource=${encodeURIComponent(`${ORIGIN}/api/mcp`)}`;

const CALLBACK = `http://127.0.0.1:8765/callback?code=<code>&state=<your state>&iss=${encodeURIComponent(ORIGIN)}`;

const EXCHANGE = `curl -X POST ${ORIGIN}/api/oauth/token \\
  -H "Content-Type: application/x-www-form-urlencoded" \\
  -d grant_type=authorization_code \\
  -d code=<code> \\
  -d client_id=pec_exampleEXAMPLEexample000 \\
  -d redirect_uri=http://127.0.0.1:8765/callback \\
  -d code_verifier=<code_verifier> \\
  -d resource=${ORIGIN}/api/mcp`;

const TOKEN_RESPONSE = `{
  "access_token": "peo_exampleEXAMPLEexampleEXAMPLEexampleEXAMPLE0",
  "token_type": "Bearer",
  "expires_in": 3600,
  "refresh_token": "peor_exampleEXAMPLEexampleEXAMPLEexampleEXAMPLE0",
  "scope": "read"
}`;

const REFRESH = `curl -X POST ${ORIGIN}/api/oauth/token \\
  -H "Content-Type: application/x-www-form-urlencoded" \\
  -d grant_type=refresh_token \\
  -d refresh_token=peor_exampleEXAMPLEexampleEXAMPLEexampleEXAMPLE0 \\
  -d client_id=pec_exampleEXAMPLEexample000`;

export default function AuthenticationPage() {
  return (
    <DocArticle
      slug="authentication"
      lead="Every call to the MCP server carries a bearer token. It is either a workspace API token, made by an admin in Production Engine, or an OAuth access token, issued when a person signs in and approves a connection."
    >
      <DocSection id="tokens" title="Token types">
        <RefTable
          head={["Credential", "Starts with", "Lifetime", "Use"]}
          rows={[
            ["API token", <code key="p">pe_</code>, "Until revoked", "Bearer token for /api/mcp"],
            ["OAuth access token", <code key="p">peo_</code>, "1 hour", "Bearer token for /api/mcp"],
            ["OAuth refresh token", <code key="p">peor_</code>, "90 days from issue, replaced on every use", "Trade for a new token pair"],
            ["Authorization code", "No prefix", "10 minutes, one use", "Trade for the first token pair"],
            ["OAuth client id", <code key="p">pec_</code>, "Does not expire", "Identifies a registered client"],
          ]}
        />
        <p>Send either token the same way:</p>
        <CodeBlock label="Header" code={BEARER} />
        <p>
          Production Engine stores only a SHA-256 hash of each token and code,
          so a lost token cannot be shown again. Make a new one instead.
        </p>
      </DocSection>

      <DocSection id="access-checks" title="Who a token acts as">
        <p>
          A token acts as the owner or admin who made or approved it, in that
          person&apos;s workspace only. The workspace is read from the token,
          never from the request. On every call Production Engine checks
          again that:
        </p>
        <ul>
          <li>the person is still an active member of the workspace,</li>
          <li>their role is still owner or admin, and</li>
          <li>the workspace&apos;s plan is in good standing: active, trialing, or past due within the grace period.</li>
        </ul>
        <p>
          If any check fails, the call gets a 401. Removing someone or
          lowering their role cuts off their tokens and connections at once,
          without a separate revoke.
        </p>
      </DocSection>

      <DocSection id="api-tokens" title="API tokens">
        <p>
          API tokens are for MCP clients that take a header instead of a
          sign-in, such as Claude Code or Cursor. An owner or admin makes one
          in Company Settings, then Integrations, under API tokens for
          developers.
        </p>
        <ul>
          <li>The token is shown once, when it is made.</li>
          <li>Tokens are read-only. They never list the estimate tools.</li>
          <li>A workspace holds at most 25 live tokens. Names are up to 80 characters.</li>
          <li>The list shows each token&apos;s first characters, who made it and when it was last used (updated at most every 5 minutes).</li>
          <li>Revoke a token from the same list. It stops working on the next call.</li>
        </ul>
      </DocSection>

      <DocSection id="oauth" title="OAuth 2.1">
        <p>
          Production Engine is its own OAuth 2.1 authorization server,
          following the MCP authorization spec. Clients are public: there is
          no client secret, and PKCE with S256 is required. Claude and
          ChatGPT run this flow on their own; you only need it to build a
          client of your own.
        </p>

        <SubTitle id="discovery">1. Discover the server</SubTitle>
        <p>
          A call to <code>/api/mcp</code> without a token returns a 401 whose
          challenge names the protected-resource metadata (RFC 9728):
        </p>
        <CodeBlock label="Response header" code={CHALLENGE} />
        <p>
          That document names the authorization server, whose metadata
          (RFC 8414) lists the endpoints below. Both are on the{" "}
          <Link href="/developers/endpoints#discovery">HTTP endpoints</Link> page.
        </p>

        <SubTitle id="register">2. Register a client</SubTitle>
        <p>
          Dynamic client registration (RFC 7591) records a name and redirect
          URIs. It grants no access by itself.
        </p>
        <CodeBlock label="Request" code={REGISTER} />
        <CodeBlock label="201 Created" code={REGISTER_RESPONSE} />
        <RefTable
          head={["Field", "Rules"]}
          rows={[
            [<code key="f">redirect_uris</code>, "Required. 1 to 10 URIs, each up to 2,000 characters, from the allowed list below."],
            [<code key="f">client_name</code>, "Optional. Shown on the approval screen. Up to 100 characters; defaults to \"An AI assistant\"."],
            [<code key="f">grant_types</code>, "Optional. Only authorization_code and refresh_token are accepted."],
          ]}
        />

        <SubTitle id="redirect-uris">Allowed redirect URIs</SubTitle>
        <ul>
          <li>
            Loopback over http on any port: <code>http://localhost</code>,{" "}
            <code>http://127.0.0.1</code> or <code>http://[::1]</code> (RFC 8252). Use this for desktop and command-line clients.
          </li>
          <li>
            Claude&apos;s callback: <code>https://claude.ai/api/mcp/auth_callback</code> or{" "}
            <code>https://claude.com/api/mcp/auth_callback</code>, exactly.
          </li>
          <li>ChatGPT&apos;s connector callback.</li>
          <li>
            Grok Bot / Cursor: https on <code>cursor.com</code>, a{" "}
            <code>cursor.com</code> subdomain, <code>cursor.sh</code>, or a{" "}
            <code>cursor.sh</code> subdomain, or the <code>cursor://</code> desktop
            scheme.
          </li>
        </ul>
        <p>
          Any other address is refused with <code>invalid_redirect_uri</code>.
          To connect a hosted web app, <Link href="/developers/support">contact us</Link>.
        </p>

        <SubTitle id="authorize">3. Send the person to approve</SubTitle>
        <CodeBlock label="Node: make the PKCE pair" code={PKCE} />
        <CodeBlock label="Authorization URL" code={AUTHORIZE} />
        <RefTable
          head={["Parameter", "Rules"]}
          rows={[
            [<code key="p">response_type</code>, "Required. code."],
            [<code key="p">client_id</code>, "Required. A registered client id."],
            [<code key="p">redirect_uri</code>, "Required. One of the client's registered URIs."],
            [<code key="p">code_challenge</code>, "Required. 43 characters, base64url SHA-256 of the verifier."],
            [<code key="p">code_challenge_method</code>, "Required. S256."],
            [<code key="p">scope</code>, <>Optional. <code>read</code> or <code>read estimate</code>. Absent means read.</>],
            [<code key="p">state</code>, "Optional, and recommended. Up to 1,000 characters, returned unchanged."],
            [<code key="p">resource</code>, <>Optional. If sent, it must be <code>{`${ORIGIN}/api/mcp`}</code>.</>],
          ]}
        />
        <p>
          A parameter may appear only once. The person signs in if needed,
          sees which workspace the client will read and what it may do, and
          clicks Allow or Don&apos;t allow. An invalid request is shown on Production
          Engine&apos;s own page and never redirected. After a choice, the
          browser returns to your redirect URI:
        </p>
        <CodeBlock label="Approved" code={CALLBACK} />
        <p>
          A declined request returns <code>error=access_denied</code> with{" "}
          <code>state</code> and <code>iss</code>. Check that <code>iss</code>{" "}
          is <code>{ORIGIN}</code> and that <code>state</code> matches.
        </p>

        <SubTitle id="token">4. Trade the code for tokens</SubTitle>
        <CodeBlock label="Request" code={EXCHANGE} />
        <CodeBlock label="200 OK" code={TOKEN_RESPONSE} />
        <p>
          The token endpoint takes a form-encoded or JSON body up to 16 KB.
          The code works once and for 10 minutes. Presenting a used code
          again ends the connection it created.
        </p>
      </DocSection>

      <DocSection id="refresh" title="Refresh and rotation">
        <CodeBlock label="Request" code={REFRESH} />
        <p>
          Every refresh returns a new access token and a new refresh token,
          and the refresh token you sent stops working. Store the new one
          before you use the access token.
        </p>
        <Note>
          Replay guard: if a refresh token that was already exchanged is
          presented again, Production Engine assumes two parties hold copies
          of the connection and ends it. The response is{" "}
          <code>invalid_grant</code>, and the person has to connect again.
          Never retry a refresh with the old token after a network failure
          without first checking whether the new pair arrived.
        </Note>
        <p>
          A refresh token expires 90 days after it was issued. A refresh also
          fails if the approving person is no longer an owner or admin, or the
          plan is no longer in good standing.
        </p>
      </DocSection>

      <DocSection id="scopes" title="Scopes">
        <RefTable
          head={["Scope", "Grants"]}
          rows={[
            [<code key="s">read</code>, "Every read-only tool. Always included."],
            [
              <code key="s">estimate</code>,
              <>
                Adds <code>start_estimate</code> and <code>get_estimate</code>.
                Starting an estimate writes a draft brief and estimate and uses
                the workspace&apos;s AI allowance.
              </>,
            ],
          ]}
        />
        <ul>
          <li>Ask for scopes on the authorization request. A scope Production Engine does not offer is refused.</li>
          <li>
            The token endpoint accepts <code>scope</code> only as{" "}
            <code>read</code>, or left out. Anything else returns{" "}
            <code>invalid_scope</code>. The granted scope comes back in the token response.
          </li>
          <li>ChatGPT connections are always <code>read</code>, whatever they ask for.</li>
          <li>API tokens are always <code>read</code>.</li>
          <li>A connection approved without estimates never gains them. Connect again to add them.</li>
        </ul>
      </DocSection>

      <DocSection id="disconnect" title="Disconnecting">
        <p>
          Owners and admins see every connection in Company Settings, then
          Integrations, with who connected it and when it was last used.
          Disconnect ends it at once. There is no public revocation endpoint.
        </p>
      </DocSection>
    </DocArticle>
  );
}
