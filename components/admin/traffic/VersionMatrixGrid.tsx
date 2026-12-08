import { prisma } from "@/lib/prisma";
import type { VersionStatus } from "@prisma/client";
import { LANE_LABELS, buildVersionMatrix } from "@/lib/version-matrix";
import { StatusChip } from "./TrafficUi";
import { VERSION_STATUS_LABELS } from "./VersionStatusChip";

/**
 * The version matrix: rows are unique (runtimeSeconds, aspectRatio, language)
 * tuples, columns are the delivery lanes actually present on this deliverable's
 * versions.
 *
 * A cell lists EVERY version in that tuple/lane, tagged by versionTag. Nothing
 * makes that tuple unique, and a promoted brief seeds several versions per row
 * that differ only in the tag, so a cell that showed one of them hid the rest
 * while the summary strip below kept counting all of them. Grouping lives in
 * lib/version-matrix.ts so it can be tested without a database.
 */
async function VersionMatrixGridBody({
  deliverableId,
}: {
  deliverableId: string;
}) {
  const versions = await prisma.versionVariant.findMany({
    where: {
      deliverableId,
      // Visibility is `deletedAt`. A deleted project's versions would otherwise
      // keep rendering here while every list that reaches this page hides them.
      project: { deletedAt: null },
    },
    include: { qcPasses: { select: { round: true, result: true } } },
    orderBy: [
      { runtimeSeconds: "asc" },
      { aspectRatio: "asc" },
      { language: "asc" },
    ],
  });
  if (!versions.length)
    return (
      <div className="rounded-md border border-card-border bg-card p-4 text-xs text-muted">
        No versions yet. Add one to start the versions grid.
      </div>
    );

  const { lanes, rows } = buildVersionMatrix(versions);

  const statusCounts: Record<VersionStatus, number> = {
    wip: 0,
    review: 0,
    finishsafe: 0,
    releasesafe: 0,
    delivered: 0,
  };
  for (const v of versions) statusCounts[v.status] += 1;

  return (
    <div className="flex flex-col gap-3">
      <div className="overflow-x-auto rounded-md border border-card-border bg-card">
        <table className="w-full text-sm">
          <thead>
            <tr className="text-left text-[10px] uppercase tracking-widest text-muted">
              <th className="p-3 font-normal">Runtime / Ratio / Lang</th>
              {lanes.map((lane) => (
                <th key={lane} className="p-3 font-normal">
                  {LANE_LABELS[lane]}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.key} className="border-t border-card-border">
                <td className="whitespace-nowrap p-3 text-steel">
                  {row.runtime}s{" "}
                  <span className="text-chrome">{row.ratio}</span>{" "}
                  <span className="text-muted">{row.language}</span>
                </td>
                {lanes.map((lane) => {
                  const cell = row.cells[lane] ?? [];
                  return (
                    <td key={lane} className="p-3 align-top">
                      {cell.length ? (
                        <div className="flex flex-col gap-2">
                          {cell.map((v) => (
                            <div key={v.id} className="flex flex-col gap-1">
                              <div className="flex items-center gap-2">
                                <StatusChip value={VERSION_STATUS_LABELS[v.status]} />
                                <span className="text-[10px] uppercase tracking-widest text-chrome">
                                  {v.versionTag}
                                </span>
                              </div>
                              <span className="text-[10px] text-muted">
                                QC{" "}
                                {v.qcPasses.some(
                                  (p) =>
                                    p.round === "finish" &&
                                    ["passed", "waived"].includes(p.result),
                                )
                                  ? "finish passed"
                                  : "pending"}
                              </span>
                            </div>
                          ))}
                        </div>
                      ) : (
                        <span className="text-xs text-muted">None</span>
                      )}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="flex flex-wrap gap-3 text-[10px] uppercase tracking-widest text-chrome">
        <span>Total {versions.length}</span>
        {(Object.keys(statusCounts) as VersionStatus[]).map((status) => (
          <span key={status}>
            {VERSION_STATUS_LABELS[status]} {statusCounts[status]}
          </span>
        ))}
      </div>
    </div>
  );
}

export default async function VersionMatrixGrid(
  ...args: Parameters<typeof VersionMatrixGridBody>
) {
  const { runPageInTenantScope } = await import("@/lib/page-tenant");
  return runPageInTenantScope(() => VersionMatrixGridBody(...args));
}
