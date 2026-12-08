"use client";

import { useCallback, useEffect, useState } from "react";
import { formatAdminDate, formatAdminDateTime } from "@/lib/dates";
import { ApiMessageError, displayErrorMessage, readApiError } from "@/lib/safe-error";
import {
  WEBHOOK_EVENTS,
  WEBHOOK_EVENT_LABELS,
  type WebhookEvent,
  type WebhookKind,
} from "@/lib/webhook-events";
import type { WebhookEndpointView } from "@/lib/webhook-view";

const API = "/api/admin/integrations/webhooks";

const KIND_LABELS: Record<WebhookKind, string> = {
  webhook: "Webhook (any HTTPS URL)",
  slack: "Slack channel",
};

const URL_HINTS: Record<WebhookKind, string> = {
  webhook: "Paste the HTTPS address of the system that should receive events. Each event arrives as a signed JSON POST.",
  slack: "In Slack, add the Incoming Webhooks app to a channel and paste its URL (https://hooks.slack.com/services/...).",
};

function eventLabel(event: string): string {
  return event === "test" ? "Test" : (WEBHOOK_EVENT_LABELS[event as WebhookEvent] ?? event);
}

function deliveryState(d: WebhookEndpointView["deliveries"][number]): { text: string; tone: "ok" | "warn" | "bad" } {
  if (d.status === "delivered") return { text: `Delivered${d.statusCode ? ` (${d.statusCode})` : ""}`, tone: "ok" };
  if (d.status === "failed") return { text: d.error ?? "Failed", tone: "bad" };
  if (d.attempts === 0) return { text: "Waiting to send", tone: "warn" };
  return { text: `Retrying after ${d.attempts} ${d.attempts === 1 ? "try" : "tries"}: ${d.error ?? "no answer"}`, tone: "warn" };
}

const TONE_CLASS = { ok: "text-emerald-700", warn: "text-amber-700", bad: "text-red-700" } as const;

/**
 * Outgoing webhooks and Slack. Server side lives in lib/webhooks.ts: events
 * are queued in the same save as the change and sent by a one-minute cron,
 * so a new destination hears about the next change, not past ones.
 */
