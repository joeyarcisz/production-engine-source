import { NextResponse } from "next/server";

import { requireAdminUser } from "@/lib/admin-auth";
import { Events } from "@/lib/analytics-events";
import { logError } from "@/lib/logger";
import { OnboardingMutationSchema } from "@/lib/onboarding-contract";
import {
  getOnboardingSnapshot,
  MarketBaselineChoiceUnavailableError,
  mutateOnboardingProgress,
} from "@/lib/onboarding";
import { withTenantRoute } from "@/lib/route-tenant";
import { trackServerEvent } from "@/lib/server-analytics";
import { TenantScopeWriteError } from "@/lib/tenant-scope";

const PRIVATE_HEADERS = {
  "Cache-Control": "private, no-store, max-age=0",
};

function privateJson(
  body: Record<string, unknown>,
  init: { status?: number } = {},
) {
  return NextResponse.json(body, {
    ...init,
    headers: PRIVATE_HEADERS,
  });
}

async function GET_inner() {
  const user = await requireAdminUser();
  if (user instanceof NextResponse) return user;

  try {
    const snapshot = await getOnboardingSnapshot({ userId: user.id });
    return privateJson({ snapshot });
  } catch (error) {
    logError({ route: "GET /api/app/onboarding", userId: user.id }, error);
    return privateJson(
      {
        error: "We could not refresh Getting Started.",
        recovery: "Retry. No production records were changed.",
      },
      { status: 500 },
    );
  }
}

async function PATCH_inner(request: Request) {
  const user = await requireAdminUser();
  if (user instanceof NextResponse) return user;

  const json = await request.json().catch(() => null);
  const parsed = OnboardingMutationSchema.safeParse(json);
  if (!parsed.success) {
    return privateJson(
      {
        error: "That onboarding update is not valid.",
        recovery: "Refresh the page and try the named action again.",
      },
      { status: 400 },
    );
  }

  try {
    const snapshot = await mutateOnboardingProgress(parsed.data, {
      userId: user.id,
    });
    const event =
      parsed.data.action === "complete_step" ||
      parsed.data.action === "acknowledge_market_baseline"
        ? Events.ONBOARDING_STEP_COMPLETED
        : parsed.data.action === "dismiss_onboarding"
          ? Events.ONBOARDING_DISMISSED
          : Events.ONBOARDING_RESTARTED;
    trackServerEvent(
      event,
      { distinctId: user.id, tenantId: user.tenantId },
      {
        userRole: snapshot.role,
        onboardingVersion: snapshot.version,
        onboardingPercent: snapshot.progress.percent,
        onboardingStepId:
          parsed.data.action === "complete_step"
            ? parsed.data.stepId
            : parsed.data.action === "acknowledge_market_baseline"
              ? "market_baseline"
              : undefined,
      },
    );
    return privateJson({ snapshot });
  } catch (error) {
    if (error instanceof MarketBaselineChoiceUnavailableError) {
      return privateJson(
        {
          error: "Choose a workspace home market before using a market baseline.",
          recovery: "Set the market in Workspace, then return and choose the baseline.",
        },
        { status: 409 },
      );
    }
    if (
      error instanceof TenantScopeWriteError ||
      (error instanceof Error && "httpStatus" in error && error.httpStatus === 402)
    ) {
      return privateJson(
        {
          error: "This workspace is read-only, so onboarding progress cannot be saved.",
          recovery: "Reactivate billing before saving progress or dismissing Getting Started.",
        },
        { status: 402 },
      );
    }
    logError({ route: "PATCH /api/app/onboarding", userId: user.id }, error);
    return privateJson(
      {
        error: "We could not save that onboarding update.",
        recovery: "Your business data was not changed. Retry the action.",
      },
      { status: 500 },
    );
  }
}

export const GET = withTenantRoute(GET_inner);
export const PATCH = withTenantRoute(PATCH_inner);
