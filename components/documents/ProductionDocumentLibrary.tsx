"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { AdminPaperHeader } from "@/components/admin/AdminPaper";
import { PRODUCTION_DOCUMENT_CATEGORIES, PRODUCTION_DOCUMENT_TEMPLATES } from "@/lib/production-document-library";
import { useJevSearch } from "@/lib/search/use-jev-search";

export default function ProductionDocumentLibrary({ projectId }: { projectId?: string }) {
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState("");
  const searching = search.trim().length > 0;
  const categoryTemplates = useMemo(
    () => category
      ? PRODUCTION_DOCUMENT_TEMPLATES.filter((template) => template.category === category)
      : PRODUCTION_DOCUMENT_TEMPLATES,
    [category],
  );
  const searchResults = useJevSearch(
    search,
    categoryTemplates.map((template) => ({
      id: template.slug,
      title: template.name,
      description: template.description,
    })),
  );
  const filtered = useMemo(() => {
    const words = search.toLowerCase().trim().split(/\s+/).filter(Boolean);
    if (!words.length) return [];
    const phrase = words.join(" ");
    const rank = (name: string) => {
      const title = name.toLowerCase();
      return title === phrase ? 0 : title.startsWith(phrase) ? 1 : title.includes(phrase) ? 2 : 3;
    };
    return searchResults.filter(
      categoryTemplates,
      (template) => template.slug,
      (template) => {
        const text = [template.name, template.description, template.category, ...template.keywords].join(" ").toLowerCase();
        return words.every((word) => text.includes(word));
      },
    ).sort((a, b) => rank(a.name) - rank(b.name));
  }, [categoryTemplates, search, searchResults]);

  return (
    <>
      <AdminPaperHeader title="Templates" summary="Search for a starting point for a new document. Your saved work stays in My documents." />
      <div className="flex flex-wrap items-center justify-between gap-3 text-sm">
        <p className="text-chrome">50 templates available to search.</p>
        <Link href={`/app/documents/new${projectId ? `?projectId=${encodeURIComponent(projectId)}` : ""}`} className="text-steel underline underline-offset-4">Invoices and signature requests</Link>
      </div>
      <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_16rem]">
        <div>
          <label htmlFor="production-template-search" className="mb-1.5 block text-sm font-medium text-steel">Search templates</label>
          <input id="production-template-search" type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Call sheet, release, budget..." className="w-full rounded border border-card-border bg-card px-3 py-2.5 text-sm text-steel focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-steel" />
        </div>
        <div>
          <label htmlFor="production-template-category" className="mb-1.5 block text-sm font-medium text-steel">Category</label>
          <select id="production-template-category" value={category} onChange={(event) => setCategory(event.target.value)} className="w-full rounded border border-card-border bg-card px-3 py-2.5 text-sm text-steel focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-steel">
            <option value="">Any category</option>
            {PRODUCTION_DOCUMENT_CATEGORIES.map((name) => <option key={name} value={name}>{name} ({PRODUCTION_DOCUMENT_TEMPLATES.filter((template) => template.category === name).length})</option>)}
          </select>
        </div>
      </div>
      <p role="status" className="text-xs text-chrome">{!searching ? "Start typing to find a template." : filtered.length > 6 ? `Showing 6 of ${filtered.length} matches. Refine your search to narrow the results.` : `${filtered.length} ${filtered.length === 1 ? "match" : "matches"}`}</p>
      {!searching ? null : filtered.length === 0 ? (
        <div className="border-y border-card-border py-10">
          <h2 className="text-lg font-semibold text-steel">No templates match</h2>
          <p className="mt-2 text-sm text-chrome">Try another name or choose a different category.</p>
          <button type="button" onClick={() => { setSearch(""); setCategory(""); }} className="mt-4 rounded border border-card-border px-4 py-2 text-sm text-steel focus-visible:outline-2 focus-visible:outline-offset-2">Clear filters</button>
        </div>
      ) : (
        <div className="border-t border-card-border">
          {filtered.slice(0, 6).map((template) => (
            <article key={template.slug} data-template-slug={template.slug} className="grid gap-3 border-b border-card-border px-3 py-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:gap-6">
              <div className="min-w-0">
                <p className="text-[10px] uppercase tracking-widest text-muted">{template.category}</p>
                <h2 className="mt-1 font-heading text-base font-semibold text-steel">{template.name}</h2>
                <details className="mt-3 text-sm">
                  <summary className="w-fit cursor-pointer text-steel underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-offset-2">Preview fields<span className="sr-only"> for {template.name}</span></summary>
                  <div className="mt-3 space-y-4 border-l-2 border-card-border pl-4">
                    <p className="text-sm text-chrome">{template.description}</p>
                    {template.sections.map((section) => (
                      <div key={section.title}>
                        <h3 className="font-medium text-steel">{section.title}</h3>
                        <ul className="mt-1 space-y-1 text-xs leading-relaxed text-chrome">
                          {section.fields.map((field) => <li key={field.name}>{field.label}{field.type === "table" ? `: ${field.columns?.map((column) => column.label).join(", ")}. Add up to 500 rows.` : ""}</li>)}
                        </ul>
                      </div>
                    ))}
                    {template.requiresAgreementText && <p className="text-xs text-chrome">Add the agreement wording you use for this project alongside these details.</p>}
                  </div>
                </details>
              </div>
              <Link href={`/app/documents/new?template=${encodeURIComponent(template.slug)}${projectId ? `&projectId=${encodeURIComponent(projectId)}` : ""}`} aria-label={`Use ${template.name} template`} className="h-fit w-fit rounded bg-steel px-4 py-2.5 text-xs font-semibold uppercase tracking-wide text-black hover:opacity-80 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-steel">Use template</Link>
            </article>
          ))}
        </div>
      )}
    </>
  );
}
