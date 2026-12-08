import CalendarPageClient from "./CalendarPageClient";

export const metadata = { title: "Calendar · Production Engine" };

async function CalendarPage() {
  return <CalendarPageClient />;
}

/** PE page seam: donor body runs verbatim inside the tenant scope. */
export default async function CalendarPageScoped(...args: Parameters<typeof CalendarPage>) {
  const { runPageInTenantScope } = await import("@/lib/page-tenant");
  const rendered = await runPageInTenantScope(() => CalendarPage(...args));
  if (rendered === null) {
    const { redirect } = await import("next/navigation");
    redirect("/sign-in");
  }
  return rendered;
}
