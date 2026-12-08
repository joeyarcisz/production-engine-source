/**
 * POST /api/app/guide/ask: a how-to answer built from the product guide and
 * the caller's own workspace. lib/workspace-guide-answer.ts explains what it
 * is given and why its links are never the model's.
 *
 * The answer is always 200 with a `source`. "model" is an answer; "guide" is
 * the matched guide entries verbatim, returned when the model is unavailable,
 * so a producer still gets something true instead of an error box, and the
 * page labels it as the guide rather than passing it off as an answer.
 */
import { generateText } from "ai";
import { NextResponse } from "next/server";

import { requireAdminUser } from "@/lib/admin-auth";
import { gateRequestWithJev } from "@/lib/ai/jev-scope-review";
import { logError } from "@/lib/logger";
import { withModelGatewayRetry } from "@/lib/model-gateway-retry";
import { getOnboardingSnapshot } from "@/lib/onboarding";
import { guidanceTopicsFor } from "@/lib/product-guidance";
import { rateLimitGuardForKey } from "@/lib/rate-limit";
import { withTenantRoute } from "@/lib/route-tenant";
import { decidePathAccess } from "@/lib/section-permissions";
import { requireTenant } from "@/lib/tenant-context";
import {
  GUIDE_QUESTION_MAX,
  GUIDE_SYSTEM_PROMPT,
  answerLinks,
  buildGuideUserMessage,
  guideOnlyAnswer,
  rankGuidanceTopics,
  workspaceFacts,
} from "@/lib/workspace-guide-answer";

export const maxDuration = 60;

const MODEL = "anthropic/claude-sonnet-4.6";

/** Enough for a producer learning the product; not enough to use it as a chatbot. */
const ASK_LIMIT = { action: "guide-ask", windowMs: 60 * 60 * 1000, maxRequests: 30 };

async function POST_inner(request: Request) {
  const user = await requireAdminUser();
  if (user instanceof NextResponse) return user;

  const body = (await request.json().catch(() => null)) as { question?: unknown } | null;
  const question = typeof body?.question === "string" ? body.question.trim() : "";
  if (question.length < 3) {
    return NextResponse.json({ error: "Ask a question first." }, { status: 400 });
  }
  if (question.length > GUIDE_QUESTION_MAX) {
    return NextResponse.json(
      { error: `Keep the question under ${GUIDE_QUESTION_MAX} characters.` },
      { status: 400 },
    );
  }

  const context = requireTenant();
  const limited = await rateLimitGuardForKey(
    `guide-ask:${context.tenantId}:${user.id}`,
    ASK_LIMIT,
  );
  if (limited.blocked) return limited.response;

  try {
    const gate = await gateRequestWithJev({
      purpose: "learn how to use a video production workspace",
      request: question,
      checks: ["off_topic"],
    });
    if (!gate.proceed) {
      return NextResponse.json({ error: gate.message }, { status: 422 });
    }

    const authority = { role: context.role ?? "MEMBER", sections: context.sections ?? [] };
    const topics = rankGuidanceTopics(
      question,
      guidanceTopicsFor(false).filter((topic) =>
        decidePathAccess(topic.match[0] ?? topic.primaryAction.href, authority).allow,
      ),
    );
    const links = answerLinks(topics);
    const snapshot = await getOnboardingSnapshot({ userId: user.id });

    try {
      const result = await withModelGatewayRetry(
        () =>
          generateText({
            model: MODEL,
            system: GUIDE_SYSTEM_PROMPT,
            messages: [
              {
                role: "user",
                content: buildGuideUserMessage(question, topics, workspaceFacts(snapshot)),
              },
            ],
            temperature: 0.2,
            maxOutputTokens: 400,
          }),
        { route: "guide.ask" },
      );
      const answer = result.text.trim();
      if (answer) return NextResponse.json({ answer, source: "model", links });
    } catch (modelError) {
      logError({ route: "POST /api/app/guide/ask (model)" }, modelError);
    }
    return NextResponse.json({ answer: guideOnlyAnswer(topics), source: "guide", links });
  } catch (error) {
    logError({ route: "POST /api/app/guide/ask" }, error);
    return NextResponse.json(
      { error: "That question could not be answered. Try again, or open the guide." },
      { status: 500 },
    );
  }
}

export const POST = withTenantRoute(POST_inner);
