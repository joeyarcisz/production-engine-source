"use client";
/* eslint-disable react-hooks/set-state-in-effect */

import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import type { UIMessage } from "ai";
import ProjectBotPanel, {
  type ProjectBotQuickPrompt,
} from "@/components/admin/ProjectBotPanel";
import { copyText } from "@/lib/clipboard";
import {
  ApiMessageError,
  readApiError,
  displayErrorMessage,
} from "@/lib/safe-error";
import { EmptyState } from "@/components/app/EmptyState";
import { LoadFailureNotice } from "@/components/app/LoadFailureNotice";
import { loadFailureMessage } from "@/lib/failure-honesty";
import { revokeClientLink } from "@/app/app/production/projects/[id]/book/ClosedJobLinkRevokes";

interface CinematographyAIPanelProps {
  projectId: string;
}

interface PlanVersion {
  id: string;
  version: number;
  title: string;
  look: string;
  cameraAndLensing: string;
  lighting: string;
  rawOutput: string;
  createdAt: string;
}

interface PlanAction {
  id: string;
  category: string;
  title: string;
  detail: string;
  targetRole: string | null;
  status: string;
}

interface GearSuggestion {
  id: string;
  itemName: string;
  category: string | null;
  quantity: number;
  notes: string | null;
  status: string;
}

interface InventoryMatch {
  gearItemId: string;
  name: string;
  category: string | null;
  dailyRateDollars: number | null;
  quantityOwned: number;
  heldForProject: boolean;
  score: number;
}

type MatchMap = Record<string, InventoryMatch[]>;

interface PlanNote {
  id: string;
  body: string;
  createdAt: string;
}

interface CinematographyPlan {
  id: string;
  title: string;
  status: string;
  audience: string;
  needsDpConfirmation: boolean;
  includedInProductionBook: boolean;
  currentVersion: number;
  shareToken: string | null;
  shareExpiresAt: string | null;
  versions: PlanVersion[];
  actions: PlanAction[];
  gearSuggestions: GearSuggestion[];
  notes: PlanNote[];
}

type ShareState = {
  enabled: boolean;
  url: string | null;
  expiresAt: string | null;
  expired: boolean;
};

const QUICK_PROMPTS: ProjectBotQuickPrompt[] = [
  {
    label: "Camera plan",
    prompt:
      "Build a camera, lens, and movement plan for this project from the current project context.",
  },
  {
    label: "Lighting approach",
    prompt:
      "Recommend the lighting approach for this project. Include key risks, grip needs, and what to confirm before shoot.",
  },
  {
    label: "Gear gaps",
    prompt:
      "Read the current project equipment and shot context. What visual-execution gear gaps should I solve next?",
  },
  {
    label: "Night exterior",
    prompt:
      "If this project includes a night exterior, what camera, lens, lighting, grip, power, and crew implications should I plan for?",
  },
];

function statusLabel(value: string) {
  return value.replace(/_/g, " ");
}

async function readJson<T>(res: Response, fallback: string): Promise<T> {
  if (!res.ok) {
    throw new ApiMessageError(await readApiError(res, fallback));
  }
  return (await res.json().catch(() => ({}))) as T;
}

function latestVersion(plan: CinematographyPlan) {
  return plan.versions[0] ?? null;
}

function mergePlan(
  plans: CinematographyPlan[],
  incoming: CinematographyPlan,
): CinematographyPlan[] {
  const next = plans.filter((plan) => plan.id !== incoming.id);
  return [incoming, ...next];
}

