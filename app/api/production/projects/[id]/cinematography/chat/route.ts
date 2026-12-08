import { operatorStreamErrorMessage } from "@/lib/ai-stream-error";
import { convertToModelMessages, streamText, type UIMessage } from "ai";
import { NextResponse } from "next/server";
import { assertProjectTenant, requireAdminUser } from "@/lib/admin-auth";
import { gateRequestWithJev } from "@/lib/ai/jev-scope-review";
import { prisma } from "@/lib/prisma";
import { withTenantRoute } from "@/lib/route-tenant";

async function POST_inner(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const auth = await requireAdminUser();
  if (auth instanceof NextResponse) return auth;
  const { id } = await params;
  const denied = await assertProjectTenant(id, auth.tenantId);
  if (denied) return denied;
  const body = (await request.json()) as { messages?: UIMessage[] };
  if (!Array.isArray(body.messages) || body.messages.length === 0) {
    return NextResponse.json(
      { error: "Messages are required" },
      { status: 400 },
    );
  }
  const project = await prisma.project.findFirst({
    where: { id },
    select: {
      name: true,
      description: true,
      projectType: true,
      shootLocation: true,
      deliverableNotes: true,
      scripts: {
        orderBy: { updatedAt: "desc" },
        take: 1,
        select: { title: true, content: true },
      },
      referenceItems: {
        orderBy: { createdAt: "desc" },
        take: 20,
        select: { title: true, description: true },
      },
      projectEquipments: {
        select: { name: true, category: true, quantity: true },
      },
    },
  });
  if (!project)
    return NextResponse.json({ error: "Project not found" }, { status: 404 });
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
    return NextResponse.json({ error: gate.message }, { status: 422 });
  }
  const result = streamText({
    model: "anthropic/claude-sonnet-4.6",
    system: `You are the cinematography lead for this production. Build concrete, internally reviewable camera, lens, lighting, grip, movement, color, and execution recommendations from project truth. Do not invent requirements or owned gear. Label assumptions.\n\nPROJECT:\n${JSON.stringify(project)}`,
    messages: await convertToModelMessages(body.messages),
    temperature: 0.3,
  });
  return result.toUIMessageStreamResponse({ onError: operatorStreamErrorMessage });
}

export const POST = withTenantRoute(POST_inner);
