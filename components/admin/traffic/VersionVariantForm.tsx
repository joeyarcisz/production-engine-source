"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import type { DeliveryLane, RightsState, VersionStatus } from "@prisma/client";
import { composeVersionFileName } from "@/lib/traffic-naming";
import OwnerSelect from "@/components/admin/OwnerSelect";
import { LANE_LABELS } from "@/lib/version-matrix";
import { RIGHTS_STATE_LABELS } from "@/components/admin/traffic/RightsStateChip";

interface InitialValues {
  id?: string;
  label?: string;
  runtimeSeconds?: number;
  aspectRatio?: string;
  language?: string;
  legalState?: string;
  deliveryLane?: DeliveryLane;
  rightsState?: RightsState;
  ownerUserId?: string | null;
  dueDate?: string | null;
  versionTag?: string;
  notes?: string | null;
  status?: VersionStatus;
}

interface Props {
  projectId: string;
  deliverableId: string;
  projectSlug: string;
  initial?: InitialValues;
}

export default function VersionVariantForm({
  projectId,
  deliverableId,
  projectSlug,
  initial,
}: Props) {
  const router = useRouter();
  const isEdit = Boolean(initial?.id);

  const [label, setLabel] = useState(initial?.label ?? "");
  const [runtimeSeconds, setRuntimeSeconds] = useState(
    initial?.runtimeSeconds ? String(initial.runtimeSeconds) : "30",
  );
  const [aspectRatio, setAspectRatio] = useState(initial?.aspectRatio ?? "16x9");
  const [language, setLanguage] = useState(initial?.language ?? "en");
  const [legalState, setLegalState] = useState(initial?.legalState ?? "standard");
  const [deliveryLane, setDeliveryLane] = useState<DeliveryLane>(
    initial?.deliveryLane ?? "web",
  );
  const [rightsState, setRightsState] = useState<RightsState>(
    initial?.rightsState ?? "internal",
  );
  const [ownerUserId, setOwnerUserId] = useState(initial?.ownerUserId ?? "");
  const [dueDate, setDueDate] = useState(initial?.dueDate ?? "");
  const [versionTag, setVersionTag] = useState(initial?.versionTag ?? "v01");
  const [notes, setNotes] = useState(initial?.notes ?? "");
  // parentVersionId: hidden for v1, a future hierarchical picker will surface this.
  const [formStatus, setFormStatus] = useState<"idle" | "sending" | "error">("idle");
  const [error, setError] = useState<string | null>(null);

  const parsedRuntime = Number.parseInt(runtimeSeconds, 10);
  const fileNamePreview = composeVersionFileName({
    projectSlug,
    isMaster: true,
    runtimeSeconds: Number.isFinite(parsedRuntime) ? parsedRuntime : 0,
    aspectRatio,
    language,
    legalState,
    versionTag,
    status: initial?.status ?? "wip",
  });

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!label.trim()) return;
    const runtime = Number.parseInt(runtimeSeconds, 10);
    if (!Number.isFinite(runtime) || runtime <= 0) {
      setError("Runtime must be a positive whole number in seconds.");
      setFormStatus("error");
      return;
    }
    setFormStatus("sending");
    setError(null);

    const body = {
      projectId,
      deliverableId,
      label: label.trim(),
      runtimeSeconds: runtime,
      aspectRatio: aspectRatio.trim(),
      language: language.trim(),
      legalState: legalState.trim(),
      deliveryLane,
      rightsState,
      // Clearing the owner has to reach the server as an explicit null on
      // an edit, or it reads as "leave it alone" and the owner cannot be
      // removed. The create schema takes no null, so send undefined there.
      ownerUserId: ownerUserId || (isEdit ? null : undefined),
      dueDate: dueDate ? new Date(dueDate).toISOString() : undefined,
      versionTag: versionTag.trim(),
      notes: notes.trim() || undefined,
    };

    const url = isEdit
      ? `/api/traffic/versions/${initial?.id}`
      : "/api/traffic/versions";
    const method = isEdit ? "PATCH" : "POST";

    const res = await fetch(url, {
      method,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });

    if (!res.ok) {
      const data: { error?: string } = await res.json().catch(() => ({}));
      setError(data.error ?? "Could not save version");
      setFormStatus("error");
      return;
    }

    if (!isEdit) {
      setLabel("");
      setRuntimeSeconds("30");
      setAspectRatio("16x9");
      setLanguage("en");
      setLegalState("standard");
      setDeliveryLane("web");
      setRightsState("internal");
      setOwnerUserId("");
      setDueDate("");
      setVersionTag("v01");
      setNotes("");
    }
    setFormStatus("idle");
    router.refresh();
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-3 max-w-2xl">
      <label className="block">
        <span className="text-[10px] uppercase tracking-widest text-muted">Label</span>
        <input aria-label="Master A 30s 16x9 EN standard"
          type="text"
          value={label}
          onChange={(e) => setLabel(e.target.value)}
          required
          className="mt-1 w-full bg-transparent border border-card-border rounded px-3 py-2 text-steel"
          placeholder="Master A 30s 16x9 EN standard"
        />
      </label>

      <div className="flex gap-3 flex-wrap">
        <label className="block flex-1 min-w-[8rem]">
          <span className="text-[10px] uppercase tracking-widest text-muted">Runtime (seconds)</span>
          <input
            type="number"
            min={1}
            step={1}
            value={runtimeSeconds}
            onChange={(e) => setRuntimeSeconds(e.target.value)}
            required
            className="mt-1 w-full bg-transparent border border-card-border rounded px-3 py-2 text-steel"
          />
        </label>
        <label className="block flex-1 min-w-[8rem]">
          <span className="text-[10px] uppercase tracking-widest text-muted">Aspect ratio</span>
          <input aria-label="16x9, 9x16, 1x1, 4x5"
            type="text"
            value={aspectRatio}
            onChange={(e) => setAspectRatio(e.target.value)}
            required
            className="mt-1 w-full bg-transparent border border-card-border rounded px-3 py-2 text-steel"
            placeholder="16x9, 9x16, 1x1, 4x5"
          />
        </label>
        <label className="block flex-1 min-w-[8rem]">
          <span className="text-[10px] uppercase tracking-widest text-muted">Language</span>
          <input aria-label="en, es, fr"
            type="text"
            value={language}
            onChange={(e) => setLanguage(e.target.value)}
            required
            className="mt-1 w-full bg-transparent border border-card-border rounded px-3 py-2 text-steel"
            placeholder="en, es, fr"
          />
        </label>
      </div>

      <div className="flex gap-3 flex-wrap">
        <label className="block flex-1 min-w-[10rem]">
          <span className="text-[10px] uppercase tracking-widest text-muted">Disclaimer version</span>
          <input aria-label="e.g. Standard"
            type="text"
            value={legalState}
            onChange={(e) => setLegalState(e.target.value)}
            required
            className="mt-1 w-full bg-transparent border border-card-border rounded px-3 py-2 text-steel"
            placeholder="e.g. Standard"
          />
        </label>
        <label className="block flex-1 min-w-[10rem]">
          <span className="text-[10px] uppercase tracking-widest text-muted">Version tag</span>
          <input aria-label="v01"
            type="text"
            value={versionTag}
            onChange={(e) => setVersionTag(e.target.value)}
            required
            className="mt-1 w-full bg-transparent border border-card-border rounded px-3 py-2 text-steel"
            placeholder="v01"
          />
        </label>
      </div>

      <div className="flex gap-3 flex-wrap">
        <label className="block flex-1 min-w-[10rem]">
          <span className="text-[10px] uppercase tracking-widest text-muted">Platform</span>
          <select
            value={deliveryLane}
            onChange={(e) => setDeliveryLane(e.target.value as DeliveryLane)}
            className="mt-1 w-full bg-transparent border border-card-border rounded px-3 py-2 text-steel"
          >
            {(Object.keys(LANE_LABELS) as DeliveryLane[]).map((k) => (
              <option key={k} value={k}>
                {LANE_LABELS[k]}
              </option>
            ))}
          </select>
        </label>
        <label className="block flex-1 min-w-[10rem]">
          <span className="text-[10px] uppercase tracking-widest text-muted">Rights state</span>
          <select
            value={rightsState}
            onChange={(e) => setRightsState(e.target.value as RightsState)}
            className="mt-1 w-full bg-transparent border border-card-border rounded px-3 py-2 text-steel"
          >
            {(Object.keys(RIGHTS_STATE_LABELS) as RightsState[]).map((k) => (
              <option key={k} value={k}>
                {RIGHTS_STATE_LABELS[k]}
              </option>
            ))}
          </select>
        </label>
      </div>

      <div className="flex gap-3 flex-wrap">
        {/* Who on the workspace owns this cut. It asked for an "Owner user
            ID" as free text, which a producer cannot know. */}
        <OwnerSelect
          value={ownerUserId}
          onChange={setOwnerUserId}
          className="block flex-1 min-w-[12rem]"
        />
        <label className="block flex-1 min-w-[12rem]">
          <span className="text-[10px] uppercase tracking-widest text-muted">Due date (optional)</span>
          <input
            type="date"
            value={dueDate}
            onChange={(e) => setDueDate(e.target.value)}
            className="mt-1 w-full bg-transparent border border-card-border rounded px-3 py-2 text-steel"
          />
        </label>
      </div>

      <label className="block">
        <span className="text-[10px] uppercase tracking-widest text-muted">Notes</span>
        <textarea
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          rows={2}
          className="mt-1 w-full bg-transparent border border-card-border rounded px-3 py-2 text-steel text-sm"
        />
      </label>

      <div className="border border-card-border rounded p-3 bg-card">
        <p className="text-[10px] uppercase tracking-widest text-muted">
          File name preview
        </p>
        <code className="block mt-1 text-xs text-chrome font-mono break-all">
          {fileNamePreview}
        </code>
      </div>

      <button
        type="submit"
        disabled={formStatus === "sending"}
        className="self-start px-4 py-2 bg-steel text-black rounded font-[family-name:var(--font-heading)] text-sm uppercase tracking-widest disabled:opacity-50"
      >
        {formStatus === "sending"
          ? isEdit
            ? "Saving..."
            : "Adding..."
          : isEdit
            ? "Save version"
            : "Add version"}
      </button>
      {error && <p className="text-xs text-red-400">{error}</p>}
    </form>
  );
}
