import Link from "next/link";
import { CHATGPT_DIRECTORY_URL, CLAUDE_DIRECTORY_URL } from "@/lib/entity";
import { CodeBlock } from "../_components/CodeBlock";
import { DocArticle, DocSection, Note, docMetadata } from "../_components/Doc";

export const metadata = docMetadata("quickstart");

const ADDRESS = "https://production-engine.com/api/mcp";

const CLAUDE_CODE = `claude mcp add --transport http production-engine ${ADDRESS} \\
  --header "Authorization: Bearer pe_exampleEXAMPLEexampleEXAMPLEexampleEXAMPLE0"`;

const CURL_WHOAMI = `curl ${ADDRESS} \\
  -H "Authorization: Bearer $PE_TOKEN" \\
  -H "Content-Type: application/json" \\
  -d '{
    "jsonrpc": "2.0",
    "id": 1,
    "method": "tools/call",
    "params": { "name": "whoami", "arguments": {} }
  }'`;

const WHOAMI_RESPONSE = `{
  "jsonrpc": "2.0",
  "id": 1,
  "result": {
    "content": [{ "type": "text", "text": "{ \\"workspace\\": { ... } }" }],
    "structuredContent": {
      "workspace": { "id": "cmexampletenant000000001", "name": "Example Studio" },
      "member": { "email": "producer@example.com", "role": "OWNER" },
      "access": "read"
    },
    "isError": false
  }
}`;

const CURL_LIST = `curl ${ADDRESS} \\
  -H "Authorization: Bearer $PE_TOKEN" \\
  -H "Content-Type: application/json" \\
  -d '{ "jsonrpc": "2.0", "id": 2, "method": "tools/list" }'`;

export default function QuickstartPage() {
  return (
    <DocArticle
      slug="quickstart"
      lead="Connect an assistant to a Production Engine workspace in a few minutes. You need to be a workspace owner or admin, on an active plan or free trial."
    >
      <DocSection id="claude" title="Claude">
        <ol>
          <li>
            Open{" "}
            <a href={CLAUDE_DIRECTORY_URL}>Production Engine in Claude&apos;s connector directory</a>{" "}
            and click Connect.
          </li>
          <li>Sign in to Production Engine and click Allow. When Claude asks for estimates, the approval screen says so.</li>
        </ol>
        <p>
          To add it by hand instead, open Settings, then Connectors, then
          Add custom connector in Claude, and enter the address below.
        </p>
        <CodeBlock label="Connector address" code={ADDRESS} />
        <p>
          Claude discovers the sign-in page on its own from the
          server&apos;s OAuth metadata. See{" "}
          <Link href="/developers/authentication#oauth">OAuth 2.1</Link> for
          the flow it runs.
        </p>
      </DocSection>

      <DocSection id="chatgpt" title="ChatGPT">
        <p>
          Production Engine is listed in ChatGPT&apos;s plugin directory.
          Open{" "}
          <a href={CHATGPT_DIRECTORY_URL}>the listing in ChatGPT</a>, add it,
          then sign in and click Allow.
        </p>
        <p>
          To add it by hand instead, turn on Developer mode in ChatGPT and add
          Production Engine with the same address.
        </p>
        <CodeBlock label="Connector address" code={ADDRESS} />
        <Note>
          A ChatGPT connection is always read-only and sees a smaller tool
          set: no bank feed, Saturation or estimate tools. The{" "}
          <Link href="/developers/mcp#chatgpt">MCP reference</Link> lists
          which tools it gets.
        </Note>
      </DocSection>

      <DocSection id="claude-code" title="Claude Code and other token clients">
        <ol>
          <li>In Production Engine, open Company Settings, then Integrations.</li>
          <li>Under API tokens for developers, name a token and create it.</li>
          <li>Copy the token. It is shown once and starts with <code>pe_</code>.</li>
          <li>Add the server with the token as a bearer header.</li>
        </ol>
        <CodeBlock label="Terminal" code={CLAUDE_CODE} />
        <p>
          Any MCP client that supports Streamable HTTP with a custom{" "}
          <code>Authorization</code> header works the same way. Tokens are
          read-only. See <Link href="/developers/authentication#api-tokens">API tokens</Link>.
        </p>
      </DocSection>

      <DocSection id="first-call" title="Make your first call">
        <p>
          The server takes one JSON-RPC 2.0 message per POST and answers with
          JSON. With a token in <code>PE_TOKEN</code>, ask who the token acts as:
        </p>
        <CodeBlock label="curl" code={CURL_WHOAMI} />
        <CodeBlock label="Response" code={WHOAMI_RESPONSE} />
        <p>Then list the tools this connection can call:</p>
        <CodeBlock label="curl" code={CURL_LIST} />
        <p>
          Every tool, its input schema and an example result are in the{" "}
          <Link href="/developers/mcp">MCP server reference</Link>.
        </p>
      </DocSection>

      <DocSection id="disconnect" title="Disconnect">
        <p>
          In Production Engine, open Company Settings, then Integrations.
          Click Disconnect next to an assistant connection, or Revoke next to
          an API token. Both stop working on the next call.
        </p>
      </DocSection>
    </DocArticle>
  );
}
