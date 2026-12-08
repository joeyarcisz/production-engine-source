import { PlanLimitError } from "@/lib/billing/plan-tiers";
import {
  EstimateResponseError,
  respondToEstimateOption,
} from "@/lib/estimate-response";
import { emitEstimateResponseEffects } from "@/lib/estimate-response-effects";
import { logError } from "@/lib/logger";
import { prisma } from "@/lib/prisma";
import { sameOriginRedirect } from "@/lib/public-redirect";
import { resolveEstimatePortalToken } from "@/lib/public-tokens";
import { rateLimitGuard, RATE_LIMITS } from "@/lib/rate-limit";
import { withTenant } from "@/lib/tenant-context";

function resultRedirect(entryToken: string, values: Record<string, string>) {
  return sameOriginRedirect(`/estimate/options/${entryToken}`, values);
}

async function POST_inner(
  request: Request,
  entryToken: string,
) {
  const guard = await rateLimitGuard(RATE_LIMITS.estimatePortalRespond);
  if (guard.blocked) return guard.response;

  const form = await request.formData();
  const actionValue = form.get("action");
  if (
    actionValue !== "approve" &&
    actionValue !== "revise" &&
    actionValue !== "comment"
  ) {
    return resultRedirect(entryToken, { error: "approval-failed" });
  }
  const action = actionValue;
  const optionToken = String(form.get("optionToken") ?? "");
  const message = String(form.get("clientNote") ?? "").trim();
  if (
    !optionToken ||
    ((action === "revise" || action === "comment") && !message)
  ) {
    return resultRedirect(entryToken, {
      error:
        action === "revise" || action === "comment"
          ? "approval-failed"
          : "missing-option",
    });
  }

  const [entryScenario, selectedScenario] = await Promise.all([
    prisma.bidScenario.findFirst({
      where: { estimate: { viewToken: entryToken } },
      select: { briefId: true },
    }),
    prisma.bidScenario.findFirst({
      where: { estimate: { viewToken: optionToken } },
      select: { briefId: true, label: true },
    }),
  ]);
  if (!entryScenario || !selectedScenario || entryScenario.briefId !== selectedScenario.briefId) {
    return resultRedirect(entryToken, { error: "invalid-link" });
  }

  try {
    const result = await respondToEstimateOption({
      token: optionToken,
      action,
      message,
      ip: request.headers.get("x-forwarded-for")?.split(",")[0]?.trim(),
      userAgent: request.headers.get("user-agent") ?? undefined,
    });
    await emitEstimateResponseEffects(result, optionToken);
    return resultRedirect(entryToken, {
      [
        action === "approve"
          ? "approved"
          : action === "revise"
            ? "revision"
            : "comment"
      ]: "1",
      scenario: result.scenarioKey,
    });
  } catch (error) {
    if (error instanceof EstimateResponseError) {
      return resultRedirect(entryToken, {
        error: error.code === "CONFLICT" ? "already-used" : "approval-failed",
      });
    }
    /* Same reason as the JSON route: at the active-production limit the
       approval cannot become a project, and "server error" invites a retry
       that can never succeed. Its own error code, so the page can say what to
       do instead of what went wrong. */
    if (error instanceof PlanLimitError) {
      logError(
        { route: "POST /estimate/options/[token]/respond", reason: "plan-limit" },
        error,
      );
      return resultRedirect(entryToken, { error: "capacity" });
    }
    logError({ route: "POST /estimate/options/[token]/respond" }, error);
    return resultRedirect(entryToken, { error: "server-error" });
  }
}

export async function POST(
  request: Request,
  { params }: { params: Promise<{ token: string }> },
) {
  const { token } = await params;
  const resolved = await resolveEstimatePortalToken(token);
  if (!resolved || resolved.matched !== "viewToken") {
    return resultRedirect(token, { error: "invalid-link" });
  }
  return withTenant({ tenantId: resolved.tenantId }, () => POST_inner(request, token));
}
