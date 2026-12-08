import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAdminUser } from "@/lib/admin-auth";

export async function requireSystemAdmin(
  options: { ownerOnly?: boolean } = {},
) {
  const auth = await requireAdminUser({ adminOnly: true });
  if (auth instanceof NextResponse) return auth;
  if (options.ownerOnly) {
    const membership = await prisma.membership.findFirst({
      where: { clerkUserId: auth.id },
      select: { role: true },
    });
    if (membership?.role !== "OWNER") {
      return NextResponse.json(
        { error: "Owner access required" },
        { status: 403 },
      );
    }
  }
  return auth;
}

export function integrationSlug(input: string) {
  return input
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);
}

export function validRemoteUrl(value: string) {
  try {
    const url = new URL(value);
    return url.protocol === "https:";
  } catch {
    return false;
  }
}
