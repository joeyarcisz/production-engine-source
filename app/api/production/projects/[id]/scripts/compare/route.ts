import { withTenantRoute } from "@/lib/route-tenant";
import { NextResponse } from "next/server";
import { authorizeRequest } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { logError } from "@/lib/logger";

interface RouteContext {
  params: Promise<{ id: string }>;
}

type DiffOp = "equal" | "add" | "remove";

interface DiffLine {
  op: DiffOp;
  text: string;
}

// Standard LCS-based line diff. Quadratic in line count, fine for short
// commercial scripts; if we ever stuff a feature screenplay in here we can
// swap for Myers without changing the route contract.
function diffLines(a: string[], b: string[]): DiffLine[] {
  const n = a.length;
  const m = b.length;
  const dp: number[][] = Array.from({ length: n + 1 }, () =>
    new Array(m + 1).fill(0),
  );
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      if (a[i] === b[j]) {
        dp[i][j] = dp[i + 1][j + 1] + 1;
      } else {
        dp[i][j] = Math.max(dp[i + 1][j], dp[i][j + 1]);
      }
    }
  }

  const result: DiffLine[] = [];
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (a[i] === b[j]) {
      result.push({ op: "equal", text: a[i] });
      i++;
      j++;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      result.push({ op: "remove", text: a[i] });
      i++;
    } else {
      result.push({ op: "add", text: b[j] });
      j++;
    }
  }
  while (i < n) result.push({ op: "remove", text: a[i++] });
  while (j < m) result.push({ op: "add", text: b[j++] });
  return result;
}

async function POST_inner(request: Request, { params }: RouteContext) {
  const authError = await authorizeRequest();
  if (authError) return authError;

  try {
    const { id } = await params;
    const body = await request.json();
    if (!body.aId || !body.bId) {
      return NextResponse.json(
        { error: "aId and bId required" },
        { status: 400 },
      );
    }

    const [a, b] = await Promise.all([
      prisma.script.findFirst({
        where: { id: body.aId, projectId: id },
        select: { id: true, version: true, content: true },
      }),
      prisma.script.findFirst({
        where: { id: body.bId, projectId: id },
        select: { id: true, version: true, content: true },
      }),
    ]);
    if (!a || !b) {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }

    const aLines = (a.content ?? "").split(/\r?\n/);
    const bLines = (b.content ?? "").split(/\r?\n/);
    const diff = diffLines(aLines, bLines);

    return NextResponse.json({
      a: { id: a.id, version: a.version },
      b: { id: b.id, version: b.version },
      diff,
    });
  } catch (error) {
    logError(
      { route: "POST /api/production/projects/[id]/scripts/compare" },
      error,
    );
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

// PE seam: the donor bodies run inside the tenant scope (lib/route-tenant).
export const POST = withTenantRoute(POST_inner);
