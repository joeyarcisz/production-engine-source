"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import {
  AdminPaperHeader,
  AdminPaperPage,
} from "@/components/admin/AdminPaper";
import { formatAdminDate } from "@/lib/dates";
import { loadFailureMessage } from "@/lib/failure-honesty";
import { ApiMessageError, readApiError } from "@/lib/safe-error";
import { EmptyState } from "@/components/app/EmptyState";

type ClientRequest = {
  id: string;
  projectId: string;
  title: string;
  description: string | null;
  status: string;
  priority: string;
  createdByName: string;
  dueDate: string | null;
  createdAt: string;
  project: { name: string };
};

export default function ClientRequestsPage() {
  const router = useRouter();
  const [requests, setRequests] = useState<ClientRequest[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  async function fetchRequests(signal?: AbortSignal) {
    const response = await fetch("/api/admin/portal/requests", { signal });
    if (!response.ok) {
      throw new ApiMessageError(
        await readApiError(response, "Client requests could not be loaded."),
      );
    }
    return (await response.json()) as ClientRequest[];
  }

  useEffect(() => {
    const controller = new AbortController();
    fetchRequests(controller.signal)
      .then(setRequests)
      .catch((error: unknown) => {
        if (error instanceof DOMException && error.name === "AbortError")
          return;
        // err.message here was the browser's own text ("Failed to fetch") or
        // "Request failed (500)". loadFailureMessage passes an authored API
        // sentence through and swaps anything else for the plain one.
        setLoadError(loadFailureMessage(error, "client requests"));
        toast.error("Could not load client requests.");
      })
      .finally(() => setLoading(false));
    fetch("/api/admin/portal/notifications", {
      method: "PATCH",
      signal: controller.signal,
    }).catch(() => {
      // failure-honesty: silent because this only clears the unread badge for
      // a page the producer is already reading. Nobody asked for it, no
      // request on screen changes, and a miss just leaves the badge up until
      // the next visit clears it. It also fires on every unmount as an
      // AbortError, which is not a failure at all.
    });
    return () => controller.abort();
  }, []);

  async function markDone(request: ClientRequest) {
    try {
      const response = await fetch(
        `/api/admin/portal/${request.projectId}/tasks/${request.id}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ status: "done" }),
        },
      );
      if (!response.ok) throw new Error("Could not mark request done");
      setRequests(await fetchRequests());
    } catch {
      toast.error("Could not mark request done. Try again.");
    }
  }

  return (
    <AdminPaperPage>
      <AdminPaperHeader title="Client Requests" />
      {loading ? (
        <p className="text-sm text-muted">Loading...</p>
      ) : loadError ? (
        <div className="dashboard-card border border-red-500/30 bg-red-500/5">
          <div className="dashboard-card-body space-y-2">
            <p className="font-[family-name:var(--font-heading)] text-xs uppercase tracking-widest text-red-300">
              Could not load client requests
            </p>
            <p className="text-sm text-muted">{loadError}</p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="border border-card-border px-3 py-1.5 font-[family-name:var(--font-heading)] text-[10px] uppercase tracking-widest text-muted hover:border-steel hover:text-white"
            >
              Retry
            </button>
          </div>
        </div>
      ) : requests.length === 0 ? (
        <div className="dashboard-card">
          <div className="dashboard-card-body">
            <EmptyState
              title="No open client requests across any project."
              detail="A client request is raised by the client, not by you: they open their project portal and ask for a change, a file, or an answer. Every project's requests land on this one list as they come in, and marking one done here closes it. Nothing is entered on this page."
            />
          </div>
        </div>
      ) : (
        <div className="dashboard-card">
          <div className="dashboard-card-body p-0">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-card-border text-left">
                  {[
                    "Project",
                    "Request",
                    "From",
                    "Priority",
                    "Created",
                    "",
                  ].map((label) => (
                    <th
                      key={label || "action"}
                      className="px-4 py-3 font-[family-name:var(--font-heading)] text-[10px] font-normal uppercase tracking-widest text-muted"
                    >
                      {label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {requests.map((request) => (
                  <tr
                    key={request.id}
                    className="cursor-pointer border-b border-card-border/50 transition-colors hover:bg-white/5"
                    onClick={() =>
                      router.push(
                        `/app/production/projects/${request.projectId}?tab=portal`,
                      )
                    }
                  >
                    <td className="px-4 py-3 text-white">
                      {request.project.name}
                    </td>
                    <td className="px-4 py-3 text-white">{request.title}</td>
                    <td className="px-4 py-3 text-muted">
                      {request.createdByName}
                    </td>
                    <td className="px-4 py-3">
                      {request.priority === "urgent" ? (
                        <span className="rounded bg-red-900/40 px-1.5 py-0.5 text-[9px] uppercase tracking-widest text-red-400">
                          Urgent
                        </span>
                      ) : (
                        <span className="text-[9px] text-muted">Normal</span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-xs text-muted">
                      {formatAdminDate(request.createdAt)}
                    </td>
                    <td className="px-4 py-3">
                      <button
                        onClick={(event) => {
                          event.stopPropagation();
                          void markDone(request);
                        }}
                        className="rounded bg-steel px-2 py-1 text-[10px] uppercase tracking-widest text-black transition-colors hover:bg-white"
                      >
                        Mark Done
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </AdminPaperPage>
  );
}
