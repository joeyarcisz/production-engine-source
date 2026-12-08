"use client";

import Link from "next/link";

import DialogShell from "@/components/admin/DialogShell";
import {
  sheetActionClasses,
  sheetPrimaryClasses,
} from "@/components/admin/AddSheetParts";
import type {
  OnboardingMutation,
  OnboardingSnapshot,
} from "@/lib/onboarding-contract";

/**
 * The one door for starting a first job from Getting Started.
 *
 * A new workspace used to be offered this in five places on one screen: a
 * primary button, a second button beside it for the rate baseline, a "start a
 * project directly" link under both, three more links inside the map, and the
 * worked example. Every route now lives here, one row per way a job actually
 * arrives, and the page keeps a single "Start a job" button.
 *
 * IT DRAWS THE SNAPSHOT AND DECIDES NOTHING ABOUT ACCESS, the same rule as the
 * page it opens from. The Brief doors arrive already filtered to what this
 * membership can open, `directProjectAction` is null unless the project can
 * be written, and the example is present only for a viewer who holds Projects.
 * A row whose source is missing is not drawn.
 */

const ESTIMATOR_HREF = "/app/estimator";

/** Producer words for each Brief door, matching the Add a bid sheet. */
const BRIEF_ROWS: Record<string, { name: string; detail: string; cta: string }> = {
  "/app/estimator": {
    name: "Get a number fast",
    detail:
      "Describe the job in a sentence or two. You get three priced paths, Minimum, Recommended and Premium, each saved as an estimate.",
    cta: "AI estimate",
  },
  "/app/estimator/intake": {
    name: "The client sent a brief",
    detail:
      "Paste their email or upload the PDF, deck or sheet. You get one scope of work with a Low, Base and High read.",
    cta: "Price a brief",
  },
  "/app/project-engine/new": {
    name: "File the job",
    detail:
      "You know the client, the contact, the dates and the budget range. Enter them once and the deal is in your pipeline, ready to scope and price.",
    cta: "New job",
  },
};

export interface StartJobRow {
  key: string;
  name: string;
  detail: string;
  cta: string;
  href: string;
}

/** Every way to start that this snapshot holds, in the order a job arrives. */
export function startJobRows(snapshot: OnboardingSnapshot): StartJobRow[] {
  const rows: StartJobRow[] = [];
  const brief = snapshot.stages.find((stage) => stage.id === "brief");
  for (const door of brief?.doors ?? []) {
    const copy = BRIEF_ROWS[door.href];
    rows.push({
      key: door.href,
      name: copy?.name ?? door.label,
      detail: copy?.detail ?? door.does,
      cta: copy?.cta ?? door.label,
      href: door.href,
    });
  }
  if (snapshot.directProjectAction) {
    rows.push({
      key: snapshot.directProjectAction.href,
      name: "The job is already booked",
      detail:
        "Skip the estimate and add the project now, then plan its brief, shoot days and crew. This route does not seed a budget from an estimate.",
      cta: "New project",
      href: snapshot.directProjectAction.href,
    });
  }
  if (snapshot.workedExample.present && snapshot.workedExample.href) {
    rows.push({
      key: "example",
      name: "Read a finished one first",
      detail:
        "A fictional job, seeded at signup and carried through every stage from brief to paid invoice. None of it is real.",
      cta: "Open the walkthrough",
      href: snapshot.workedExample.href,
    });
  }
  return rows;
}

export default function StartJobSheet({
  open,
  onClose,
  snapshot,
  busyAction,
  onMutate,
}: {
  open: boolean;
  onClose: () => void;
  snapshot: OnboardingSnapshot;
  busyAction: OnboardingMutation["action"] | null;
  onMutate: (mutation: OnboardingMutation) => Promise<void>;
}) {
  const rows = startJobRows(snapshot);
  const rateSource = snapshot.estimatorRateSource;

  return (
    <DialogShell
      open={open}
      onClose={onClose}
      title="Start a job"
      description="Pick how this job reached you."
      maxWidthClass="max-w-2xl"
    >
      <ul className="-my-1 divide-y divide-card-border">
        {rows.map((row, index) => {
          const needsRateChoice =
            row.href === ESTIMATOR_HREF && rateSource.choiceRequired;
          const linkClasses =
            index === 0 ? sheetPrimaryClasses : sheetActionClasses;

          return (
            /* Name and button only. The descriptions made this sheet a
               second wall of text; each row's detail survives as its hover
               title. */
            <li
              key={row.key}
              title={row.detail}
              className="flex flex-wrap items-center justify-between gap-3 py-3"
            >
              <p className="font-[family-name:var(--font-heading)] text-sm font-semibold uppercase tracking-widest text-white">
                {row.name}
              </p>
              {needsRateChoice ? (
                <div className="flex flex-wrap items-center gap-2">
                  <Link href="/app/estimates/rate-card" className={linkClasses}>
                    Set your rates first
                  </Link>
                  {rateSource.homeMarket ? (
                    <button
                      type="button"
                      onClick={() =>
                        void onMutate({
                          action: "acknowledge_market_baseline",
                        })
                      }
                      disabled={busyAction === "acknowledge_market_baseline"}
                      className={sheetActionClasses}
                    >
                      Use {rateSource.homeMarket} rates
                    </button>
                  ) : (
                    <Link href="/app/system/workspace" className={sheetActionClasses}>
                      Set your market
                    </Link>
                  )}
                </div>
              ) : (
                <Link href={row.href} className={linkClasses}>
                  {row.cta}
                </Link>
              )}
            </li>
          );
        })}
      </ul>
    </DialogShell>
  );
}
