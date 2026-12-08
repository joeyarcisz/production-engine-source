"use client";

import Link from "next/link";
import { useState } from "react";

import { AdminPaperHeader } from "@/components/admin/AdminPaper";
import {
  WalkthroughList,
  WalkthroughPlayer,
  useWatchedWalkthroughs,
} from "@/components/onboarding/OnboardingBubble";
import { AskWorkspace } from "@/components/onboarding/AskWorkspace";
import { FirstJobBrief } from "@/components/onboarding/FirstJobBrief";
import { PasteClients } from "@/components/onboarding/PasteClients";
import { QuickRateSetup } from "@/components/onboarding/QuickRateSetup";
import StartJobSheet, {
  startJobRows,
} from "@/components/onboarding/StartJobSheet";
import {
  ONBOARDING_WALKTHROUGHS,
  type OnboardingWalkthrough,
} from "@/lib/onboarding-videos";
import type {
  OnboardingArrival,
  OnboardingMutation,
  OnboardingPipelineStage,
  OnboardingSnapshot,
  OnboardingStep,
} from "@/lib/onboarding-contract";

/**
 * Getting Started (/app/getting-started), cut to one screen.
 *
 * The previous page explained every stage in prose and stacked four sections
 * of it, so a new producer landed on a wall of text with no place to look.
 * The owner's bar is no scrolling and nothing to read twice: one action, the
 * sequence as a single row of stages with live counts, and a line of small
 * links for everything else. The stage descriptions survive as hover titles.
 *
 * Nothing here interrupts. No modal, no overlay, no coach mark, no badge.
 *
 * IT DRAWS THE SNAPSHOT AND DECIDES NOTHING ABOUT ACCESS. lib/onboarding-contract.ts
 * filters the stages, nulls every count the viewer may not see, and drops the
 * errands they cannot run. The one rule here: RENDER NULL AS NOTHING. A null
 * count is not a zero.
 */

async function readSnapshot(response: Response): Promise<OnboardingSnapshot> {
  const body = (await response.json().catch(() => null)) as
    | {
        snapshot?: OnboardingSnapshot;
        error?: string;
        recovery?: string;
      }
    | null;
  if (!response.ok || !body?.snapshot) {
    throw new Error(
      [body?.error, body?.recovery].filter(Boolean).join(" ") ||
        "Getting Started could not be updated.",
    );
  }
  return body.snapshot;
}

export function OnboardingHub({
  initialSnapshot,
}: {
  initialSnapshot: OnboardingSnapshot;
}) {
  const [snapshot, setSnapshot] = useState(initialSnapshot);
  const [error, setError] = useState<string | null>(null);
  const [busyAction, setBusyAction] = useState<
    OnboardingMutation["action"] | null
  >(null);

  async function mutate(mutation: OnboardingMutation) {
    setBusyAction(mutation.action);
    setError(null);
    try {
      const response = await fetch("/api/app/onboarding", {
        method: "PATCH",
        credentials: "same-origin",
        headers: {
          Accept: "application/json",
          "Content-Type": "application/json",
        },
        body: JSON.stringify(mutation),
      });
      setSnapshot(await readSnapshot(response));
    } catch (mutationError) {
      setError(
        mutationError instanceof Error
          ? mutationError.message
          : "Getting Started could not be updated.",
      );
    } finally {
      setBusyAction(null);
    }
  }

  /* After a helper writes records (rates, clients), the snapshot is read
     again so the next step moves on without a reload. */
  async function refresh() {
    try {
      const response = await fetch("/api/app/onboarding", {
        credentials: "same-origin",
        headers: { Accept: "application/json" },
        cache: "no-store",
      });
      setSnapshot(await readSnapshot(response));
    } catch (refreshError) {
      setError(
        refreshError instanceof Error
          ? refreshError.message
          : "Getting Started could not be updated.",
      );
    }
  }

  /* ONE DOOR FOR THE FIRST JOB. While the dominant action is "price a real
     job", every way to start sits in StartJobSheet behind one button, so the
     direct-project line below is a row in that sheet rather than a second
     control under the first. Any other dominant action keeps the line. */
  const startsFirstJob =
    snapshot.nextAction.tone !== "steady" &&
    snapshot.nextAction.href === "/app/estimator" &&
    startJobRows(snapshot).length > 1;

  const setupSteps = snapshot.steps.filter((step) => step.stage === "setup");


  return (
    <>
      <AdminPaperHeader title="Getting Started" />

      {error ? (
        <div
          className="border border-amber-500/50 bg-amber-500/[0.08] p-4 text-sm text-steel"
          role="alert"
        >
          {error}
        </div>
      ) : null}

      {snapshot.dismissed ? (
        <DismissedNotice busyAction={busyAction} onMutate={mutate} />
      ) : null}

      {snapshot.arrival ? (
        <Arrival
          arrival={snapshot.arrival}
          exampleSeeded={snapshot.workedExample.present}
        />
      ) : null}

      <NextAction
        snapshot={snapshot}
        startsFirstJob={startsFirstJob}
        busyAction={busyAction}
        onMutate={mutate}
        onRefresh={refresh}
      />

      {/* Questions the step above does not answer, answered for this
          workspace in place. */}
      <AskWorkspace />

      <StageStrip stages={snapshot.stages} />

      <Walkthroughs snapshot={snapshot} />

      <PageFoot
        snapshot={snapshot}
        startsFirstJob={startsFirstJob}
        setupSteps={setupSteps}
        busyAction={busyAction}
        onMutate={mutate}
      />
    </>
  );
}

