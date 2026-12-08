"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import site from "@/components/marketing/site.module.css";
import type { DownloadSlug } from "@/lib/marketplace/downloads";

export function DownloadForm({ slug, name }: { slug: DownloadSlug; name: string }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [download, setDownload] = useState<{ url: string; expires: number } | null>(null);
  const link = useRef<HTMLAnchorElement>(null);

  useEffect(() => {
    if (!download) return;
    link.current?.focus();
    const timeout = setTimeout(() => {
      setDownload(null);
      setError("Your download link expired. Submit your email again for a new link.");
    }, Math.max(0, download.expires - Date.now()));
    return () => clearTimeout(timeout);
  }, [download]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const email = new FormData(event.currentTarget).get("email");
    setBusy(true);
    setError("");
    setDownload(null);
    try {
      const response = await fetch("/api/marketing/downloads", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, slug }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "We could not prepare your download. Please try again.");
      const target = new URL(data.downloadUrl, window.location.origin);
      if (target.origin !== window.location.origin || target.pathname !== `/api/marketing/downloads/${slug}` || !target.searchParams.get("grant")) throw new Error("We could not prepare your download. Please try again.");
      setDownload({ url: `${target.pathname}${target.search}`, expires: Date.now() + data.expiresIn * 1000 });
    } catch (err) {
      setError(err instanceof Error ? err.message : "We could not prepare your download. Please try again.");
    } finally { setBusy(false); }
  }

  return (
    <form onSubmit={submit} className={site.form} aria-busy={busy}>
      <div className={site.field}>
        <label htmlFor="download-email" className={site.fieldLabel}>Email address</label>
        <input id="download-email" name="email" type="email" autoComplete="email" required maxLength={254}
          className={site.input} aria-describedby={`download-privacy${error ? " download-error" : ""}`} />
      </div>
      <p id="download-privacy" className={site.formNote}>
        Enter your email to download. This does not subscribe you to marketing emails.{" "}
        <Link href="/privacy">Privacy policy</Link>.
      </p>
      {error ? <p id="download-error" role="alert" className={site.formError}>{error}</p> : null}
      <button type="submit" disabled={busy} className={`${site.button} ${site.buttonPrimary}`}>
        {busy ? "Preparing download..." : download ? "Get a new download link" : "Get the PDF"}
      </button>
      <div aria-live="polite" aria-atomic="true">
        {download ? <>
          <p className={site.formHeading}>Your PDF is ready.</p>
          <p className={site.formText}>This link expires in 15 minutes. Submit the form again if you need a new link.</p>
          <a ref={link} href={download.url} download={`${slug}.pdf`} className={`${site.button} ${site.buttonSecondary}`}>Download {name} PDF</a>
        </> : null}
      </div>
    </form>
  );
}