export default function CinematographyAIPanel({
  projectId,
}: CinematographyAIPanelProps) {
  const [plans, setPlans] = useState<CinematographyPlan[]>([]);
  const [matches, setMatches] = useState<MatchMap>({});
  const [matchesError, setMatchesError] = useState<string | null>(null);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const base = `/api/production/projects/${projectId}/cinematography`;

  const refreshPlans = useCallback(async () => {
    const res = await fetch(`${base}/plans`, { credentials: "include" });
    const data = await readJson<{ plans: CinematographyPlan[] }>(
      res,
      "Plans could not be loaded. Reload the page.",
    );
    setPlans(data.plans);
  }, [base]);

  // Inventory matches are an enhancement over the saved plans, so a failure
  // here keeps the plans usable. It cannot stay silent, though: an empty match
  // map renders the words "Not in your inventory" against every gear line, so
  // a failed lookup told the producer they do not own gear they may own, and
  // they would rent it.
  const refreshMatches = useCallback(async () => {
    setMatchesError(null);
    try {
      const res = await fetch(`${base}/gear-suggestions/matches`, {
        credentials: "include",
      });
      const data = await readJson<{ matches: MatchMap }>(
        res,
        "Inventory matches could not be loaded.",
      );
      setMatches(data.matches ?? {});
    } catch (err) {
      setMatches({});
      setMatchesError(loadFailureMessage(err, "inventory matches"));
    }
  }, [base]);

  useEffect(() => {
    refreshPlans().catch((err) =>
      setError(
        displayErrorMessage(err, "Plans could not be loaded. Reload the page."),
      ),
    );
    refreshMatches();
  }, [refreshPlans, refreshMatches]);

  const runMessageAction = useCallback(
    async ({
      kind,
      message,
      text,
    }: {
      kind: "save" | "extract";
      message: UIMessage;
      text: string;
    }) => {
      const key = `${kind}:${message.id}`;
      const fallback =
        kind === "extract"
          ? "The actions could not be extracted. Try again."
          : "The plan could not be saved. Try again.";
      setBusyKey(key);
      setError(null);
      try {
        const res = await fetch(
          `${base}/plans${kind === "extract" ? "/extract" : ""}`,
          {
            method: "POST",
            credentials: "include",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              rawOutput: text,
              sourceMessageId: message.id,
            }),
          },
        );
        const data = await readJson<{ plan: CinematographyPlan }>(res, fallback);
        setPlans((current) => mergePlan(current, data.plan));
        refreshMatches();
      } catch (err) {
        setError(displayErrorMessage(err, fallback));
      } finally {
        setBusyKey(null);
      }
    },
    [base, refreshMatches],
  );

  const actionsForMessage = useCallback(
    ({
      message,
      text,
      isStreaming,
    }: {
      message: UIMessage;
      text: string;
      isStreaming: boolean;
    }) => {
      const enoughSubstance = text.trim().length > 220;
      if (!enoughSubstance) return null;
      return (
        <div className="flex flex-wrap gap-1.5">
          <button
            type="button"
            disabled={isStreaming || busyKey === `save:${message.id}`}
            onClick={() => runMessageAction({ kind: "save", message, text })}
            className="border border-card-border px-2 py-1 font-[family-name:var(--font-heading)] text-[10px] uppercase tracking-[0.16em] text-steel hover:border-steel disabled:opacity-40"
          >
            {busyKey === `save:${message.id}` ? "Saving..." : "Save to Project"}
          </button>
          <button
            type="button"
            disabled={isStreaming || busyKey === `extract:${message.id}`}
            onClick={() => runMessageAction({ kind: "extract", message, text })}
            className="border border-card-border px-2 py-1 font-[family-name:var(--font-heading)] text-[10px] uppercase tracking-[0.16em] text-steel hover:border-steel disabled:opacity-40"
          >
            {busyKey === `extract:${message.id}` ? "Extracting..." : "Extract Actions"}
          </button>
          <button
            type="button"
            onClick={() => void copyText(text)}
            className="border border-card-border px-2 py-1 font-[family-name:var(--font-heading)] text-[10px] uppercase tracking-[0.16em] text-muted hover:border-chrome hover:text-chrome"
          >
            Copy Raw
          </button>
        </div>
      );
    },
    [busyKey, runMessageAction],
  );

  return (
    <div className="space-y-5">
      <ProjectBotPanel
        botName="Cinematography AI"
        roleLabel="Visual execution"
        quickPrompts={QUICK_PROMPTS}
        apiEndpoint={base}
        placeholder="Ask about camera, lens, lighting, grip, movement, or visual execution..."
        condenseLongAssistantOutput
        assistantMessageActions={actionsForMessage}
      />

      {error ? (
        <p className="border-l-2 border-red-400 pl-3 text-xs text-red-300">
          {error}
        </p>
      ) : null}

      {plans.length > 0 ? (
        <CinematographyPlanSurface
          base={base}
          plans={plans}
          matches={matches}
          matchesError={matchesError}
          refreshMatches={refreshMatches}
          setPlans={setPlans}
          setBusyKey={setBusyKey}
          busyKey={busyKey}
          setError={setError}
        />
      ) : null}
    </div>
  );
}

