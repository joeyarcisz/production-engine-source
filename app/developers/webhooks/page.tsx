import Link from "next/link";
import { API_SUBSCRIBABLE_EVENTS, WEBHOOK_EVENT_LABELS, type WebhookEvent } from "@/lib/webhook-events";
import { RETRY_DELAYS_MS, MAX_ATTEMPTS } from "@/lib/webhooks";
import { apiV1Enabled } from "@/lib/api-v1/flag";
import { WEBHOOK_DATA_EXAMPLES, WEBHOOK_SUMMARY_EXAMPLES } from "@/lib/developer-docs/rest-examples";
import { CodeBlock } from "../_components/CodeBlock";
import { DocArticle, DocSection, Note, RefTable, SubTitle, docMetadata } from "../_components/Doc";

export const metadata = docMetadata("webhooks");

/** The data each event carries, read from the code that queues it. */
const EVENTS: { event: WebhookEvent; when: string; data: string[] }[] = [
  {
    event: "client_invoice_paid",
    when: "A client invoice becomes paid in full.",
    data: ["invoiceId", "invoiceNumber", "projectId", "projectName", "totalCents", "currency", "paidAt"],
  },
  {
    event: "crew_bill_paid",
    when: "A crew bill is marked paid, by hand or from QuickBooks.",
    data: ["crewInvoiceId", "crewMemberName", "amountCents", "projectId", "paidAt", "source (manual or quickbooks)"],
  },
  {
    event: "estimate_accepted",
    when: "A client approves an estimate in the portal, or a producer converts one to a project.",
    data: ["estimateId", "estimateNumber", "title", "totalCents", "clientName", "projectId", "projectCreated", "message"],
  },
  {
    event: "project_created",
    when: "A project is created, however it started.",
    data: [
      "projectId",
      "name",
      "clientName",
      "source (new_project, estimate_accepted, estimate_converted, duplicated, brief_promoted, approval or api)",
    ],
  },
  {
    event: "call_sheet_sent",
    when: "A call sheet is emailed to its crew and cast.",
    data: ["callSheetId", "projectId", "projectName", "shootDate (for example Monday, October 5, 2026)", "sent", "failed", "skipped"],
  },
  {
    event: "bank_deposit_received",
    when: "A connected bank account receives a deposit at or above the workspace's large-deposit level.",
    data: ["transactionId", "amountCents", "date", "name"],
  },
  {
    event: "bank_low_balance",
    when: "Cash across connected bank accounts drops below the workspace's warning level. Sent once per dip.",
    data: ["availableCents", "thresholdCents"],
  },
  {
    event: "bank_connection_needs_attention",
    when: "A connected bank stops updating, for example because it needs a new sign-in.",
    data: ["itemId", "institutionName", "errorCode", "reconnect"],
  },
  {
    event: "project_updated",
    when: "A project's details change: name, status, phase, dates, client or description. Creating a project sends project_created instead.",
    data: ["The REST API's project object"],
  },
  {
    event: "deliverable_created",
    when: "A deliverable is added to a project.",
    data: ["The REST API's deliverable object"],
  },
  {
    event: "deliverable_status_changed",
    when: "A deliverable's status moves, by hand, by a review decision, or because a new cut reopened review. Sent only when the status really changes.",
    data: ["The REST API's deliverable object", "previous_status"],
  },
  {
    event: "deliverable_version_created",
    when: "A new cut is posted for review, as an upload or a link.",
    data: ["The REST API's deliverable_version object"],
  },
  {
    event: "review_note_created",
    when: "A client or team member leaves a review note or a reply. Internal team notes are never sent.",
    data: ["The REST API's review_note object"],
  },
  {
    event: "schedule_day_created",
    when: "A shoot day is added to the schedule.",
    data: ["The REST API's shoot_day object"],
  },
  {
    event: "schedule_day_updated",
    when: "A shoot day changes: date, call or wrap time, hold status, label or location, including from the call sheet editor.",
    data: ["The REST API's shoot_day object"],
  },
];

/** A delivery body for one REST event, built from the example the docs test checks. */
function restBody(event: (typeof API_SUBSCRIBABLE_EVENTS)[number]): string {
  return JSON.stringify(
    {
      id: "cmexampledelivery1",
      event,
      occurredAt: "2026-09-30T15:36:00.000Z",
      summary: WEBHOOK_SUMMARY_EXAMPLES[event],
      data: WEBHOOK_DATA_EXAMPLES[event],
    },
    null,
    2,
  );
}

const HEADERS = `POST /your/endpoint HTTP/1.1
Content-Type: application/json
User-Agent: ProductionEngine-Webhooks/1
PE-Event: client_invoice_paid
PE-Delivery: cmexampledelivery0000001
PE-Signature: t=1790000000,v1=5257a869e7ecebeda32affa62cdca3fa51cad7e77a0e56ff536d0ce8e108d8bd`;

