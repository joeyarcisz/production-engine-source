import { NextResponse } from "next/server";
import type { Prisma } from "@prisma/client";
import { getSessionUserFromRequest } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { logError } from "@/lib/logger";
import { IMESSAGE_CHANNEL_STATE_ACTION } from "@/lib/imessage-live-sync";
import { metadataRecord } from "@/lib/imessage-touchpoints";
import { withTenantRoute } from "@/lib/route-tenant";

function metadataDate(
  record: Record<string, unknown>,
  key: string,
): string | null {
  const value = record[key];
  if (typeof value !== "string") return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

async function PATCH_inner(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const user = await getSessionUserFromRequest();
  if (!user) {
    return NextResponse.json(
      { ok: false, error: "Unauthorized" },
      { status: 401 },
    );
  }
  let body: { action?: unknown; channel?: unknown };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return NextResponse.json(
      { ok: false, error: "Invalid JSON body" },
      { status: 400 },
    );
  }
  if (body.action !== "handled") {
    return NextResponse.json(
      { ok: false, error: "action must be 'handled'." },
      { status: 400 },
    );
  }
  const channel =
    body.channel === "sms"
      ? "sms"
      : body.channel === "imessage"
        ? "imessage"
        : null;
  if (!channel) {
    return NextResponse.json(
      { ok: false, error: "channel must be 'imessage' or 'sms'." },
      { status: 400 },
    );
  }
  const { id } = await params;
  const person = await prisma.person.findFirst({
    where: { id, deletedAt: null },
    select: { id: true },
  });
  if (!person) {
    return NextResponse.json(
      { ok: false, error: "Not found" },
      { status: 404 },
    );
  }
  try {
    const state = await prisma.activity.findFirst({
      where: {
        action: IMESSAGE_CHANNEL_STATE_ACTION,
        AND: [
          { metadata: { path: ["personId"], equals: id } },
          { metadata: { path: ["channel"], equals: channel } },
        ],
      },
      orderBy: { createdAt: "desc" },
      select: { id: true, metadata: true },
    });
    if (!state) {
      return NextResponse.json(
        { ok: false, error: "Communication state not found" },
        { status: 404 },
      );
    }
    const record = metadataRecord(state.metadata) ?? {};
    const lastTouchAt = metadataDate(record, "lastTouchAt");
    if (!lastTouchAt) {
      return NextResponse.json(
        { ok: false, error: "Communication state is invalid" },
        { status: 409 },
      );
    }
    const metadata: Prisma.InputJsonObject = {
      personId: id,
      channel,
      lastInboundAt: metadataDate(record, "lastInboundAt"),
      lastOutboundAt: metadataDate(record, "lastOutboundAt"),
      lastTouchAt,
      handledThroughAt: lastTouchAt,
      sourceUpdatedAt: metadataDate(record, "sourceUpdatedAt") ?? lastTouchAt,
    };
    await prisma.activity.update({
      where: { id: state.id },
      data: { metadata },
    });
    return NextResponse.json({ ok: true });
  } catch (error) {
    logError({ route: "PATCH /api/people/[id]/communication-state" }, error);
    return NextResponse.json(
      { ok: false, error: "Communication state could not be updated." },
      { status: 500 },
    );
  }
}

export const PATCH = withTenantRoute(PATCH_inner);