/**
 * What signup just did, as one line of facts.
 *
 * Every literal next to an expression is a quoted string: SWC drops the space
 * between an expression container and bare text on the same line (see
 * tests/platform/onboarding-arrival.test.ts). No dismiss control, because
 * `snapshot.arrival` goes null once the workspace is activated.
 */
function Arrival({
  arrival,
  exampleSeeded,
}: {
  arrival: OnboardingArrival;
  exampleSeeded: boolean;
}) {
  return (
    <section aria-labelledby="arrival-heading" className="text-xs text-muted">
      <h2 id="arrival-heading" className="sr-only">
        This workspace
      </h2>
      <p className="flex flex-wrap gap-x-4 gap-y-1">
        <span className="text-steel">{arrival.companyName}</span>
        {arrival.trialing ? (
          <span>
            {arrival.trialEndsOn
              ? `Trial runs to ${arrival.trialEndsOn}`
              : "Trial: no end date is recorded"}
          </span>
        ) : null}
        {arrival.documentNumberPrefix ? (
          <span>
            {"Numbering "}
            <Link
              href={arrival.settingsHref}
              className="uppercase tracking-widest text-steel underline decoration-dotted underline-offset-4"
            >
              {arrival.documentNumberPrefix}
            </Link>
          </span>
        ) : null}
        {exampleSeeded ? <span>{"Example job included, none of it is real"}</span> : null}
      </p>
    </section>
  );
}

