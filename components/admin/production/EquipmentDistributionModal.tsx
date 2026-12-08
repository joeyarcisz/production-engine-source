"use client";

import { useState } from "react";
import { EmptyState } from "@/components/app/EmptyState";

export interface EquipmentDistributionModalProps {
  isOpen: boolean;
  onClose: () => void;
  projectId: string;
  projectCrew: {
    id: string;
    crewMemberId: string | null;
    name: string;
    role: string;
    crewMember?: { email: string | null } | null;
  }[];
}

type SendStatus = "idle" | "sending" | "sent" | "error";

export default function EquipmentDistributionModal({
  isOpen,
  onClose,
  projectId,
  projectCrew,
}: EquipmentDistributionModalProps) {
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [status, setStatus] = useState<SendStatus>("idle");
  const [resultMessage, setResultMessage] = useState("");

  if (!isOpen) return null;

  const crewWithEmail = projectCrew.filter((m) => !!m.crewMember?.email);
  const crewWithoutEmail = projectCrew.filter((m) => !m.crewMember?.email);

  const allEmailableIds = crewWithEmail.map((m) => m.id);
  const allSelected = allEmailableIds.length > 0 && allEmailableIds.every((id) => selected.has(id));

  const toggleAll = () => {
    if (allSelected) {
      setSelected(new Set());
    } else {
      setSelected(new Set(allEmailableIds));
    }
  };

  const toggleOne = (id: string) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  };

  const handleSend = async () => {
    if (selected.size === 0) return;
    setStatus("sending");
    setResultMessage("");

    try {
      const res = await fetch(`/api/production/projects/${projectId}/equipment/send`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ crewMemberIds: Array.from(selected) }),
      });

      const data = await res.json();

      if (!res.ok) {
        setStatus("error");
        setResultMessage(data.error || "Failed to send emails.");
        return;
      }

      setStatus("sent");
      setResultMessage(
        `Sent to ${data.sent} crew member${data.sent !== 1 ? "s" : ""}${data.skipped > 0 ? ` (${data.skipped} skipped, no email)` : ""}.`
      );
    } catch {
      setStatus("error");
      setResultMessage("An unexpected error occurred.");
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center">
      {/* Backdrop */}
      <div
        className="absolute inset-0 bg-black/70 backdrop-blur-sm"
        onClick={status === "sending" ? undefined : onClose}
      />

      {/* Modal */}
      <div className="relative z-10 bg-card border border-card-border w-full max-w-md mx-4 max-h-[80vh] flex flex-col">
        {/* Header */}
        <div className="dashboard-card-header flex-shrink-0">
          <h2 className="text-xs uppercase tracking-widest text-white font-[family-name:var(--font-heading)]">
            Send Equipment Manifest
          </h2>
          {status !== "sending" && (
            <button
              onClick={onClose}
              className="ml-auto text-muted hover:text-white transition-colors text-xs uppercase tracking-widest font-[family-name:var(--font-heading)]"
            >
              Close
            </button>
          )}
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-4 space-y-4">
          {status === "sent" ? (
            <div className="text-center py-6 space-y-3">
              <div className="text-steel text-2xl">&#10003;</div>
              <p className="text-white text-sm">{resultMessage}</p>
              <button
                onClick={onClose}
                className="mt-4 bg-steel text-black px-6 py-2.5 text-xs uppercase tracking-widest font-semibold hover:bg-steel/80 transition-colors font-[family-name:var(--font-heading)]"
              >
                Done
              </button>
            </div>
          ) : (
            <>
              {/* Select All toggle */}
              {crewWithEmail.length > 0 && (
                <div className="flex items-center justify-between border-b border-card-border pb-3">
                  <span className="text-[10px] uppercase tracking-widest text-muted font-[family-name:var(--font-heading)]">
                    {selected.size} of {crewWithEmail.length} selected
                  </span>
                  <button
                    onClick={toggleAll}
                    disabled={status === "sending"}
                    className="text-[10px] uppercase tracking-widest text-steel hover:text-white transition-colors font-[family-name:var(--font-heading)] disabled:opacity-50"
                  >
                    {allSelected ? "Deselect All" : "Select All"}
                  </button>
                </div>
              )}

              {/* Crew list */}
              <div className="space-y-1">
                {projectCrew.length === 0 && (
                  <div className="py-4">
                    <EmptyState
                      title="No crew assigned to this project."
                      detail="This list is the project's crew, and it is who the equipment list can be sent to. Book crew on the project's Crew tab first. Anyone booked there with an email address appears here as a checkbox."
                    />
                  </div>
                )}

                {crewWithEmail.map((member) => (
                  <label
                    key={member.id}
                    className="flex items-center gap-3 px-3 py-2.5 hover:bg-white/[0.03] cursor-pointer transition-colors"
                  >
                    <input
                      type="checkbox"
                      checked={selected.has(member.id)}
                      onChange={() => toggleOne(member.id)}
                      disabled={status === "sending"}
                      className="accent-steel w-4 h-4 flex-shrink-0"
                    />
                    <div className="flex-1 min-w-0">
                      <p className="text-white text-sm truncate">{member.name}</p>
                      <p className="text-muted text-xs truncate">{member.role}</p>
                    </div>
                    <span className="text-chrome text-xs truncate max-w-[140px]">
                      {member.crewMember?.email}
                    </span>
                  </label>
                ))}

                {crewWithoutEmail.map((member) => (
                  <div
                    key={member.id}
                    className="flex items-center gap-3 px-3 py-2.5 opacity-40 cursor-not-allowed"
                  >
                    <input
                      type="checkbox"
                      disabled
                      className="w-4 h-4 flex-shrink-0"
                    />
                    <div className="flex-1 min-w-0">
                      <p className="text-white text-sm truncate">{member.name}</p>
                      <p className="text-muted text-xs truncate">{member.role}</p>
                    </div>
                    <span className="text-muted text-xs italic">No email</span>
                  </div>
                ))}
              </div>

              {/* Error */}
              {status === "error" && (
                <p className="text-red-400 text-xs px-1">{resultMessage}</p>
              )}
            </>
          )}
        </div>

        {/* Footer actions */}
        {status !== "sent" && (
          <div className="flex-shrink-0 border-t border-card-border px-4 py-3 flex items-center justify-between gap-3">
            <button
              onClick={onClose}
              disabled={status === "sending"}
              className="text-[10px] uppercase tracking-widest text-muted hover:text-white transition-colors font-[family-name:var(--font-heading)] disabled:opacity-50"
            >
              Cancel
            </button>
            <button
              onClick={handleSend}
              disabled={selected.size === 0 || status === "sending"}
              className="bg-steel text-black px-6 py-2.5 text-xs uppercase tracking-widest font-semibold hover:bg-steel/80 transition-colors disabled:opacity-50 font-[family-name:var(--font-heading)]"
            >
              {status === "sending" ? "Sending..." : `Send to ${selected.size} Crew`}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
