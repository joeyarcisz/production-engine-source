import { runProjectAssistantChat } from "@/lib/project-assistant-chat";
import { withTenantRoute } from "@/lib/route-tenant";

async function POST_inner(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  return runProjectAssistantChat(request, id, "producer");
}

export const POST = withTenantRoute(POST_inner);