function CinematographyPlanSurface({
  base,
  plans,
  matches,
  matchesError,
  refreshMatches,
  setPlans,
  busyKey,
  setBusyKey,
  setError,
}: {
  base: string;
  plans: CinematographyPlan[];
  matches: MatchMap;
  matchesError: string | null;
  refreshMatches: () => void;
  setPlans: (fn: (current: CinematographyPlan[]) => CinematographyPlan[]) => void;
  busyKey: string | null;
  setBusyKey: (key: string | null) => void;
  setError: (message: string | null) => void;
}) {
  return (
    <div className="border border-card-border bg-card/50">
      <div className="border-b border-card-border px-4 py-3">
        <h2 className="font-[family-name:var(--font-heading)] text-sm font-bold uppercase tracking-[0.18em] text-steel">
          Saved Cinematography Plans
        </h2>
      </div>
      <div className="divide-y divide-card-border">
        {plans.map((plan) => (
          <PlanRow
            key={plan.id}
            base={base}
            plan={plan}
            matches={matches}
            matchesError={matchesError}
            refreshMatches={refreshMatches}
            setPlans={setPlans}
            busyKey={busyKey}
            setBusyKey={setBusyKey}
            setError={setError}
          />
        ))}
      </div>
    </div>
  );
}

function PlanRow({
  base,
  plan,
  matches,
  matchesError,
  refreshMatches,
  setPlans,
  busyKey,
  setBusyKey,
  setError,
}: {
  base: string;
  plan: CinematographyPlan;
  matches: MatchMap;
  matchesError: string | null;
  refreshMatches: () => void;
  setPlans: (fn: (current: CinematographyPlan[]) => CinematographyPlan[]) => void;
  busyKey: string | null;
  setBusyKey: (key: string | null) => void;
  setError: (message: string | null) => void;
}) {
  const current = latestVersion(plan);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(() => ({
    look: current?.look ?? "",
    cameraAndLensing: current?.cameraAndLensing ?? "",
    lighting: current?.lighting ?? "",
  }));
  const [note, setNote] = useState("");
  const [share, setShare] = useState<ShareState | null>(null);
  const [shareError, setShareError] = useState<string | null>(null);
  const [revokeFailure, setRevokeFailure] = useState<string | null>(null);
  const [confirmingDelete, setConfirmingDelete] = useState(false);

  useEffect(() => {
    const next = latestVersion(plan);
    setDraft({
      look: next?.look ?? "",
      cameraAndLensing: next?.cameraAndLensing ?? "",
      lighting: next?.lighting ?? "",
    });
  }, [plan]);

  const replacePlan = useCallback(
    (incoming: CinematographyPlan) => {
      setPlans((currentPlans) => mergePlan(currentPlans, incoming));
    },
    [setPlans],
  );

  async function patchPlan(body: Record<string, unknown>) {
    setBusyKey(`plan:${plan.id}`);
    setError(null);
    try {
      const res = await fetch(`${base}/plans/${plan.id}`, {
        method: "PATCH",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const data = await readJson<{ plan: CinematographyPlan }>(
        res,
        "The plan could not be updated. Try again.",
      );
      replacePlan(data.plan);
      setEditing(false);
    } catch (err) {
      setError(
        displayErrorMessage(err, "The plan could not be updated. Try again."),
      );
    } finally {
      setBusyKey(null);
    }
  }

  async function deletePlan() {
    setBusyKey(`delete:${plan.id}`);
    setError(null);
    try {
      const res = await fetch(`${base}/plans/${plan.id}`, {
        method: "DELETE",
        credentials: "include",
      });
      if (!res.ok) {
        throw new ApiMessageError(
          await readApiError(res, "The plan could not be deleted. Try again."),
        );
      }
      setPlans((currentPlans) => currentPlans.filter((p) => p.id !== plan.id));
    } catch (err) {
      setError(
        displayErrorMessage(err, "The plan could not be deleted. Try again."),
      );
      setConfirmingDelete(false);
    } finally {
      setBusyKey(null);
    }
  }

  async function createShare() {
    setBusyKey(`share:${plan.id}`);
    setError(null);
    try {
      const res = await fetch(`${base}/plans/${plan.id}/share`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ expiry: "30d" }),
      });
      const data = await readJson<ShareState>(
        res,
        "The share link could not be created. Try again.",
      );
      setShare(data);
      // A new token replaced the one the refusal was about.
      setRevokeFailure(null);
    } catch (err) {
      setError(
        displayErrorMessage(err, "The share link could not be created. Try again."),
      );
    } finally {
      setBusyKey(null);
    }
  }

  // The same DELETE the closed job's Book cover sends, so a refusal says the
  // same thing: the link is still live, not that something went wrong.
  async function revokeShare() {
    if (!confirm("Revoke this share link? The URL will stop working immediately.")) {
      return;
    }
    setBusyKey(`revoke:${plan.id}`);
    setRevokeFailure(null);
    const failure = await revokeClientLink(`${base}/plans/${plan.id}/share`);
    if (failure) setRevokeFailure(failure);
    else setShare(null);
    setBusyKey(null);
  }

  // This only runs when the plan ALREADY has a share token, so a link is out
  // there. Failing to null told the producer no link existed, and the way out
  // of that is the Share Link button, which mints a new token and breaks the
  // URL the DP already has.
  const loadShare = useCallback(async () => {
    setShareError(null);
    try {
      const res = await fetch(`${base}/plans/${plan.id}/share`, {
        credentials: "include",
      });
      setShare(
        await readJson<ShareState>(res, "The share link could not be loaded."),
      );
    } catch (err) {
      setShare(null);
      setShareError(loadFailureMessage(err, "the share link"));
    }
  }, [base, plan.id]);

  useEffect(() => {
    if (!plan.shareToken) {
      setShare(null);
      setShareError(null);
      return;
    }
    void loadShare();
  }, [plan.shareToken, loadShare]);

  async function addNote() {
    const body = note.trim();
    if (!body) return;
    setBusyKey(`note:${plan.id}`);
    setError(null);
    try {
      const res = await fetch(`${base}/plans/${plan.id}/notes`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ body }),
      });
      const data = await readJson<{ plan: CinematographyPlan }>(
        res,
        "The note could not be added. Try again.",
      );
      replacePlan(data.plan);
      setNote("");
    } catch (err) {
      setError(
        displayErrorMessage(err, "The note could not be added. Try again."),
      );
    } finally {
      setBusyKey(null);
    }
  }

  async function patchAction(actionId: string, status: string) {
    setBusyKey(`action:${actionId}:${status}`);
    setError(null);
    try {
      const res = await fetch(`${base}/actions/${actionId}`, {
        method: "PATCH",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status }),
      });
      const data = await readJson<{ plan: CinematographyPlan | null }>(
        res,
        "The action could not be updated. Try again.",
      );
      if (data.plan) replacePlan(data.plan);
    } catch (err) {
      setError(
        displayErrorMessage(err, "The action could not be updated. Try again."),
      );
    } finally {
      setBusyKey(null);
    }
  }

  async function patchGear(
    suggestionId: string,
    operation: string,
    extra?: { gearItemId?: string },
  ) {
    const busy =
      operation === "hold" && extra?.gearItemId
        ? `gear:${suggestionId}:hold:${extra.gearItemId}`
        : `gear:${suggestionId}:${operation}`;
    setBusyKey(busy);
    setError(null);
    try {
      const res = await fetch(`${base}/gear-suggestions/${suggestionId}`, {
        method: "PATCH",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ operation, ...extra }),
      });
      const data = await readJson<{ plan: CinematographyPlan | null }>(
        res,
        "The gear suggestion could not be updated. Try again.",
      );
      if (data.plan) replacePlan(data.plan);
      refreshMatches();
    } catch (err) {
      setError(
        displayErrorMessage(err, "The gear suggestion could not be updated. Try again."),
      );
    } finally {
      setBusyKey(null);
    }
  }

  const visibleShareUrl = share?.url;
  const versionOptions = useMemo(
    () =>
      plan.versions
        .map((version) => `v${version.version}`)
        .join(" · "),
    [plan.versions],
  );

  return (
    <section className="px-4 py-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="font-[family-name:var(--font-heading)] text-sm font-bold uppercase tracking-[0.18em] text-white">
            Cinematography Plan v{plan.currentVersion}
          </h3>
          <div className="mt-1 flex flex-wrap gap-2 font-[family-name:var(--font-heading)] text-[10px] uppercase tracking-[0.16em] text-muted">
            <span>{statusLabel(plan.status)}</span>
            <span>{statusLabel(plan.audience)}</span>
            {plan.needsDpConfirmation ? <span>needs DP confirmation</span> : null}
          </div>
        </div>
        <div className="flex flex-wrap gap-1.5">
          <select
            value={plan.status}
            onChange={(event) => patchPlan({ status: event.target.value })}
            className="bg-black/70 border border-card-border px-2 py-1 font-[family-name:var(--font-heading)] text-[10px] uppercase tracking-[0.14em] text-chrome"
          >
            <option value="draft">Draft</option>
            <option value="revised">Revised</option>
            <option value="approved">Approved</option>
          </select>
          <select
            value={plan.audience}
            onChange={(event) => patchPlan({ audience: event.target.value })}
            className="bg-black/70 border border-card-border px-2 py-1 font-[family-name:var(--font-heading)] text-[10px] uppercase tracking-[0.14em] text-chrome"
          >
            <option value="internal">Internal</option>
            <option value="client_safe">Client Safe</option>
          </select>
          <button
            type="button"
            onClick={() =>
              patchPlan({ needsDpConfirmation: !plan.needsDpConfirmation })
            }
            className="border border-card-border px-2 py-1 font-[family-name:var(--font-heading)] text-[10px] uppercase tracking-[0.14em] text-chrome hover:border-chrome"
          >
            {plan.needsDpConfirmation ? "DP Confirm Needed" : "DP Confirmed"}
          </button>
          <button
            type="button"
            onClick={() =>
              patchPlan({
                includedInProductionBook: !plan.includedInProductionBook,
              })
            }
            className="border border-card-border px-2 py-1 font-[family-name:var(--font-heading)] text-[10px] uppercase tracking-[0.14em] text-steel hover:border-steel"
          >
            {plan.includedInProductionBook
              ? "In Production Book"
              : "Add to Production Book"}
          </button>
          <button
            type="button"
            onClick={createShare}
            disabled={busyKey === `share:${plan.id}`}
            className="border border-card-border px-2 py-1 font-[family-name:var(--font-heading)] text-[10px] uppercase tracking-[0.14em] text-steel hover:border-steel disabled:opacity-40"
          >
            {busyKey === `share:${plan.id}` ? "Creating..." : "Share Link"}
          </button>
          {confirmingDelete ? (
            <>
              <button
                type="button"
                onClick={deletePlan}
                disabled={busyKey === `delete:${plan.id}`}
                className="border border-red-500/60 bg-red-500/10 px-2 py-1 font-[family-name:var(--font-heading)] text-[10px] uppercase tracking-[0.14em] text-red-300 hover:border-red-400 hover:text-red-200 disabled:opacity-40"
              >
                {busyKey === `delete:${plan.id}` ? "Deleting..." : "Confirm Delete"}
              </button>
              <button
                type="button"
                onClick={() => setConfirmingDelete(false)}
                disabled={busyKey === `delete:${plan.id}`}
                className="border border-card-border px-2 py-1 font-[family-name:var(--font-heading)] text-[10px] uppercase tracking-[0.14em] text-muted hover:border-chrome hover:text-chrome disabled:opacity-40"
              >
                Cancel
              </button>
            </>
          ) : (
            <button
              type="button"
              onClick={() => setConfirmingDelete(true)}
              className="border border-card-border px-2 py-1 font-[family-name:var(--font-heading)] text-[10px] uppercase tracking-[0.14em] text-muted hover:border-red-400 hover:text-red-300"
            >
              Delete Plan
            </button>
          )}
        </div>
      </div>

      {visibleShareUrl ? (
        <div className="mt-3 flex gap-2">
          <input
            readOnly
            value={visibleShareUrl}
            data-share-url="1"
            className="min-w-0 flex-1 bg-black/70 border border-card-border px-2 py-1 font-[family-name:var(--font-mono,monospace)] text-xs text-chrome"
          />
          <button
            type="button"
            onClick={() => void copyText(visibleShareUrl)}
            className="border border-card-border px-2 py-1 font-[family-name:var(--font-heading)] text-[10px] uppercase tracking-[0.14em] text-steel"
          >
            Copy Share Link
          </button>
          <a
            href={visibleShareUrl}
            target="_blank"
            rel="noreferrer"
            className="border border-card-border px-2 py-1 font-[family-name:var(--font-heading)] text-[10px] uppercase tracking-[0.14em] text-steel"
          >
            Open
          </a>
          <button
            type="button"
            onClick={revokeShare}
            disabled={busyKey === `revoke:${plan.id}`}
            className="border border-red-900/60 px-2 py-1 font-[family-name:var(--font-heading)] text-[10px] uppercase tracking-[0.14em] text-red-400 hover:bg-red-900/30 disabled:opacity-40"
          >
            {busyKey === `revoke:${plan.id}` ? "Revoking..." : "Revoke"}
          </button>
        </div>
      ) : shareError ? (
        <LoadFailureNotice
          compact
          what="the share link"
          detail={shareError}
          onRetry={() => void loadShare()}
          className="mt-3"
        />
      ) : null}
      {revokeFailure ? (
        <p
          role="alert"
          className="mt-2 border border-red-500/35 bg-red-500/[0.06] px-3 py-2 text-xs leading-relaxed text-red-300"
        >
          {revokeFailure}
        </p>
      ) : null}

      <div className="mt-4 grid gap-3 lg:grid-cols-3">
        <PlanSection
          title="The Look"
          value={draft.look}
          editing={editing}
          onChange={(value) => setDraft((d) => ({ ...d, look: value }))}
        />
        <PlanSection
          title="Camera & Lensing"
          value={draft.cameraAndLensing}
          editing={editing}
          onChange={(value) =>
            setDraft((d) => ({ ...d, cameraAndLensing: value }))
          }
        />
        <PlanSection
          title="The Lighting"
          value={draft.lighting}
          editing={editing}
          onChange={(value) => setDraft((d) => ({ ...d, lighting: value }))}
        />
      </div>

      <div className="mt-3 flex flex-wrap gap-1.5">
        {editing ? (
          <>
            <button
              type="button"
              disabled={busyKey === `plan:${plan.id}`}
              onClick={() => patchPlan(draft)}
              className="bg-steel px-3 py-1.5 font-[family-name:var(--font-heading)] text-[10px] font-semibold uppercase tracking-[0.16em] text-black disabled:opacity-40"
            >
              Save Revision
            </button>
            <button
              type="button"
              onClick={() => setEditing(false)}
              className="border border-card-border px-3 py-1.5 font-[family-name:var(--font-heading)] text-[10px] uppercase tracking-[0.16em] text-muted"
            >
              Cancel
            </button>
          </>
        ) : (
          <button
            type="button"
            onClick={() => setEditing(true)}
            className="border border-card-border px-3 py-1.5 font-[family-name:var(--font-heading)] text-[10px] uppercase tracking-[0.16em] text-steel hover:border-steel"
          >
            Edit Plan
          </button>
        )}
        {versionOptions ? (
          <span className="self-center font-[family-name:var(--font-mono,monospace)] text-[10px] text-muted">
            {versionOptions}
          </span>
        ) : null}
      </div>

      {plan.gearSuggestions.length > 0 ? (
        <>
          {matchesError ? (
            <LoadFailureNotice
              compact
              what="inventory matches"
              detail={matchesError}
              onRetry={refreshMatches}
              className="mt-5"
            />
          ) : null}
          <GearSuggestionTable
            suggestions={plan.gearSuggestions}
            matches={matches}
            matchesFailed={Boolean(matchesError)}
            busyKey={busyKey}
            onAction={patchGear}
          />
        </>
      ) : null}

      {plan.actions.length > 0 ? (
        <ActionTable
          actions={plan.actions}
          busyKey={busyKey}
          onAction={patchAction}
        />
      ) : null}

      {/*
        Each table above is guarded on its own, so a plan with neither gear nor
        actions rendered NOTHING between the header and the note box: the exact
        state a plan lands in when it was kept with Save to Project, which stores
        the prose and extracts no rows. Saying so is what turns a dead gap into
        the instruction the producer needs.
      */}
      {plan.gearSuggestions.length === 0 && plan.actions.length === 0 ? (
        <div className="mt-5">
          <EmptyState
            title="Nothing was pulled out of this plan."
            detail="Save to Project keeps the written plan and nothing else. Extract Actions reads the same reply and turns it into gear rows you can check against inventory and hold, and action rows you can assign and tick off. Run Extract Actions on the reply in the chat above to fill this out."
          />
        </div>
      ) : null}

      <div className="mt-4 grid gap-3 md:grid-cols-[minmax(0,1fr)_auto]">
        <input aria-label="Add note..."
          value={note}
          onChange={(event) => setNote(event.target.value)}
          placeholder="Add note..."
          className="min-w-0 bg-black/70 border border-card-border px-3 py-2 text-sm text-chrome placeholder:text-muted/60 focus:outline-none focus-visible:ring-1 focus-visible:ring-steel/60 focus:border-steel"
        />
        <button
          type="button"
          disabled={!note.trim() || busyKey === `note:${plan.id}`}
          onClick={addNote}
          className="border border-card-border px-3 py-2 font-[family-name:var(--font-heading)] text-[10px] uppercase tracking-[0.16em] text-steel hover:border-steel disabled:opacity-40"
        >
          Add Note
        </button>
      </div>
      {plan.notes.length > 0 ? (
        <div className="mt-3 space-y-2">
          {plan.notes.slice(0, 3).map((item) => (
            <p
              key={item.id}
              className="border-l border-card-border pl-3 text-xs leading-5 text-muted"
            >
              {item.body}
            </p>
          ))}
        </div>
      ) : null}
    </section>
  );
}

