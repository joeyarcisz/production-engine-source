import { isProjectFeatureParked } from "@/lib/parked-project-features";
import { operatorStreamErrorMessage } from "@/lib/ai-stream-error";
import { convertToModelMessages, streamText, type UIMessage } from "ai";
import { requireAdminUser } from "@/lib/admin-auth";
import { gateRequestWithJev } from "@/lib/ai/jev-scope-review";
import {
  estimatorPrivateRetrievalForTenant,
  getEstimatorContext,
} from "@/lib/estimator-kb";
import { logError } from "@/lib/logger";
import { withTenantRoute } from "@/lib/route-tenant";

export const maxDuration = 300;

async function POST_inner(request: Request) {
  if (isProjectFeatureParked("ask-the-machine")) {
    return Response.json({ error: "Not found" }, { status: 404 });
  }
  const auth = await requireAdminUser();
  if (auth instanceof Response) return auth;
  try {
    const body = (await request.json()) as { messages?: UIMessage[] };
    if (!Array.isArray(body.messages) || body.messages.length === 0) {
      return Response.json({ error: "Messages are required" }, { status: 400 });
    }
    const question = body.messages
      .filter((message) => message.role === "user")
      .flatMap((message) =>
        message.parts
          .filter(
            (part): part is { type: "text"; text: string } =>
              part.type === "text",
          )
          .map((part) => part.text),
      )
      .join("\n");
    const gate = await gateRequestWithJev({
      purpose: "answer cinematography and camera questions for a video production",
      request: question,
      checks: ["off_topic"],
    });
    if (!gate.proceed) {
      return Response.json({ error: gate.message }, { status: 422 });
    }
    let context = "";
    try {
      context = await getEstimatorContext(
        question,
        12_000,
        estimatorPrivateRetrievalForTenant(auth.tenantId),
      );
    } catch (error) {
      logError(
        { route: "POST /api/admin/cinematography-ask", step: "retrieval" },
        error,
      );
    }
    const result = streamText({
      model: "anthropic/claude-sonnet-4.6",
      system: `You are an experienced commercial director of photography and production consultant. Give specific, practical answers about cameras, lenses, lighting, grip, color, crew, rental economics, and AICP budgeting. Separate confirmed facts from recommendations. Never invent a rate, vendor, or owned item. When reference context supports a claim, name the source in the answer.\n\nWORKSPACE REFERENCE CONTEXT:\n${context || "No matching workspace references were found."}`,
      messages: await convertToModelMessages(body.messages),
      temperature: 0.3,
    });
    return result.toUIMessageStreamResponse({ onError: operatorStreamErrorMessage });
  } catch (error) {
    logError({ route: "POST /api/admin/cinematography-ask" }, error);
    return Response.json({ error: "Internal server error" }, { status: 500 });
  }
}

export const POST = withTenantRoute(POST_inner);
