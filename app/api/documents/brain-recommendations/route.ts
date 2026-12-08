import { NextResponse } from "next/server";
import { authorizeRequest } from "@/lib/admin-auth";
import { logError } from "@/lib/logger";
import { prisma } from "@/lib/prisma";
import {
  getProductionDocumentChunks,
  type ProductionDocumentChunk,
} from "@/lib/production-documents-kb";
import { withTenantRoute } from "@/lib/route-tenant";

interface Recommendation {
  documentName: string;
  intent: string | null;
  category: string | null;
  canonical: boolean | null;
  relationship:
    | "admin_renderer_match"
    | "source_form_candidate"
    | "source_guidance"
    | "reference_support";
  matchScore: number;
  sections: string[];
  excerpt: string;
  gapFlags: string[];
}

function normalize(value: string): string {
  return value
    .toLowerCase()
    .replace(/\.md$/i, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

function relationship(
  chunk: ProductionDocumentChunk,
  templateSlug: string,
  templateName: string,
): Recommendation["relationship"] {
  const document = normalize(chunk.documentName);
  const slug = normalize(templateSlug);
  const name = normalize(templateName);
  if (
    document.includes(slug) ||
    slug.includes(document) ||
    document.includes(name)
  ) {
    return "admin_renderer_match";
  }
  if (chunk.intent === "form") return "source_form_candidate";
  if (["guide", "sop", "sample"].includes(chunk.intent ?? "")) {
    return "source_guidance";
  }
  return "reference_support";
}

function recommendations(
  chunks: ProductionDocumentChunk[],
  templateSlug: string,
  templateName: string,
): Recommendation[] {
  const grouped = new Map<string, ProductionDocumentChunk[]>();
  for (const chunk of chunks) {
    grouped.set(chunk.documentName, [
      ...(grouped.get(chunk.documentName) ?? []),
      chunk,
    ]);
  }
  const rank = (value: Recommendation["relationship"]) =>
    value === "admin_renderer_match"
      ? 0
      : value === "source_form_candidate"
        ? 1
        : value === "source_guidance"
          ? 2
          : 3;

  return [...grouped.entries()]
    .map(([documentName, documentChunks]) => {
      const best = documentChunks.reduce((top, chunk) =>
        chunk.similarity > top.similarity ? chunk : top,
      );
      const matchedAs = relationship(best, templateSlug, templateName);
      const gapFlags: string[] = [];
      if (matchedAs !== "admin_renderer_match") {
        gapFlags.push("not_current_admin_renderer");
      }
      if (!documentChunks.some((chunk) => chunk.intent === "form")) {
        gapFlags.push("guidance_not_form");
      }
      if (documentChunks.some((chunk) => chunk.canonical === false)) {
        gapFlags.push("noncanonical_source");
      }
      if (!documentChunks.some((chunk) => chunk.canonical === true)) {
        gapFlags.push("canonical_status_unset");
      }
      return {
        documentName,
        intent: best.intent,
        category: best.category,
        canonical: best.canonical,
        relationship: matchedAs,
        matchScore: Math.round(best.similarity * 100),
        sections: [
          ...new Set(
            documentChunks
              .map((chunk) => chunk.sectionHeader)
              .filter((section): section is string => Boolean(section)),
          ),
        ].slice(0, 4),
        excerpt: best.content
          .replace(/\s+/g, " ")
          .replace(/^#+\s*/, "")
          .trim()
          .slice(0, 320),
        gapFlags,
      } satisfies Recommendation;
    })
    .sort((a, b) => {
      const relationshipRank = rank(a.relationship) - rank(b.relationship);
      return relationshipRank || b.matchScore - a.matchScore;
    })
    .slice(0, 6);
}

async function GET_inner(request: Request) {
  const denied = await authorizeRequest();
  if (denied) return denied;
  try {
    const { searchParams } = new URL(request.url);
    const templateId = searchParams.get("templateId");
    const projectId = searchParams.get("projectId");
    const extraQuery = searchParams.get("q");
    if (!templateId) {
      return NextResponse.json(
        { error: "templateId is required" },
        { status: 400 },
      );
    }

    const template = await prisma.documentTemplate.findFirst({
      where: { id: templateId },
      select: {
        id: true,
        name: true,
        slug: true,
        category: true,
        description: true,
        requiresSignature: true,
        isExternal: true,
      },
    });
    if (!template) {
      return NextResponse.json({ error: "Template not found" }, { status: 404 });
    }

    const project = projectId
      ? await prisma.project.findFirst({
          where: { id: projectId, deletedAt: null },
          select: {
            id: true,
            name: true,
            clientName: true,
            projectType: true,
            phase: true,
            shootLocation: true,
            description: true,
          },
        })
      : null;
    const query = [
      `Admin document template: ${template.name}`,
      `Template slug: ${template.slug}`,
      `Template category: ${template.category}`,
      `Template description: ${template.description}`,
      template.requiresSignature
        ? "Requires signature"
        : "No signature required",
      template.isExternal
        ? "Recipient-facing external document"
        : "Internal document",
      project ? `Project: ${project.name}` : null,
      project?.clientName ? `Client: ${project.clientName}` : null,
      project?.projectType ? `Project type: ${project.projectType}` : null,
      project?.phase ? `Project phase: ${project.phase}` : null,
      project?.shootLocation
        ? `Shoot location: ${project.shootLocation}`
        : null,
      project?.description
        ? `Project description: ${project.description}`
        : null,
      extraQuery ? `Producer document need: ${extraQuery}` : null,
    ]
      .filter(Boolean)
      .join("\n");

    let chunks = await getProductionDocumentChunks(query, {
      topK: 16,
      canonicalOnly: true,
      category: template.category,
    });
    if (!chunks.length) {
      chunks = await getProductionDocumentChunks(query, {
        topK: 16,
        canonicalOnly: true,
      });
    }
    const matches = recommendations(chunks, template.slug, template.name);
    return NextResponse.json({
      template: {
        id: template.id,
        name: template.name,
        slug: template.slug,
        category: template.category,
        renderable: true,
      },
      project: project
        ? {
            id: project.id,
            title: project.name,
            phase: project.phase,
            projectType: project.projectType,
          }
        : null,
      recommendations: matches,
      count: matches.length,
      queryMode: chunks.length ? "kb_matches" : "no_kb_matches",
      writeMode: "read_only",
    });
  } catch (error) {
    logError({ route: "GET /api/documents/brain-recommendations" }, error);
    return NextResponse.json(
      { error: "Failed to fetch document recommendations" },
      { status: 500 },
    );
  }
}

export const GET = withTenantRoute(GET_inner);