function PlanSection({
  title,
  value,
  editing,
  onChange,
}: {
  title: string;
  value: string;
  editing: boolean;
  onChange: (value: string) => void;
}) {
  return (
    <section className="border border-card-border bg-black/30">
      <h4 className="border-b border-card-border px-3 py-2 font-[family-name:var(--font-heading)] text-[10px] uppercase tracking-[0.18em] text-steel">
        {title}
      </h4>
      {editing ? (
        <textarea
          value={value}
          onChange={(event) => onChange(event.target.value)}
          className="min-h-56 w-full resize-y bg-black/70 px-3 py-2 text-sm leading-6 text-chrome focus:outline-none focus:ring-1 focus:ring-steel"
        />
      ) : (
        <div className="max-h-72 overflow-y-auto px-3 py-2 text-sm leading-6 text-chrome whitespace-pre-wrap">
          {value || "-"}
        </div>
      )}
    </section>
  );
}

function GearMatchList({
  suggestionId,
  matches,
  matchesFailed,
  busyKey,
  onHold,
}: {
  suggestionId: string;
  matches: InventoryMatch[];
  matchesFailed: boolean;
  busyKey: string | null;
  onHold: (gearItemId: string) => void;
}) {
  if (matches.length === 0) {
    // "Not in your inventory" is a claim about what the tenant owns. When the
    // match lookup failed nobody knows that, and the notice above the table
    // already carries the failure, so this line stays out of the way.
    if (matchesFailed) return null;
    return (
      <div className="mt-1.5 font-[family-name:var(--font-heading)] text-[10px] uppercase tracking-[0.14em] text-muted/70">
        Not in your inventory
      </div>
    );
  }

  return (
    <div className="mt-2 space-y-1">
      <div className="font-[family-name:var(--font-heading)] text-[10px] uppercase tracking-[0.16em] text-muted">
        In your inventory
      </div>
      {matches.map((match) => {
        const busy = busyKey === `gear:${suggestionId}:hold:${match.gearItemId}`;
        return (
          <div
            key={match.gearItemId}
            className="flex flex-wrap items-center gap-2 text-xs"
          >
            <span className="text-chrome">{match.name}</span>
            <span className="text-muted">
              {match.quantityOwned} owned
              {match.dailyRateDollars != null
                ? ` · $${match.dailyRateDollars}/day`
                : ""}
            </span>
            <button
              type="button"
              disabled={match.heldForProject || busy}
              onClick={() => onHold(match.gearItemId)}
              className="whitespace-nowrap border border-card-border px-2 py-0.5 font-[family-name:var(--font-heading)] text-[10px] uppercase tracking-[0.14em] text-steel hover:border-steel disabled:opacity-40"
            >
              {match.heldForProject ? "On Hold" : busy ? "..." : "Hold"}
            </button>
          </div>
        );
      })}
    </div>
  );
}

