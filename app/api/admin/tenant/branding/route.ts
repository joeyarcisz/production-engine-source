import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { withTenantRoute } from "@/lib/route-tenant";
import { requireAdminUser } from "@/lib/admin-auth";

async function GETInner() {
  const auth = await requireAdminUser();
  if (auth instanceof NextResponse) return auth;

  const config = await prisma.tenantConfig.findFirst({
    select: {
      companyName: true,
      legalName: true,
      homeMarket: true,
      logoUrl: true,
      primaryColor: true,
    },
  });
  return config
    ? NextResponse.json(config)
    : NextResponse.json(
        { error: "Workspace configuration is missing" },
        { status: 404 },
      );
}

export const GET = withTenantRoute(GETInner);