export function WebhooksCard() {
  const [endpoints, setEndpoints] = useState<WebhookEndpointView[] | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState<Record<string, { ok: boolean; text: string }>>({});
  const [newSecret, setNewSecret] = useState<{ name: string; secret: string } | null>(null);

  const [kind, setKind] = useState<WebhookKind>("webhook");
  const [name, setName] = useState("");
  const [url, setUrl] = useState("");
  const [events, setEvents] = useState<WebhookEvent[]>([...WEBHOOK_EVENTS]);

  const load = useCallback(async () => {
    try {
      const res = await fetch(API);
      if (!res.ok) throw new ApiMessageError(await readApiError(res, "Destinations could not be loaded."));
      setEndpoints((await res.json()) as WebhookEndpointView[]);
    } catch (e) {
      setError(displayErrorMessage(e, "Destinations could not be loaded."));
      setEndpoints((prev) => prev ?? []);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function handleAdd(e: React.FormEvent) {
    e.preventDefault();
    setBusy("add");
    setError("");
    try {
      const res = await fetch(API, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ kind, name, url, events }),
      });
      if (!res.ok) throw new ApiMessageError(await readApiError(res, "The destination could not be added."));
      const created = (await res.json()) as WebhookEndpointView & { signingSecret: string | null };
      if (created.signingSecret) setNewSecret({ name: created.name, secret: created.signingSecret });
      setName("");
      setUrl("");
      setEvents([...WEBHOOK_EVENTS]);
      await load();
    } catch (e) {
      setError(displayErrorMessage(e, "The destination could not be added."));
    } finally {
      setBusy(null);
    }
  }

  async function handleTest(id: string) {
    setBusy(`test:${id}`);
    setNotice((prev) => ({ ...prev, [id]: { ok: true, text: "Sending..." } }));
    try {
      const res = await fetch(`${API}/${id}/test`, { method: "POST" });
      const body = (await res.json().catch(() => ({}))) as { ok?: boolean; statusCode?: number; error?: string };
      setNotice((prev) => ({
        ...prev,
        [id]: res.ok && body.ok
          ? { ok: true, text: `Test delivered${body.statusCode ? ` (${body.statusCode})` : ""}.` }
          : { ok: false, text: body.error ?? "The test was not delivered." },
      }));
      await load();
    } catch (e) {
      setNotice((prev) => ({ ...prev, [id]: { ok: false, text: displayErrorMessage(e) } }));
    } finally {
      setBusy(null);
    }
  }

  async function handlePatch(id: string, patch: { enabled?: boolean; events?: WebhookEvent[] }) {
    setBusy(`patch:${id}`);
    setError("");
    try {
      const res = await fetch(`${API}/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(patch),
      });
      if (!res.ok) throw new ApiMessageError(await readApiError(res, "The destination could not be updated."));
      await load();
    } catch (e) {
      setError(displayErrorMessage(e, "The destination could not be updated."));
    } finally {
      setBusy(null);
    }
  }

  async function handleDelete(id: string, label: string) {
    if (!window.confirm(`Remove "${label}"? Anything still waiting to send to it is dropped.`)) return;
    setBusy(`delete:${id}`);
    setError("");
    try {
      const res = await fetch(`${API}/${id}`, { method: "DELETE" });
      if (!res.ok) throw new ApiMessageError(await readApiError(res, "The destination could not be removed."));
      await load();
    } catch (e) {
      setError(displayErrorMessage(e, "The destination could not be removed."));
    } finally {
      setBusy(null);
    }
  }

  function toggleEvent(list: WebhookEvent[], event: WebhookEvent): WebhookEvent[] {
    return list.includes(event) ? list.filter((e) => e !== event) : WEBHOOK_EVENTS.filter((e) => e === event || list.includes(e));
  }

  const inputClass =
    "w-full rounded border border-card-border bg-black px-2 py-1 text-xs text-steel focus:border-steel focus:outline-none focus-visible:ring-1 focus-visible:ring-steel";

  return (
    <section className="rounded-lg border border-card-border bg-card px-4 py-3" aria-labelledby="webhooks-heading">
      {/* One line: the title, what it does, and the add toggle. Opened,
          the form takes the full width under it. */}
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <h2 id="webhooks-heading" className="font-heading text-base text-steel">Webhooks and Slack</h2>
        <p className="text-xs text-muted">Post events to Slack or any HTTPS address. Retries for a day.</p>
        <details className="open:basis-full">
        <summary className="cursor-pointer text-xs text-steel">
          Add a destination
          {endpoints === null ? (
            <span className="ml-2 text-muted">Loading destinations...</span>
          ) : endpoints.length === 0 ? (
            <span className="ml-2 text-muted">No destinations yet.</span>
          ) : null}
        </summary>
        <form onSubmit={handleAdd} className="mt-2 space-y-2">
          <div className="grid gap-2 sm:grid-cols-[220px_1fr_2fr]">
            <div className="text-xs">
              <label htmlFor="webhook-kind" className="mb-0.5 block text-muted">Type</label>
              <select id="webhook-kind" value={kind} onChange={(e) => setKind(e.target.value as WebhookKind)} className={inputClass}>
                {(Object.keys(KIND_LABELS) as WebhookKind[]).map((k) => (
                  <option key={k} value={k}>{KIND_LABELS[k]}</option>
                ))}
              </select>
            </div>
            <div className="text-xs">
              <label htmlFor="webhook-name" className="mb-0.5 block text-muted">Name</label>
              <input
                id="webhook-name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder={kind === "slack" ? "#production channel" : "Accounting system: paid invoices"}
                required
                maxLength={120}
                className={inputClass}
              />
            </div>
            <div className="text-xs">
            <label htmlFor="webhook-url" className="mb-0.5 block text-muted">URL</label>
            <input
              id="webhook-url"
              aria-describedby="webhook-url-hint"
              type="url"
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              placeholder="https://"
              required
              className={`${inputClass} font-mono`}
            />
            </div>
          </div>
          <p id="webhook-url-hint" className="text-[11px] text-muted">{URL_HINTS[kind]}</p>
          <fieldset>
            <legend className="sr-only">Send when</legend>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <span aria-hidden="true" className="text-xs text-muted">Send when</span>
              {WEBHOOK_EVENTS.map((event) => (
                <label key={event} className="flex items-center gap-1 text-xs text-steel">
                  <input type="checkbox" checked={events.includes(event)} onChange={() => setEvents((list) => toggleEvent(list, event))} />
                  {WEBHOOK_EVENT_LABELS[event]}
                </label>
              ))}
            </div>
          </fieldset>
          <button
            type="submit"
            disabled={busy !== null || events.length === 0}
            className="rounded bg-steel px-3 py-1 text-xs font-medium text-black hover:bg-chrome disabled:opacity-50"
          >
            {busy === "add" ? "Adding..." : "Add destination"}
          </button>
        </form>
        </details>
      </div>

      {error ? (
        <div role="alert" className="mt-2 rounded border border-red-900 bg-red-950/40 px-3 py-2 text-sm text-red-200">
          {error}
        </div>
      ) : null}

      {newSecret ? (
        <div className="mt-2 rounded border border-card-border bg-black/40 p-3 text-sm">
          <p className="font-medium text-steel">Signing secret for {newSecret.name}</p>
          <p className="mt-1 text-xs text-muted">
            Copy it now; it is not shown again. Your receiver can use it to check that a request really came from
            Production Engine (the PE-Signature header).
          </p>
          <code className="mt-2 block break-all rounded bg-black px-2 py-1 font-mono text-xs text-steel">{newSecret.secret}</code>
          <button type="button" onClick={() => setNewSecret(null)} className="mt-2 text-xs text-muted underline">
            I have copied it
          </button>
        </div>
      ) : null}

      {endpoints && endpoints.length > 0 && (
        <ul className="mt-2 divide-y divide-card-border">
          {endpoints.map((endpoint) => {
            const note = notice[endpoint.id];
            return (
              <li key={endpoint.id} className="py-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-medium text-steel">{endpoint.name}</span>
                      <span className="rounded-full border border-card-border px-2 py-0.5 text-[10px] uppercase tracking-wide text-muted">
                        {endpoint.kind === "slack" ? "Slack" : "Webhook"}
                      </span>
                      {!endpoint.enabled ? (
                        <span className="rounded-full border border-card-border px-2 py-0.5 text-[10px] uppercase tracking-wide text-muted">Off</span>
                      ) : endpoint.failingSince ? (
                        <span className="rounded-full border border-red-700 px-2 py-0.5 text-[10px] uppercase tracking-wide text-red-700">Failing</span>
                      ) : null}
                    </div>
                    <p className="mt-1 text-xs text-muted">
                      Sends to {endpoint.urlHost}
                      {endpoint.lastDeliveredAt ? `. Last delivered ${formatAdminDateTime(endpoint.lastDeliveredAt)}` : ". Nothing delivered yet"}
                    </p>
                    {endpoint.failingSince ? (
                      <p className="mt-1 text-xs text-red-700">
                        A send gave up after a day of retries on {formatAdminDate(endpoint.failingSince)}. Fix the receiver, then send a test.
                      </p>
                    ) : null}
                  </div>
                  <div className="flex shrink-0 flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => handleTest(endpoint.id)}
                      disabled={busy !== null}
                      className="rounded border border-card-border px-3 py-1 text-xs text-steel hover:bg-card-border/40 disabled:opacity-50"
                    >
                      Send test
                    </button>
                    <button
                      type="button"
                      onClick={() => handlePatch(endpoint.id, { enabled: !endpoint.enabled })}
                      disabled={busy !== null}
                      className="rounded border border-card-border px-3 py-1 text-xs text-steel hover:bg-card-border/40 disabled:opacity-50"
                    >
                      {endpoint.enabled ? "Turn off" : "Turn on"}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDelete(endpoint.id, endpoint.name)}
                      disabled={busy !== null}
                      className="rounded border border-[#7e2f2f]/50 px-3 py-1 text-xs font-medium text-[#7e2f2f] hover:bg-[#f3e4df] disabled:opacity-50"
                    >
                      Remove
                    </button>
                  </div>
                </div>

                {note ? (
                  <p role="status" className={`mt-2 text-xs ${note.ok ? "text-emerald-700" : "text-red-700"}`}>{note.text}</p>
                ) : null}

                <fieldset className="mt-3">
                  <legend className="text-xs text-muted">Sends when</legend>
                  <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1">
                    {WEBHOOK_EVENTS.map((event) => {
                      const current = endpoint.events.filter((e): e is WebhookEvent => (WEBHOOK_EVENTS as readonly string[]).includes(e));
                      const checked = current.includes(event);
                      return (
                        <label key={event} className="flex items-center gap-1.5 text-xs text-steel">
                          <input
                            type="checkbox"
                            checked={checked}
                            disabled={busy !== null || (checked && current.length === 1)}
                            onChange={() => handlePatch(endpoint.id, { events: toggleEvent(current, event) })}
                          />
                          {WEBHOOK_EVENT_LABELS[event]}
                        </label>
                      );
                    })}
                  </div>
                </fieldset>

                <details className="mt-3">
                  <summary className="cursor-pointer text-xs text-muted">Recent sends ({endpoint.deliveries.length})</summary>
                  {endpoint.deliveries.length === 0 ? (
                    <p className="mt-2 text-xs text-muted">Nothing sent yet.</p>
                  ) : (
                    <table className="mt-2 w-full text-left text-xs">
                      <thead className="text-muted">
                        <tr>
                          <th className="py-1 pr-3 font-normal">When</th>
                          <th className="py-1 pr-3 font-normal">Event</th>
                          <th className="py-1 font-normal">Result</th>
                        </tr>
                      </thead>
                      <tbody>
                        {endpoint.deliveries.map((d) => {
                          const state = deliveryState(d);
                          return (
                            <tr key={d.id} className="border-t border-card-border align-top">
                              <td className="py-1 pr-3 text-muted">{formatAdminDateTime(d.createdAt)}</td>
                              <td className="py-1 pr-3 text-steel">{eventLabel(d.event)}</td>
                              <td className={`py-1 ${TONE_CLASS[state.tone]}`}>{state.text}</td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  )}
                </details>
              </li>
            );
          })}
        </ul>
      )}

    </section>
  );
}
