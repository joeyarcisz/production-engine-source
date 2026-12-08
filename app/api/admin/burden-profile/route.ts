import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { withTenantRoute } from "@/lib/route-tenant";
import { requireSystemAdmin } from "@/lib/system-access";
import { zodMessage } from "@/lib/zod-message";

const schema = z.object({
  enabled: z.boolean(),
  payrollFringePercent: z.number().min(0).max(100),
  workersCompPercent: z.number().min(0).max(100),
  healthWelfarePercent: z.number().min(0).max(100),
});

const percent = (bps: number) => bps / 100;
const bps = (value: number) => Math.round(value * 100);

async function GETInner() {
  const auth = await requireSystemAdmin();
  if (auth instanceof NextResponse) return auth;
  const profile = await prisma.burdenProfile.findFirst();
  return NextResponse.json({
    enabled: profile?.enabled ?? false,
    payrollFringePercent: percent(profile?.payrollFringeBps ?? 0),
    workersCompPercent: percent(profile?.workersCompBps ?? 0),
    healthWelfarePercent: percent(profile?.healthWelfareBps ?? 0),
  });
}

async function PUTInner(request: Request) {
  const auth = await requireSystemAdmin();
  if (auth instanceof NextResponse) return auth;
  const parsed = schema.safeParse(await request.json());
  if (!parsed.success) {
    return NextResponse.json({ error: zodMessage(parsed.error) }, { status: 400 });
  }
  const profile = await prisma.burdenProfile.upsert({
    where: { tenantId: auth.tenantId },
    update: {
      enabled: parsed.data.enabled,
      payrollFringeBps: bps(parsed.data.payrollFringePercent),
      workersCompBps: bps(parsed.data.workersCompPercent),
      healthWelfareBps: bps(parsed.data.healthWelfarePercent),
    },
    create: {
      tenantId: auth.tenantId,
      enabled: parsed.data.enabled,
      payrollFringeBps: bps(parsed.data.payrollFringePercent),
      workersCompBps: bps(parsed.data.workersCompPercent),
      healthWelfareBps: bps(parsed.data.healthWelfarePercent),
    },
  });
  return NextResponse.json({
    enabled: profile.enabled,
    payrollFringePercent: percent(profile.payrollFringeBps),
    workersCompPercent: percent(profile.workersCompBps),
    healthWelfarePercent: percent(profile.healthWelfareBps),
  });
}

export const GET = withTenantRoute(GETInner);
export const PUT = withTenantRoute(PUTInner);
