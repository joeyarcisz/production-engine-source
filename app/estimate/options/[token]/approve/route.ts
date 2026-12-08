import {
  ApprovalConflictError,
  ApprovalError,
  approveEstimateScenario,
} from "@/lib/approvals";
import { logError } from "@/lib/logger";
import { sameOriginRedirect } from "@/lib/public-redirect";
import { resolveApprovalToken } from "@/lib/public-tokens";
import { withTenant } from "@/lib/tenant-context";

type RouteContext = {
  params: Promise<{ token: string }>;
};

function redirectBack(token: string, params: Record<string, string>) {
  return sameOriginRedirect(`/estimate/options/${token}`, params);
}

function clientIp(request: Request): string | undefined {
  const forwardedFor = request.headers.get("x-forwarded-for");
  if (forwardedFor) return forwardedFor.split(",")[0]?.trim() || undefined;
  return request.headers.get("x-real-ip") ?? undefined;
}

export async function POST(request: Request, context: RouteContext) {
  const { token } = await context.params;
  const formData = await request.formData();
  const scenarioKey = String(formData.get("scenarioKey") ?? "").trim();
  const clientNote = String(formData.get("clientNote") ?? "").trim().slice(0, 2_000);

  if (!scenarioKey) {
    return redirectBack(token, { error: "missing-option" });
  }

  const resolved = await resolveApprovalToken(token);
  if (!resolved) {
    return redirectBack(token, { error: "invalid-link" });
  }

  try {
    await withTenant({ tenantId: resolved.tenantId }, () =>
      approveEstimateScenario({
        token,
        scenarioKey,
        clientNote: clientNote || undefined,
        ip: clientIp(request),
        userAgent: request.headers.get("user-agent") ?? undefined,
      })
    );

    return redirectBack(token, { approved: "1", scenario: scenarioKey });
  } catch (error) {
    if (error instanceof ApprovalConflictError) {
      return redirectBack(token, { error: "already-used" });
    }
    if (error instanceof ApprovalError) {
      return redirectBack(token, { error: "approval-failed" });
    }

    logError({ route: "POST /estimate/options/[token]/approve" }, error);
    return redirectBack(token, { error: "server-error" });
  }
}
