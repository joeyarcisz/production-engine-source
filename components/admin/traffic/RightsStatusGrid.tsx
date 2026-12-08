import { compileRightsGrid } from "@/lib/rights-status";
import type { RightsElementStatus } from "@/lib/rights-status";

interface Props {
  deliverableId: string;
}

const KIND_LABELS: Record<RightsElementStatus["kind"], string> = {
  talent: "Talent",
  music: "Music",
  stock_stills: "Stock / stills",
  creator: "Creator",
  ai_permissions: "AI permissions",
  legal_review: "Legal review",
};

function statusChip(status: RightsElementStatus["status"]) {
  const map: Record<RightsElementStatus["status"], { label: string; cls: string }> = {
    cleared: { label: "Cleared", cls: "bg-[#3b654d]/12 text-[#3b654d]" },
    pending: { label: "Pending", cls: "bg-[#8a6228]/12 text-[#8a6228]" },
    missing: { label: "Missing", cls: "bg-red-500/20 text-red-300" },
    not_applicable: { label: "Not applicable", cls: "bg-card-border text-muted" },
  };
  const { label, cls } = map[status];
  return (
    <span
      className={`text-[10px] uppercase tracking-widest px-2 py-0.5 rounded whitespace-nowrap ${cls}`}
    >
      {label}
    </span>
  );
}

/**
 * RightsStatusGrid renders the KB "Rights status grid" (line 1260) for a
 * deliverable: 6 element kinds x 4 columns (status, cleared scope, missing,
 * owner). Server-only because compileRightsGrid touches Prisma.
 */
async function RightsStatusGridBody({ deliverableId }: Props) {
  const grid = await compileRightsGrid(deliverableId);
  const clearedCount = grid.elements.filter((e) => e.status === "cleared").length;

  return (
    <div className="flex flex-col gap-2">
      <div className="overflow-x-auto border border-card-border rounded-md bg-card">
        <table className="w-full text-sm">
          <thead>
            <tr className="text-[10px] uppercase tracking-widest text-muted text-left">
              <th scope="col" className="p-3 font-normal">Element</th>
              <th scope="col" className="p-3 font-normal">Status</th>
              <th scope="col" className="p-3 font-normal">Cleared scope</th>
              <th scope="col" className="p-3 font-normal">Missing item</th>
              <th scope="col" className="p-3 font-normal">Owner</th>
            </tr>
          </thead>
          <tbody>
            {grid.elements.map((el) => (
              <tr key={el.kind} className="border-t border-card-border align-top">
                <td className="p-3 text-steel whitespace-nowrap">
                  {KIND_LABELS[el.kind]}
                </td>
                <td className="p-3">{statusChip(el.status)}</td>
                <td className="p-3 text-xs text-chrome">
                  {el.clearedScope ?? <span className="text-muted">None</span>}
                </td>
                <td className="p-3 text-xs text-chrome">
                  {el.missingItem ?? <span className="text-muted">None</span>}
                </td>
                <td className="p-3 text-xs text-chrome">
                  {el.owner ?? <span className="text-muted">None</span>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="text-[10px] uppercase tracking-widest text-chrome">
        {grid.blockingCount} blocking, {clearedCount} cleared
      </p>
    </div>
  );
}

export default async function RightsStatusGrid(props: Props) {
  const { runPageInTenantScope } = await import("@/lib/page-tenant");
  return runPageInTenantScope(() => RightsStatusGridBody(props));
}
