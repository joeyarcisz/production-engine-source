/**
 * The crew member's side of the first touch: "are you free for these dates."
 *
 * Token-gated and public. Shows exactly what they need to answer (role, dates,
 * location, rate, kit fee, the producer's note) and three taps: Available,
 * Tentative, Not available. Saying available flips the roster line to `held`
 * and offers the tentative calendar hold as an .ics.
 *
 * Deliberately NOT a deal memo: no terms to agree to, no signature. That is the
 * next step, and the page says so, because a crew member who thinks they just
 * signed something is a problem on wrap day.
 *
 * Cream paper matches the other documents a person outside the workspace sees
 * (estimate options, invoice pay). A dark chrome page here would look like a
 * different company than the one that sent the email.
 */
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { withTenant } from "@/lib/tenant-context";
import { resolveCrewAvailabilityToken } from "@/lib/public-tokens";
import { logError } from "@/lib/logger";
import { isShareExpired } from "@/lib/share-tokens";
import { formatWorkDates, formatRate, firstName } from "@/lib/crew-availability";
import { brandPageMetadata, getWorkspaceBrand } from "@/lib/tenant-branding";
import AvailabilityRespondPanel from "./AvailabilityRespondPanel";

export const dynamic = "force-dynamic";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ token: string }>;
}): Promise<Metadata> {
  const { token } = await params;
  const resolved = await resolveCrewAvailabilityToken(token);
  if (!resolved) return { title: "Availability check", robots: { index: false, follow: false } };
  // A closed or deleted job's link 404s, so its title must not name the
  // workspace either: answer exactly as for a token that never existed.
  const brand = await withTenant({ tenantId: resolved.tenantId }, async () => {
    const open = await prisma.crewAvailabilityRequest.findFirst({
      where: { id: resolved.requestId, project: { deletedAt: null } },
      select: { id: true },
    });
    return open ? getWorkspaceBrand() : null;
  });
  if (!brand) return { title: "Availability check", robots: { index: false, follow: false } };
  return {
    ...brandPageMetadata(brand, "Availability check"),
    robots: { index: false, follow: false },
  };
}

const PAPER = "#dcd6c8";
const ASH = "#8a8170";
const IRON = "#5c5446";
const GRAPHITE = "#2a2722";

function Shell({
  children,
  companyName,
  logoUrl,
  accentColor,
  sentWithFrom,
}: {
  children: React.ReactNode;
  companyName: string;
  logoUrl: string | null;
  accentColor?: string | null;
  sentWithFrom: string | null;
}) {
  return (
    <main
      className="min-h-screen px-6 py-16"
      style={{
        backgroundColor: PAPER,
        color: GRAPHITE,
        borderTop: accentColor ? `3px solid ${accentColor}` : undefined,
      }}
    >
      <div className="mx-auto w-full max-w-xl">
        <div className="mb-8 flex items-center gap-3">
          {logoUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={logoUrl} alt="" className="h-5 w-5 object-contain" />
          ) : null}
          <span
            className="text-[10px] font-semibold uppercase tracking-[0.2em]"
            style={{ color: ASH }}
          >
            {companyName}
          </span>
        </div>
        {children}
        {sentWithFrom ? (
          <p
            className="mt-10 text-[10px] uppercase tracking-[0.2em]"
            style={{ color: ASH }}
          >
            <a
              href={`https://production-engine.com/estimator?from=${sentWithFrom}`}
              rel="noopener"
              target="_blank"
            >
              Sent with Production Engine
            </a>
          </p>
        ) : null}
      </div>
    </main>
  );
}

function StatusShell({
  title,
  body,
  companyName,
  logoUrl,
  accentColor,
  sentWithFrom,
}: {
  title: string;
  body: string;
  companyName: string;
  logoUrl: string | null;
  accentColor?: string | null;
  sentWithFrom: string | null;
}) {
  return (
    <Shell
      companyName={companyName}
      logoUrl={logoUrl}
      accentColor={accentColor}
      sentWithFrom={sentWithFrom}
    >
      <h1 className="text-2xl font-bold" style={{ color: GRAPHITE }}>
        {title}
      </h1>
      <p className="mt-3 text-sm leading-relaxed" style={{ color: IRON }}>
        {body}
      </p>
    </Shell>
  );
}

