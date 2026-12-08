import { redirect } from "next/navigation";

/** Backward-compatible alias for the donor Cinematography AI work surface. */
export default async function CinematographyPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  redirect(`/app/production/projects/${id}/cinematography-ai`);
}
