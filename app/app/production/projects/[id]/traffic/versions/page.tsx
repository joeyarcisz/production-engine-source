import { redirect } from "next/navigation";
/**
 * `/app/production/projects/[id]/traffic/versions` had no segment page, so a
 * producer who trimmed a deliverable id off the URL, or who learned the
 * cross-project `/app/traffic/versions` route and tried the project-scoped
 * shape of it, got a 404.
 *
 * The project's versions index already exists: `../traffic` is the Post tab's
 * versions view, it lists every deliverable on the project with its version
 * matrix and a link into the per-deliverable detail page. Redirecting here
 * lands the producer on that list instead of standing up a second page that
 * would say the same thing in a thinner way.
 */
export default async function ProjectTrafficVersionsIndex({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  redirect(`/app/production/projects/${id}/traffic`);
}