const BODY = `{
  "id": "cmexampledelivery0000001",
  "event": "client_invoice_paid",
  "occurredAt": "2026-10-01T15:04:05.000Z",
  "summary": "Invoice 1007 paid in full: $22,500.00 (Spring Spot)",
  "data": {
    "invoiceId": "cmexampleinvoice00000001",
    "invoiceNumber": "1007",
    "projectId": "cmexampleproject00000001",
    "projectName": "Spring Spot",
    "totalCents": 2250000,
    "currency": "USD",
    "paidAt": "2026-10-01T15:04:05.000Z"
  }
}`;

const NODE = `import { createHmac, timingSafeEqual } from "node:crypto";

const TOLERANCE_SECONDS = 300;

/** rawBody is the exact request body as a string, before any JSON parsing. */
export function verifyProductionEngineWebhook(rawBody, signatureHeader, secret) {
  const parts = Object.fromEntries(
    signatureHeader.split(",").map((part) => part.split("=", 2)),
  );
  const timestamp = Number(parts.t);
  if (!Number.isInteger(timestamp) || !parts.v1) return false;
  if (Math.abs(Date.now() / 1000 - timestamp) > TOLERANCE_SECONDS) return false;

  const expected = createHmac("sha256", secret)
    .update(\`\${timestamp}.\${rawBody}\`)
    .digest();
  const given = Buffer.from(parts.v1, "hex");
  return given.length === expected.length && timingSafeEqual(given, expected);
}

// Express: keep the raw body for the signature check.
// app.post("/webhooks/pe", express.raw({ type: "application/json" }), (req, res) => {
//   const raw = req.body.toString("utf8");
//   // signingSecret: the whsec_ value shown when you added the endpoint.
//   if (!verifyProductionEngineWebhook(raw, req.get("PE-Signature") ?? "", signingSecret)) {
//     return res.status(400).end();
//   }
//   const event = JSON.parse(raw);
//   res.status(200).end();
// });`;

const PYTHON = `import hashlib
import hmac
import time

TOLERANCE_SECONDS = 300

def verify_production_engine_webhook(raw_body: bytes, signature_header: str, secret: str) -> bool:
    parts = dict(part.split("=", 1) for part in signature_header.split(",") if "=" in part)
    try:
        timestamp = int(parts["t"])
        given = parts["v1"]
    except (KeyError, ValueError):
        return False
    if abs(time.time() - timestamp) > TOLERANCE_SECONDS:
        return False
    signed = f"{timestamp}.".encode() + raw_body
    expected = hmac.new(secret.encode(), signed, hashlib.sha256).hexdigest()
    return hmac.compare_digest(given, expected)`;

function wait(ms: number): string {
  const minutes = ms / 60_000;
  return minutes < 60 ? `${minutes} minute${minutes === 1 ? "" : "s"}` : `${minutes / 60} hour${minutes === 60 ? "" : "s"}`;
}

