"use client";

import Link from "next/link";

interface BreadcrumbItem {
  label: string;
  href?: string;
}

export default function Breadcrumbs({ items }: { items: BreadcrumbItem[] }) {
  return (
    <nav className="flex items-center gap-1.5 text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)] mb-4">
      {/*
        Audit cluster C navigation P0-2: this leading crumb used to point at
        /app/production, which renders the Production hub (callsheets,
        shotlists, schedule, cast, deliverables, tasks, calendar), not the
        projects index. Every project sub-page passes a chain that starts
        with "Projects", so clicking the leading crumb dumped the user into a
        sibling area entirely. Repoint at /app/production/projects.
      */}
      <Link href="/app/production/projects" className="hover:text-white transition-colors">
        Projects
      </Link>
      {items.map((item, i) => (
        <span key={i} className="flex items-center gap-1.5">
          <span>/</span>
          {item.href ? (
            <Link href={item.href} className="hover:text-white transition-colors">
              {item.label}
            </Link>
          ) : (
            <span className="text-steel">{item.label}</span>
          )}
        </span>
      ))}
    </nav>
  );
}
