import { runProjectAssistantChat } from "@/lib/project-assistant-chat";
import { withTenantRoute } from "@/lib/route-tenant";

async function POST_inner(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return runProjectAssistantChat(request, (await params).id, "equipment");
}

export const POST = withTenantRoute(POST_inner);