export default function WebhooksPage() {
  const rest = apiV1Enabled();
  return (
    <DocArticle
      slug="webhooks"
      lead="Production Engine can send a signed JSON POST to your server when something happens in a workspace: an invoice is paid, an estimate is accepted, a project is created or changed, a deliverable moves or gets a new cut, a review note comes in, a shoot day is added or changed, a call sheet goes out, or the bank feed needs attention."
    >
      <DocSection id="setup" title="Add an endpoint">
        <ol>
          <li>In Production Engine, an owner or admin opens Company Settings, then Integrations.</li>
          <li>Under Webhooks and Slack, choose the type Webhook, give it a name, and paste your URL.</li>
          <li>Choose the events to send. At least one is required.</li>
          <li>Copy the signing secret. It starts with <code>whsec_</code> and is shown once.</li>
          <li>Click Send test to check your receiver.</li>
        </ol>
        <p>
          The URL must use https, cannot contain a username or password, and
          must point at a public address. Redirects are not followed.
        </p>
        <Note>
          The type Slack takes a Slack incoming webhook URL
          (https://hooks.slack.com/services/...) and posts each event&apos;s
          summary sentence to the channel. Slack deliveries carry no
          signature and no envelope; everything below is about the Webhook
          type.
        </Note>
      </DocSection>

      <DocSection id="request" title="The request">
        <CodeBlock label="Headers" code={HEADERS} />
        <CodeBlock label="Body" code={BODY} />
        <RefTable
          head={["Field", "Meaning"]}
          rows={[
            [<code key="f">id</code>, "The delivery id, also in PE-Delivery. It stays the same across retries, so use it to ignore a repeat."],
            [<code key="f">event</code>, "The event name, also in PE-Event."],
            [<code key="f">occurredAt</code>, "When the change happened, ISO 8601 in UTC."],
            [<code key="f">summary</code>, "One sentence a person can read, the same text a Slack endpoint posts."],
            [
              <code key="f">data</code>,
              "Facts about the change. Money is integer cents in fields ending in Cents. The seven project, deliverable, review and shoot day events send the REST API's own object for the record, with snake_case fields and no money.",
            ],
          ]}
        />
      </DocSection>

      <DocSection id="events" title="Events">
        <RefTable
          head={["Event", "Sent when", "data fields"]}
          rows={EVENTS.map(({ event, when, data }) => [
            <span key="e">
              <code>{event}</code>
              <br />
              {WEBHOOK_EVENT_LABELS[event]}
            </span>,
            when,
            data.join(", "),
          ])}
        />
        <p>
          Send test posts an event named <code>test</code> with an empty{" "}
          <code>data</code> object, straight away and outside the retry queue.
          The settings page shows what your server answered.
        </p>
      </DocSection>

      {rest ? (
        <DocSection id="rest" title="Manage endpoints through the REST API">
          <p>
            A token with the <code>webhooks:manage</code> scope can create,
            list, pause, resume, edit, delete and test its own endpoints at{" "}
            <code>/api/v1/webhook-endpoints</code>. See the{" "}
            <Link href="/developers/rest/endpoints#group-webhooks">endpoint reference</Link>.
          </p>
          <ul>
            <li>
              Only these events can be subscribed through the API:{" "}
              {API_SUBSCRIBABLE_EVENTS.map((event, index) => (
                <span key={event}>
                  {index > 0 ? ", " : ""}
                  <code>{event}</code>
                </span>
              ))}
              . Money events and the other events above stay in Settings; asking for one answers 422.
            </li>
            <li>
              Each event also needs the read scope for its record: <code>projects:read</code> for{" "}
              <code>project_updated</code>, <code>deliverables:read</code> for the deliverable and review note events,
              and <code>schedule:read</code> for the shoot day events. Without it the request answers 403.
            </li>
            <li>
              Revoking a token pauses the endpoints it created. An endpoint whose token is revoked or expired gets no
              further deliveries.
            </li>
            <li>The signing secret is in the create response only. A retry with the same Idempotency-Key returns the endpoint without it.</li>
            <li>A token sees and changes only the endpoints it created. Endpoints added in Settings, or by another token, answer 404.</li>
            <li>Deliveries, signatures and retries work exactly as described on this page.</li>
          </ul>
          {API_SUBSCRIBABLE_EVENTS.map((event) => (
            <CodeBlock key={event} label={event} code={restBody(event)} />
          ))}
        </DocSection>
      ) : null}

      <DocSection id="verify" title="Verify the signature">
        <p>
          <code>PE-Signature</code> is <code>t=&lt;unix seconds&gt;,v1=&lt;hex&gt;</code>.
          The hex value is an HMAC-SHA256, keyed with your signing secret, of
          the timestamp, a period, and the raw request body:{" "}
          <code>{"<t>.<raw body>"}</code>.
        </p>
        <ol>
          <li>Read the raw body as bytes before parsing it. Re-serialized JSON will not match.</li>
          <li>Recompute the HMAC and compare it to <code>v1</code> in constant time.</li>
          <li>Reject a timestamp more than 300 seconds from your clock. That stops a captured request from being replayed later.</li>
        </ol>
        <SubTitle id="verify-node">Node</SubTitle>
        <CodeBlock label="verify.js" code={NODE} />
        <SubTitle id="verify-python">Python</SubTitle>
        <CodeBlock label="verify.py" code={PYTHON} />
      </DocSection>

      <DocSection id="retries" title="Delivery and retries">
        <p>
          An event is queued together with the change it reports, or right
          after the change is saved, so a change that fails sends nothing. A
          sender runs every minute and posts what is due.
        </p>
        <ul>
          <li>Any 2xx answer within 10 seconds counts as delivered. Anything else, a redirect, or no answer in 10 seconds is a failure.</li>
          <li>
            After a failure, the next try waits{" "}
            {RETRY_DELAYS_MS.map(wait).join(", then ")}. That is {MAX_ATTEMPTS} attempts
            over about 22 hours, and the last failure is final.
          </li>
          <li>When an endpoint gives up, the settings page shows the date. Fix your receiver, then send a test.</li>
          <li>Turning an endpoint off stops queued deliveries from being sent.</li>
          <li>A retried delivery can arrive after a newer one. Use <code>occurredAt</code>, not arrival order.</li>
        </ul>
        <p>
          Answer quickly and do slow work after responding. Return 2xx once
          you have stored the event; a 4xx or 5xx will be retried.
        </p>
      </DocSection>
    </DocArticle>
  );
}
