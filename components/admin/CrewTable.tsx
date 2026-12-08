"use client";

/**
 * One page of the crew directory.
 *
 * The table used to own a search box and a client-side sort. Both were wrong
 * once the list was paginated, and the search box was wrong before that: it
 * sat directly under the page's own search box and searched a different set of
 * columns, so the same words gave two different answers on one screen. Search,
 * filter, and sort now all live in the URL and run on the server; this
 * component renders what it was handed and reports the sort state.
 */
import type { CRMCrewMember } from "@/lib/crm-types";
import ExampleRecordTag from "@/components/admin/ExampleRecordTag";

export type CrewSortKey = "name" | "dayRate" | "lastBooked" | "rating";

function timeAgo(value: string | null) {
  if (!value) return "Never";
  const days = Math.floor(
    (Date.now() - new Date(value).getTime()) / 86_400_000,
  );
  if (days < 1) return "today";
  if (days === 1) return "yesterday";
  if (days < 30) return `${days}d ago`;
  return `${Math.floor(days / 30)}mo ago`;
}

function formatRate(value: number | null) {
  if (value == null) return "-";
  return `$${value.toLocaleString("en-US", {
    minimumFractionDigits: Number.isInteger(value) ? 0 : 2,
    maximumFractionDigits: 2,
  })}`;
}

export default function CrewTable({
  crew,
  sort,
  dir,
  onSort,
  onSelectCrew,
  busy = false,
}: {
  crew: CRMCrewMember[];
  sort: CrewSortKey;
  dir: "asc" | "desc";
  onSort: (key: CrewSortKey) => void;
  onSelectCrew: (crew: CRMCrewMember) => void;
  busy?: boolean;
}) {
  const heading = (label: string, key?: CrewSortKey) => (
    <th
      scope="col"
      aria-sort={
        key && sort === key ? (dir === "asc" ? "ascending" : "descending") : undefined
      }
      className="text-left px-4 py-3 text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)]"
    >
      {key ? (
        <button
          type="button"
          onClick={() => onSort(key)}
          /* Opacity, not `text-white`: on paper that token is #2f2922 and
             this button sits on the #221d18 masthead, so the label vanished
             under the pointer. Same reason the arrow carries no colour. */
          className="uppercase tracking-widest transition-opacity hover:opacity-75"
        >
          {label}
          <span>
            {" "}
            {sort === key ? (dir === "asc" ? "↑" : "↓") : "↕"}
          </span>
        </button>
      ) : (
        label
      )}
    </th>
  );

  return (
    <div className={`space-y-4 ${busy ? "opacity-60 transition-opacity" : ""}`}>
      <div className="border border-card-border overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-card-border">
              {heading("Name", "name")}
              {heading("Role")}
              {heading("Day Rate", "dayRate")}
              {heading("Location")}
              {heading("Last Booked", "lastBooked")}
              {heading("Rating", "rating")}
              {heading("Tags")}
            </tr>
          </thead>
          <tbody>
            {crew.length === 0 ? (
              <tr>
                <td
                  colSpan={7}
                  className="px-4 py-8 text-center text-muted text-xs"
                >
                  No crew members found
                </td>
              </tr>
            ) : null}
            {crew.map((c) => (
              <tr
                key={c.id}
                onClick={() => onSelectCrew(c)}
                className="border-b border-card-border hover:bg-graphite/50 cursor-pointer transition-colors"
              >
                <td className="px-4 py-3">
                  <span className="text-steel">{c.name}</span>
                  <ExampleRecordTag recordId={c.id} />
                  {c.email ? (
                    <div className="text-muted text-xs mt-0.5">{c.email}</div>
                  ) : null}
                </td>
                <td className="px-4 py-3 text-chrome">{c.role}</td>
                <td className="px-4 py-3 text-chrome">{formatRate(c.dayRate)}</td>
                <td className="px-4 py-3 text-chrome">
                  {c.city && c.state
                    ? `${c.city}, ${c.state}`
                    : c.city || c.state || "-"}
                </td>
                <td className="px-4 py-3 text-muted text-xs">
                  {timeAgo(c.lastBooked)}
                </td>
                <td className="px-4 py-3 text-chrome">{c.rating ?? "-"}</td>
                <td className="px-4 py-3">{c.tags || "-"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
