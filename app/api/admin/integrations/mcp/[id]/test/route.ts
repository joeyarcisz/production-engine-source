import { NextResponse } from "next/server";
import {
  fetchIntegrationAccountLabel,
  requireIntegrationAccessToken,
  updateIntegrationActivity,
} from "@/lib/integrations/connection";
import {
  getOAuthIntegrationProvider,
  isCustomerIntegrationId,
} from "@/lib/integrations/catalog";
import { logError } from "@/lib/logger";
import { prisma } from "@/lib/prisma";
import { withTenantRoute } from "@/lib/route-tenant";
import { requireSystemAdmin } from "@/lib/system-access";

type Context = { params: Promise<{ id: string }> };

/**
 * Test a connection on the Settings integrations card.
 *
 * This answered 501 "Live MCP probes require approved provider credentials and
 * an external target" for every connection, which is the phrasing the genuinely
 * gated stubs use, and it was wrong twice over. Nothing enabled it at any
 * configuration, so a workspace reading it went hunting for a setting that does
 * not exist. And it was answering for the OAuth vendors too, whose tokens this
 * tree can already spend: the OAuth callback calls
 * `fetchIntegrationAccountLabel` on the way in, so the product has had a real
 * per-provider identity probe the whole time and simply never offered it here.
 *
 * So the two cases split:
 *
 *   - An OAuth connection (Google Drive, Contacts, Calendar, Vimeo) is tested
 *     for real. Refresh the token if it is due, read the account label back
 *     from the provider, and write the outcome to the row so the status pill,
 *     Last error and Last connected lines all reflect what just happened.
 *
 *   - A custom MCP server needs an MCP client to probe, and this tree does not
 *     have one: no @modelcontextprotocol/sdk dependency, no module wrapping it,
 *     and nothing that reads a connection's tool catalog. That is not built,
 *     and the refusal now says so instead of blaming credentials.
 */
async function POSTInner(_request: Request, { params }: Context) {
  const auth = await requireSystemAdmin();
  if (auth instanceof NextResponse) return auth;

  const { id } = await params;
  // findFirst so the tenant extension scopes it: existence and ownership in
  // one query, exactly as the sibling [id] route does.
  const connection = await prisma.tenantIntegration.findFirst({
    where: { id },
    select: { id: true, slug: true, provider: true, authType: true },
  });
  if (!connection) {
    return NextResponse.json({ error: "Connection not found" }, { status: 404 });
  }

  // The OAuth callback writes the provider id into both columns; slug is the
  // one findIntegrationConnection prefers, so read it first.
  const candidate = isCustomerIntegrationId(connection.slug)
    ? connection.slug
    : isCustomerIntegrationId(connection.provider)
      ? connection.provider
      : null;
  const provider = candidate ? getOAuthIntegrationProvider(candidate) : null;

  if (connection.authType !== "oauth" || !provider) {
    return NextResponse.json(
      {
        error:
          "Testing a custom MCP server is not built yet. Only the one-click vendor connections above can be tested.",
      },
      { status: 501 },
    );
  }

  try {
    const accessToken = await requireIntegrationAccessToken(provider.id);
    const accountLabel = await fetchIntegrationAccountLabel(
      provider.id,
      accessToken,
    );
    if (!accountLabel) {
      // readOptionalJson swallows a non-ok response, so a revoked or scoped-out
      // token arrives here as null rather than as a throw. Either way the
      // provider did not answer for this account, which is a failed test.
      throw new Error(`${provider.name} did not confirm the connected account`);
    }
    await updateIntegrationActivity({ providerId: provider.id });
    return NextResponse.json({ ok: true, status: "connected", accountLabel });
  } catch (error) {
    const message =
      error instanceof Error
        ? error.message
        : `${provider.name} could not be reached`;
    await updateIntegrationActivity({ providerId: provider.id, error: message });
    logError(
      { route: "POST integration connection test", provider: provider.id },
      error,
    );
    return NextResponse.json(
      { ok: false, status: "error", error: message },
      { status: 502 },
    );
  }
}

export const POST = withTenantRoute(POSTInner);
export const runtime = "nodejs";
