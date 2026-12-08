import { EmptyState } from "@/components/app/EmptyState";
import type {
  DeliverableMatrixRow,
  DeliverablePlatform,
} from "@/lib/scope-engine-types";

/**
 * The single label map for DeliverablePlatform. Without it this table showed
 * the scope engine's raw values straight through: paid_social, out_of_home,
 * owned_social and the rest, none of which reads as English to a producer.
 */
export const DELIVERABLE_PLATFORM_LABELS: Record<DeliverablePlatform, string> = {
  broadcast: "Broadcast",
  ctv: "Streaming TV",
  youtube: "YouTube",
  meta: "Meta",
  tiktok: "TikTok",
  paid_social: "Social ad",
  owned_social: "Social post",
  paid_display: "Display ads",
  paid_search: "Search ads",
  out_of_home: "Billboards / out of home",
  in_store: "In-store",
  internal: "Internal",
  other: "Other",
};

export default function DeliverableMatrixTable({ rows }: { rows: DeliverableMatrixRow[] }) {
  if (rows.length === 0) {
    return (
      <EmptyState
        title="No deliverables defined yet."
        detail="Each row is one cut the client receives: platform, aspect, runtime, language, versions. The engine fills them from the brief, so an empty matrix means the brief never named a platform or a runtime. Add that to the intake and revise the scope from the Scope correction panel."
      />
    );
  }
  return (
    <table className="w-full text-xs">
      <thead>
        <tr className="text-left text-chrome border-b border-card-border">
          <th scope="col" className="py-2">Platform</th>
          <th scope="col">Aspect</th>
          <th scope="col">Runtime</th>
          <th scope="col">Language</th>
          <th scope="col">Versions</th>
          <th scope="col">Legal supers</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((r, i) => (
          <tr key={i} className="border-b border-card-border">
            <td className="py-2 text-steel">
              {DELIVERABLE_PLATFORM_LABELS[r.platform] ?? r.platform}
            </td>
            <td>{r.aspect}</td>
            <td>{r.runtime}</td>
            <td>{r.language}</td>
            <td>{r.versions}</td>
            <td className="text-muted">{r.legalCopy ?? ""}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