async function CrewAvailabilityPageInner({
  requestId,
  token,
}: {
  requestId: string;
  token: string;
}) {
  const brand = await getWorkspaceBrand();
  const sentWithFrom = brand.showPoweredByOnPublicPages ? "avail" : null;

  // A closed or deleted job's link 404s (the job's deletedAt, stamped by Close
  // and by Delete), before the view stamp below writes anything. The token is
  // left alone, so reopening the job serves it again.
  const record = await prisma.crewAvailabilityRequest.findFirst({
    where: { id: requestId, project: { deletedAt: null } },
    include: {
      project: { select: { name: true, clientName: true, projectType: true } },
    },
  });

  if (!record || record.revokedAt) notFound();

  if (isShareExpired(record.expiresAt)) {
    return (
      <StatusShell
        title="Link expired"
        body="This availability request is no longer open. Reply to the email if you still want the job."
        companyName={brand.companyName}
        logoUrl={brand.logoUrl}
        accentColor={brand.accentColor}
        sentWithFrom={sentWithFrom}
      />
    );
  }

  // Best-effort view stamp. A tracking write must never stop the crew member
  // from seeing the ask: if it throws, log it and render anyway.
  try {
    await prisma.crewAvailabilityRequest.update({
      where: { id: record.id },
      data: {
        firstViewedAt: record.firstViewedAt ?? new Date(),
        lastViewedAt: new Date(),
        viewCount: { increment: 1 },
      },
    });
  } catch (err) {
    logError({ route: "GET /avail/[token] (view-stamp)" }, err);
  }

  const dayRate = formatRate(
    record.dayRateCents != null ? record.dayRateCents / 100 : null,
  );
  const kitFee = formatRate(
    record.kitFeeCents != null ? record.kitFeeCents / 100 : null,
  );
  const details: [string, string][] = [
    ["Role", record.role],
    ["Dates", formatWorkDates(record.startDate, record.endDate)],
  ];
  if (record.locationName) details.push(["Location", record.locationName]);
  if (dayRate) details.push(["Day rate", `${dayRate}/day`]);
  if (kitFee) details.push(["Kit fee", `${kitFee}/day`]);
  if (record.project.clientName) {
    details.push(["Client", record.project.clientName]);
  }

  const hasDates = record.startDate != null || record.endDate != null;

  return (
    <Shell
      companyName={brand.companyName}
      logoUrl={brand.logoUrl}
      accentColor={brand.accentColor}
      sentWithFrom={sentWithFrom}
    >
      <p
        className="text-[10px] font-semibold uppercase tracking-[0.2em]"
        style={{ color: ASH }}
      >
        Availability check
      </p>
      <h1 className="mt-2 text-2xl font-bold" style={{ color: GRAPHITE }}>
        {record.project.name}
      </h1>
      <p className="mt-3 text-sm leading-relaxed" style={{ color: IRON }}>
        {firstName(record.name)}, are you free for this one?
      </p>

      {record.message ? (
        <p
          className="mt-5 whitespace-pre-wrap text-sm leading-relaxed"
          style={{ color: IRON }}
        >
          {record.message}
        </p>
      ) : null}

      <dl className="mt-8 space-y-3">
        {details.map(([label, value]) => (
          <div key={label} className="flex gap-4">
            <dt
              className="w-24 shrink-0 text-[10px] font-semibold uppercase tracking-[0.2em]"
              style={{ color: ASH }}
            >
              {label}
            </dt>
            <dd className="text-sm" style={{ color: GRAPHITE }}>
              {value}
            </dd>
          </div>
        ))}
      </dl>

      <AvailabilityRespondPanel
        token={token}
        initialResponse={record.response}
        initialNote={record.responseNote}
        hasDates={hasDates}
      />

      <p className="mt-8 text-xs leading-relaxed" style={{ color: ASH }}>
        This is an availability check, not a booking. If you are in, we follow up
        with a deal memo that states your role and rate. That is the document
        that confirms the job.
      </p>
    </Shell>
  );
}

export default async function CrewAvailabilityPage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;
  const resolved = await resolveCrewAvailabilityToken(token);
  if (!resolved) notFound();
  return withTenant({ tenantId: resolved.tenantId }, () =>
    CrewAvailabilityPageInner({ requestId: resolved.requestId, token }),
  );
}
