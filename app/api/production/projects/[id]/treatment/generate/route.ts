import { NextResponse } from "next/server";
import { requireAdminUser } from "@/lib/admin-auth";
import { withTenantRoute } from "@/lib/route-tenant";
import { generateTreatmentForProject } from "@/lib/treatment-agent";
import { TreatmentAgentError } from "@/lib/treatment-agent-contract";
import { readTreatmentBody } from "@/lib/treatment-assets";
import { logError } from "@/lib/logger";
import { refuseIfProjectClosed } from "@/lib/wrap-access";

export const maxDuration = 300;

async function POST_inner(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireAdminUser();
  if (auth instanceof NextResponse) return auth;
  try {
    const { id } = await params;
    const closedRefusal = await refuseIfProjectClosed(id, "generate a treatment");
    if (closedRefusal) return closedRefusal;
    let body: unknown;
    const bytes = await readTreatmentBody(request, 600 * 1024);
    try { body = JSON.parse(new TextDecoder().decode(bytes)); }
    catch { throw new TreatmentAgentError("The treatment request could not be read. Try again."); }
    const treatment = await generateTreatmentForProject({ projectId: id, createdBy: auth.name || auth.email, request: body });
    return NextResponse.json({ treatment }, { status: 201 });
  } catch (error) {
    if (error instanceof TreatmentAgentError) return NextResponse.json({ error: error.message }, { status: error.status });
    if (error && typeof error === "object" && "httpStatus" in error && error.httpStatus === 402) return NextResponse.json({ error: error instanceof Error ? error.message : "AI usage is unavailable for this workspace." }, { status: 402 });
    logError({ route: "POST treatment/generate" }, new Error("Treatment generation failed; no draft was saved."));
    return NextResponse.json({ error: "The treatment could not be generated. Your materials are still here. Try again." }, { status: 502 });
  }
}

export const POST = withTenantRoute(POST_inner);
