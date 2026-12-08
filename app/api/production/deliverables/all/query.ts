/**
 * The one read behind the Deliverables workspace, in a module the route and
 * its test both call, so the test cannot pass against a second copy of the
 * query that drifted from the one production runs.
 *
 * Colocated with its route rather than in lib/: nothing else reads it, and a
 * non-`route.ts` file in an App Router directory is never itself a route.
 *
 * SCOPE. `requireTenant()` then `withTenant` re-enters the CALLER's own scope
 * around the reads. It changes nothing at runtime for a caller that already
 * has one (lib/route-tenant.ts nests the same way), and it makes the
 * requirement this module's own: called with no scope it throws
 * TenantContextError by name instead of leaning on the Prisma extension to
 * notice, and the tenancy gate can see the reads are covered.
 */
import { prisma } from "@/lib/prisma";
import { requireTenant, withTenant } from "@/lib/tenant-context";

export interface ProjectDeliverableRecord {
  id: string;
  title: string;
  description: string | null;
  format: string | null;
  duration: string | null;
  platform: string | null;
  status: string;
  dueDate: Date | null;
  deliveredAt: Date | null;
  clientVisible: boolean;
  /** Newest cut in the review room, or null before the first one. */
  latestVersion: number | null;
  project: { id: string; title: string };
}

export interface CreatorDeliverableRecord {
  id: string;
  platform: string;
  format: string;
  description: string | null;
  draftDueDate: Date | null;
  goLiveDate: Date | null;
  status: string;
  postUrl: string | null;
  projectCast: {
    castMember: {
      id: string;
      name: string;
      instagramHandle: string | null;
      influencerTier: string | null;
    };
    project: { id: string; title: string };
  };
}

export interface DeliverablesWorkspace {
  projectDeliverables: ProjectDeliverableRecord[];
  creatorDeliverables: CreatorDeliverableRecord[];
}

export async function loadDeliverablesWorkspace(): Promise<DeliverablesWorkspace> {
  return withTenant(requireTenant(), readBothKinds);
}

async function readBothKinds(): Promise<DeliverablesWorkspace> {
  const [projectRows, creatorRows] = await Promise.all([
    // Archive doctrine: a soft-deleted project's deliverables stay out of
    // every cross-project roll-up, the same rule lib/rights-status.ts keeps.
    prisma.deliverable.findMany({
      where: { project: { deletedAt: null } },
      include: {
        project: { select: { id: true, name: true } },
        versions: { orderBy: { versionNumber: "desc" }, take: 1, select: { versionNumber: true } },
      },
      // Undated rows sort last in Postgres ASC, which puts "what is due next"
      // at the top where a producer scans for it.
      orderBy: [{ dueDate: "asc" }, { sortOrder: "asc" }],
    }),
    prisma.influencerDeliverable.findMany({
      include: {
        projectCast: {
          include: {
            castMember: {
              select: {
                id: true,
                name: true,
                instagramHandle: true,
                influencerTier: true,
              },
            },
            // PE seam: donor Project.title is Project.name here (module 3).
            project: { select: { id: true, name: true } },
          },
        },
      },
      orderBy: { createdAt: "desc" },
    }),
  ]);

  return {
    projectDeliverables: projectRows.map((d) => ({
      id: d.id,
      title: d.title,
      description: d.description,
      format: d.format,
      duration: d.duration,
      platform: d.platform,
      status: d.status,
      dueDate: d.dueDate,
      deliveredAt: d.deliveredAt,
      clientVisible: d.clientVisible,
      latestVersion: d.versions[0]?.versionNumber ?? null,
      // PE seam: donor Project.title re-exposed at the boundary.
      project: { id: d.project.id, title: d.project.name },
    })),
    creatorDeliverables: creatorRows.map((d) => ({
      id: d.id,
      platform: d.platform,
      format: d.format,
      description: d.description,
      draftDueDate: d.draftDueDate,
      goLiveDate: d.goLiveDate,
      status: d.status,
      postUrl: d.postUrl,
      projectCast: {
        castMember: d.projectCast.castMember,
        // PE seam: donor Project.title re-exposed at the boundary.
        project: {
          id: d.projectCast.project.id,
          title: d.projectCast.project.name,
        },
      },
    })),
  };
}
