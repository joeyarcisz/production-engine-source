import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { encryptCredentials } from "@/lib/mcp-credentials";
import { withTenantRoute } from "@/lib/route-tenant";
import { integrationSlug, requireSystemAdmin, validRemoteUrl } from "@/lib/system-access";
import { zodMessage } from "@/lib/zod-message";

const schema = z.object({
  name: z.string().trim().min(1).max(120),
  serverUrl: z.string().trim().min(1),
  transport: z.enum(["http", "sse"]).default("http"),
  authType: z.enum(["none", "bearer"]).default("none"),
  bearerToken: z.string().trim().min(1).optional(),
}).refine((value) => value.authType !== "bearer" || Boolean(value.bearerToken), {
  message: "Bearer token is required",
  path: ["bearerToken"],
});

function view(row: {
  id: string; name: string; slug: string; transport: string; serverUrl: string | null;
  authType: string; status: string; lastError: string | null; lastTestedAt: Date | null;
  createdAt: Date; metadata: unknown;
}) {
  const metadata = row.metadata && typeof row.metadata === "object" && !Array.isArray(row.metadata)
    ? row.metadata as Record<string, unknown>
    : {};
  return {
    id: row.id,
    name: row.name,
    slug: row.slug,
    transport: row.transport,
    serverUrl: row.serverUrl ?? "",
    authType: row.authType,
    oauthProvider: typeof metadata.oauthProvider === "string" ? metadata.oauthProvider : null,
    status: row.status,
    lastError: row.lastError,
    lastConnectedAt: row.lastTestedAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
    tools: Array.isArray(metadata.tools) ? metadata.tools : [],
  };
}

async function GETInner() {
  const auth = await requireSystemAdmin();
  if (auth instanceof NextResponse) return auth;
  const rows = await prisma.tenantIntegration.findMany({
    orderBy: { createdAt: "desc" },
  });
  return NextResponse.json(rows.map(view));
}

async function POSTInner(request: Request) {
  const auth = await requireSystemAdmin();
  if (auth instanceof NextResponse) return auth;
  const parsed = schema.safeParse(await request.json());
  if (!parsed.success) {
    return NextResponse.json({ error: zodMessage(parsed.error) }, { status: 400 });
  }
  if (!validRemoteUrl(parsed.data.serverUrl)) {
    return NextResponse.json({ error: "Server URL must use https" }, { status: 400 });
  }
  const base = integrationSlug(parsed.data.name) || "custom";
  let slug = base;
  let suffix = 1;
  while (await prisma.tenantIntegration.findFirst({ where: { slug }, select: { id: true } })) {
    suffix += 1;
    slug = `${base}-${suffix}`;
  }
  const row = await prisma.tenantIntegration.create({
    data: {
      tenantId: auth.tenantId,
      name: parsed.data.name,
      slug,
      provider: "custom",
      transport: parsed.data.transport,
      serverUrl: parsed.data.serverUrl,
      authType: parsed.data.authType,
      encryptedCredentials: parsed.data.authType === "bearer"
        ? encryptCredentials({ bearerToken: parsed.data.bearerToken })
        : null,
      status: "disconnected",
      enabled: false,
      metadata: { oauthProvider: null, tools: [] },
    },
  });
  return NextResponse.json(view(row), { status: 201 });
}

export const GET = withTenantRoute(GETInner);
export const POST = withTenantRoute(POSTInner);
