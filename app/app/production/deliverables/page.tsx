import DeliverablesClient from "./DeliverablesClient";

export const metadata = { title: "Deliverables · Production Engine" };

async function DeliverablesPage() {
  return <DeliverablesClient />;
}

/** PE page seam: donor body runs verbatim inside the tenant scope. */
export default async function DeliverablesPageScoped(
  ...args: Parameters<typeof DeliverablesPage>
) {
  const { runPageInTenantScope } = await import("@/lib/page-tenant");
  const rendered = await runPageInTenantScope(() => DeliverablesPage(...args));
  if (rendered === null) {
    const { redirect } = await import("next/navigation");
    redirect("/sign-in");
  }
  return rendered;
}
