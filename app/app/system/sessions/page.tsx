import { SessionsManager } from "@/components/system/SessionsManager";
import { runPageInTenantScope } from "@/lib/page-tenant";
import { requireSystemPageAdmin } from "@/lib/system-page";

export const metadata = { title: "Signed-in Devices · Production Engine" };

async function Body() {
  return <SessionsManager />;
}

export default async function Page() {
  await requireSystemPageAdmin();
  return runPageInTenantScope(Body);
}
