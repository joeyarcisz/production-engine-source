"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AdminPaperHeader, AdminPaperPage } from "@/components/admin/AdminPaper";
import { EmptyState } from "@/components/app/EmptyState";
import { formatAdminDate } from "@/lib/dates";
import ExampleRecordTag from "@/components/admin/ExampleRecordTag";
import type { ShotListSummary } from "@/lib/production-types";
import { useJevSearch } from "@/lib/search/use-jev-search";

interface ShotListsPageClientProps {
  shotLists: (ShotListSummary & { project: { id: string; title: string } })[];
}

export default function ShotListsPageClient({ shotLists }: ShotListsPageClientProps) {
  const router = useRouter();
  const [search, setSearch] = useState("");

  const searchResults = useJevSearch(
    search,
    shotLists.map((shotList) => ({
      id: shotList.id,
      title: shotList.title,
      description: [shotList.project.title, shotList.sceneNumber].filter(Boolean).join(" "),
    })),
  );
  const q = search.toLowerCase();
  const filtered = searchResults.filter(
    shotLists,
    (shotList) => shotList.id,
    (shotList) =>
      shotList.title.toLowerCase().includes(q) ||
      shotList.project.title.toLowerCase().includes(q) ||
      Boolean(shotList.sceneNumber?.toLowerCase().includes(q)),
  );

  return (
    <AdminPaperPage>
      <AdminPaperHeader
        title="Shot Lists"
        meta={`${filtered.length} total`}
        summary={
          <>
            All projects view. To work within a single project, open it from{" "}
            <Link href="/app/production/projects" className="text-steel hover:underline">
              Projects
            </Link>
            .
          </>
        }
      />

      {/* Search */}
      <div>
        <input aria-label="Search by title or project..."
          type="text"
          placeholder="Search by title or project..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="w-full max-w-md bg-black/60 border border-card-border text-white text-sm px-4 py-3 focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60 focus:border-steel transition-colors placeholder:text-muted"
        />
      </div>

      {/* Table */}
      <div className="dashboard-card">
        <div className="dashboard-card-body p-0">
          {filtered.length === 0 ? (
            search ? (
              <div className="p-8 text-center text-muted text-sm">
                No shot lists match your search.
              </div>
            ) : (
              <div className="p-8">
                <EmptyState
                  title="No shot lists yet."
                  detail="A shot list is the order you intend to shoot in: scene, size, movement, lens, and a line of description per shot. It belongs to one project, built on that project under Shot Lists or imported from a CSV, and every list you make shows here. On the day you open one in field mode and tick shots off as you get them."
                  action={{
                    label: "Projects",
                    href: "/app/production/projects",
                  }}
                />
              </div>
            )
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-card-border text-left">
                    <th scope="col" className="px-4 py-3 text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)] font-normal">
                      Title
                    </th>
                    <th scope="col" className="px-4 py-3 text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)] font-normal">
                      Scene #
                    </th>
                    <th scope="col" className="px-4 py-3 text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)] font-normal">
                      Project
                    </th>
                    <th scope="col" className="px-4 py-3 text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)] font-normal text-center">
                      Shots
                    </th>
                    <th scope="col" className="px-4 py-3 text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)] font-normal">
                      Created
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {filtered.map((sl) => (
                    <tr
                      key={sl.id}
                      onClick={() => router.push(`/app/production/shotlists/${sl.id}`)}
                      className="border-b border-card-border/50 hover:bg-white/5 cursor-pointer transition-colors"
                    >
                      <td className="px-4 py-3 text-white font-medium">
                        {sl.title}
                        <ExampleRecordTag recordId={sl.id} />
                      </td>
                      <td className="px-4 py-3 text-muted">
                        {sl.sceneNumber || "-"}
                      </td>
                      <td className="px-4 py-3 text-steel">
                        {sl.project.title}
                      </td>
                      <td className="px-4 py-3 text-center text-muted">
                        {sl._count?.shots ?? 0}
                      </td>
                      <td className="px-4 py-3 text-muted text-xs">
                        {formatAdminDate(sl.createdAt)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </AdminPaperPage>
  );
}
