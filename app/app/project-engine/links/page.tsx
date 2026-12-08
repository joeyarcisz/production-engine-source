import Link from "next/link";
import { prisma } from "@/lib/prisma";
import { buildShareUrl, isShareExpired } from "@/lib/share-tokens";
import { isViewTokenExpired } from "@/lib/estimate-portal";
import { looksLikeDataNote } from "@/lib/project-engine/lifecycle";
import { AdminPaperPage } from "@/components/admin/AdminPaper";
import LiveLinksTable, { type LinkRow } from "./LiveLinksTable";

export const metadata = { title: "Live links · Production Engine" };

function expiryLabel(date: Date | null): string {
  if (!date) return "Never expires";
  return date.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  });
}

function namesDiffer(a: string | null, b: string | null): boolean {
  return Boolean(a && b && a.trim().toLowerCase() !== b.trim().toLowerCase());
}

async function ProjectEngineLinksPage() {
  // All three queries auto-scope to the admin's tenant via the Prisma extension,
  // exactly like the Project Drafts list. Read-only: this view surfaces the
  // tokens that already exist, it does not mint or alter access.
  const [briefLinks, estimateLinks, teamLinks] = await Promise.all([
    prisma.brief.findMany({
      where: { shareToken: { not: null } },
      orderBy: { updatedAt: "desc" },
      select: {
        id: true,
        title: true,
        clientName: true,
        shareToken: true,
        shareExpiresAt: true,
      },
    }),
    prisma.estimate.findMany({
      where: { viewToken: { not: null } },
      orderBy: { updatedAt: "desc" },
      select: {
        id: true,
        estimateNumber: true,
        title: true,
        viewToken: true,
        viewTokenExpiresAt: true,
        viewMode: true,
        contact: { select: { name: true } },
        bidScenarios: {
          take: 1,
          select: {
            brief: {
              select: {
                id: true,
                title: true,
                clientName: true,
                primaryContactName: true,
                contact: { select: { name: true } },
              },
            },
          },
        },
        scopeSnapshots: {
          take: 1,
          select: {
            brief: {
              select: {
                id: true,
                title: true,
                clientName: true,
                primaryContactName: true,
                contact: { select: { name: true } },
              },
            },
          },
        },
      },
    }),
    prisma.estimate.findMany({
      where: { shareToken: { not: null } },
      orderBy: { updatedAt: "desc" },
      select: {
        id: true,
        estimateNumber: true,
        title: true,
        shareToken: true,
        shareExpiresAt: true,
        bidScenarios: {
          take: 1,
          select: {
            brief: {
              select: {
                id: true,
                title: true,
                clientName: true,
                primaryContactName: true,
                contact: { select: { name: true } },
              },
            },
          },
        },
        scopeSnapshots: {
          take: 1,
          select: {
            brief: {
              select: {
                id: true,
                title: true,
                clientName: true,
                primaryContactName: true,
                contact: { select: { name: true } },
              },
            },
          },
        },
      },
    }),
  ]);

  const internalRows: LinkRow[] = briefLinks.map((b) => ({
    id: `brief-${b.id}`,
    kind: "internal",
    headline: b.title,
    url: buildShareUrl("scope-packet-review", b.shareToken!),
    revokeEndpoint: `/api/scope-engine/briefs/${b.id}/share`,
    exposes:
      "Full brief breakdown: raw client brief, client contact details, asset inventory, and all risks and assumptions. Do not forward to clients.",
    expiresLabel: expiryLabel(b.shareExpiresAt),
    expired: isShareExpired(b.shareExpiresAt),
    dealLabel: b.title,
    dealHref: `/app/project-engine/briefs/${b.id}`,
    detailLabel: null,
    driftReason: looksLikeDataNote(b.clientName)
      ? "Deal client name carries an unresolved note, verify before sharing"
      : null,
  }));

  const clientRows: LinkRow[] = estimateLinks.map((e) => {
    const brief = e.bidScenarios[0]?.brief ?? e.scopeSnapshots[0]?.brief ?? null;
    // Compare the estimate contact (a person) against the deal's known client
    // person, not the company clientName, so the badge means something. When
    // the deal has no recorded client person we cannot tell, so we do not flag.
    const dealClientPerson = brief?.primaryContactName ?? brief?.contact?.name ?? null;
    const contactDrift =
      Boolean(e.contact?.name) && namesDiffer(e.contact!.name, dealClientPerson);
    const drift =
      looksLikeDataNote(brief?.clientName ?? null) ||
      looksLikeDataNote(brief?.title ?? null)
        ? "Deal client name carries an unresolved note, verify before sharing"
        : contactDrift
          ? `Estimate contact "${e.contact!.name}" does not match the deal contact "${dealClientPerson}"`
          : !brief && looksLikeDataNote(e.title)
            ? "Estimate name carries an unresolved note, verify before sharing"
            : null;
    return {
      id: `estimate-${e.id}`,
      kind: "client",
      headline: `${e.estimateNumber} · ${e.title}`,
      url: buildShareUrl("estimate", e.viewToken!),
      revokeEndpoint: `/api/estimates/${e.id}/view-token`,
      exposes: `Priced line items for one scenario, shown to the client at ${e.viewMode === "SUMMARY" ? "category-subtotal (Summary)" : "full line-item (Detailed)"} level.`,
      expiresLabel: expiryLabel(e.viewTokenExpiresAt),
      expired: isViewTokenExpired(e.viewTokenExpiresAt),
      dealLabel: brief?.title ?? "Standalone estimate (no linked deal)",
      dealHref: brief
        ? `/app/project-engine/briefs/${brief.id}`
        : `/app/estimates/${e.id}`,
      detailLabel: e.viewMode === "SUMMARY" ? "Summary" : "Detailed",
      driftReason: drift,
    };
  });

  const teamRows: LinkRow[] = teamLinks.map((e) => {
    const brief = e.bidScenarios[0]?.brief ?? e.scopeSnapshots[0]?.brief ?? null;
    const drift =
      looksLikeDataNote(brief?.clientName ?? null) || looksLikeDataNote(brief?.title ?? null)
        ? "Deal client name carries an unresolved note, verify before sharing"
        : !brief && looksLikeDataNote(e.title)
          ? "Estimate name carries an unresolved note, verify before sharing"
          : null;
    return {
      id: `estimate-team-${e.id}`,
      kind: "team",
      headline: `${e.estimateNumber} · ${e.title}`,
      url: buildShareUrl("estimate-review", e.shareToken!),
      revokeEndpoint: `/api/estimates/${e.id}/share`,
      exposes:
        "Every line with its cost, markup and bill rate, for teammates checking the numbers. Read-only: it cannot accept the estimate.",
      expiresLabel: expiryLabel(e.shareExpiresAt),
      expired: isShareExpired(e.shareExpiresAt),
      dealLabel: brief?.title ?? "Standalone estimate (no linked deal)",
      dealHref: brief
        ? `/app/project-engine/briefs/${brief.id}`
        : `/app/estimates/${e.id}`,
      detailLabel: null,
      driftReason: drift,
    };
  });

  return (
    <AdminPaperPage width="wide">
      <header className="border border-card-border bg-card p-4">
        <div className="flex flex-wrap items-start justify-between gap-5">
          <div>
            <h1 className="font-[family-name:var(--font-heading)] text-2xl uppercase tracking-widest text-steel">
              Live links
            </h1>
            <p className="mt-1 max-w-3xl text-xs text-muted">
              Every public link to a bid or an estimate that is still outstanding. Scope-review and team-review links show private client details and your costs, so keep them internal; client portals show pricing. Revoke any of them here. Links to call sheets, budgets and other production pages are on each project.
            </p>
          </div>
          <Link
            href="/app/project-engine"
            className="border border-card-border px-4 py-2 text-[10px] uppercase tracking-widest text-steel transition-colors hover:border-steel"
          >
            ← Pipeline
          </Link>
        </div>
      </header>

      <LiveLinksTable internalRows={internalRows} teamRows={teamRows} clientRows={clientRows} />
    </AdminPaperPage>
  );
}


/** PE page seam: donor body runs verbatim inside the tenant scope. */
export default async function ProjectEngineLinksPageScoped(
  ...args: Parameters<typeof ProjectEngineLinksPage>
) {
  const { runPageInTenantScope } = await import("@/lib/page-tenant");
  const rendered = await runPageInTenantScope(() => ProjectEngineLinksPage(...args));
  if (rendered === null) {
    const { redirect } = await import("next/navigation");
    redirect("/sign-in");
  }
  return rendered;
}
