/* eslint-disable @typescript-eslint/no-explicit-any -- request body is validated by the immutable revision service. */
import { NextResponse } from "next/server";
import { withTenantRoute } from "@/lib/route-tenant";
import { currentProductOrigin } from "@/lib/prod-co-bid/approval-links";
import { requireProductApiUser } from "@/lib/prod-co-bid/product-auth";
import {
  createProposalRevision,
  ProposalRevisionError,
} from "@/lib/prod-co-bid/proposal-revision";
import { logError } from "@/lib/logger";

async function POSTInner(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const auth = await requireProductApiUser();
  if (auth instanceof NextResponse) return auth;
  if (auth.accessibleProjectIds !== null)
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const productOrigin = await currentProductOrigin();
  if (!productOrigin)
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  const { id } = await context.params;
  const body = await request.json().catch(() => null);
  if (!body || typeof body !== "object")
    return NextResponse.json(
      { error: "idempotencyKey, termsText, and expiresAt are required." },
      { status: 400 },
    );
  try {
    const result = await createProposalRevision({
      tenantId: auth.tenantId,
      actorUserId: auth.id,
      briefId: id,
      idempotencyKey: (body as any).idempotencyKey,
      termsText: (body as any).termsText,
      expiresAt: (body as any).expiresAt,
      productOrigin,
    });
    return NextResponse.json(result, { status: result.replayed ? 200 : 201 });
  } catch (error) {
    if (error instanceof ProposalRevisionError) {
      return NextResponse.json(
        {
          error: error.message,
          code: error.code,
          replayed: error.replayed,
          isCurrent: error.isCurrent,
        },
        { status: error.status },
      );
    }
    logError(
      { route: "POST /api/prod-co-bid/briefs/[id]/proposal-revisions" },
      error,
    );
    return NextResponse.json(
      { error: "Unable to create proposal revision." },
      { status: 422 },
    );
  }
}

/**
 * withTenantRoute is the load-bearing scope: requireProductApiUser calls
 * requireAdminUser, whose enterTenantScope (enterWith) does NOT reach this
 * body's continuation after the await. Without this wrapper every scoped
 * query below throws TenantContextError and the route 500s.
 */
export const POST = withTenantRoute(POSTInner);
