import { redirect } from "next/navigation";

// This folder only holds per-item routes. The section itself is the "callsheets" tab
// on the project page, so the bare folder address opens that tab.
export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  redirect(`/app/production/projects/${id}?tab=callsheets`);
}
