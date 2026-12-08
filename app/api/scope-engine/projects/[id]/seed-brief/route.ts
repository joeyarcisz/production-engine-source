import { withTenantRoute } from "@/lib/route-tenant";
import { NextResponse } from "next/server";
import { requireAdminUser } from "@/lib/admin-auth";
import { prisma } from "@/lib/prisma";
import { getActiveProject } from "@/lib/project-utils";
import { logActivity } from "@/lib/activity";
import { logError } from "@/lib/logger";
import { formatAdminDate } from "@/lib/dates";

/**
 * Project -> Brief reverse seed (inverse of the promote route).
 *
 * Promote turns a Brief into a Project. This route does the opposite for a
 * project that was created MANUALLY (never went through Project Engine, so it
 * has no linked brief): it composes a Brief from the project's existing
 * descriptive fields and structured deliverables, links it back via
 * `projectId`, and returns the brief id so the caller can drop the producer
 * into the Project Engine workspace to generate scope + estimate.
 *
 * Once seeded, the project behaves like any promoted one: the Scope cockpit
 * routes into the brief workspace and re-scope / re-estimate are available.
 * We never re-promote (the brief is already bound to an existing project), so
 * there is no risk of creating a duplicate project.
 */

function moneyFromCents(value: number | null | undefined): string | null {
  if (!value || value <= 0) return null;
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    maximumFractionDigits: 0,
  }).format(value / 100);
}

async function POST_inner(_: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireAdminUser();
  if (auth instanceof NextResponse) return auth;
  const user = auth;

  const { id } = await params;

  try {
    const project = await getActiveProject(id, {
      where: { tenantId: user.tenantId },
      select: {
        id: true,
        name: true,
        contactId: true,
        // PE seam (Client-FK Migration B): Project carries a client FK
        // instead of the donor's clientName string; the seeded brief
        // inherits it.
        clientId: true,
        client: { select: { name: true } },
        clientName: true,
        agency: true,
        projectType: true,
        description: true,
        notes: true,
        deliverableNotes: true,
        shootLocation: true,
        startDate: true,
        endDate: true,
        budgetLowCents: true,
        budgetHighCents: true,
        director: true,
        producer: true,
        deliverableItems: {
          orderBy: { sortOrder: "asc" },
          select: {
            title: true,
            description: true,
            platform: true,
            format: true,
            duration: true,
          },
        },
      },
    });
    if (!project) return NextResponse.json({ error: "Not found" }, { status: 404 });

    // Idempotent: if a brief is already linked to this project (promoted or
    // previously seeded), hand the existing one back instead of duplicating.
    const existing = await prisma.brief.findFirst({
      where: { projectId: project.id },
      orderBy: { createdAt: "desc" },
      select: { id: true },
    });
    if (existing) {
      return NextResponse.json({ briefId: existing.id, existing: true });
    }

    // Compose a readable brief narrative from the project so the scope
    // generator (which works off rawText + structured fields) has real
    // signal to extract a production architecture from.
    const facts: string[] = [];
    const clientName = project.clientName?.trim() || project.client?.name?.trim() || null;
    if (clientName) facts.push(`Client: ${clientName}`);
    if (project.agency) facts.push(`Agency: ${project.agency}`);
    if (project.projectType) facts.push(`Project type: ${project.projectType.replace(/_/g, " ")}`);
    if (project.shootLocation) facts.push(`Market / location: ${project.shootLocation}`);
    if (project.startDate || project.endDate) {
      const start = project.startDate ? formatAdminDate(project.startDate) : "TBD";
      const end = project.endDate ? formatAdminDate(project.endDate) : "TBD";
      facts.push(`Target dates: ${start} to ${end}`);
    }
    const low = moneyFromCents(project.budgetLowCents);
    const high = moneyFromCents(project.budgetHighCents);
    if (low && high && low !== high) facts.push(`Budget range: ${low} - ${high}`);
    else if (low || high) facts.push(`Budget: ${low ?? high}`);
    if (project.director) facts.push(`Director: ${project.director}`);
    if (project.producer) facts.push(`Producer: ${project.producer}`);

    const deliverableLines = project.deliverableItems.map((deliverable) => {
      const spec = [deliverable.platform, deliverable.format, deliverable.duration]
        .filter(Boolean)
        .join(" · ");
      const head = spec ? `${deliverable.title} (${spec})` : deliverable.title;
      return deliverable.description ? `• ${head}: ${deliverable.description}` : `• ${head}`;
    });

    const sections: string[] = [project.name];
    if (facts.length) sections.push(facts.join("\n"));
    if (project.description) sections.push(`Description:\n${project.description}`);
    if (deliverableLines.length) {
      sections.push(`Deliverables:\n${deliverableLines.join("\n")}`);
    } else if (project.deliverableNotes) {
      sections.push(`Deliverables:\n${project.deliverableNotes}`);
    }
    if (project.notes) sections.push(`Notes:\n${project.notes}`);

    // Guarantee the >= 10 char minimum the brief model expects even for a
    // near-empty manual project (title alone usually clears it).
    let rawText = sections.join("\n\n").trim();
    if (rawText.length < 10) {
      rawText = `${project.name}\n\nManually created project brought into Bids for scope + estimate.`;
    }

    const budgetHintCents = project.budgetLowCents ?? project.budgetHighCents ?? null;

    const brief = await prisma.brief.create({
      data: {
        tenantId: user.tenantId,
        // PE seam (Client-FK Migration B): every brief carries a client;
        // inherit the project's.
        clientId: project.clientId,
        title: project.name,
        rawText,
        status: "draft",
        projectId: project.id,
        createdById: user.id,
        market: project.shootLocation ?? null,
        projectTypeHint: project.projectType ?? null,
        budgetHintCents,
        agency: project.agency?.trim() || null,
        clientName,
        targetStartDate: project.startDate ?? null,
        targetEndDate: project.endDate ?? null,
        contactId: project.contactId ?? null,
      },
      select: { id: true },
    });

    try {
      await logActivity({
        type: "created",
        description: `Seeded Bids brief from existing project "${project.name}"`,
        projectId: project.id,
        metadata: { action: "seed_brief_from_project" },
      });
    } catch (actErr) {
      logError({ route: "POST /api/scope-engine/projects/[id]/seed-brief (activity)" }, actErr);
    }

    return NextResponse.json({ briefId: brief.id }, { status: 201 });
  } catch (error) {
    logError({ route: "POST /api/scope-engine/projects/[id]/seed-brief" }, error);
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}

// PE seam: the donor body runs inside the tenant scope (lib/route-tenant).
export const POST = withTenantRoute(POST_inner);
