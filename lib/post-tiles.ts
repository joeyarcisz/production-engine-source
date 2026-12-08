import type { Prisma } from "@prisma/client";

import {
  EXCLUDE_EXAMPLE_PROJECT_WHERE,
  ONLY_EXAMPLE_PROJECT_WHERE,
} from "./example-project";
import { OPEN_OR_CLOSED_PROJECT_WHERE } from "./project-phase";

/**
 * The four tiles on the workspace Post page (app/app/traffic/page.tsx).
 *
 * Each tile is a claim about the producer's own work, so its big number
 * leaves the guided example out, the same rule every count and money total
 * follows (SYNTHETIC_MONEY_RULE in lib/example-project.ts). The lists under
 * the tiles keep the example rows and tag them. Before this module the tiles
 * said nothing about that, so a new workspace read "Rights expiring 30d: 0"
 * directly above a list of example rights running out that month.
 *
 * Now each tile also counts the example rows it left out and says so under
 * the number. Both counts come from this one builder, which differs only in
 * the project filter, so the example count cannot drift onto another window
 * or another set of projects than the number above it.
 */
export type PostTileSide = "real" | "example";

export interface PostTileWheres {
  versions: Prisma.VersionVariantWhereInput;
  openQCPasses: Prisma.QCPassWhereInput;
  rightsExpiringSoon: Prisma.RightsWindowWhereInput;
  deliveriesLast7d: Prisma.DeliveryReceiptWhereInput;
}

export const RIGHTS_TILE_DAYS = 30;
export const DELIVERIES_TILE_DAYS = 7;

const DAY_MS = 86_400_000;

export function postTileWheres(side: PostTileSide, now: Date): PostTileWheres {
  const examples =
    side === "real" ? EXCLUDE_EXAMPLE_PROJECT_WHERE : ONLY_EXAMPLE_PROJECT_WHERE;
  // A live job only. Versions, QC passes and deliveries belong to work that is
  // still in progress, so a job closed through Wrap (deletedAt set) drops out.
  const liveProject: Prisma.ProjectWhereInput = {
    AND: [{ deletedAt: null }, examples],
  };
  return {
    versions: { project: liveProject },
    openQCPasses: { result: "pending", versionVariant: { project: liveProject } },
    // Rights outlive the job: a closed job's windows still run out.
    rightsExpiringSoon: {
      project: { AND: [OPEN_OR_CLOSED_PROJECT_WHERE, examples] },
      endsAt: { gte: now, lte: new Date(now.getTime() + RIGHTS_TILE_DAYS * DAY_MS) },
    },
    deliveriesLast7d: {
      deliveredAt: { gte: new Date(now.getTime() - DELIVERIES_TILE_DAYS * DAY_MS) },
      trafficPackage: { versionVariant: { project: liveProject } },
    },
  };
}

/**
 * The line under a tile's number when it left example rows out, or null when
 * it left none out. "+3 example" follows the invoices page's "3 example", built
 * from the same EXAMPLE_ROW_LABEL.
 */
export function postTileExampleNote(exampleCount: number, label: string): string | null {
  if (exampleCount <= 0) return null;
  return `+${exampleCount} ${label.toLowerCase()}`;
}
