import { notFound } from "next/navigation";
import { isCreativeDetailKind } from "../kinds";
import CreativeDetailClient from "./CreativeDetailClient";

export const metadata = { title: "Creative detail · Production Engine" };

async function CreativeDetailPage({
  params,
}: {
  params: Promise<{ id: string; kind: string }>;
}) {
  const { id, kind } = await params;

  if (!isCreativeDetailKind(kind)) notFound();

  return <CreativeDetailClient projectId={id} kind={kind} />;
}

/** PE page seam: donor body runs verbatim inside the tenant scope. */
export default async function CreativeDetailPageScoped(
  ...args: Parameters<typeof CreativeDetailPage>
) {
  const { runPageInTenantScope } = await import("@/lib/page-tenant");
  const rendered = await runPageInTenantScope(() => CreativeDetailPage(...args));
  if (rendered === null) {
    const { redirect } = await import("next/navigation");
    redirect("/sign-in");
  }
  return rendered;
}
