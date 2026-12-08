import { notFound, redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { runPageInTenantScope } from "@/lib/page-tenant";
import EstimateBuilder from "../EstimateBuilder";

export const metadata = { title: "Estimate · Production Engine" };

export const dynamic = "force-dynamic";

/**
 * The builder itself is a client component that fetches /api/estimates/[id],
 * so a stale bookmark used to render the whole editor shell around nothing.
 * Resolve existence on the server first: absent and "belongs to another
 * tenant" both come back empty (findFirst carries the tenant filter) and both
 * answer 404, so the response never reveals that an id exists elsewhere.
 */
export default async function EditEstimatePage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  // The wrapper object matters: a bare findFirst returning null would be
  // indistinguishable from runPageInTenantScope's own "no session" null.
  const scoped = await runPageInTenantScope(async () => ({
    estimate: await prisma.estimate.findFirst({ where: { id }, select: { id: true } }),
  }));
  if (!scoped) redirect("/sign-in");
  if (!scoped.estimate) notFound();
  return <EstimateBuilder id={id} />;
}
