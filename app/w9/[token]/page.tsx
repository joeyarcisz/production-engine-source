import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { W9RequestStatus } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { withTenant } from "@/lib/tenant-context";
import { getTenantTimeZone } from "@/lib/tenant-timezone";
import { getWorkspaceBrand, brandPageMetadata } from "@/lib/tenant-branding";
import { resolveW9Token } from "@/lib/public-tokens";
import { isW9RequestExpired } from "@/lib/w9-requests";
import W9UploadForm from "./W9UploadForm";

export const dynamic = "force-dynamic";

const STATIC_METADATA = { robots: { index: false, follow: false } } as const;

// resolveW9Token is a plain findUnique with no side effects, so resolving it
// again here for the tab title costs a second read, not a second "viewed"
// stamp (that update happens in the page body, on REQUESTED status only).
export async function generateMetadata({
  params,
}: {
  params: Promise<{ token: string }>;
}): Promise<Metadata> {
  const { token } = await params;
  const resolved = await resolveW9Token(token);
  if (!resolved) return STATIC_METADATA;
  const brand = await withTenant({ tenantId: resolved.tenantId }, () =>
    getWorkspaceBrand(),
  );
  return { ...brandPageMetadata(brand, "Upload W-9"), ...STATIC_METADATA };
}

/**
 * `expiresAt` is a real instant, so the calendar day it falls on depends on
 * the zone it is read in. With no zone it took the serverless region's, and a
 * crew member deciding whether they still had time to upload was shown a day
 * that was not the producer's.
 *
 * The zone is a parameter rather than the ambient render scope because these
 * two labels are built in the page body, outside every withTenant callback on
 * this page. Same shape as app/estimate/[token]/page.tsx.
 */
function dateLabel(value: Date | null, timeZone: string): string {
  if (!value) return "";
  return new Intl.DateTimeFormat("en-US", {
    month: "long",
    day: "numeric",
    year: "numeric",
    timeZone,
  }).format(value);
}

function StatusShell({
  title,
  body,
  companyName,
  logoUrl,
  accentColor,
}: {
  title: string;
  body?: string;
  companyName: string;
  logoUrl: string | null;
  accentColor: string | null;
}) {
  return (
    <main className="min-h-screen bg-black px-4 py-10 text-steel">
      <div className="mx-auto max-w-xl">
        <div className="mb-8">
          <div className="flex items-center gap-3">
            {logoUrl ? (
              <img src={logoUrl} alt="" className="h-8 w-auto object-contain" />
            ) : null}
            <span className="font-heading text-[11px] uppercase tracking-[0.16em] text-muted">
              {companyName}
            </span>
          </div>
          {/* Decorative only: accentColor is a sanitized color TOKEN, never
              used as text or button fill, since there is no contrast check
              against an arbitrary tenant color. */}
          {accentColor ? (
            <span
              aria-hidden="true"
              className="mt-3 block h-[3px] w-12"
              style={{ backgroundColor: accentColor }}
            />
          ) : null}
        </div>
        <section className="border border-card-border bg-card/40 p-5">
          <h1 className="font-heading text-xl uppercase tracking-widest text-white">
            {title}
          </h1>
          {body ? (
            <p className="mt-3 text-sm leading-relaxed text-chrome">{body}</p>
          ) : null}
        </section>
      </div>
    </main>
  );
}

export default async function W9UploadPage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;
  // PE seam: public page: the token resolves the tenant (lib/public-tokens);
  // all further DB work runs inside that tenant's scope.
  const resolved = await resolveW9Token(token);
  if (!resolved) notFound();
  const timeZone = await withTenant({ tenantId: resolved.tenantId }, () =>
    getTenantTimeZone(),
  );
  const brand = await withTenant({ tenantId: resolved.tenantId }, () =>
    getWorkspaceBrand(),
  );
  const { companyName, logoUrl, accentColor } = brand;
  const request = await withTenant({ tenantId: resolved.tenantId }, () =>
    prisma.w9Request.findFirst({
      where: { id: resolved.id },
      select: {
        id: true,
        token: true,
        status: true,
        recipientName: true,
        expiresAt: true,
        viewedAt: true,
      },
    }),
  );

  if (!request) notFound();

  if (request.status === W9RequestStatus.CANCELLED) {
    return (
      <StatusShell
        title="W-9 request closed"
        companyName={companyName}
        logoUrl={logoUrl}
        accentColor={accentColor}
      />
    );
  }

  if (request.status === W9RequestStatus.RECEIVED) {
    return (
      <StatusShell
        title="W-9 received"
        companyName={companyName}
        logoUrl={logoUrl}
        accentColor={accentColor}
      />
    );
  }

  if (isW9RequestExpired(request)) {
    await withTenant({ tenantId: resolved.tenantId }, () =>
      prisma.w9Request.update({
        where: { id: request.id },
        data: { status: W9RequestStatus.EXPIRED },
      }),
    );
    return (
      <StatusShell
        companyName={companyName}
        logoUrl={logoUrl}
        accentColor={accentColor}
        title="W-9 request expired"
        body={
          request.expiresAt
            ? `This link expired on ${dateLabel(request.expiresAt, timeZone)}. Reply to the email that sent this link to request a fresh one.`
            : "This link has expired. Reply to the email that sent this link to request a fresh one."
        }
      />
    );
  }

  if (request.status === W9RequestStatus.REQUESTED && !request.viewedAt) {
    await withTenant({ tenantId: resolved.tenantId }, () =>
      prisma.w9Request.update({
        where: { id: request.id },
        data: { status: W9RequestStatus.VIEWED, viewedAt: new Date() },
      }),
    );
  }

  return (
    <main className="min-h-screen bg-black px-4 py-10 text-steel">
      <div className="mx-auto max-w-xl">
        <div className="mb-8">
          <div className="flex items-center gap-3">
            {logoUrl ? (
              <img src={logoUrl} alt="" className="h-8 w-auto object-contain" />
            ) : null}
            <span className="font-heading text-[11px] uppercase tracking-[0.16em] text-muted">
              {companyName}
            </span>
          </div>
          {accentColor ? (
            <span
              aria-hidden="true"
              className="mt-3 block h-[3px] w-12"
              style={{ backgroundColor: accentColor }}
            />
          ) : null}
        </div>

        <section className="border border-card-border bg-card/40 p-5">
          <div className="mb-5">
            <h1 className="font-heading text-xl uppercase tracking-widest text-white">
              Upload W-9
            </h1>
            {request.expiresAt ? (
              <p className="mt-2 text-xs uppercase tracking-widest text-muted">
                Expires {dateLabel(request.expiresAt, timeZone)}
              </p>
            ) : null}
          </div>
          <W9UploadForm
            token={request.token}
            recipientName={request.recipientName}
          />
        </section>
      </div>
    </main>
  );
}
