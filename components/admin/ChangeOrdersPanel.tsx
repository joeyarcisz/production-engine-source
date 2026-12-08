"use client";

import type { ChangeOrderStatus } from "@prisma/client";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import ChangeOrderStatusChip from "@/components/admin/ChangeOrderStatusChip";
import { formatCents } from "@/components/admin/finance/FinancialOS";
import { LoadFailureNotice } from "@/components/app/LoadFailureNotice";
import { loadFailureMessage } from "@/lib/failure-honesty";
import { ApiMessageError, readApiError } from "@/lib/safe-error";

type ChangeOrderRow = {
  id: string;
  number: string;
  title: string;
  status: ChangeOrderStatus;
  clientPriceDeltaCents: number | null;
  createdAt: string;
};

export default function ChangeOrdersPanel({
  projectId,
}: {
  projectId: string;
}) {
  const [orders, setOrders] = useState<ChangeOrderRow[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Resetting to [] on failure made the header read "None yet" for a project
  // that may be carrying signed change orders worth real money.
  const load = useCallback(async () => {
    setLoadError(null);
    try {
      const response = await fetch(
        `/api/change-orders?projectId=${encodeURIComponent(projectId)}`,
      );
      if (!response.ok) {
        throw new ApiMessageError(
          await readApiError(response, "Change orders could not be loaded."),
        );
      }
      setOrders((await response.json()) as ChangeOrderRow[]);
    } catch (error) {
      setLoadError(loadFailureMessage(error, "change orders"));
    } finally {
      setLoaded(true);
    }
  }, [projectId]);

  useEffect(() => {
    // The loader owns its own loaded and error state, so a retry can re-run it.
    // eslint-disable-next-line react-hooks/set-state-in-effect -- see above
    void load();
  }, [load]);

  return (
    <section className="overflow-hidden rounded-md border border-card-border bg-card">
      <header className="flex items-center justify-between gap-3 border-b border-card-border/40 px-5 py-4">
        <div>
          <h3 className="font-[family-name:var(--font-heading)] text-sm uppercase tracking-widest text-steel">
            Change Orders
          </h3>
          <p className="mt-1 text-[10px] uppercase tracking-widest text-muted">
            {!loaded
              ? "Loading"
              : loadError
                ? "Not loaded"
                : orders.length === 0
                  ? "None yet"
                  : orders.length}
          </p>
        </div>
        <Link
          href={`/app/production/projects/${projectId}/change-orders/new`}
          className="rounded bg-steel px-3 py-1.5 font-[family-name:var(--font-heading)] text-[10px] uppercase tracking-widest text-black transition-colors hover:bg-white"
        >
          New change order
        </Link>
      </header>
      {loadError && (
        <LoadFailureNotice
          what="change orders"
          detail={loadError}
          onRetry={() => void load()}
          className="m-5"
        />
      )}
      {!loadError && orders.length > 0 && (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-card-border/40 bg-black/20 text-left text-chrome">
                <th className="px-5 py-2 text-[10px] uppercase tracking-widest">
                  Number
                </th>
                <th className="py-2 text-[10px] uppercase tracking-widest">
                  Title
                </th>
                <th className="py-2 text-[10px] uppercase tracking-widest">
                  Status
                </th>
                <th className="py-2 text-right text-[10px] uppercase tracking-widest">
                  Delta
                </th>
                <th className="py-2 pr-5 text-[10px] uppercase tracking-widest">
                  Created
                </th>
              </tr>
            </thead>
            <tbody>
              {orders.map((order) => (
                <tr
                  key={order.id}
                  className="border-b border-card-border/40 hover:bg-white/5"
                >
                  <td className="px-5 py-2">
                    <Link
                      href={`/app/production/projects/${projectId}/change-orders/${order.id}`}
                      className="text-steel hover:underline"
                    >
                      {order.number}
                    </Link>
                  </td>
                  <td className="py-2 text-white">{order.title}</td>
                  <td className="py-2">
                    <ChangeOrderStatusChip status={order.status} />
                  </td>
                  <td className="py-2 text-right tabular-nums text-chrome">
                    {order.clientPriceDeltaCents == null
                      ? ""
                      : `${order.clientPriceDeltaCents >= 0 ? "+" : "-"}${formatCents(Math.abs(order.clientPriceDeltaCents))}`}
                  </td>
                  <td className="py-2 pr-5 text-xs text-muted">
                    {order.createdAt.slice(0, 10)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
