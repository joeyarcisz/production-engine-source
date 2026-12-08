import { notFound, redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { runPageInTenantScope } from "@/lib/page-tenant";
import CastMemberDetailClient from "./CastMemberDetailClient";

export const metadata = { title: "Cast member · Production Engine" };

export const dynamic = "force-dynamic";

/**
 * CastMemberDetailClient reads the id from useParams and fetches
 * /api/production/cast/[id] itself, so this page never looked at the id at
 * all and a stale one rendered an empty profile. Existence is resolved here.
 * Absent and another tenant's id both answer 404, because findFirst carries the
 * tenant filter, so the server genuinely cannot tell the caller which it was.
 */
export default async function CastMemberDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  // Wrapped in an object so "record absent" cannot be mistaken for
  // runPageInTenantScope's "no session" null.
  const scoped = await runPageInTenantScope(async () => ({
    castMember: await prisma.castMember.findFirst({ where: { id }, select: { id: true } }),
  }));
  if (!scoped) redirect("/sign-in");
  if (!scoped.castMember) notFound();
  return <CastMemberDetailClient />;
}