function GearSuggestionTable({
  suggestions,
  matches,
  matchesFailed,
  busyKey,
  onAction,
}: {
  suggestions: GearSuggestion[];
  matches: MatchMap;
  matchesFailed: boolean;
  busyKey: string | null;
  onAction: (
    suggestionId: string,
    operation: string,
    extra?: { gearItemId?: string },
  ) => void;
}) {
  return (
    <div className="mt-5 overflow-x-auto border border-card-border">
      <table className="w-full border-collapse text-sm">
        <thead className="bg-black/50 font-[family-name:var(--font-heading)] text-[10px] uppercase tracking-[0.16em] text-muted">
          <tr>
            <th className="px-3 py-2 text-left">Gear Suggestions</th>
            <th className="px-3 py-2 text-left">Status</th>
            <th className="px-3 py-2 text-right">Action</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-card-border">
          {suggestions.map((gear) => (
            <tr key={gear.id}>
              <td className="px-3 py-2 align-top">
                <div className="text-steel">{gear.itemName}</div>
                <div className="text-xs text-muted">
                  qty {gear.quantity}
                  {gear.category ? ` · ${gear.category}` : ""}
                  {gear.notes ? ` · ${gear.notes}` : ""}
                </div>
                <GearMatchList
                  suggestionId={gear.id}
                  matches={matches[gear.id] ?? []}
                  matchesFailed={matchesFailed}
                  busyKey={busyKey}
                  onHold={(gearItemId) =>
                    onAction(gear.id, "hold", { gearItemId })
                  }
                />
              </td>
              <td className="px-3 py-2 align-top font-[family-name:var(--font-heading)] text-[10px] uppercase tracking-[0.16em] text-muted">
                {statusLabel(gear.status)}
              </td>
              <td className="px-3 py-2 align-top">
                <div className="flex justify-end gap-1.5">
                  <RowButton
                    disabled={gear.status === "added_to_equipment"}
                    busy={busyKey === `gear:${gear.id}:add_to_equipment`}
                    onClick={() => onAction(gear.id, "add_to_equipment")}
                  >
                    Add to Equipment
                  </RowButton>
                  <RowButton
                    disabled={gear.status === "sent_to_gearbot"}
                    busy={busyKey === `gear:${gear.id}:send_to_gearbot`}
                    onClick={() => onAction(gear.id, "send_to_gearbot")}
                  >
                    Send to GearBot
                  </RowButton>
                  <RowButton
                    disabled={gear.status === "ignored"}
                    busy={busyKey === `gear:${gear.id}:ignore`}
                    onClick={() => onAction(gear.id, "ignore")}
                  >
                    Ignore
                  </RowButton>
                </div>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function ActionTable({
  actions,
  busyKey,
  onAction,
}: {
  actions: PlanAction[];
  busyKey: string | null;
  onAction: (actionId: string, status: string) => void;
}) {
  return (
    <div className="mt-5 overflow-x-auto border border-card-border">
      <table className="w-full border-collapse text-sm">
        <thead className="bg-black/50 font-[family-name:var(--font-heading)] text-[10px] uppercase tracking-[0.16em] text-muted">
          <tr>
            <th className="px-3 py-2 text-left">Extracted Actions</th>
            <th className="px-3 py-2 text-left">Type</th>
            <th className="px-3 py-2 text-left">Status</th>
            <th className="px-3 py-2 text-right">Action</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-card-border">
          {actions.map((action) => (
            <tr key={action.id}>
              <td className="px-3 py-2 align-top">
                <div className="text-steel">{action.title}</div>
                <div className="text-xs leading-5 text-muted">{action.detail}</div>
              </td>
              <td className="px-3 py-2 align-top text-xs text-muted">
                {statusLabel(action.category)}
                {action.targetRole ? ` · ${action.targetRole}` : ""}
              </td>
              <td className="px-3 py-2 align-top font-[family-name:var(--font-heading)] text-[10px] uppercase tracking-[0.16em] text-muted">
                {statusLabel(action.status)}
              </td>
              <td className="px-3 py-2 align-top">
                <div className="flex justify-end gap-1.5">
                  <RowButton
                    disabled={action.status === "sent_to_dp_gaffer"}
                    busy={busyKey === `action:${action.id}:sent_to_dp_gaffer`}
                    onClick={() => onAction(action.id, "sent_to_dp_gaffer")}
                  >
                    Send DP/Gaffer
                  </RowButton>
                  <RowButton
                    disabled={action.status === "approved"}
                    busy={busyKey === `action:${action.id}:approved`}
                    onClick={() => onAction(action.id, "approved")}
                  >
                    Approve
                  </RowButton>
                  <RowButton
                    disabled={action.status === "revised"}
                    busy={busyKey === `action:${action.id}:revised`}
                    onClick={() => onAction(action.id, "revised")}
                  >
                    Revise
                  </RowButton>
                </div>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function RowButton({
  children,
  onClick,
  disabled,
  busy,
}: {
  children: ReactNode;
  onClick: () => void;
  disabled?: boolean;
  busy?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled || busy}
      className="whitespace-nowrap border border-card-border px-2 py-1 font-[family-name:var(--font-heading)] text-[10px] uppercase tracking-[0.14em] text-steel hover:border-steel disabled:opacity-40"
    >
      {busy ? "..." : children}
    </button>
  );
}
