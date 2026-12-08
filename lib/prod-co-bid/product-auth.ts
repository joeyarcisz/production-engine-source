import { headers } from "next/headers";
import { NextResponse } from "next/server";

import { requireAdminUser, type SessionUser } from "@/lib/admin-auth";
import { resolveProductOrigin } from "./approval-links";

export async function currentHostServesProduct(): Promise<boolean> {
  try {
    const headerStore = await headers();
    return Boolean(
      resolveProductOrigin(
        headerStore.get("x-forwarded-host") ?? headerStore.get("host"),
      ),
    );
  } catch {
    return false;
  }
}

export async function requireProductApiUser(): Promise<SessionUser | NextResponse> {
  if (!(await currentHostServesProduct())) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }
  return requireAdminUser();
}
