"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

const categories = ["Capabilities", "Proposal", "SOW", "Financial", "Tax", "General"];

export default function LibraryDocumentEditor() {
  const router = useRouter();
  const [title, setTitle] = useState("");
  const [slug, setSlug] = useState("");
  const [category, setCategory] = useState("General");
  const [description, setDescription] = useState("");
  const [html, setHtml] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(event: React.FormEvent) {
    event.preventDefault(); setSaving(true); setError(null);
    try {
      const response = await fetch("/api/library/documents", { method: "POST", credentials: "include", headers: { "content-type": "application/json" }, body: JSON.stringify({ title, slug, category, description: description || null, html, sortOrder: 0 }) });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error ?? "Document could not be saved");
      router.push(`/app/library/${payload.document.id}`); router.refresh();
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Document could not be saved"); setSaving(false); }
  }

  const input = "w-full rounded-md border border-white/10 bg-black px-3 py-2 text-sm text-white focus:border-white/30 focus:outline-none";
  return <form onSubmit={submit} className="space-y-5 rounded-lg border border-white/10 bg-white/[.025] p-5"><div className="grid gap-4 sm:grid-cols-2"><label className="space-y-1 text-xs uppercase tracking-wider text-muted">Title<input required maxLength={240} className={input} value={title} onChange={(event) => { setTitle(event.target.value); if (!slug) setSlug(event.target.value.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "")); }} /></label><label className="space-y-1 text-xs uppercase tracking-wider text-muted">Slug<input required pattern="[a-z0-9]+(?:-[a-z0-9]+)*" className={input} value={slug} onChange={(event) => setSlug(event.target.value)} /></label><label className="space-y-1 text-xs uppercase tracking-wider text-muted">Category<select className={input} value={category} onChange={(event) => setCategory(event.target.value)}>{categories.map((item) => <option key={item}>{item}</option>)}</select></label><label className="space-y-1 text-xs uppercase tracking-wider text-muted">Description<input maxLength={2000} className={input} value={description} onChange={(event) => setDescription(event.target.value)} /></label></div><label className="block space-y-1 text-xs uppercase tracking-wider text-muted">Authored HTML<textarea required rows={22} className={`${input} font-mono text-xs`} value={html} onChange={(event) => setHtml(event.target.value)} placeholder="<!doctype html>..." /></label><p className="text-xs leading-5 text-muted">Executable scripts, embedded frames, forms, and event handlers are removed at import. The saved document is previewed exactly within that safe boundary.</p>{error && <p role="alert" className="text-sm text-amber-300">{error}</p>}<button disabled={saving} className="rounded-md bg-white px-4 py-2 text-sm font-semibold text-black disabled:opacity-50">{saving ? "Saving..." : "Save document"}</button></form>;
}
