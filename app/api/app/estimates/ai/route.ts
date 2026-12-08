import { gateBriefWithJev, reviewEstimateScopeWithJev } from "@/lib/ai/jev-scope-review";
/**
 * Authenticated estimator (plan table-stakes #6), the tenant-aware twin of
 * the public /api/estimates/ai demo. Behind the session seam (lib/app-auth): prices on the
 * tenant's own rate card + identity, and the suspension gate blocks
 * generation for read-only (SUSPENDED/CANCELED) tenants.
 *
 * The public /api/estimates/ai route is untouched (marketing demo, default
 * prompt, no auth).
 */
// Three-path generations on complex briefs exceed 300s; fluid compute allows 800.
export const maxDuration = 800;

import {
  creditExhaustionResponse,
  tenantStreamErrorMessage,
} from "@/lib/ai-stream-error";
import { convertToModelMessages } from "ai";
import type { UIMessage } from "ai";
import { getEstimatorContext } from "@/lib/estimator-kb";
import { respondWithEstimatorGeneration } from "@/lib/estimator-generate";
import {
  buildTenantEstimatorSystemPromptFromSnapshot,
  readTenantEstimatorPromptSnapshot,
} from "@/lib/estimator-context";
import {
  assertEstimatorRateSourceChoice,
  RateSourceChoiceRequiredError,
} from "@/lib/estimator-rate-source-choice";
import { withAppTenant, NoSessionError } from "@/lib/app-auth";
import { requireSection } from "@/lib/section-access";
import { TenantNotWritableError } from "@/lib/billing/enforcement";
import { runWithTenant } from "@/lib/tenant-context";
import { isPlatformOwner } from "@/lib/platform/access";
import { extractGeneratedEstimate, persistEstimatorGeneration } from "@/lib/estimator-persistence";
import { logError } from "@/lib/logger";

export async function POST(request: Request) {
  // This route enters the tenant scope through withAppTenant, not the
  // withTenantRoute wrapper that derives the section from the URL, so it
  // declares the section itself. scripts/check-section-permissions.ts
  // fails the build if a route in a gated tree has neither.
  const denied = await requireSection("estimates");
  if (denied) return denied;
  try {
    const body = await request.json();
    const { mode, messages } = body as { mode: string; messages: UIMessage[] };

    if (!Array.isArray(messages) || messages.length === 0) {
      return Response.json({ error: "Messages are required" }, { status: 400 });
    }
    if (mode !== "quick" && mode !== "guided") {
      return Response.json({ error: "Mode must be 'quick' or 'guided'" }, { status: 400 });
    }

    const userQuery = messages
      .filter((m) => m.role === "user")
      .flatMap((m) =>
        (m.parts ?? [])
          .filter((p): p is { type: "text"; text: string } => p.type === "text")
          .map((p) => p.text)
      )
      .join(" ");
    if (!userQuery.trim()) {
      return Response.json({ error: "Please describe your project" }, { status: 400 });
    }

    // Generation is an AI/write action: the seam's write gate blocks it for
    // read-only tenants (402) before any tenant work runs.
    return await withAppTenant(async (ctx) => {
      // Capture, authorize, and render one tenant-bound set of rate inputs.
      // A card/config mutation after capture affects the next generation,
      // never the prompt that this request has already authorized.
      const rateSnapshot = await readTenantEstimatorPromptSnapshot();
      await assertEstimatorRateSourceChoice(rateSnapshot);
      const tenantPrompt =
        await buildTenantEstimatorSystemPromptFromSnapshot(rateSnapshot);

      // Query-time RAG (platform-shared KB; degrade gracefully).
      let ragContext = "";
      try {
        ragContext = await getEstimatorContext(userQuery);
      } catch (ragError) {
        logError({ route: "POST /api/app/estimates/ai (RAG)" }, ragError);
      }

      const model = process.env.ESTIMATOR_GENERATION_MODEL ?? "anthropic/claude-opus-4.7";

      return await respondWithEstimatorGeneration({
        basePrompt: tenantPrompt,
        ragContext,
        messages: await convertToModelMessages(messages),
        mode,
        model,
        routeLabel: "POST /api/app/estimates/ai",
        sideEffectPolicy: "required",
        gateBrief: (sourceText) => gateBriefWithJev(sourceText),
        reviewEstimate: reviewEstimateScopeWithJev,
        // The app estimator has no review screen: a blocked estimate is simply
        // gone. So it takes the self_serve policy, which relaxes exactly two
        // things (see EstimateReviewSurface): an unsourced line is labelled
        // and disclosed, and a guardrail that ALREADY repaired the estimate
        // and disclosed the repair (inferred_named_owner_labor) no longer
        // discards it. Live 2026-09-23 that one guardrail refused the example
        // brief repeatedly. Every check that means a wrong number still blocks.
        reviewSurface: "self_serve",
        unsourcedLines: "label",
        streamErrorMessage: tenantStreamErrorMessage,
        priceCheckViewer: { showDollars: isPlatformOwner(ctx.userId) },
        onEstimate: async (estimate) => {
          const generated = extractGeneratedEstimate([
            { toolName: "generate_estimate", input: estimate },
          ]);
          if (!generated) {
            throw new Error(
              "Authenticated estimator result did not contain a persistable estimate",
            );
          }
          await runWithTenant({ ...ctx }, () =>
            persistEstimatorGeneration({ promptText: userQuery, generated }),
          );
        },
        onError: (error) =>
          logError({ route: "POST /api/app/estimates/ai (stream)" }, error),
      });
    }, { write: true });
  } catch (error) {
    if (error instanceof RateSourceChoiceRequiredError) {
      return Response.json(
        {
          error: error.message,
          code: error.code,
          homeMarket: error.homeMarket,
        },
        { status: 409 },
      );
    }
    if (error instanceof NoSessionError) {
      return Response.json({ error: error.message }, { status: error.httpStatus });
    }
    if (error instanceof TenantNotWritableError) {
      return Response.json({ error: error.message }, { status: error.httpStatus });
    }
    const paused = creditExhaustionResponse(error, "tenant");
    if (paused) {
      logError({ route: "POST /api/app/estimates/ai" }, error);
      return paused;
    }
    logError({ route: "POST /api/app/estimates/ai" }, error);
    return Response.json({ error: "Internal server error" }, { status: 500 });
  }
}
