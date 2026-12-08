"use client";

import { useState } from "react";

export type ImportedBrandValues = {
  sourceUrl: string;
  companyName: string | null;
  primaryColor: string | null;
  logoUrl: string | null;
};

/**
 * Type the company website, get the brand: name, accent color and logo are
 * read off the site and handed to the parent to stage. Nothing is saved
 * until the admin saves the workspace.
 */
export function WorkspaceBrandImport({
  disabled,
  onImport,
  onBusyChange,
}: {
  disabled: boolean;
  onImport: (brand: ImportedBrandValues) => void;
  onBusyChange?: (busy: boolean) => void;
}) {
  const [url, setUrl] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");

  async function run() {
    setError("");
    setStatus("");
    setBusy(true);
    onBusyChange?.(true);
    try {
      const res = await fetch("/api/system/workspace/brand-import", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url }),
      });
      const json = (await res.json().catch(() => ({}))) as {
        brand?: ImportedBrandValues;
        error?: string;
      };
      if (!res.ok || !json.brand) {
        throw new Error(json.error ?? "The brand import did not finish.");
      }
      onImport(json.brand);
      const found = [
        json.brand.companyName && "name",
        json.brand.logoUrl && "logo",
        json.brand.primaryColor && "accent color",
      ].filter(Boolean);
      setStatus(
        `Found your ${found.join(", ")} on ${new URL(json.brand.sourceUrl).hostname}. Review, then save the workspace.`,
      );
    } catch (importError) {
      setError(
        importError instanceof Error
          ? importError.message
          : "The brand import did not finish.",
      );
    } finally {
      setBusy(false);
      onBusyChange?.(false);
    }
  }

  return (
    <div className="workspace-brand-import">
      <label className="workspace-field-label" htmlFor="workspace-brand-import-url">
        Import from your website
      </label>
      <div className="workspace-brand-import-row">
        <input
          id="workspace-brand-import-url"
          type="url"
          inputMode="url"
          placeholder="yourcompany.com"
          value={url}
          disabled={disabled || busy}
          onChange={(event) => setUrl(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              event.preventDefault();
              if (url.trim()) void run();
            }
          }}
        />
        <button
          type="button"
          onClick={() => void run()}
          disabled={disabled || busy || !url.trim()}
        >
          {busy ? "Reading your site..." : "Import brand"}
        </button>
      </div>
      {status ? <p className="workspace-brand-import-status" role="status">{status}</p> : null}
      {error ? <p className="workspace-brand-import-error" role="alert">{error}</p> : null}
    </div>
  );
}
