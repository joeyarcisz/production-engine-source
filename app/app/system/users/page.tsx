import { UsersManager } from "@/components/system/UsersManager";
import { runPageInTenantScope } from "@/lib/page-tenant";
import { requireSystemPageAdmin } from "@/lib/system-page";

export const metadata = { title: "Users · Production Engine" };

async function Body() {
  return <UsersManager />;
}
export default async function Page() {
  await requireSystemPageAdmin();
  return runPageInTenantScope(Body);
}
