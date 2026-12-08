/**
 * Donor-compatible redirect keeps promote-handoff and estimate links working.
 */
import { redirect } from "next/navigation";

export default async function ProjectStubRedirect({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  redirect(`/app/production/projects/${id}`);
}
