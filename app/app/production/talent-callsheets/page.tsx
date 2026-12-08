import TalentCallSheetsClient from "./TalentCallSheetsClient";

export const metadata = { title: "Talent call sheets · Production Engine" };

function TalentCallSheetsPage() {
  return <TalentCallSheetsClient />;
}

/** PE page seam: donor body runs verbatim inside the tenant scope. */
export default async function TalentCallSheetsPageScoped(
  ...args: Parameters<typeof TalentCallSheetsPage>
) {
  const { runPageInTenantScope } = await import("@/lib/page-tenant");
  const rendered = await runPageInTenantScope(() => TalentCallSheetsPage(...args));
  if (rendered === null) {
    const { redirect } = await import("next/navigation");
    redirect("/sign-in");
  }
  return rendered;
}
