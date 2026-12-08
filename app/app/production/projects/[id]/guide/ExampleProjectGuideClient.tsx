"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { destinationHref } from "@/lib/project-nav";
import {
  EXAMPLE_GUIDE_GROUP_INTROS,
  EXAMPLE_GUIDE_GROUPS,
} from "@/lib/example-project-guide";
import { useJevSearch } from "@/lib/search/use-jev-search";

const STORAGE_KEY = "pe-example-project-guide-complete";

export default function ExampleProjectGuideClient({ projectId }: { projectId: string }) {
  const [completed, setCompleted] = useState<Set<string>>(new Set());
  const [query, setQuery] = useState("");
  const guideItems = useMemo(
    () => EXAMPLE_GUIDE_GROUPS.flatMap((section) => section.items),
    [],
  );
  const searchResults = useJevSearch(
    query,
    guideItems.map((item) => ({
      id: item.key,
      title: item.name,
      description: item.learn,
    })),
  );

  useEffect(() => {
    const frame = window.requestAnimationFrame(() => {
      try {
        setCompleted(new Set(JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "[]") as string[]));
      } catch {
        setCompleted(new Set());
      }
    });
    return () => window.cancelAnimationFrame(frame);
  }, []);

  const groups = useMemo(() => {
    const normalized = query.trim().toLowerCase();
    if (!normalized) return EXAMPLE_GUIDE_GROUPS;
    return EXAMPLE_GUIDE_GROUPS.map((section) => ({
      ...section,
      items: searchResults.filter(
        section.items,
        (item) => item.key,
        (item) =>
          [item.name, item.group, item.learn, item.example, item.try]
            .join(" ")
            .toLowerCase()
            .includes(normalized),
      ),
    })).filter((section) => section.items.length > 0);
  }, [query, searchResults]);

  const total = EXAMPLE_GUIDE_GROUPS.reduce((sum, section) => sum + section.items.length, 0);
  const percent = Math.round((completed.size / total) * 100);

  function toggle(key: string) {
    setCompleted((current) => {
      const next = new Set(current);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      localStorage.setItem(STORAGE_KEY, JSON.stringify([...next]));
      return next;
    });
  }

  return (
    <main className="w-full space-y-8 py-8">
      <header className="border border-card-border bg-card p-6 md:p-8">
        <p className="mb-3 font-[family-name:var(--font-heading)] text-[10px] uppercase tracking-[0.25em] text-steel">
          Start here · fictional training project
        </p>
        <div className="grid gap-6 lg:grid-cols-[1fr_260px] lg:items-end">
          <div>
            <h1 className="font-[family-name:var(--font-heading)] text-2xl font-semibold uppercase tracking-[0.04em] text-white md:text-3xl">
              Learn Projects by running one
            </h1>
            <p className="mt-4 max-w-3xl text-sm leading-7 text-chrome">
              Northstar is a safe, fully fictional commercial production. Each stop explains what the tool is for, shows the example already loaded there, and gives you one small action to try. Every training record is clearly labeled as an example.
            </p>
          </div>
          <div>
            <div className="flex items-center justify-between text-[10px] uppercase tracking-widest text-muted">
              <span>Your walkthrough</span>
              <span>{completed.size} / {total}</span>
            </div>
            <div className="mt-2 h-2 overflow-hidden bg-white/10" aria-label={`${percent}% complete`}>
              <div className="h-full bg-steel transition-[width]" style={{ width: `${percent}%` }} />
            </div>
            <p className="mt-2 text-right text-xs text-chrome">{percent}% explored</p>
          </div>
        </div>
      </header>

      <section className="grid gap-4 border border-card-border bg-black/40 p-5 md:grid-cols-[1fr_auto] md:items-center">
        <div>
          <h2 className="font-[family-name:var(--font-heading)] text-sm uppercase tracking-wider text-white">A useful first pass</h2>
          <p className="mt-2 text-sm leading-6 text-chrome">Production Book → Overview → Scope → Pre-Production → Shoot Day → Post Workspace → Wrap. Then use the detailed toolsets when a real decision sends you there.</p>
        </div>
        <Link href={`/app/production/projects/${projectId}/book`} className="inline-flex justify-center bg-steel px-4 py-3 font-[family-name:var(--font-heading)] text-[10px] font-bold uppercase tracking-[0.2em] text-black transition-colors hover:bg-white">
          Begin at the book
        </Link>
      </section>

      <div className="sticky top-[106px] z-20 border border-card-border bg-black/95 p-3 backdrop-blur">
        <input
          type="search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Find a tool, example, or job to be done…"
          className="w-full bg-transparent px-2 py-2 text-sm text-white outline-none placeholder:text-muted"
          aria-label="Search the guided example"
        />
      </div>

      {groups.map(({ group, items }) => (
        <section key={group} className="space-y-4">
          <div className="border-b border-card-border pb-3">
            <div className="flex items-baseline justify-between gap-4">
              <h2 className="font-[family-name:var(--font-heading)] text-lg uppercase tracking-[0.08em] text-white">{group}</h2>
              <span className="text-[10px] uppercase tracking-widest text-muted">{items.length} tools</span>
            </div>
            <p className="mt-2 text-sm text-chrome">{EXAMPLE_GUIDE_GROUP_INTROS[group]}</p>
          </div>
          <div className="grid gap-3 md:grid-cols-2">
            {items.map((item) => {
              const done = completed.has(item.key);
              return (
                <article key={item.key} className={`border p-5 transition-colors ${done ? "border-emerald-500/40 bg-emerald-500/[0.04]" : "border-card-border bg-card"}`}>
                  <div className="flex items-start justify-between gap-4">
                    <div>
                      <p className="text-[9px] uppercase tracking-[0.2em] text-muted">{done ? "Explored" : "Next stop"}</p>
                      <h3 className="mt-1 font-[family-name:var(--font-heading)] text-sm uppercase tracking-wider text-white">{item.name}</h3>
                    </div>
                    <button type="button" onClick={() => toggle(item.key)} className={`h-6 w-6 shrink-0 border text-xs ${done ? "border-emerald-400 bg-emerald-400 text-black" : "border-card-border text-muted hover:border-steel hover:text-steel"}`} aria-label={`${done ? "Mark" : "Mark"} ${item.name} ${done ? "not explored" : "explored"}`}>
                      {done ? "✓" : ""}
                    </button>
                  </div>
                  <p className="mt-4 text-sm leading-6 text-chrome">{item.learn}</p>
                  <div className="mt-4 border-l-2 border-steel/50 pl-3">
                    <p className="text-[9px] uppercase tracking-widest text-steel">Loaded example</p>
                    <p className="mt-1 text-xs leading-5 text-chrome">{item.example}</p>
                  </div>
                  <div className="mt-4 bg-white/[0.03] p-3">
                    <p className="text-[9px] uppercase tracking-widest text-muted">Try this</p>
                    <p className="mt-1 text-xs leading-5 text-white">{item.try}</p>
                  </div>
                  <Link href={destinationHref(item, projectId)} onClick={() => { if (!done) toggle(item.key); }} className="mt-4 inline-flex items-center gap-2 font-[family-name:var(--font-heading)] text-[10px] uppercase tracking-[0.18em] text-steel hover:text-white">
                    Open {item.name} <span aria-hidden>→</span>
                  </Link>
                </article>
              );
            })}
          </div>
        </section>
      ))}

      {groups.length === 0 ? (
        <div className="border border-card-border p-10 text-center text-sm text-muted">No guide stops match “{query}”.</div>
      ) : null}
    </main>
  );
}
