import Link from "next/link";
import { API_V1_ERROR_CODES, API_V1_ERROR_TYPES } from "@/lib/api-v1/errors";
import { DOCS_ORIGIN } from "@/lib/developer-docs/discovery";
import { CodeBlock } from "../../_components/CodeBlock";
import { DocArticle, DocSection, RefTable, docMetadata } from "../../_components/Doc";

export const metadata = docMetadata("rest/errors");

const EXAMPLE = `{
  "error": {
    "type": "permission",
    "code": "insufficient_scope",
    "message": "This route needs the deliverables:read scope, which this token does not hold.",
    "param": "deliverables:read"
  },
  "request_id": "req_4f9aXc2b7d3e8f0a"
}`;

const IDEMPOTENT_POST = `curl -X POST ${DOCS_ORIGIN}/api/v1/projects/cmexampleproject01/links \\
  -H "Authorization: Bearer $PE_TOKEN" \\
  -H "Idempotency-Key: 4d1c9a2e-link-drive_8f2k" \\
  -H "Content-Type: application/json" \\
  -d '{"provider":"shade","external_id":"drive_8f2k","url":"https://app.shade.inc/example/drive_8f2k"}'`;

function inline(text: string) {
  return text.split(/(`[^`]+`)/).map((part, i) => (part.startsWith("`") ? <code key={i}>{part.slice(1, -1)}</code> : part));
}

export default function RestErrorsPage() {
  return (
    <DocArticle slug="rest/errors" lead="Every REST error has the same JSON shape, so a client can handle them all in one place.">
      <DocSection id="shape" title="The error shape">
        <CodeBlock label="Error body" code={EXAMPLE} />
        <ul>
          <li>
            <code>type</code> is the broad class to branch on: {inline(API_V1_ERROR_TYPES.map((type) => `\`${type}\``).join(", "))}.
          </li>
          <li>
            <code>code</code> is the specific reason, listed below.
          </li>
          <li>
            <code>param</code> appears when one query parameter, field or scope is at fault, and names it.
          </li>
          <li>
            <code>request_id</code> is also sent as the <code>x-request-id</code> header on every response, errors or not. Quote it
            when you contact <Link href="/developers/support">support</Link>.
          </li>
        </ul>
      </DocSection>

      <DocSection id="codes" title="Error codes">
        <RefTable
          head={["Code", "HTTP", "Type", "Meaning"]}
          rows={API_V1_ERROR_CODES.map((entry) => [
            <code key="c">{entry.code}</code>,
            String(entry.status),
            <code key="t">{entry.type}</code>,
            inline(entry.meaning),
          ])}
        />
      </DocSection>

      <DocSection id="idempotency" title="Retries and idempotency">
        <p>
          A network error can leave you unsure whether a POST landed. Send an <code>Idempotency-Key</code> header,
          any string of up to 255 visible ASCII characters that you make up per request (a UUID works), and retry
          with the same key and the same body as often as you need:
        </p>
        <CodeBlock label="Request" code={IDEMPOTENT_POST} />
        <ul>
          <li>
            The first request runs. A retry within 24 hours gets the first response back, with the same status and
            body and an <code>Idempotent-Replayed: true</code> header, and writes nothing.
          </li>
          <li>
            The same key with a different path or body answers 409 <code>idempotency_mismatch</code>. Use a new key
            for a new request.
          </li>
          <li>
            A retry that arrives while the first request is still running answers 409{" "}
            <code>idempotency_in_progress</code>. Wait a moment and retry. A request that never finished frees its
            key after 60 seconds.
          </li>
          <li>
            A request that fails (any 4xx or 5xx) does not keep its key, so you can fix the body and retry with the
            same key.
          </li>
          <li>
            Keys belong to one token. Another token&apos;s key with the same value is a separate request. After 24
            hours a key can be used again as new.
          </li>
          <li>
            PATCH and DELETE take no key: repeating a PATCH sets the same values again, and repeating a DELETE
            answers 404.
          </li>
        </ul>
      </DocSection>
    </DocArticle>
  );
}