/** One dominant action. Headline and button; the caveat only when it applies. */
function NextAction({
  snapshot,
  startsFirstJob,
  busyAction,
  onMutate,
  onRefresh,
}: {
  snapshot: OnboardingSnapshot;
  startsFirstJob: boolean;
  busyAction: OnboardingMutation["action"] | null;
  onMutate: (mutation: OnboardingMutation) => Promise<void>;
  onRefresh: () => Promise<void>;
}) {
  const { nextAction } = snapshot;
  const [sheetOpen, setSheetOpen] = useState(false);
  const needsRateChoice =
    nextAction.href === "/app/estimator" &&
    snapshot.estimatorRateSource.choiceRequired;
  const rateSetupInline = needsRateChoice && snapshot.quickSetup.rates;
  const briefInline =
    nextAction.tone !== "steady" &&
    nextAction.href === "/app/estimator" &&
    !needsRateChoice;

  const primary =
    "inline-block bg-steel px-6 py-3 font-[family-name:var(--font-heading)] text-sm uppercase tracking-widest text-black transition-opacity hover:opacity-90";
  const secondary =
    "inline-block border border-card-border px-6 py-3 font-[family-name:var(--font-heading)] text-xs uppercase tracking-widest text-steel transition-colors hover:border-steel disabled:opacity-50";

  if (nextAction.tone === "steady") {
    return (
      <section
        aria-labelledby="next-action-heading"
        className="flex flex-wrap items-center justify-between gap-4 border border-card-border p-6"
      >
        <h2 id="next-action-heading" className="text-sm text-chrome">
          You’re set up. Pick up where the work is.
        </h2>
        <Link href={nextAction.href} className={secondary}>
          {nextAction.label}
        </Link>
      </section>
    );
  }

  return (
    <article
      aria-labelledby="next-action-heading"
      className="border border-card-border p-6 sm:p-8"
    >
      <p className="font-[family-name:var(--font-heading)] text-[10px] uppercase tracking-widest text-muted">
        Do this next
      </p>
      <h2
        id="next-action-heading"
        className="mt-2 font-[family-name:var(--font-heading)] text-2xl uppercase tracking-wide text-steel sm:text-3xl"
      >
        {nextAction.headline}
      </h2>
      {/* The named record, when the step is about one. Count-based steps
          print no prose here; that is the one-screen rule. */}
      {nextAction.fact ? (
        <p className="mt-3 max-w-2xl text-sm text-chrome">{nextAction.fact}</p>
      ) : null}
      {/* The production lesson, one click away rather than on the screen:
          a producer who knows the trade never has to read it. */}
      {nextAction.lesson ? (
        <details className="mt-3 max-w-2xl text-sm text-chrome">
          <summary className="cursor-pointer font-[family-name:var(--font-heading)] text-[11px] uppercase tracking-widest text-muted hover:text-steel">
            Why now
          </summary>
          <p className="mt-2 leading-relaxed">{nextAction.lesson}</p>
        </details>
      ) : null}
      {/* DO IT HERE, NOT THERE. When the step is "price a job", the two
          things it needs happen in this card: the owner's own rates first if
          the estimator has none, then the job itself in their words. Both are
          in-flow forms; the rest of the routes stay behind Start a job. */}
      {rateSetupInline ? (
        <QuickRateSetup
          homeMarket={snapshot.estimatorRateSource.homeMarket}
          baselineBusy={busyAction === "acknowledge_market_baseline"}
          onUseBaseline={() =>
            void onMutate({ action: "acknowledge_market_baseline" })
          }
          onSaved={onRefresh}
        />
      ) : null}
      {/* The sheet behind Start a job carries the rate choice itself, and the
          inline rate form says it in its own words, so the caveat would say
          it twice. */}
      {nextAction.caveat && !startsFirstJob && !rateSetupInline ? (
        <p className="mt-3 max-w-2xl text-sm text-chrome" role="note">
          {nextAction.caveat}
        </p>
      ) : null}
      {briefInline ? <FirstJobBrief /> : null}
      <div className="mt-6 flex flex-wrap gap-3">
        {startsFirstJob ? (
          <>
            <button
              type="button"
              onClick={() => setSheetOpen(true)}
              className={rateSetupInline || briefInline ? secondary : primary}
            >
              Start a job
            </button>
            <StartJobSheet
              open={sheetOpen}
              onClose={() => setSheetOpen(false)}
              snapshot={snapshot}
              busyAction={busyAction}
              onMutate={onMutate}
            />
          </>
        ) : rateSetupInline || briefInline ? null : (
          <Link
            href={needsRateChoice ? "/app/estimates/rate-card" : nextAction.href}
            className={primary}
          >
            {needsRateChoice ? "Set up estimator rates" : nextAction.label}
          </Link>
        )}
        {!startsFirstJob && !rateSetupInline && needsRateChoice && snapshot.estimatorRateSource.homeMarket ? (
          <button
            type="button"
            onClick={() =>
              void onMutate({ action: "acknowledge_market_baseline" })
            }
            disabled={busyAction === "acknowledge_market_baseline"}
            className={secondary}
          >
            Use {snapshot.estimatorRateSource.homeMarket} baseline
          </button>
        ) : !startsFirstJob && !rateSetupInline && needsRateChoice ? (
          <Link href="/app/system/workspace" className={secondary}>
            Set your market
          </Link>
        ) : null}
      </div>
    </article>
  );
}

/**
 * The sequence as one row of tiles: name, live count, a link in. What each
 * stage holds is the tile's hover title rather than a paragraph under it.
 * The current stage says "You are here" in words, never colour alone.
 */
function StageStrip({ stages }: { stages: OnboardingPipelineStage[] }) {
  if (stages.length === 0) return null;

  return (
    <nav aria-label="How a job moves">
      <ol className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-7">
        {stages.map((stage) => (
          <li key={stage.id}>
            <Link
              href={stage.href}
              title={stage.holds}
              aria-current={stage.current ? "step" : undefined}
              className={`block h-full border p-4 transition-colors hover:border-steel ${
                stage.current ? "border-steel" : "border-card-border"
              }`}
            >
              <span className="block font-[family-name:var(--font-heading)] text-[11px] uppercase tracking-widest text-steel">
                {stage.name}
              </span>
              {stage.count === null ? null : (
                <span
                  className={`mt-2 block text-2xl tabular-nums ${
                    stage.reached ? "text-steel" : "text-muted"
                  }`}
                >
                  {stage.count}
                </span>
              )}
              {stage.current ? (
                <span className="mt-1 block text-[10px] uppercase tracking-widest text-muted">
                  You are here
                </span>
              ) : null}
            </Link>
          </li>
        ))}
      </ol>
    </nav>
  );
}

const footLink =
  "text-xs uppercase tracking-widest text-muted underline decoration-dotted underline-offset-4 transition-colors hover:text-steel disabled:opacity-50";

