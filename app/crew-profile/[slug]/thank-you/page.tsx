import type { Metadata } from "next";
import Link from "next/link";
import ConfirmationHeading from "./ConfirmationHeading";
import { prisma } from "@/lib/prisma";
import { withTenant } from "@/lib/tenant-context";

export const metadata: Metadata = {
  title: "Crew Info Submitted",
  robots: { index: false, follow: false },
};

// PE seam: branded per workspace, same resolution as the form page.
async function companyNameForSlug(slug: string): Promise<string> {
  const tenant = await prisma.tenant.findUnique({
    where: { slug },
    select: { id: true, name: true },
  });
  if (!tenant) return "Production Engine";
  const config = await withTenant({ tenantId: tenant.id }, () =>
    prisma.tenantConfig.findFirst({ select: { companyName: true } })
  );
  return config?.companyName ?? tenant.name;
}

export default async function CrewProfileThankYouPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const company = await companyNameForSlug(slug);
  return (
    <div className="min-h-screen bg-black text-steel font-[family-name:var(--font-body)] flex flex-col">
      <nav className="border-b border-card-border">
        <div className="max-w-7xl mx-auto px-6 py-4 flex items-center gap-3">
          <span className="font-[family-name:var(--font-heading)] font-bold text-sm tracking-[0.18em] uppercase">
            {company}
          </span>
        </div>
      </nav>

      <main
        id="main-content"
        className="flex-1 w-full max-w-md mx-auto px-6 py-16 sm:py-24 text-center"
      >
        <div
          className="mx-auto mb-8 flex h-14 w-14 items-center justify-center rounded-full border border-steel/40 text-steel"
          aria-hidden="true"
        >
          <svg
            width="26"
            height="26"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="M20 6 9 17l-5-5" />
          </svg>
        </div>
        <ConfirmationHeading className="font-[family-name:var(--font-heading)] font-bold text-3xl uppercase text-white mb-4 leading-tight">
          Thanks, your crew info was submitted.
        </ConfirmationHeading>
        <p className="text-chrome text-sm leading-relaxed">
          We have your details. No further action is needed; the team will be
          in touch when there is a fit.
        </p>
        <div className="mt-10">
          <Link
            href="/"
            className="inline-block border border-card-border text-steel px-6 py-3 rounded-sm font-[family-name:var(--font-heading)] uppercase tracking-widest text-xs font-bold hover:border-steel transition-colors"
          >
            Back to home
          </Link>
        </div>
      </main>

      <footer className="border-t border-card-border bg-card">
        <div className="max-w-7xl mx-auto px-6 py-6 text-xs text-muted text-center">
          {company}
        </div>
      </footer>
    </div>
  );
}
