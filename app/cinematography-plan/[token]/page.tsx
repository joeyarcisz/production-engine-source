import { getTenantTimeZone } from "@/lib/tenant-timezone";
import { notFound } from "next/navigation";
import { resolveCinematographyPlanToken } from "@/lib/public-tokens";
import { withTenant } from "@/lib/tenant-context";
import { prisma } from "@/lib/prisma";
import { getWorkspaceBrand, brandPageMetadata } from "@/lib/tenant-branding";
import CinematographyPlanDocument from "@/components/cinematography/CinematographyPlanDocument";

// Closing a job shuts its client links. The job's deletedAt (stamped by Close
// and by Delete) 404s this page the way loadProjectForBookByShareToken 404s the
// Book, and the token is left alone so reopening serves it again. The metadata
// asks the same question, so a closed job's 404 is titled like an unknown
// token's instead of carrying the workspace's name.
const OPEN_JOB = { project: { deletedAt: null } };

export async function generateMetadata({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const resolved = await resolveCinematographyPlanToken(token);
  const brand = resolved && await withTenant({ tenantId: resolved.tenantId }, async () =>
    (await prisma.cinematographyPlan.findFirst({ where: { id: resolved.planId, tenantId: resolved.tenantId, ...OPEN_JOB }, select: { id: true } })) ? getWorkspaceBrand() : null);
  if (!brand) return { title: "Cinematography Plan", robots: { index: false, follow: false } };
  return { ...brandPageMetadata(brand, "Cinematography Plan"), robots: { index: false, follow: false } };
}

export default async function PublicCinematographyPlanPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params; const resolved = await resolveCinematographyPlanToken(token); if (!resolved) notFound();
  const { plan, brand } = await withTenant({ tenantId: resolved.tenantId }, async () => ({
    plan: await prisma.cinematographyPlan.findFirst({ where: { id: resolved.planId, tenantId: resolved.tenantId, ...OPEN_JOB }, include: { project: { select: { name: true, clientName: true, agency: true, projectType: true, referenceItems: { orderBy: { sortOrder: "asc" }, select: { id: true, title: true, category: true, description: true, sourceAttribution: true, fileUrl: true, externalUrl: true, fileType: true } } } }, versions: { orderBy: { version: "desc" } }, actions: { orderBy: { createdAt: "desc" } }, gearSuggestions: { where: { status: { not: "rejected" } }, orderBy: { createdAt: "asc" } }, notes: { orderBy: { createdAt: "desc" } } } }),
    brand: await getWorkspaceBrand(),
  }));
  if (!plan || plan.shareRevokedAt || (plan.shareExpiresAt && plan.shareExpiresAt <= new Date())) notFound();
  const versions = plan.versions.map((row) => { const content = row.content && typeof row.content === "object" && !Array.isArray(row.content) ? row.content as Record<string, unknown> : {}; return { title: typeof content.title === "string" ? content.title : plan.title, version: row.version, look: typeof content.look === "string" ? content.look : "", cameraAndLensing: typeof content.cameraAndLensing === "string" ? content.cameraAndLensing : "", lighting: typeof content.lighting === "string" ? content.lighting : "", createdAt: row.createdAt }; });
  const data = { title: plan.title, status: plan.status, audience: "client_safe", needsDpConfirmation: false, currentVersion: versions[0]?.version ?? 1, project: { title: plan.project.name, clientName: plan.project.clientName, agency: plan.project.agency, projectType: plan.project.projectType, referenceItems: plan.project.referenceItems.map((item) => ({ ...item, category: String(item.category) })) }, versions, actions: plan.actions.map((row) => { const payload = row.payload && typeof row.payload === "object" && !Array.isArray(row.payload) ? row.payload as Record<string, unknown> : {}; return { id: row.id, category: row.actionType, title: typeof payload.title === "string" ? payload.title : row.actionType, detail: typeof payload.detail === "string" ? payload.detail : "", targetRole: typeof payload.targetRole === "string" ? payload.targetRole : null, status: row.status }; }), gearSuggestions: plan.gearSuggestions.map((row) => ({ id: row.id, itemName: row.name, category: null, quantity: 1, notes: row.rationale, status: row.status })), notes: plan.notes };
  // No session on a public token page, so nothing stamped a timezone. Resolve
  // the workspace's own zone and carry it into the render scope; every date
  // this page shows a client is otherwise rendered in UTC.
  const timeZone = await withTenant({ tenantId: resolved.tenantId }, () =>
    getTenantTimeZone(),
  );
  return withTenant({ tenantId: resolved.tenantId, timezone: timeZone }, () => (
    <CinematographyPlanDocument plan={data} brand={brand} />
  ));
}
