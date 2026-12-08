"use client";

import { copyText } from "@/lib/clipboard";
import { useState } from "react";

/**
 * Toolbar actions for the People hub: copy the public Crew Profile Form link
 * to share with crew, or open the form in a new tab to preview it. The form
 * itself is public (no auth) and exposes no admin data.
 */

const CREW_FORM_PATH = "/crew-profile";
// Canonical production URL so the copied link is always shareable, matching
// the admin copy-link precedent in EstimateBuilder.
// PE seam: each workspace has its OWN public crew-form link, keyed by the
// tenant slug (the donor's single-tenant constant URL cannot exist here).

const buttonClasses =
  "inline-flex items-center justify-center rounded-md border border-card-border px-3 py-1.5 text-xs uppercase tracking-widest font-[family-name:var(--font-heading)] text-muted transition-colors hover:text-steel hover:border-steel disabled:cursor-not-allowed disabled:opacity-50";

export default function CrewFormLinkActions({ crewFormSlug }: { crewFormSlug: string }) {
  const crewFormPath = `${CREW_FORM_PATH}/${crewFormSlug}`;
  const crewFormUrl =
    (process.env.NEXT_PUBLIC_SITE_URL ?? "https://production-engine.com") + crewFormPath;
  const [copied, setCopied] = useState(false);
  const [copyError, setCopyError] = useState(false);

  async function copyLink() {
    if (await copyText(crewFormUrl)) {
      setCopyError(false);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } else {
      setCopyError(true);
    }
  }

  return (
    <div className="flex flex-wrap items-center gap-3">
      <button type="button" onClick={copyLink} className={buttonClasses}>
        {copied ? "Copied" : copyError ? "Copy failed" : "Copy crew form link"}
      </button>
      <a
        href={crewFormPath}
        target="_blank"
        rel="noopener noreferrer"
        className={buttonClasses}
      >
        Open crew form
      </a>
    </div>
  );
}
