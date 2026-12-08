import { redirect } from "next/navigation";
/**
 * Cast members are edited from their own record, which carries the edit dialog
 * and PATCHes the cast member directly. The donor routes that form; this URL
 * resolves to the record so the donor's edit link lands on the page that owns
 * the edit rather than a 404.
 */
export default async function EditCastMemberRoute({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  redirect(`/app/production/cast/${id}`);
}
