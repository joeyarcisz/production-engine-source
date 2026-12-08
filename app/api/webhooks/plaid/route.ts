/**
 * Plaid's webhooks. Machine endpoint with no session: the caller is Plaid,
 * and the only gate is Plaid's signature (lib/plaid-webhook-verify.ts), which
 * fails closed. The tenant rides in the webhook URL set at Link
 * (lib/plaid-hooks.ts plaidWebhookUrl) so the item is looked up inside that
 * workspace's scope, and a verified body naming an item the workspace does
 * not own is ignored.
 *
 * SYNC_UPDATES_AVAILABLE runs that item's sync. ITEM errors and
 * PENDING_EXPIRATION / PENDING_DISCONNECT mark the connection for Reconnect.
 * Nothing here moves money.
 */
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { withTenant } from "@/lib/tenant-context";
import { logError } from "@/lib/logger";
import { plaidConfigured, plaidPost, syncPlaidItem } from "@/lib/plaid";
import { plaidItemFailed, statusForPlaidError } from "@/lib/plaid-hooks";
import { cachedKeyGetter, verifyPlaidWebhook, type PlaidVerificationKey } from "@/lib/plaid-webhook-verify";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 300;

const MAX_BODY_BYTES = 256 * 1024;

const getKey = cachedKeyGetter(async (kid) => {
  const res = await plaidPost<{ key: PlaidVerificationKey }>("/webhook_verification_key/get", { key_id: kid });
  return res.key ?? null;
});

type PlaidWebhookBody = {
  webhook_type?: string;
  webhook_code?: string;
  item_id?: string;
  error?: { error_code?: string | null; error_message?: string | null; display_message?: string | null } | null;
};

export async function POST(request: Request) {
  if (!plaidConfigured()) {
    return NextResponse.json({ error: "Plaid is not configured" }, { status: 503 });
  }
  const raw = await request.text();
  if (raw.length > MAX_BODY_BYTES) return NextResponse.json({ error: "Body too large" }, { status: 413 });

  const verified = await verifyPlaidWebhook({
    rawBody: raw,
    token: request.headers.get("plaid-verification"),
    getKey,
  });
  if (!verified.ok) {
    return NextResponse.json({ error: "Invalid Plaid signature" }, { status: 401 });
  }

  let body: PlaidWebhookBody;
  try {
    body = JSON.parse(raw) as PlaidWebhookBody;
  } catch {
    return NextResponse.json({ error: "Body is not JSON" }, { status: 400 });
  }
  const tenantId = new URL(request.url).searchParams.get("t")?.trim();
  const itemId = body.item_id?.trim();
  if (!tenantId || !itemId) return NextResponse.json({ ok: true, ignored: "no_item" });

  const tenant = await prisma.tenant.findUnique({ where: { id: tenantId }, select: { id: true } });
  if (!tenant) return NextResponse.json({ ok: true, ignored: "unknown_workspace" });

  try {
    const outcome = await withTenant({ tenantId, writable: true }, async () => {
      const item = await prisma.plaidItem.findFirst({
        where: { itemId },
        select: { id: true, itemId: true, institutionName: true, status: true },
      });
      if (!item) return "unknown_item";
      const code = body.webhook_code ?? "";
      if (body.webhook_type === "TRANSACTIONS" && (code === "SYNC_UPDATES_AVAILABLE" || code === "DEFAULT_UPDATE")) {
        await syncPlaidItem(tenantId, itemId);
        return "synced";
      }
      if (body.webhook_type === "ITEM" && (code === "ERROR" || code === "PENDING_EXPIRATION" || code === "PENDING_DISCONNECT")) {
        const errorCode = code === "ERROR" ? (body.error?.error_code ?? null) : code;
        const message =
          body.error?.display_message || body.error?.error_message || "The bank asked for the connection to be renewed.";
        await prisma.plaidItem.update({
          where: { id: item.id },
          data: { status: statusForPlaidError(errorCode), error: message.slice(0, 500), errorCode },
        });
        await plaidItemFailed(item, { message, code: errorCode });
        return "marked";
      }
      if (body.webhook_type === "ITEM" && code === "LOGIN_REPAIRED") {
        await syncPlaidItem(tenantId, itemId, { refreshBalances: true });
        return "synced";
      }
      return "ignored";
    });
    return NextResponse.json({ ok: true, outcome });
  } catch (error) {
    logError({ route: "POST /api/webhooks/plaid", tenantId }, error);
    // A 500 makes Plaid retry, which is what a failed sync wants.
    return NextResponse.json({ error: "Webhook could not be processed" }, { status: 500 });
  }
}
