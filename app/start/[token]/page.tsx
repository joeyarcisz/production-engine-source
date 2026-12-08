import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { findDealMemoToken, findOpenW9Token, getCrewStartPacketStatus } from "@/lib/crew-start-packet";
import { prisma } from "@/lib/prisma";
import { resolveCrewStartPacketToken } from "@/lib/public-tokens";
import { withTenant } from "@/lib/tenant-context";
import { brandPageMetadata, getWorkspaceBrand } from "@/lib/tenant-branding";
import CrewStartPacketForm, { type StartPacketContact } from "./CrewStartPacketForm";

export const dynamic = "force-dynamic";

const STATIC_METADATA = { robots: { index: false, follow: false } } as const;

export async function generateMetadata({
  params,
}: {
  params: Promise<{ token: string }>;
}): Promise<Metadata> {
  const { token } = await params;
  const resolved = await resolveCrewStartPacketToken(token);
  if (!resolved) return STATIC_METADATA;
  // A closed or deleted job's link 404s, so its title must not name the
  // workspace either: answer exactly as for a token that never existed.
  const brand = await withTenant({ tenantId: resolved.tenantId }, async () => {
    const open = await prisma.projectCrew.findFirst({
      where: { id: resolved.projectCrewId, projectId: resolved.projectId, project: { deletedAt: null } },
      select: { id: true },
    });
    return open ? getWorkspaceBrand() : null;
  });
  if (!brand) return STATIC_METADATA;
  return { ...brandPageMetadata(brand, "Get started"), ...STATIC_METADATA };
}

export default async function CrewStartPacketPage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;
  // PE seam: public page. The token resolves the tenant (lib/public-tokens);
  // every read below runs inside that tenant's scope.
  const link = await resolveCrewStartPacketToken(token);
  if (!link) notFound();

  const { brand, line, status, dealMemoToken, w9Token } = await withTenant(
    { tenantId: link.tenantId },
    async () => {
      const [brand, line] = await Promise.all([
        getWorkspaceBrand(),
        // A closed or deleted job's link 404s (the job's deletedAt, stamped by
        // Close and by Delete). Reopening the job serves it again.
        prisma.projectCrew.findFirst({
          where: { id: link.projectCrewId, projectId: link.projectId, project: { deletedAt: null } },
          select: {
            name: true,
            role: true,
            project: { select: { name: true } },
            crewMember: { select: { personId: true } },
            contactPhone: true,
            mailingStreet: true,
            mailingCity: true,
            mailingState: true,
            mailingZip: true,
            emergencyContactName: true,
            emergencyContactPhone: true,
          },
        }),
      ]);
      if (!line) return { brand, line: null, status: null, dealMemoToken: null, w9Token: null };
      const [status, dealMemoToken, w9Token] = await Promise.all([
        getCrewStartPacketStatus(link.projectCrewId),
        findDealMemoToken(link.projectCrewId),
        line.crewMember?.personId ? findOpenW9Token(line.crewMember.personId) : Promise.resolve(null),
      ]);
      return { brand, line, status, dealMemoToken, w9Token };
    },
  );
  if (!line || !status) notFound();

  const contact: StartPacketContact = {
    phone: line.contactPhone,
    mailingStreet: line.mailingStreet,
    mailingCity: line.mailingCity,
    mailingState: line.mailingState,
    mailingZip: line.mailingZip,
    emergencyContactName: line.emergencyContactName,
    emergencyContactPhone: line.emergencyContactPhone,
  };

  return (
    <main className="min-h-screen bg-black px-4 py-10 text-steel">
      <div className="mx-auto max-w-xl">
        <div className="mb-8">
          <div className="flex items-center gap-3">
            {brand.logoUrl ? <img src={brand.logoUrl} alt="" className="h-8 w-auto object-contain" /> : null}
            <span className="font-heading text-[11px] uppercase tracking-[0.16em] text-muted">
              {brand.companyName}
            </span>
          </div>
          {/* Decorative only: accentColor is a sanitized color token. */}
          {brand.accentColor ? (
            <span aria-hidden="true" className="mt-3 block h-[3px] w-12" style={{ backgroundColor: brand.accentColor }} />
          ) : null}
        </div>
        <section className="border border-card-border bg-card/40 p-5">
          <h1 className="font-heading text-xl uppercase tracking-widest text-white">Get started</h1>
          <p className="mt-2 text-sm text-chrome">
            {line.name}, {line.role} on {line.project.name}. {status.doneCount} of {status.total} done.
          </p>

          <ol className="mt-5 space-y-3">
            <li className="border border-card-border p-4">
              <p className="text-sm text-white">1. Deal memo</p>
              {status.dealMemo === "signed" ? (
                <p className="mt-1 text-xs text-emerald-400">Signed.</p>
              ) : status.dealMemo === "to_sign" && dealMemoToken ? (
                <a
                  href={`/d/${dealMemoToken}`}
                  className="mt-2 inline-flex min-h-11 items-center border border-card-border px-4 text-xs uppercase tracking-widest text-white"
                >
                  Review and sign
                </a>
              ) : (
                <p className="mt-1 text-xs text-muted">Not ready yet.</p>
              )}
            </li>
            <li className="border border-card-border p-4">
              <p className="text-sm text-white">2. W-9</p>
              {status.w9 === "on_file" ? (
                <p className="mt-1 text-xs text-emerald-400">On file.</p>
              ) : status.w9 === "requested" && w9Token ? (
                <a
                  href={`/w9/${w9Token}`}
                  className="mt-2 inline-flex min-h-11 items-center border border-card-border px-4 text-xs uppercase tracking-widest text-white"
                >
                  Upload your W-9
                </a>
              ) : (
                <p className="mt-1 text-xs text-muted">Your producer will send this.</p>
              )}
            </li>
            <li className="border border-card-border p-4">
              <p className="text-sm text-white">3. Contact details</p>
              <CrewStartPacketForm token={token} contact={contact} submitted={status.contact === "done"} />
            </li>
          </ol>
        </section>
      </div>
    </main>
  );
}