/** Everything else, as one line of small links. */
function PageFoot({
  snapshot,
  startsFirstJob,
  setupSteps,
  busyAction,
  onMutate,
}: {
  snapshot: OnboardingSnapshot;
  startsFirstJob: boolean;
  setupSteps: OnboardingStep[];
  busyAction: OnboardingMutation["action"] | null;
  onMutate: (mutation: OnboardingMutation) => Promise<void>;
}) {
  const { workedExample } = snapshot;
  const openSetup = setupSteps.filter((step) => !step.complete);
  const removalHref = workedExample.present ? workedExample.removalHref : null;

  return (
    <footer className="flex flex-wrap items-center gap-x-6 gap-y-3 border-t border-card-border pt-5">
      {snapshot.directProjectAction && !startsFirstJob ? (
        <Link href={snapshot.directProjectAction.href} className={footLink}>
          {snapshot.directProjectAction.label}
        </Link>
      ) : null}
      {workedExample.present ? (
        <Link href={workedExample.href} className={footLink}>
          See a finished example
        </Link>
      ) : null}
      {/* Clients are what an estimate is addressed to, so the list is offered
          here, as a paste box, until the first project exists. */}
      {snapshot.quickSetup.clients && snapshot.journeyActive ? (
        <PasteClients className={footLink} />
      ) : null}
      {openSetup.length > 0 || removalHref ? (
        <details>
          <summary className={`${footLink} cursor-pointer list-none`}>
            {openSetup.length > 0 ? `Setup (${openSetup.length})` : "Setup"}
          </summary>
          <ul className="mt-3 space-y-2">
            {openSetup.map((step) => (
              <li key={step.id}>
                <Link href={step.href} title={step.description} className={footLink}>
                  {step.title}
                </Link>
              </li>
            ))}
            {removalHref ? (
              <li>
                <Link href={removalHref} className={footLink}>
                  Remove the example job
                </Link>
              </li>
            ) : null}
          </ul>
        </details>
      ) : null}
      <Link href="/app/help" className={footLink}>
        Guide
      </Link>
      {!snapshot.dismissed ? (
        <button
          type="button"
          onClick={() => void onMutate({ action: "dismiss_onboarding" })}
          disabled={busyAction === "dismiss_onboarding"}
          title="Getting Started stays in the menu under your name, top right."
          className={`${footLink} sm:ml-auto`}
        >
          Don’t open here
        </button>
      ) : null}
    </footer>
  );
}

function DismissedNotice({
  busyAction,
  onMutate,
}: {
  busyAction: OnboardingMutation["action"] | null;
  onMutate: (mutation: OnboardingMutation) => Promise<void>;
}) {
  return (
    <div
      className="flex flex-wrap items-center justify-between gap-3 text-xs text-muted"
      role="status"
    >
      <p>The app opens on Projects. This page lives in the menu under your name.</p>
      <button
        type="button"
        onClick={() => void onMutate({ action: "restart_onboarding" })}
        disabled={busyAction === "restart_onboarding"}
        className={footLink}
      >
        Open here again
      </button>
    </div>
  );
}

/**
 * The walkthrough videos, the same list the corner launcher opens. The
 * snapshot already holds only the steps and stages this viewer may open, so a
 * walkthrough tied to one it lacks is left out rather than linked to a 404.
 */
function Walkthroughs({ snapshot }: { snapshot: OnboardingSnapshot }) {
  const { watched, markWatched } = useWatchedWalkthroughs();
  const [playing, setPlaying] = useState<OnboardingWalkthrough | null>(null);
  const steps = new Set(snapshot.steps.map((s) => s.id));
  const stages = new Set(snapshot.stages.map((s) => s.id));
  const visible = ONBOARDING_WALKTHROUGHS.filter((w) =>
    w.stepId ? steps.has(w.stepId) : w.stageId ? stages.has(w.stageId) : true,
  );
  if (visible.length === 0) return null;

  return (
    <section aria-labelledby="walkthroughs-heading" className="border-t border-card-border pt-4">
      <h2
        id="walkthroughs-heading"
        className="font-[family-name:var(--font-heading)] text-xs font-semibold uppercase tracking-widest text-muted"
      >
        Walkthrough videos
      </h2>
      <WalkthroughList
        walkthroughs={visible}
        watched={watched}
        onPlay={(w) => {
          markWatched(w.id);
          setPlaying(w);
        }}
      />
      {playing ? (
        <WalkthroughPlayer
          walkthrough={playing}
          onClose={() => setPlaying(null)}
        />
      ) : null}
    </section>
  );
}
