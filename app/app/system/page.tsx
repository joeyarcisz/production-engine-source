import Link from "next/link";
import { AdminPaperPage } from "@/components/admin/AdminPaper";
import { runPageInTenantScope } from "@/lib/page-tenant";
import { requireSystemPageAdmin } from "@/lib/system-page";

export const metadata = { title: "Company settings · Production Engine" };

async function Body() {
  const cards = [
    [
      "Users",
      "Who can sign in, their roles, seats, and pending invites.",
      "/app/system/users",
    ],
    [
      "Signed-in Devices",
      "See who is signed in and sign out a lost or old device.",
      "/app/system/sessions",
    ],
    [
      "Import",
      "Load your existing vendor list and location list from a spreadsheet.",
      "/app/system/import",
    ],
    [
      "Company Profile",
      "Set your company name, locale, and money defaults.",
      "/app/system/workspace",
    ],
    [
      "Integrations",
      "Connect other tools and see which ones are switched on.",
      "/app/system/integrations",
    ],
    [
      "Account",
      "Change your own password and review your signed-in identity.",
      "/app/account",
    ],
  ];
  return (
    <AdminPaperPage width="standard">
      <p className="text-xs uppercase tracking-widest text-muted">Company Settings</p>
      <h1 className="mt-2 text-3xl font-semibold">Company Settings</h1>
      <div className="mt-8 grid gap-4 md:grid-cols-2">
        {cards.map(([title, copy, href]) => (
          <Link
            key={href}
            href={href}
            className="rounded-lg border border-white/10 p-5 hover:border-white/25"
          >
            <h2 className="font-semibold">{title}</h2>
            <p className="mt-2 text-sm text-chrome">{copy}</p>
          </Link>
        ))}
      </div>
    </AdminPaperPage>
  );
}
export default async function Page() {
  await requireSystemPageAdmin();
  return runPageInTenantScope(Body);
}
