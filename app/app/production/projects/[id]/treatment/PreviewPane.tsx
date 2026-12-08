"use client";

/**
 * Live preview of the treatment deck inside the admin builder.
 *
 * Renders the shared TreatmentDeck component at a scaled-down size (~60%)
 * so producers can see exactly what the client sees. A "Jump to slot" select
 * scrolls the embedded deck to the target slide and, on click, also flips
 * the builder into the Edit tab focused on that slot.
 *
 * The deck is read-only here; mutation lives in SlideEditor. We intentionally
 * skip a full empty-state card per the NO-DASHBOARD-THEATER rules: empty
 * slots render their natural deck state (heading "Untitled") rather than a
 * placeholder card with no action.
 */

import { useMemo, useRef, useState } from "react";
import { TreatmentDeck } from "@/components/admin/production/treatment";
import type { TreatmentWithSlides } from "./TreatmentBuilderClient";

interface Props {
  treatment: TreatmentWithSlides;
  /** Workspace logo. The client's copy draws it, so the preview must too. */
  cornerLogoUrl?: string | null;
  onJumpToEdit: (slotKey: string) => void;
}

export default function PreviewPane({ treatment, onJumpToEdit, cornerLogoUrl }: Props) {
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const [jump, setJump] = useState<string>(treatment.slides[0]?.slotKey ?? "");

  const slots = useMemo(
    () =>
      treatment.slides
        .filter((s) => s.enabled)
        .sort((a, b) => a.sortOrder - b.sortOrder),
    [treatment.slides],
  );

  const handleJump = (slotKey: string) => {
    setJump(slotKey);
    const root = scrollRef.current;
    if (!root) return;
    const target = root.querySelector<HTMLElement>(
      `[data-slot-key="${slotKey}"]`,
    );
    if (target) target.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  return (
    <div className="grid gap-4 lg:grid-cols-[260px_1fr]">
      <aside className="space-y-3 rounded-lg border border-zinc-800 bg-zinc-900/40 p-4 text-sm">
        <div>
          <span className="block text-xs uppercase tracking-wide text-zinc-500">
            Client
          </span>
          <p className="text-zinc-100">
            {treatment.clientName ?? "Not set"}
          </p>
        </div>
        <div>
          <span className="block text-xs uppercase tracking-wide text-zinc-500">
            Director
          </span>
          <p className="text-zinc-100">
            {treatment.directorName ?? "Not set"}
          </p>
        </div>
        <div>
          <span className="block text-xs uppercase tracking-wide text-zinc-500">
            Tagline
          </span>
          <p className="text-zinc-300">{treatment.tagline ?? "Not set"}</p>
        </div>

        <div className="pt-2">
          <label
            htmlFor="treatment-jump"
            className="block text-xs uppercase tracking-wide text-zinc-500"
          >
            Jump to slot
          </label>
          <select
            id="treatment-jump"
            value={jump}
            onChange={(event) => handleJump(event.target.value)}
            className="mt-1 w-full rounded border border-zinc-800 bg-zinc-950 px-2 py-1 text-sm text-zinc-100"
          >
            {slots.map((s) => (
              <option key={s.slotKey} value={s.slotKey}>
                {s.slotKey.replace(/-/g, " ")}
              </option>
            ))}
          </select>
          <button
            type="button"
            onClick={() => onJumpToEdit(jump)}
            className="mt-2 w-full rounded bg-zinc-800 px-2 py-1.5 text-xs font-medium text-zinc-100 hover:bg-zinc-700"
          >
            Edit this slot
          </button>
        </div>
      </aside>

      <div
        ref={scrollRef}
        className="max-h-[80vh] overflow-y-auto rounded-lg border border-zinc-800 bg-zinc-950"
      >
        <div className="origin-top-left scale-[0.6] transform-gpu lg:scale-[0.6]" style={{ width: "166%" }}>
          <TreatmentDeck
            treatment={{
              title: treatment.title,
              clientName: treatment.clientName,
              partnershipCredit: treatment.partnershipCredit,
              directorName: treatment.directorName,
              directorRole: treatment.directorRole,
              tagline: treatment.tagline,
            }}
            slides={slots.map((s) => ({
              slotKey: s.slotKey,
              layoutType: s.layoutType,
              enabled: s.enabled,
              sortOrder: s.sortOrder,
              kicker: s.kicker,
              heading: s.heading,
              body: s.body,
              content: s.content as unknown as Parameters<typeof TreatmentDeck>[0]["slides"][number]["content"],
              backgroundImageUrl: s.backgroundImageUrl,
              backgroundCropPosition: s.backgroundCropPosition,
              overlayDirection: s.overlayDirection,
            }))}
            cornerLogoUrl={cornerLogoUrl}
          />
        </div>
      </div>
    </div>
  );
}
