"use client";

import { useId, useState } from "react";

/**
 * Paste your clients, one per line, and they are in the workspace.
 *
 * Every estimate is written to a client, and a new workspace has only the
 * Unassigned placeholder, so the first estimate goes out addressed to nobody
 * unless the producer stops to build a client list. The importer already does
 * the work (upsert by name, per-row problems, the Unassigned name refused),
 * but it wants a CSV file. A solo producer's client list is a few names in
 * their head. This turns those lines into the one-column CSV the importer
 * reads and posts it to the same route, so there is one import path, not two.
 */

/** One quoted CSV cell. Commas and quotes in a company name must survive. */
function csvCell(value: string): string {
  return `"${value.replace(/"/g, '""')}"`;
}

/** The lines as the importer's CSV: a `name` header and one row per client. */
export function clientLinesToCsv(text: string): { csv: string; count: number } {
  const names = Array.from(
    new Set(
      text
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter(Boolean),
    ),
  );
  return {
    csv: ["name", ...names.map(csvCell)].join("\n"),
    count: names.length,
  };
}

type ImportResult = {
  created: number;
  updated: number;
  invalid: number;
  duplicate: number;
  failed: number;
  problems?: { name: string | null; reason: string }[];
};

export function describeImport(result: ImportResult): string {
  const parts: string[] = [];
  if (result.created > 0) {
    parts.push(`Added ${result.created} ${result.created === 1 ? "client" : "clients"}.`);
  }
  if (result.updated > 0) {
    parts.push(`${result.updated} ${result.updated === 1 ? "was" : "were"} already here.`);
  }
  const skipped = result.invalid + result.duplicate + result.failed;
  if (skipped > 0) {
    const reasons = (result.problems ?? [])
      .slice(0, 3)
      .map((problem) => (problem.name ? `${problem.name}: ${problem.reason}` : problem.reason));
    parts.push(
      `${skipped} skipped${reasons.length ? ` (${reasons.join("; ")})` : ""}.`,
    );
  }
  if (result.created > 0) {
    parts.push("Pick one from the client list on any estimate.");
  }
  return parts.join(" ") || "Nothing was added.";
}

export function PasteClients({ className }: { className: string }) {
  const id = useId();
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ text: string; failed: boolean } | null>(null);

  const { csv, count } = clientLinesToCsv(text);

  async function add(event: React.FormEvent) {
    event.preventDefault();
    if (count === 0) return;
    setBusy(true);
    setMessage(null);
    try {
      const form = new FormData();
      form.append("file", new File([csv], "clients.csv", { type: "text/csv" }));
      const response = await fetch("/api/admin/import/clients", {
        method: "POST",
        credentials: "same-origin",
        body: form,
      });
      const body = (await response.json().catch(() => null)) as
        | (ImportResult & { error?: string })
        | null;
      if (!response.ok || !body) {
        throw new Error(body?.error ?? "Your clients could not be added. Try again.");
      }
      setMessage({ text: describeImport(body), failed: false });
      if (body.created > 0 || body.updated > 0) setText("");
    } catch (error) {
      setMessage({
        text: error instanceof Error ? error.message : "Your clients could not be added. Try again.",
        failed: true,
      });
    } finally {
      setBusy(false);
    }
  }

  return (
    <details>
      <summary className={`${className} cursor-pointer list-none`}>Add your clients</summary>
      <form onSubmit={add} className="mt-3 max-w-md">
        <label
          htmlFor={`${id}-clients`}
          className="block text-xs text-muted"
        >
          One company per line. They land in the client list every estimate
          picks from; a name that is already there is left as it is.
        </label>
        <textarea
          id={`${id}-clients`}
          rows={4}
          value={text}
          onChange={(event) => setText(event.target.value)}
          className="mt-2 w-full border border-card-border bg-transparent px-3 py-2 text-sm text-steel focus:border-steel focus:outline-none"
        />
        <div className="mt-2 flex flex-wrap items-center gap-3">
          <button
            type="submit"
            disabled={busy || count === 0}
            className="border border-card-border px-4 py-2 font-[family-name:var(--font-heading)] text-xs uppercase tracking-widest text-steel transition-colors hover:border-steel disabled:opacity-50"
          >
            {busy
              ? "Adding"
              : count > 0
                ? `Add ${count} ${count === 1 ? "client" : "clients"}`
                : "Add clients"}
          </button>
          {message ? (
            <p
              className="text-xs text-chrome"
              role={message.failed ? "alert" : "status"}
            >
              {message.text}
            </p>
          ) : null}
        </div>
      </form>
    </details>
  );
}
